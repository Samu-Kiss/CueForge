// Keep the same browser storage origin as CueForge.bat. Only the API moves.
import { createLogger, createServer } from 'vite';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const api = 'http://127.0.0.1:8766';
// The app asks the analysis server for agent requests right away, while Python is still loading
// its model. Those refused connections are expected: say so once instead of a stack per request.
const logger = createLogger();
const logError = logger.error.bind(logger);
let toldWaiting = false;
logger.error = (msg, options) => {
  const refused = /http proxy error/.test(msg) && (options?.error?.code === 'ECONNREFUSED' || /ECONNREFUSED/.test(msg));
  if (!refused) return logError(msg, options);
  if (!toldWaiting) {
    toldWaiting = true;
    logger.info(backendReady
      ? 'The analysis server on 127.0.0.1:8766 stopped answering.'
      : 'Waiting for the analysis server on 127.0.0.1:8766…', { timestamp: true });
  }
};
// Once it answers, a later outage is reported again (once).
let backendReady = false;
const healthTimer = setInterval(async () => {
  try {
    const ok = (await fetch(`${api}/health`)).ok;
    if (ok && (!backendReady || toldWaiting)) { backendReady = true; toldWaiting = false; }
  } catch { /* not up yet, or down */ }
}, 3000);
healthTimer.unref();
const vite = await createServer({
  customLogger: logger,
  server: {
    host: '127.0.0.1', port: 8765, strictPort: true,
    proxy: { '/usb/': { target: api, changeOrigin: false }, '/health': api, '/analyze': api, '/mcp': api, '/bridge': api, '/timecode': api },
    watch: { ignored: ['**/tools/analysis-server/.venv/**', '**/tools/analysis-server/agent-files/**', '**/_tmp/**'] },
  },
});
try {
  await vite.listen();
} catch (error) {
  await vite.close();
  console.error('Close the running CueForge.bat before starting studio mode.', error.message);
  process.exit(1);
}
const cwd = fileURLToPath(new URL('../tools/analysis-server/', import.meta.url));
const python = process.platform === 'win32' ? '.venv/Scripts/python.exe' : '.venv/bin/python';
const backend = spawn(python, ['server.py'], {
  cwd, stdio: 'inherit', env: { ...process.env, CUEFORGE_PORT: '8766' },
});
backend.on('error', error => console.error(error.message));
backend.on('close', async code => {
  await vite.close();
  process.exitCode = code ?? 1;
});
process.once('exit', () => backend.kill());
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => { backend.kill(); });
}
vite.printUrls();
