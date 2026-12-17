// Connects the open app to the local server's agent bridge (/bridge/*), so agents using the
// CueForge MCP server (/mcp) can work on this project. The app long-polls for commands, runs
// each with runAgentTool and posts the answer. Without the local server it retries quietly.

import { AgentToolError } from './agentTools';

export interface AgentBridgeOptions {
  baseUrl: string;
  /** The project shown, so the agent can tell tabs apart. */
  project(): { id: string; name: string } | null;
  run(tool: string, args: Record<string, unknown>): Promise<unknown>;
  /** Connected or not, for an indicator in the app. */
  onStatus?(connected: boolean): void;
  fetchImpl?: typeof fetch;
  /** Wait between commands so React shows one change before the next reads the state. */
  settle?(): Promise<void>;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** This tab counts as the one in use while it is visible and focused. */
function tabActive() {
  if (typeof document === 'undefined') return true;
  return document.visibilityState === 'visible' && (typeof document.hasFocus !== 'function' || document.hasFocus());
}

export interface AgentBridge {
  stop(): void;
  /** Report the tab again now (another project opened, the tab came into use). */
  refresh(): void;
  /** Store a file in the local server's agent-files folder; resolves to its path there. */
  saveFile(name: string, data: ArrayBuffer): Promise<string>;
}

export function startAgentBridge(options: AgentBridgeOptions): AgentBridge {
  const doFetch = options.fetchImpl ?? fetch.bind(globalThis);
  const settle = options.settle ?? (() => sleep(30));
  const client = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : String(Math.random()).slice(2);
  let stopped = false;
  let connected = false;
  let controller: AbortController | null = null;

  const setConnected = (value: boolean) => {
    if (value !== connected) { connected = value; options.onStatus?.(value); }
  };

  const post = async (path: string, body: unknown, signal?: AbortSignal) => {
    const response = await doFetch(options.baseUrl + path, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal,
    });
    if (!response.ok) throw Object.assign(new Error('HTTP ' + response.status), { status: response.status });
    return response.json();
  };

  // Tell the server right away when this tab comes into use, so commands come here.
  const refresh = () => controller?.abort();
  const wake = () => { if (tabActive()) refresh(); };
  if (typeof window !== 'undefined') window.addEventListener('focus', wake);

  (async () => {
    let backoff = 2000;
    let wait = 0; // the first answer comes at once, so the app shows it is reachable
    while (!stopped) {
      controller = new AbortController();
      let commands: { id: string; tool: string; args: Record<string, unknown> }[];
      try {
        const answer = await post('/bridge/poll', { client, wait, active: tabActive(), project: options.project() }, controller.signal);
        commands = answer.commands ?? [];
        wait = 20;
        setConnected(true);
        backoff = 2000;
      } catch (error) {
        if (stopped) break;
        if ((error as Error).name === 'AbortError') continue;
        setConnected(false);
        // A server from before the bridge answers 404: look again much later.
        await sleep((error as { status?: number }).status === 404 ? 60000 : backoff);
        backoff = Math.min(backoff * 2, 30000);
        continue;
      }
      for (const command of commands) {
        let reply: Record<string, unknown>;
        try {
          reply = { id: command.id, ok: true, result: await options.run(command.tool, command.args ?? {}) };
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          reply = { id: command.id, ok: false, error: error instanceof AgentToolError ? message : 'CueForge failed: ' + message };
        }
        try { await post('/bridge/result', reply); } catch { /* the agent times out and says so */ }
        await settle();
      }
    }
  })();

  return {
    refresh,
    async saveFile(name, data) {
      const response = await doFetch(options.baseUrl + '/bridge/file?name=' + encodeURIComponent(name), {
        method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: data,
      });
      if (!response.ok) throw new Error('the local server could not save ' + name + ' (HTTP ' + response.status + ')');
      return (await response.json()).path as string;
    },
    stop() {
      stopped = true;
      controller?.abort();
      if (typeof window !== 'undefined') window.removeEventListener('focus', wake);
      setConnected(false);
    },
  };
}
