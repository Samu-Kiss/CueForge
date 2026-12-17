"""CueForge MCP over stdio, for agents that only start local commands (Claude Desktop, for one).

It forwards each JSON-RPC line to the CueForge server's /mcp endpoint and prints the answer.
Standard library only: any Python 3.8+ runs it, no virtual environment needed.

  python tools/analysis-server/mcp_stdio.py            # http://127.0.0.1:8765/mcp
  CUEFORGE_MCP_URL=http://127.0.0.1:8766/mcp python mcp_stdio.py
"""

import json
import os
import sys
import urllib.error
import urllib.request

URL = os.environ.get('CUEFORGE_MCP_URL', 'http://127.0.0.1:8765/mcp')
# Long enough for a tool that waits on the app (the server gives up on the app after 60 s).
TIMEOUT = 90


def forward(line: str):
  """The server's answer to one line (a JSON-RPC message or batch), or None when there is none."""
  try:
    message = json.loads(line)
  except ValueError:
    return {'jsonrpc': '2.0', 'id': None, 'error': {'code': -32700, 'message': 'Parse error'}}
  request = urllib.request.Request(URL, data=line.encode('utf-8'), method='POST', headers={
    'Content-Type': 'application/json', 'Accept': 'application/json, text/event-stream'})
  try:
    with urllib.request.urlopen(request, timeout=TIMEOUT) as response:
      body = response.read()
    return json.loads(body) if body.strip() else None
  except (urllib.error.URLError, OSError, ValueError) as error:
    ids = [m.get('id') for m in (message if isinstance(message, list) else [message]) if isinstance(m, dict) and m.get('id') is not None]
    if not ids:
      return None
    text = 'CueForge is not running (%s). Start it with CueForge.bat and open the project.' % getattr(error, 'reason', error)
    errors = [{'jsonrpc': '2.0', 'id': i, 'error': {'code': -32000, 'message': text}} for i in ids]
    return errors if isinstance(message, list) else errors[0]


def main():
  for line in sys.stdin:
    line = line.strip()
    if not line:
      continue
    answer = forward(line)
    if answer is not None:
      sys.stdout.write(json.dumps(answer, ensure_ascii=False) + '\n')
      sys.stdout.flush()


if __name__ == '__main__':
  main()
