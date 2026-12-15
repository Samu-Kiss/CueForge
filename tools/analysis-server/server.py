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

HOST = os.environ.get('CUEFORGE_HOST', '127.0.0.1')
PORT = int(os.environ.get('CUEFORGE_PORT', '8765'))
EXTRA_ORIGINS = {o.strip() for o in os.environ.get('CUEFORGE_ALLOWED_ORIGINS', '').split(',') if o.strip()}
MAX_BODY = 1024 * 1024 * 1024  # 1 GiB: four 10-minute stems at 44.1 kHz fit easily
VERSION = 1

_lock = Lock()  # one analysis at a time: the GPU has little memory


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

  def _json(self, status: int, payload: dict):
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

  def do_GET(self):
    if self.path.split('?')[0] != '/health':
      return self._json(404, {'error': 'not found'})
    from cueforge_analysis.analyze import device_name
    import torch
    gpu = torch.cuda.get_device_name(0) if torch.cuda.is_available() else None
    self._json(200, {'ok': True, 'version': VERSION, 'device': device_name(), 'gpu': gpu, 'busy': _lock.locked()})

  def do_POST(self):
    if self.path.split('?')[0] != '/analyze':
      return self._json(404, {'error': 'not found'})
    if not origin_allowed(self.headers.get('Origin', '')):
      return self._json(403, {'error': 'origin not allowed'})
    length = int(self.headers.get('Content-Length') or 0)
    if length <= 4 or length > MAX_BODY:
      return self._json(413, {'error': 'body too large or empty'})
    body = self.rfile.read(length)
    try:
      header, sources = parse_body(body)
      from cueforge_analysis.analyze import SOURCES, analyze_sources, demix, device_name
      from cueforge_analysis.spectrogram import SAMPLE_RATE
      rate = int(header.get('sampleRate', SAMPLE_RATE))
      if rate != SAMPLE_RATE:
        sources = {name: resample(wave, rate, SAMPLE_RATE) for name, wave in sources.items()}
      started = time.time()
      with _lock:
        separated = False
        if not any(name in sources for name in SOURCES):
          mix = sources.get('mix')
          if mix is None:
            return self._json(400, {'error': 'send a mix or the four stems'})
          sources = demix(mix, SAMPLE_RATE)
          separated = True
        result = analyze_sources(sources, with_activations=bool(header.get('activations')))
        vocals = sources.get('vocals')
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
      }
      stems_rate = int(header.get('stemsRate') or 0)
      if stems_rate:
        # The separated parts, small (int16 at a low rate), for the app's drum/bass/melody moments.
        return self._binary(payload, {name: resample(sources[name], SAMPLE_RATE, stems_rate) for name in SOURCES if name in sources})
      self._json(200, payload)
    except Exception as error:  # report the failure to the browser instead of dropping the connection
      traceback.print_exc()
      self._json(500, {'error': str(error)})

  def log_message(self, fmt, *args):
    sys.stderr.write('[cueforge-analysis] ' + (fmt % args) + '\n')


def main():
  from cueforge_analysis.analyze import device_name, get_model
  print(f'[cueforge-analysis] loading All-In-One on {device_name()}…', flush=True)
  get_model()
  print(f'[cueforge-analysis] ready on http://{HOST}:{PORT}', flush=True)
  ThreadingHTTPServer((HOST, PORT), Handler).serve_forever()


if __name__ == '__main__':
  main()
