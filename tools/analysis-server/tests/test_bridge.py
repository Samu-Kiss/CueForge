import json
import urllib.error
import urllib.parse
import os
import threading
import time

from cueforge_bridge import Bridge, McpServer, NoApp, load_tools

TOOLS = os.path.join(os.path.dirname(__file__), '..', '..', '..', 'src', 'core', 'agent', 'agentTools.json')


def rpc(server, method, params=None, msg_id=1):
  return server.handle({'jsonrpc': '2.0', 'id': msg_id, 'method': method, 'params': params or {}})


def fake_app(bridge, client='tab-1', project=None, answer=None, stop=None):
  """Polls like the app does and answers each command with `answer(tool, args)`."""
  def run():
    while not stop.is_set():
      for command in bridge.poll(client, {'project': project, 'active': True}, wait=0.2):
        bridge.respond(command['id'], answer(command['tool'], command['args']))
  thread = threading.Thread(target=run, daemon=True)
  thread.start()
  return thread


def test_tool_list_comes_from_the_app_file():
  tools = load_tools(TOOLS)
  names = [t['name'] for t in tools]
  assert 'list_cues' in names and 'add_cues' in names
  assert len(names) == len(set(names))
  for tool in tools:
    assert tool['inputSchema']['type'] == 'object'
    assert tool['description']


def test_initialize_and_list():
  server = McpServer(Bridge(), TOOLS)
  init = rpc(server, 'initialize', {'protocolVersion': '2025-03-26', 'capabilities': {}, 'clientInfo': {'name': 't', 'version': '1'}})
  assert init['result']['protocolVersion'] == '2025-03-26'
  assert init['result']['capabilities'] == {'tools': {'listChanged': False}}
  assert rpc(server, 'initialize', {'protocolVersion': '1999-01-01'})['result']['protocolVersion'] == '2025-06-18'
  assert server.handle({'jsonrpc': '2.0', 'method': 'notifications/initialized'}) is None
  names = [t['name'] for t in rpc(server, 'tools/list')['result']['tools']]
  assert names[0] == 'cueforge_status' and 'accept_suggestions' in names
  assert rpc(server, 'nope')['error']['code'] == -32601
  assert rpc(server, 'tools/call', {'name': 'nope'})['error']['code'] == -32602


def test_without_the_app_tools_say_how_to_open_it():
  server = McpServer(Bridge(), TOOLS)
  status = rpc(server, 'tools/call', {'name': 'cueforge_status'})['result']
  assert json.loads(status['content'][0]['text'])['open'] is False
  result = rpc(server, 'tools/call', {'name': 'list_cues', 'arguments': {}})['result']
  assert result['isError'] is True
  assert 'not open' in result['content'][0]['text']


def test_a_call_goes_to_the_app_and_back():
  bridge = Bridge()
  stop = threading.Event()
  seen = []

  def answer(tool, args):
    seen.append((tool, args))
    if tool == 'delete_cues':
      return {'ok': False, 'error': 'No cue with id x'}
    return {'ok': True, 'result': {'cues': [{'id': 'a', 'label': 'Intro'}]}}

  fake_app(bridge, project={'id': 'p1', 'name': 'Grande Eres'}, answer=answer, stop=stop)
  try:
    time.sleep(0.05)
    server = McpServer(bridge, TOOLS)
    result = rpc(server, 'tools/call', {'name': 'list_cues', 'arguments': {'from': 10}})['result']
    assert result['isError'] is False
    assert json.loads(result['content'][0]['text'])['cues'][0]['label'] == 'Intro'
    assert seen == [('list_cues', {'from': 10})]
    failed = rpc(server, 'tools/call', {'name': 'delete_cues', 'arguments': {'ids': ['x']}})['result']
    assert failed['isError'] is True and 'No cue' in failed['content'][0]['text']
    status = json.loads(rpc(server, 'tools/call', {'name': 'cueforge_status'})['result']['content'][0]['text'])
    assert status['apps'][0]['project']['name'] == 'Grande Eres'
  finally:
    stop.set()


def test_commands_go_to_the_tab_used_last():
  bridge = Bridge()
  bridge.poll('old', {'active': True}, wait=0)
  time.sleep(0.01)
  bridge.poll('new', {'active': True}, wait=0)
  bridge.poll('old', {'active': False}, wait=0)  # still open, but in the background
  got = {}

  def call():
    got['answer'] = bridge.call('get_project', {}, timeout=2)

  caller = threading.Thread(target=call)
  caller.start()
  time.sleep(0.05)
  assert bridge.poll('old', {}, wait=0) == []
  commands = bridge.poll('new', {}, wait=0.5)
  assert [c['tool'] for c in commands] == ['get_project']
  bridge.respond(commands[0]['id'], {'ok': True, 'result': 1})
  caller.join(2)
  assert got['answer'] == {'ok': True, 'result': 1}


def test_a_closed_tab_is_forgotten():
  bridge = Bridge(app_timeout=0.05)
  bridge.poll('tab', {'active': True}, wait=0)
  time.sleep(0.1)
  try:
    bridge.call('get_project', {}, timeout=0.1)
    assert False, 'expected NoApp'
  except NoApp:
    pass


def test_batches_and_bad_json():
  server = McpServer(Bridge(), TOOLS)
  out = server.handle_body(json.dumps([
    {'jsonrpc': '2.0', 'id': 1, 'method': 'ping'},
    {'jsonrpc': '2.0', 'method': 'notifications/initialized'},
  ]).encode())
  assert out == [{'jsonrpc': '2.0', 'id': 1, 'result': {}}]
  assert server.handle_body(json.dumps({'jsonrpc': '2.0', 'method': 'notifications/initialized'}).encode()) is None
  assert server.handle_body(b'{nope')['error']['code'] == -32700


def test_stdio_shim_reports_a_stopped_server(monkeypatch):
  import mcp_stdio
  monkeypatch.setattr(mcp_stdio, 'URL', 'http://127.0.0.1:9/mcp')
  answer = mcp_stdio.forward(json.dumps({'jsonrpc': '2.0', 'id': 7, 'method': 'tools/list'}))
  assert answer['id'] == 7 and 'not running' in answer['error']['message']
  assert mcp_stdio.forward(json.dumps({'jsonrpc': '2.0', 'method': 'notifications/initialized'})) is None


def test_http_endpoints(tmp_path, monkeypatch):
  import urllib.request
  from http.server import ThreadingHTTPServer
  import server as srv

  import cueforge_bridge
  srv_files = str(tmp_path)
  monkeypatch.setattr(cueforge_bridge, 'FILES_DIR', srv_files)
  httpd = ThreadingHTTPServer(('127.0.0.1', 0), srv.Handler)
  threading.Thread(target=httpd.serve_forever, daemon=True).start()
  base = 'http://127.0.0.1:%d' % httpd.server_address[1]

  def post(path, payload, origin=None):
    headers = {'Content-Type': 'application/json'}
    if origin:
      headers['Origin'] = origin
    request = urllib.request.Request(base + path, data=json.dumps(payload).encode(), headers=headers, method='POST')
    try:
      with urllib.request.urlopen(request, timeout=5) as response:
        body = response.read()
        return response.status, (json.loads(body) if body else None)
    except urllib.error.HTTPError as error:
      return error.code, None

  try:
    status, body = post('/mcp', {'jsonrpc': '2.0', 'id': 1, 'method': 'tools/list'})
    assert status == 200 and body['result']['tools'][0]['name'] == 'cueforge_status'
    assert post('/mcp', {'jsonrpc': '2.0', 'method': 'notifications/initialized'})[0] == 202
    assert post('/mcp', {'jsonrpc': '2.0', 'id': 1, 'method': 'ping'}, origin='https://evil.example')[0] == 403
    status, body = post('/bridge/poll', {'client': 'tab', 'wait': 0, 'active': True, 'project': {'name': 'P'}}, origin='http://127.0.0.1:8765')
    assert status == 200 and body == {'commands': []}
    assert post('/bridge/poll', {'client': 'tab'}, origin='https://evil.example')[0] == 403
    assert srv.BRIDGE.apps()[0]['project'] == {'name': 'P'}
    request = urllib.request.Request(base + '/bridge/file?name=' + urllib.parse.quote('Song: Drums/../x.wav'), data=b'RIFFdata',
                                     headers={'Origin': 'http://127.0.0.1:8765'}, method='POST')
    with urllib.request.urlopen(request, timeout=5) as response:
      path = json.loads(response.read())['path']
    assert os.path.dirname(path) == srv_files and os.path.basename(path) == 'x.wav'
    with open(path, 'rb') as f:
      assert f.read() == b'RIFFdata'
  finally:
    httpd.shutdown()


def test_a_newer_poll_replaces_the_old_one():
  bridge = Bridge()
  got = {}
  old = threading.Thread(target=lambda: got.setdefault('old', bridge.poll('tab', {'active': True}, wait=2)))
  old.start()
  time.sleep(0.05)
  started = time.monotonic()
  caller = threading.Thread(target=lambda: got.setdefault('answer', bridge.call('get_project', {}, timeout=2)))
  new_commands = []

  def new_poll():
    new_commands.extend(bridge.poll('tab', {'active': True}, wait=1))
  # The new poll arrives before the command does.
  poller = threading.Thread(target=new_poll)
  poller.start()
  old.join(1)
  assert got['old'] == [] and time.monotonic() - started < 0.5
  caller.start()
  poller.join(2)
  assert [c['tool'] for c in new_commands] == ['get_project']
  bridge.respond(new_commands[0]['id'], {'ok': True, 'result': None})
  caller.join(2)
