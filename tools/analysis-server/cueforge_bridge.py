"""CueForge for agents: an MCP server that reaches the CueForge app open in the browser.

Projects live in the browser (IndexedDB), so an agent never edits them here. The MCP endpoint
(/mcp, Streamable HTTP, JSON responses) passes each tool call to the open app through the bridge:
the app long-polls /bridge/poll for commands and answers on /bridge/result. The app applies the
change like a click would, so it shows on the timeline and Ctrl+Z takes it back.

Standard library only: the tests and the stdio shim (mcp_stdio.py) run without PyTorch.
"""

import itertools
import json
import os
import threading
import time

PROTOCOL_VERSIONS = ('2025-06-18', '2025-03-26', '2024-11-05')
SERVER_INFO = {'name': 'cueforge', 'title': 'CueForge', 'version': '1.0.0'}
# The tool list lives with the app, which runs the tools: src/core/agent/agentTools.json.
TOOLS_FILE = os.environ.get('CUEFORGE_AGENT_TOOLS', os.path.join(
  os.path.dirname(os.path.abspath(__file__)), '..', '..', 'src', 'core', 'agent', 'agentTools.json'))
APP_URL = os.environ.get('CUEFORGE_APP_URL', 'http://127.0.0.1:8765/')
INSTRUCTIONS = (
  'CueForge builds grandMA3 cue sequences and timecode shows from a song. Every tool works on the '
  'project open in the CueForge app in the browser (call cueforge_status first if unsure one is open). '
  'Times are in seconds from the start of the song; bar and beat are 1-based. Cues are the exported '
  'markers; suggestions come from the audio analysis and only become cues when accepted. Each change '
  'goes into the app\'s undo history, so undo_cues can take it back.'
)

# Audio the app exports for agents (export_track_audio) lands here, so a local agent can open it.
FILES_DIR = os.path.abspath(os.environ.get('CUEFORGE_AGENT_FILES', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'agent-files')))


def save_agent_file(name: str, data: bytes, folder: str = None) -> str:
  """Write `data` under the agent files folder with a safe version of `name`. Returns the full path."""
  import re
  folder = folder or FILES_DIR
  os.makedirs(folder, exist_ok=True)
  base = re.sub(r'[^A-Za-z0-9._ -]+', '_', os.path.basename(name or '')).strip(' .') or 'track.wav'
  if not base.lower().endswith('.wav'):
    base += '.wav'
  path = os.path.join(folder, base)
  with open(path, 'wb') as f:
    f.write(data)
  return path


# An app that has not polled for this long is gone (closed tab, sleeping laptop).
APP_TIMEOUT = 35.0
POLL_WAIT = 20.0
CALL_TIMEOUT = 60.0


class NoApp(Exception):
  pass


class Bridge:
  """Hands commands to the most recently active app tab and waits for its answer."""

  def __init__(self, app_timeout: float = APP_TIMEOUT):
    self.app_timeout = app_timeout
    self._cond = threading.Condition()
    self._apps = {}  # client id -> {seen, active, project}
    self._queue = []  # commands not yet taken: {id, client, tool, args}
    self._results = {}  # command id -> answer from the app
    self._ids = itertools.count(1)

  def _live(self, now: float):
    return {cid: app for cid, app in self._apps.items() if now - app['seen'] < self.app_timeout}

  def apps(self):
    now = time.monotonic()
    with self._cond:
      live = self._live(now)
      target = self._target(live)
      return [
        {'client': cid, 'project': app.get('project'), 'target': cid == target,
         'lastSeenSeconds': round(now - app['seen'], 1)}
        for cid, app in sorted(live.items(), key=lambda kv: -kv[1]['active'])
      ]

  @staticmethod
  def _target(live: dict):
    if not live:
      return None
    return max(live.items(), key=lambda kv: kv[1]['active'])[0]

  def poll(self, client: str, info: dict, wait: float = POLL_WAIT):
    """The app asks for work. Returns the commands meant for it (maybe none after `wait`)."""
    deadline = time.monotonic() + wait
    with self._cond:
      app = self._apps.setdefault(client, {'active': 0.0, 'gen': 0})
      # A newer poll from the same tab replaces this one (the tab gave up on it), so this one
      # must not take commands it could no longer deliver.
      app['gen'] += 1
      gen = app['gen']
      self._cond.notify_all()
      while True:
        now = time.monotonic()
        if app['gen'] != gen:
          return []
        app['seen'] = now
        app['project'] = info.get('project')
        if info.get('active'):
          app['active'] = now
        mine = [c for c in self._queue if c['client'] == client]
        if mine:
          self._queue = [c for c in self._queue if c['client'] != client]
          return [{'id': c['id'], 'tool': c['tool'], 'args': c['args']} for c in mine]
        left = deadline - now
        if left <= 0:
          return []
        self._cond.wait(min(left, 5.0))

  def respond(self, command_id: str, answer: dict):
    with self._cond:
      self._results[command_id] = answer
      self._cond.notify_all()

  def call(self, tool: str, args: dict, timeout: float = CALL_TIMEOUT):
    """Run a tool in the app. Returns the app's answer: {ok, result} or {ok: False, error}."""
    with self._cond:
      target = self._target(self._live(time.monotonic()))
      if target is None:
        raise NoApp()
      command_id = str(next(self._ids))
      self._queue.append({'id': command_id, 'client': target, 'tool': tool, 'args': args})
      self._cond.notify_all()
      deadline = time.monotonic() + timeout
      while command_id not in self._results:
        left = deadline - time.monotonic()
        if left <= 0:
          self._queue = [c for c in self._queue if c['id'] != command_id]
          return {'ok': False, 'error': 'CueForge did not answer in time. Is the tab still open (not frozen in the background)?'}
        self._cond.wait(min(left, 5.0))
      return self._results.pop(command_id)


def load_tools(path: str = None):
  with open(path or TOOLS_FILE, encoding='utf-8') as f:
    tools = json.load(f)['tools']
  return [{'name': t['name'], 'description': t['description'], 'inputSchema': t['inputSchema']} for t in tools]


# Answered here, without the app, so the agent can tell what is open.
STATUS_TOOL = {
  'name': 'cueforge_status',
  'description': 'Whether the CueForge app is open in a browser and which project it shows. Call this first.',
  'inputSchema': {'type': 'object', 'properties': {}, 'additionalProperties': False},
}


def _text(payload, is_error=False):
  text = payload if isinstance(payload, str) else json.dumps(payload, ensure_ascii=False, indent=1)
  return {'content': [{'type': 'text', 'text': text}], 'isError': is_error}


class McpServer:
  def __init__(self, bridge: Bridge, tools_file: str = None):
    self.bridge = bridge
    self.tools_file = tools_file

  def tools(self):
    try:
      app_tools = load_tools(self.tools_file)
    except (OSError, ValueError, KeyError):
      app_tools = []
    return [STATUS_TOOL] + app_tools

  def call_tool(self, name: str, args: dict):
    if name == STATUS_TOOL['name']:
      apps = self.bridge.apps()
      if not apps:
        return _text({'open': False, 'hint': 'Open CueForge (CueForge.bat, or ' + APP_URL + ') and keep the tab open.'})
      return _text({'open': True, 'apps': apps})
    if name not in {t['name'] for t in self.tools()}:
      raise KeyError(name)
    try:
      answer = self.bridge.call(name, args)
    except NoApp:
      return _text('CueForge is not open. Open it (CueForge.bat, or ' + APP_URL + ') with the project, keep the tab open, and try again.', True)
    if answer.get('ok'):
      return _text(answer.get('result'))
    return _text(answer.get('error') or 'The tool failed in CueForge.', True)

  def handle(self, message):
    """One JSON-RPC message in, its response out (None for notifications and responses)."""
    if not isinstance(message, dict) or message.get('jsonrpc') != '2.0':
      return {'jsonrpc': '2.0', 'id': None, 'error': {'code': -32600, 'message': 'Invalid Request'}}
    if 'method' not in message:
      return None  # a response to something we never ask
    method = message['method']
    msg_id = message.get('id')
    if msg_id is None:
      return None  # notification (initialized, cancelled, ...)
    params = message.get('params') or {}

    def ok(result):
      return {'jsonrpc': '2.0', 'id': msg_id, 'result': result}

    def fail(code, text):
      return {'jsonrpc': '2.0', 'id': msg_id, 'error': {'code': code, 'message': text}}

    if method == 'initialize':
      asked = params.get('protocolVersion')
      return ok({
        'protocolVersion': asked if asked in PROTOCOL_VERSIONS else PROTOCOL_VERSIONS[0],
        'capabilities': {'tools': {'listChanged': False}},
        'serverInfo': SERVER_INFO,
        'instructions': INSTRUCTIONS,
      })
    if method == 'ping':
      return ok({})
    if method == 'tools/list':
      return ok({'tools': self.tools()})
    if method == 'tools/call':
      name = params.get('name')
      args = params.get('arguments') or {}
      if not isinstance(args, dict):
        return fail(-32602, 'arguments must be an object')
      try:
        return ok(self.call_tool(name, args))
      except KeyError:
        return fail(-32602, 'Unknown tool: %s' % name)
    if method in ('resources/list', 'prompts/list'):
      return ok({method.split('/')[0]: []})
    return fail(-32601, 'Method not found: %s' % method)

  def handle_body(self, body: bytes):
    """A POST body (one message or a batch). Returns the JSON to send back, or None for 202."""
    try:
      data = json.loads(body.decode('utf-8'))
    except (ValueError, UnicodeDecodeError):
      return {'jsonrpc': '2.0', 'id': None, 'error': {'code': -32700, 'message': 'Parse error'}}
    if isinstance(data, list):
      out = [r for r in (self.handle(m) for m in data) if r is not None]
      return out or None
    return self.handle(data)
