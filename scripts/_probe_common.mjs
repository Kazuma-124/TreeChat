import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import net from 'node:net';
export const require = createRequire(import.meta.url), electron = require('electron');
export const dir = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(dir, '..');
export const viteBin = path.join(root, 'node_modules/vite/bin/vite.js');
export const env = { ...process.env };
for (const key of ['ELECTRON_RUN_AS_NODE', 'NODE_OPTIONS', 'ELECTRON_NO_ATTACH_CONSOLE', 'TREECHAT_DIAG']) delete env[key];
export function waitPort(port = 5173, host = '127.0.0.1', timeout = 45000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const socket = net.connect(port, host);
      socket.once('connect', () => { socket.destroy(); resolve(); });
      socket.once('error', () => { socket.destroy(); Date.now() - start > timeout ? reject(Error(`vite ${host}:${port} timeout`)) : setTimeout(attempt, 500); });
    };
    attempt();
  });
}
export function startVite() {
  const child = spawn(process.execPath, [viteBin, '--host', '127.0.0.1'], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.on('data', d => process.stdout.write('[vite] ' + d));
  child.stderr.on('data', d => process.stdout.write('[vite-err] ' + d));
  return child;
}
export async function withVite(task) {
  const vite = startVite();
  try { await waitPort(); return await task(vite); } finally { vite.kill('SIGTERM'); }
}
export function run(command, args, { timeout = 0, cwd, stream = false } = {}) {
  return new Promise(resolve => {
    const child = spawn(command, args, { cwd, env, windowsHide: false, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '', settled = false;
    const done = result => { if (settled) return; settled = true; if (timeout) try { child.kill('SIGTERM'); } catch {} resolve({ ...result, out, err }); };
    child.stdout.on('data', d => { out += d; if (stream) process.stdout.write('[app:out] ' + d); });
    child.stderr.on('data', d => { err += d; if (stream) process.stdout.write('[app:err] ' + d); });
    child.on('close', (code, sig) => done({ code, sig, survived: false }));
    child.on('error', e => done({ code: -1, sig: null, error: String(e), survived: false }));
    if (timeout) setTimeout(() => done({ code: null, sig: null, survived: true }), timeout);
  });
}
export function markers(output) { return output.split('\n').map(s => s.trim()).filter(s => s.startsWith('PROBE:')); }
