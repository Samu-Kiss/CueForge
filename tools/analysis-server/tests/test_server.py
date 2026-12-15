import json, struct
import numpy as np
from server import origin_allowed, parse_body


def test_origins():
  assert origin_allowed('http://localhost:5173')
  assert origin_allowed('http://127.0.0.1:4173')
  assert not origin_allowed('https://evil.example')
  assert not origin_allowed('http://localhost.evil.example')


def test_parse_body():
  a = np.arange(5, dtype='<f4'); b = np.ones(3, dtype='<f4')
  header = json.dumps({'sampleRate': 44100, 'sources': [{'name': 'bass', 'length': 5}, {'name': 'drums', 'length': 3}]}).encode()
  body = struct.pack('<I', len(header)) + header + a.tobytes() + b.tobytes()
  h, s = parse_body(body)
  assert h['sampleRate'] == 44100
  assert np.array_equal(s['bass'], a) and np.array_equal(s['drums'], b)


def test_envelope():
  from server import envelope
  wave = np.concatenate([np.zeros(44100, np.float32), 0.5 * np.ones(44100, np.float32)])
  env = envelope(wave, 44100)
  assert len(env) == 100
  assert env[10] == 0 and abs(env[80] - 0.5) < 1e-6
