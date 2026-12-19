// Mirror main-process initialization; mode: data | file | remote.
import { app, BrowserWindow } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { initDb } from '../dist-electron/electron/db.js';
import { setMasterKeyDir } from '../dist-electron/electron/services/crypto.js';
import { registerIpc } from '../dist-electron/electron/ipc/register.js';
import { registerAllProjections } from '../dist-electron/electron/ipc/dispatch.js';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), data = path.join(root, 'data'), mode = process.argv[2] || 'data';
const mark = text => console.log('PROBE:' + text);
app.whenReady().then(() => {
  try {
    mark('ready');
    setMasterKeyDir(data); mark('setMasterKeyDir');
    initDb(data); mark('initDb');
    registerAllProjections(); mark('registerAllProjections');
    registerIpc(); mark('registerIpc');
    const win = new BrowserWindow({ width: 1280, height: 860, webPreferences: {
      preload: path.join(root, 'dist-electron/electron/preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: false,
    } });
    mark('window-created');
    if (mode === 'file') {
      const html = path.join(root, 'dist/index.html');
      if (!existsSync(html)) { mark('NO_DIST_BUILD run "npm run build" first'); app.quit(); return; }
      win.loadFile(html);
    } else win.loadURL(mode === 'remote' ? 'http://127.0.0.1:5173' : 'data:text/html,<h1>init-ok</h1>');
    win.once('ready-to-show', () => mark('ready-to-show'));
    win.webContents.on('did-fail-load', (_e, code, desc) => mark(`FAIL_LOAD ${code} ${desc}`));
    win.webContents.on('crashed', () => mark('RENDERER_CRASHED'));
    setTimeout(() => { mark('ALL_OK'); app.quit(); }, 12000);
  } catch (e) { mark('INIT_ERR ' + (e.stack || e)); app.quit(); }
});
app.on('window-all-closed', () => app.quit());
