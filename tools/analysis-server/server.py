"""CueForge local analysis server.

Runs All-In-One (song sections with labels) on this computer, on the NVIDIA GPU when PyTorch
sees one, so CueForge in the browser gets better structure than its in-browser models.

  python server.py            # listens on http://127.0.0.1:8765

Only this computer can reach it, and only CueForge pages served from localhost may call it
(add other origins with CUEFORGE_ALLOWED_ORIGINS, comma separated).
"""

import json
import os
import struct
import sys
import time
import traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Lock

import numpy as np

from cueforge_bridge import Bridge, McpServer, save_agent_file
from timecode_out import TimecodeSender

HOST = os.environ.get('CUEFORGE_HOST', '127.0.0.1')
PORT = int(os.environ.get('CUEFORGE_PORT', '8765'))
EXTRA_ORIGINS = {o.strip() for o in os.environ.get('CUEFORGE_ALLOWED_ORIGINS', '').split(',') if o.strip()}
# The built CueForge app (npm run build). When it exists, this server also serves it, so one
# process runs everything: open http://127.0.0.1:8765.
APP_DIR = os.path.abspath(os.environ.get('CUEFORGE_APP_DIR', os.path.join(os.path.dirname(__file__), '..', '..', 'dist')))
MAX_BODY = 1024 * 1024 * 1024  # 1 GiB: four 10-minute stems at 44.1 kHz fit easily
VERSION = 1

_progress = {}  # Only active requests, no audio or filenames.
_lock = Lock()  # one analysis at a time: the GPU has little memory
# Agents (MCP on /mcp) reach the app open in the browser through this bridge (/bridge/*).
BRIDGE = Bridge()
MCP = McpServer(BRIDGE)
# Art-Net timecode out, driven by the app's transport (/timecode).
TIMECODE = TimecodeSender()
MAX_JSON_BODY = 4 * 1024 * 1024


def origin_allowed(origin: str) -> bool:
  if not origin:
    return True
  if origin in EXTRA_ORIGINS:
    return True
  from urllib.parse import urlsplit
  try:
    parts = urlsplit(origin)
  except ValueError:
    return False
  return parts.scheme in ('http', 'https') and parts.hostname in ('localhost', '127.0.0.1', '::1')


CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.wasm': 'application/wasm',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
}


def app_file(url_path: str, app_dir: str = None):
  """The file of the built app for a URL path, or None. Never leaves the app folder."""
  from urllib.parse import unquote
  root = os.path.realpath(app_dir or APP_DIR)
  path = unquote(url_path.split('?')[0].split('#')[0])
  if path in ('', '/'):
    path = '/index.html'
  full = os.path.realpath(os.path.join(root, path.lstrip('/')))
  if not full.startswith(root + os.sep) or not os.path.isfile(full):
    return None
  return full


def parse_body(body: bytes):
  """[u32 header length][JSON header][float32 samples of each source, in header order]."""
  (header_len,) = struct.unpack_from('<I', body, 0)
  header = json.loads(body[4:4 + header_len].decode('utf-8'))
  offset = 4 + header_len
  sources = {}
  for source in header['sources']:
    n = int(source['length'])
    sources[source['name']] = np.frombuffer(body, dtype='<f4', count=n, offset=offset).copy()
    offset += n * 4
  return header, sources


ENVELOPE_FPS = 50


def envelope(wave: np.ndarray, rate: int, fps: int = ENVELOPE_FPS) -> list:
  """RMS per 1/fps second frame, rounded to keep the JSON small."""
  hop = rate // fps
  frames = len(wave) // hop
  if frames == 0:
    return []
  power = np.square(np.asarray(wave[:frames * hop], np.float64)).reshape(frames, hop).mean(axis=1)
  return np.sqrt(power).round(5).tolist()


def resample(wave: np.ndarray, rate: int, target: int) -> np.ndarray:
  from math import gcd
  from scipy.signal import resample_poly
  g = gcd(rate, target)
  return resample_poly(wave, target // g, rate // g).astype(np.float32)


class Handler(BaseHTTPRequestHandler):
  server_version = 'CueForgeAnalysis/%d' % VERSION

  def _cors(self):
    origin = self.headers.get('Origin', '')
    if origin and origin_allowed(origin):
      self.send_header('Access-Control-Allow-Origin', origin)
      self.send_header('Vary', 'Origin')
      self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
      self.send_header('Access-Control-Allow-Headers', 'Content-Type')
      self.send_header('Access-Control-Allow-Private-Network', 'true')
      self.send_header('Access-Control-Max-Age', '600')

  def _json(self, status: int, payload):
    data = json.dumps(payload).encode('utf-8')
    self.send_response(status)
    self._cors()
    self.send_header('Content-Type', 'application/json')
    self.send_header('Content-Length', str(len(data)))
    self.end_headers()
    self.wfile.write(data)

  def _binary(self, payload: dict, stems: dict):
    """[u32 JSON length][JSON, with stems: [{name, length, scale}]][int16 samples of each stem]."""
    chunks = []
    payload['stems'] = []
    for name, wave in stems.items():
      peak = float(np.max(np.abs(wave))) if len(wave) else 0.0
      scale = peak / 32767 if peak > 0 else 1.0
      chunks.append(np.round(wave / scale).astype('<i2').tobytes())
      payload['stems'].append({'name': name, 'length': int(len(wave)), 'scale': scale})
    head = json.dumps(payload).encode('utf-8')
    data = struct.pack('<I', len(head)) + head + b''.join(chunks)
    self.send_response(200)
    self._cors()
    self.send_header('Content-Type', 'application/octet-stream')
    self.send_header('Content-Length', str(len(data)))
    self.end_headers()
    self.wfile.write(data)

  def do_OPTIONS(self):
    self.send_response(204 if origin_allowed(self.headers.get('Origin', '')) else 403)
    self._cors()
    self.end_headers()

  def _static(self, full: str):
    with open(full, 'rb') as f:
      data = f.read()
    self.send_response(200)
    self.send_header('Content-Type', CONTENT_TYPES.get(os.path.splitext(full)[1].lower(), 'application/octet-stream'))
    self.send_header('Content-Length', str(len(data)))
    # Cross-origin isolation lets the in-browser models run on several threads.
    self.send_header('Cross-Origin-Opener-Policy', 'same-origin')
    self.send_header('Cross-Origin-Embedder-Policy', 'credentialless')
    self.send_header('X-Content-Type-Options', 'nosniff')
    hashed = '/assets/' in full.replace(os.sep, '/')
    self.send_header('Cache-Control', 'public, max-age=31536000, immutable' if hashed else 'no-cache')
    self.end_headers()
    self.wfile.write(data)

  def _read_json(self):
    length = int(self.headers.get('Content-Length') or 0)
    if length > MAX_JSON_BODY:
      return None
    return self.rfile.read(length) if length else b''

  def _mcp(self):
    # Browsers send an Origin; refuse pages other than CueForge's (DNS rebinding). Agents send none.
    if not origin_allowed(self.headers.get('Origin', '')):
      return self._json(403, {'error': 'origin not allowed'})
    body = self._read_json()
    if body is None:
      return self._json(413, {'error': 'body too large'})
    answer = MCP.handle_body(body)
    if answer is None:
      self.send_response(202)
      self._cors()
      self.send_header('Content-Length', '0')
      self.end_headers()
      return
    self._json(200, answer)

  def _bridge(self, path: str):
    if not origin_allowed(self.headers.get('Origin', '')):
      return self._json(403, {'error': 'origin not allowed'})
    if path == '/bridge/file':
      # A WAV the app exported for an agent: raw bytes, name in the query string.
      from urllib.parse import parse_qs, urlsplit
      length = int(self.headers.get('Content-Length') or 0)
      if length <= 0 or length > MAX_BODY:
        return self._json(413, {'error': 'body too large or empty'})
      name = parse_qs(urlsplit(self.path).query).get('name', ['track.wav'])[0]
      return self._json(200, {'path': save_agent_file(name, self.rfile.read(length))})
    body = self._read_json()
    try:
      data = json.loads(body or b'{}')
    except ValueError:
      return self._json(400, {'error': 'bad JSON'})
    if path == '/bridge/poll':
      client = str(data.get('client') or '')
      if not client:
        return self._json(400, {'error': 'client missing'})
      wait = max(0.0, min(float(data.get('wait', 20)), 25.0))
      return self._json(200, {'commands': BRIDGE.poll(client, data, wait)})
    if path == '/bridge/result':
      BRIDGE.respond(str(data.get('id')), {'ok': bool(data.get('ok')), 'result': data.get('result'), 'error': data.get('error')})
      return self._json(200, {'ok': True})
    return self._json(404, {'error': 'not found'})

  def _timecode(self):
    if not origin_allowed(self.headers.get('Origin', '')):
      return self._json(403, {'error': 'origin not allowed'})
    if self.command == 'GET':
      return self._json(200, TIMECODE.status())
    body = self._read_json()
    try:
      data = json.loads(body or b'{}')
      return self._json(200, TIMECODE.update(data))
    except (ValueError, TypeError) as error:
      return self._json(400, {'error': str(error)})

  def do_GET(self):
    if self.path.startswith('/analyze/progress/'):
      return self._json(200, _progress.get(self.path.rsplit('/', 1)[-1], {}))
    if self.path.split('?')[0] == '/timecode':
      return self._timecode()
    if self.path.split('?')[0] == '/mcp':
      # No server-to-client stream: every answer comes back on its POST.
      self.send_response(405)
      self.send_header('Allow', 'POST')
      self.send_header('Content-Length', '0')
      self.end_headers()
      return
    if self.path.split('?')[0] != '/health':
      full = app_file(self.path)
      if full:
        return self._static(full)
      return self._json(404, {'error': 'not found'})
    from cueforge_analysis.analyze import device_name
    import torch
    gpu = torch.cuda.get_device_name(0) if torch.cuda.is_available() else None
    from cueforge_analysis import drums as drum_model
    self._json(200, {'ok': True, 'version': VERSION, 'device': device_name(), 'gpu': gpu, 'busy': _lock.locked(), 'drums': drum_model.available(), 'agents': True, 'timecode': True})

  def do_POST(self):
    path = self.path.split('?')[0]
    if path.startswith('/usb/'):
      import usb_export
      return usb_export.handle(self, path)
    if path == '/mcp':
      return self._mcp()
    if path.startswith('/bridge/'):
      return self._bridge(path)
    if path == '/timecode':
      return self._timecode()
    if path != '/analyze':
      return self._json(404, {'error': 'not found'})
    if not origin_allowed(self.headers.get('Origin', '')):
      return self._json(403, {'error': 'origin not allowed'})
    length = int(self.headers.get('Content-Length') or 0)
    if length <= 4 or length > MAX_BODY:
      return self._json(413, {'error': 'body too large or empty'})
    body = self.rfile.read(length)
    key = None

    def report(phase, fraction=0):
      if key:
        _progress[key] = {'phase': phase, 'fraction': fraction}

    try:
      header, sources = parse_body(body)
      from cueforge_analysis.analyze import SOURCES, analyze_sources, demix, device_name
      from cueforge_analysis.spectrogram import SAMPLE_RATE
      rate = int(header.get('sampleRate', SAMPLE_RATE))
      if rate != SAMPLE_RATE:
        sources = {name: resample(wave, rate, SAMPLE_RATE) for name, wave in sources.items()}
      started = time.time()
      token = header.get('progressId')
      if isinstance(token, str) and 0 < len(token) <= 64:
        key = token
      report('queued')
      with _lock:
        separated = False
        if not any(name in sources for name in SOURCES):
          mix = sources.get('mix')
          if mix is None:
            return self._json(400, {'error': 'send a mix or the four stems'})
          report('separating')
          sources = demix(mix, SAMPLE_RATE, on_progress=lambda f: report('separating', f))
          separated = True
        report('structure')
        result = analyze_sources(sources, with_activations=bool(header.get('activations')))
        vocals = sources.get('vocals')
        # Each drum hit by class (kick, snare, tom, hi-hat, cymbal), when ADTOF is installed.
        drum_hits = None
        if 'drums' in sources:
          from cueforge_analysis import drums as drum_model
          try:
            report('drums')
            drum_hits = drum_model.transcribe(sources['drums'], SAMPLE_RATE, device_name())
          except Exception:  # the sections still go back
            traceback.print_exc()
      report('returning')
      payload = {
        'version': VERSION,
        'device': device_name(),
        'separated': separated,
        'seconds': round(time.time() - started, 2),
        'duration': result.duration,
        'segments': result.segments,
        'beats': result.beats,
        'downbeats': result.downbeats,
        'activations': result.activations,
        # Loudness of the vocal stem, so the app can start sections where the singer comes in.
        'vocalEnvelope': None if vocals is None else {'fps': ENVELOPE_FPS, 'values': envelope(vocals, SAMPLE_RATE)},
        'drumHits': drum_hits,
      }
      stems_rate = int(header.get('stemsRate') or 0)
      if stems_rate:
        # The separated parts, small (int16 at a low rate), for the app's drum/bass/melody moments.
        return self._binary(payload, {name: resample(sources[name], SAMPLE_RATE, stems_rate) for name in SOURCES if name in sources})
      self._json(200, payload)
    except Exception as error:  # report the failure to the browser instead of dropping the connection
      traceback.print_exc()
      self._json(500, {'error': str(error)})
    finally:
      _progress.pop(key, None)

  def log_message(self, fmt, *args):
    if self.path.startswith(('/bridge/', '/timecode', '/analyze/progress/')):
      return  # the open app polls all the time
    sys.stderr.write('[cueforge-analysis] ' + (fmt % args) + '\n')


def main():
  from cueforge_analysis.analyze import device_name, get_model
  print(f'[cueforge-analysis] loading All-In-One on {device_name()}…', flush=True)
  get_model()
  print(f'[cueforge-analysis] ready on http://{HOST}:{PORT}', flush=True)
  if os.path.isfile(os.path.join(APP_DIR, 'index.html')):
    print(f'[cueforge-analysis] CueForge app: http://{HOST}:{PORT}/', flush=True)
  else:
    print(f'[cueforge-analysis] no built app in {APP_DIR} (run npm run build to serve it here)', flush=True)
  print(f'[cueforge-analysis] agents (MCP): http://{HOST}:{PORT}/mcp', flush=True)
  ThreadingHTTPServer((HOST, PORT), Handler).serve_forever()


if __name__ == '__main__':
  main()
