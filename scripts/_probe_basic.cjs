const mode = process.argv[2];
function sqlite() {
  const { DatabaseSync } = require('node:sqlite'), db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE t(a INTEGER); INSERT INTO t VALUES (1)');
  console.log('PROBE node:sqlite OK, row =', JSON.stringify(db.prepare('SELECT a FROM t').get()));
}
if (mode === 'node') {
  console.log('PROBE node =', process.versions.node, 'electron =', process.versions.electron);
  try { sqlite(); } catch (e) { console.log('PROBE node:sqlite FAIL:', e.name, '-', e.message); }
} else {
  const { app, BrowserWindow } = require('electron');
  if (mode === 'window' && process.env.HARDWARE_ACCELERATION === '0') app.disableHardwareAcceleration();
  console.log('PROBE top-level reached');
  app.whenReady().then(() => {
    console.log('PROBE node =', process.versions.node, 'electron =', process.versions.electron, 'type =', process.type);
    if (mode === 'window') {
      const win = new BrowserWindow({ width: 800, height: 600, webPreferences: { sandbox: false } });
      win.loadURL('data:text/html,<h1>probe ok</h1>'); console.log('PROBE window created');
      setTimeout(() => { console.log('PROBE exit'); app.exit(0); }, 3000);
    } else {
      try { sqlite(); } catch (e) { console.log('PROBE node:sqlite FAIL:', e.name, '-', e.message); }
      app.exit(0);
    }
  });
}
