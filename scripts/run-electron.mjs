// node scripts/run-electron.mjs [extra Electron arguments]
// Clean host-injected Node flags and start the compiled main entry explicitly.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const electron = createRequire(import.meta.url)('electron');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const main = path.join(root, 'dist-electron/electron/main.js'), env = { ...process.env };
for (const key of ['ELECTRON_RUN_AS_NODE', 'NODE_OPTIONS', 'ELECTRON_NO_ATTACH_CONSOLE']) delete env[key];
const flags = process.env.TREECHAT_NO_GPU_WORKAROUND ? [] : ['--no-sandbox', '--disable-gpu'];
const child = spawn(electron, [main, ...flags, ...process.argv.slice(2)], { stdio: 'inherit', env, windowsHide: false });
child.on('error', e => { console.error('[run-electron] 启动失败:', e.message); process.exit(1); });
child.on('exit', (code, signal) => process.exit(signal ? 1 : code ?? 0));
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => child.kill(signal));
