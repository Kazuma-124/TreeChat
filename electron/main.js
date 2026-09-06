import { app, BrowserWindow, dialog, ipcMain } from 'electron';
import { fileURLToPath } from 'url';
import path from 'path';
import fs from 'fs';
import { initDb } from './db.js';
import { registerIpc } from './ipc/register.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const isDev = !app.isPackaged;

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 860,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });
  if (isDev) {
    win.loadURL('http://localhost:5173');
  } else {
    win.loadFile(path.join(app.getAppPath(), 'dist', 'index.html'));
  }
}

// 统一入口：异常收敛为 Error(message)，让渲染侧 catch 到可读错误。
function handle(channel, fn) {
  ipcMain.handle(channel, async (_e, arg = {}) => {
    try {
      return await fn(arg);
    } catch (e) {
      throw new Error(e?.message || String(e));
    }
  });
}

handle('dialog:saveFile', async ({ defaultPath, content, mime }) => {
  const { canceled, filePath } = await dialog.showSaveDialog({ defaultPath, properties: ['createDirectory'] });
  if (canceled || !filePath) return false;
  fs.writeFileSync(filePath, content, 'utf8');
  return true;
});

app.whenReady().then(() => {
  // API Key 主密钥存放目录（crypto.js 读取此环境变量）
  process.env.TREECHAT_MASTER_KEY_DIR = app.getPath('userData');
  initDb(app.getPath('userData'));
  registerIpc();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
