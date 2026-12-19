// Layered app probe used by probe-launch.mjs; argv[2]: base | sqlite | window.
const level = process.argv[2] || 'base', { app } = require('electron');
const mark = text => console.log('PROBE:' + text), quit = ms => setTimeout(() => app.quit(), ms);
app.whenReady().then(() => {
  if (level === 'sqlite') try {
    const { DatabaseSync } = require('node:sqlite'), db = new DatabaseSync(':memory:');
    db.exec('CREATE TABLE t(a); INSERT INTO t VALUES (42)');
    mark('SQLITE_OK rows=' + db.prepare('SELECT count(*) c FROM t').get().c);
  } catch (e) { mark('SQLITE_ERR ' + e.message); }
  else if (level === 'window') {
    const { BrowserWindow } = require('electron');
    try {
      const win = new BrowserWindow({ width: 480, height: 320, show: true, webPreferences: { nodeIntegration: false, contextIsolation: true } });
      win.loadURL('data:text/html,<html><body style="font:24px sans-serif">probe-ok</body></html>'); win.once('ready-to-show', () => mark('WIN_READY'));
      setTimeout(() => mark('WIN_OK'), 1200);
    } catch (e) { mark('WIN_ERR ' + e.message); }
  } else mark('BASE_OK');
  quit(level === 'window' ? 2000 : level === 'sqlite' ? 300 : 500);
});
app.on('window-all-closed', () => app.quit());
