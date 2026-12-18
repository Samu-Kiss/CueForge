// Keep the same browser storage origin as CueForge.bat. Only the API moves.
import { createServer } from 'vite';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const api = 'http://127.0.0.1:8766';
const vite = await createServer({
  server: {
    host: '127.0.0.1', port: 8765, strictPort: true,
    proxy: { '/health': api, '/analyze': api, '/mcp': api, '/bridge': api, '/timecode': api },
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
