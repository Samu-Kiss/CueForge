import io
import unittest
import zipfile
import tempfile
from pathlib import Path
from unittest.mock import patch
import usb_export as usb

PLUGIN = 'gma3_library/datapools/plugins/CueForge_Test'


def package(extra=None):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, 'w') as z:
        z.writestr(PLUGIN + '.xml', 'xml')
        z.writestr(PLUGIN + '.lua', 'lua')
        z.writestr('README_MA3_USB_IMPORT.txt', 'not copied')
        if extra:
            z.writestr(extra, 'test')
    return buf.getvalue()


class UsbTests(unittest.TestCase):
    def setUp(self):
        temp = Path(__file__).resolve().parents[3] / '_tmp'
        temp.mkdir(exist_ok=True)
        folder = tempfile.TemporaryDirectory(dir=temp)
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.drive = dict(id='test', root=str(self.root), free=100000)
        mock = patch.object(usb, 'drives', return_value=[self.drive])
        mock.start()
        self.addCleanup(mock.stop)

    def test_repeat_and_verify(self):
        self.assertEqual(usb.copy_package('test', package())['copied'], 2)
        self.assertEqual(usb.copy_package('test', package())['unchanged'], 2)
        self.assertEqual((self.root / 'grandMA3' / (PLUGIN + '.lua')).read_text(), 'lua')
        self.assertEqual(len([p for p in self.root.rglob('*') if p.is_file()]), 2)

    def test_conflict_preflight(self):
        old = self.root / 'grandMA3' / (PLUGIN + '.lua')
        old.parent.mkdir(parents=True)
        old.write_text('old')
        with self.assertRaisesRegex(ValueError, 'already exists'):
            usb.copy_package('test', package())
        self.assertEqual(old.read_text(), 'old')
        self.assertFalse(old.with_suffix('.xml').exists())

    def test_unavailable_and_full(self):
        with self.assertRaisesRegex(ValueError, 'disconnected'):
            usb.copy_package('other', package())
        self.drive['free'] = 0
        with self.assertRaisesRegex(ValueError, 'space'):
            usb.copy_package('test', package())
        self.assertFalse(any(self.root.iterdir()))

    def test_rollback(self):
        with patch.object(usb.os, 'fsync', side_effect=OSError):
            with self.assertRaises(OSError):
                usb.copy_package('test', package())
        self.assertFalse(any(p.is_file() for p in self.root.rglob('*')))

    def test_reject_paths(self):
        for path in ('gma3_library/datapools/macros/Macro_101_Test.xml', 'scripts/Test_commands.cmd', '../bad', 'gma3_library/../bad', 'gma3_library/file.exe'):
            with self.assertRaises(ValueError):
                usb.copy_package('test', package(path))
        self.assertFalse(any(self.root.iterdir()))
