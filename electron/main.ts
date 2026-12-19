import { app, BrowserWindow, dialog } from 'electron';
import { fileURLToPath } from 'url';
import path from 'path';
import fs from 'fs';
import { initDb } from './db.js';
import { setMasterKeyDir } from './services/crypto.js';
import { registerIpc } from './ipc/register.js';
import { registerAllProjections, handle, assertAllChannelsHandled } from './ipc/dispatch.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');
const isDev = !app.isPackaged;

function createWindow(): void {
  const win = new BrowserWindow({ width: 1280, height: 860, webPreferences: {
    preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: false,
  } });
  if (isDev) win.loadURL('http://127.0.0.1:5173');
  else win.loadFile(path.join(app.getAppPath(), 'dist', 'index.html'));

  if (process.env.TREECHAT_DIAG) {
    win.webContents.on('console-message', (_e, level, message, source, line) => console.log(`[renderer:${level}] ${message}${source ? ' @ ' + source + ':' + line : ''}`));
    app.on('render-process-gone', (_e, _wc, details) => console.log('[main] render-process-gone ' + JSON.stringify(details)));
    win.webContents.on('did-fail-load', (_e, code, desc) => console.log('[main] did-fail-load ' + code + ' ' + desc));
    win.webContents.on('preload-error', (_e, preloadPath, err) => console.log('[main] preload-error ' + preloadPath + ' ' + (err?.stack || err)));
    win.webContents.openDevTools({ mode: 'detach' });
  }
}

app.whenReady().then(() => {
  const dataDir = path.join(app.isPackaged ? app.getPath('userData') : projectRoot, 'data');
  setMasterKeyDir(dataDir);
  initDb(dataDir);
  registerAllProjections();
  registerIpc();
  assertAllChannelsHandled();
  createWindow();

  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });

handle('dialog:saveFile')(async ({ defaultPath, content }) => {
  const { canceled, filePath } = await dialog.showSaveDialog({ defaultPath, properties: ['createDirectory'] });
  if (canceled || !filePath) return false;
  fs.writeFileSync(filePath, content, 'utf8');
  return true;
});
