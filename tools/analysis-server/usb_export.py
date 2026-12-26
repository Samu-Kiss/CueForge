"""Copy only CueForge library files to a selected Windows removable volume."""
import ctypes
import io
import os
import re
import shutil
import stat
import string
import threading
import zipfile
from pathlib import Path

LIMIT = 32 * 1024 * 1024
_lock = threading.Lock()
_library = re.compile(
    r'gma3_library/(?:datapools/(?:'
    r'timecodes/Timecode_\d+_[\w-]*\.xml|plugins/CueForge_[\w-]+\.(?:xml|lua))'
    r'|appearances/Appearances_[\w-]*\.xml)', re.ASCII)


def drives():
    if os.name != 'nt':
        return []
    kernel = ctypes.windll.kernel32
    mask = kernel.GetLogicalDrives()
    result = []
    for i, letter in enumerate(string.ascii_uppercase):
        root = letter + ':\\'
        if not mask & (1 << i) or kernel.GetDriveTypeW(root) != 2:
            continue
        label = ctypes.create_unicode_buffer(261)
        serial = ctypes.c_uint32()
        if not kernel.GetVolumeInformationW(root, label, len(label), ctypes.byref(serial), None, None, None, 0):
            continue
        try:
            free = shutil.disk_usage(root).free
        except OSError:
            continue
        result.append(dict(id=f'{letter}-{serial.value:08x}', root=root, label=label.value, free=free))
    return result


def library_files(body):
    files = {}
    with zipfile.ZipFile(io.BytesIO(body)) as archive:
        if len(archive.infolist()) > 32 or sum(e.file_size for e in archive.infolist()) > LIMIT:
            raise ValueError('Package too large.')
        for entry in archive.infolist():
            name = entry.filename
            if entry.is_dir() or name == 'README_MA3_USB_IMPORT.txt':
                continue
            if not _library.fullmatch(name) or name in files or entry.compress_type != zipfile.ZIP_STORED:
                raise ValueError('Unexpected file in the USB package.')
            files[name] = archive.read(entry)
    if not any(name.endswith('.lua') and name[:-4] + '.xml' in files for name in files):
        raise ValueError('Missing grandMA3 plugin.')
    return files


def check_path(root, name):
    path = root / 'grandMA3' / name
    for item in path.relative_to(root).parts:
        root = root / item
        try:
            info = root.lstat()
        except FileNotFoundError:
            break
        if stat.S_ISLNK(info.st_mode) or getattr(info, 'st_file_attributes', 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT:
            raise ValueError('The destination contains a link. Choose another drive.')
    return path


def copy_package(drive_id, body):
    files = library_files(body)
    with _lock:
        drive = next((d for d in drives() if d['id'] == drive_id), None)
        if not drive:
            raise ValueError('Drive disconnected or changed. Refresh the list.')
        root = Path(drive['root'])
        pending = {}
        for name, data in files.items():
            path = check_path(root, name)
            if not path.exists():
                pending[name] = data
            elif not path.is_file() or path.stat().st_size != len(data) or path.read_bytes() != data:
                raise ValueError(f'{path.name} already exists with different content. Change the show name or use another drive.')
        if sum(map(len, pending.values())) > drive['free']:
            raise ValueError('Not enough free space on this drive.')
        created = []
        try:
            for name, data in pending.items():
                path = check_path(root, name)
                path.parent.mkdir(parents=True, exist_ok=True)
                with path.open('xb') as out:
                    created.append(path)
                    out.write(data)
                    out.flush()
                    os.fsync(out.fileno())
                if path.read_bytes() != data:
                    raise OSError('Verification failed.')
        except Exception:
            if any(d['id'] == drive_id for d in drives()):
                for path in reversed(created):
                    try:
                        path.unlink()
                    except OSError:
                        pass
            raise
        return dict(copied=len(created), unchanged=len(files)-len(created))


def handle(request, path):
    host = request.headers.get('Host', '')
    if (host not in ('127.0.0.1:8765', 'localhost:8765') or
            request.headers.get('Origin') != 'http://' + host or
            request.headers.get('X-CueForge-USB') != '1'):
        return request._json(403, {'error': 'Open CueForge from its local launcher.'})
    if path == '/usb/drives':
        return request._json(200, {'drives': drives()})
    length = request.headers.get('Content-Length', '')
    if path != '/usb/copy' or not length.isdecimal() or not 0 < int(length) <= LIMIT:
        return request._json(400, {'error': 'Invalid USB request or package over 32 MB.'})
    try:
        result = copy_package(request.headers.get('X-CueForge-Drive'), request.rfile.read(int(length)))
    except (ValueError, zipfile.BadZipFile, RuntimeError) as exc:
        return request._json(400, {'error': str(exc)})
    except OSError:
        return request._json(409, {'error': 'Copy incomplete. Check the drive, free space and write protection.'})
    return request._json(200, result)
