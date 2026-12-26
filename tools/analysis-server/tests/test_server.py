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


def test_app_file(tmp_path):
  from server import app_file
  (tmp_path / 'assets').mkdir()
  (tmp_path / 'index.html').write_text('<!doctype html>')
  (tmp_path / 'assets' / 'app.js').write_text('1')
  (tmp_path.parent / 'secret.txt').write_text('no')
  root = str(tmp_path)
  assert app_file('/', root).endswith('index.html')
  assert app_file('/assets/app.js?v=1', root).endswith('app.js')
  assert app_file('/missing.js', root) is None
  assert app_file('/../secret.txt', root) is None
  assert app_file('/%2e%2e/secret.txt', root) is None


def test_analysis_progress_is_scoped_and_cleared(monkeypatch):
  import io
  from types import SimpleNamespace
  from server import Handler
  from cueforge_analysis import analyze

  def read(token):
    request = SimpleNamespace(path='/analyze/progress/' + token,
                              _json=lambda code, payload: payload)
    return Handler.do_GET(request)

  def demix(mix, rate, on_progress):
    on_progress(0.4)
    assert read('run1') == {'phase': 'separating', 'fraction': 0.4}
    assert read('run2') == {}
    return {}

  def structure(*args, **kwargs):
    assert read('run1')['phase'] == 'structure'
    return SimpleNamespace(duration=1, segments=[], beats=[], downbeats=[], activations=None)

  monkeypatch.setattr(analyze, 'demix', demix)
  monkeypatch.setattr(analyze, 'analyze_sources', structure)
  header = json.dumps({'progressId': 'run1', 'sources': [{'name': 'mix', 'length': 4}]}).encode()
  body = struct.pack('<I', len(header)) + header + bytes(16)
  statuses = []
  request = SimpleNamespace(path='/analyze', headers={'Content-Length': str(len(body)), 'Origin': 'http://localhost:5173'},
                            rfile=io.BytesIO(body), _json=lambda code, payload: statuses.append(code))
  Handler.do_POST(request)
  assert statuses == [200]
  assert read('run1') == {}
