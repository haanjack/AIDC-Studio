// AIDC Studio — Electron desktop shell (plain CommonJS, shipped uncompiled inside the desktop package).
//
// The shell keeps zero server knowledge: it spawns the precompiled payload server (apps/server/src/main.ts,
// plain-ESM JavaScript with .ts names — the bundled Node 24 loads it exactly like a system Node 24) as a child
// process with ELECTRON_RUN_AS_NODE=1, waits for /api/health and shows it in an app window. Live data goes to
// the per-user app-data folder (%APPDATA%\AIDC Studio — Electron derives it from productName). Dev mode
// (npm run dev:desktop → electron .): spawns the system node on the repo.
const { app, BrowserWindow, Menu, dialog, shell } = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');

const PAYLOAD = app.isPackaged ? app.getAppPath() : path.resolve(__dirname, '..', '..');
const SERVER = path.join(PAYLOAD, 'apps', 'server', 'src', 'main.ts');
const DATA_DIR = path.join(app.getPath('userData'), 'data', 'projects');
const LOG = path.join(app.getPath('userData'), 'server.log');

let win = null;
let child = null;
let quitting = false;

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => win?.isMinimized() && win.restore());
  app.whenReady().then(main);
}

/** 8787 when free (nice, stable URL), otherwise an ephemeral port. */
function pickPort() {
  return new Promise((resolve, reject) => {
    const tryPort = (p) => {
      const s = net.createServer();
      s.once('error', () => s.close(() => resolve(0)));
      s.listen(p, '127.0.0.1', () => s.close(() => resolve(p)));
    };
    tryPort(8787);
  }).then((p) => (p ? p : new Promise((resolve) => net.createServer().listen(0, '127.0.0.1', function () { const port = this.address().port; this.close(() => resolve(port)); }))));
}

function startServer(port) {
  const node = app.isPackaged ? process.execPath : 'node'; // packaged: the Electron binary itself, as Node
  const env = {
    ...process.env,
    ...(app.isPackaged ? { ELECTRON_RUN_AS_NODE: '1' } : {}),
    PORT: String(port),
    HOST: '127.0.0.1', // desktop shell: loopback only
    AIDC_DATA_DIR: DATA_DIR,
    AIDC_PUBLIC_ASSETS: path.join(PAYLOAD, 'apps', 'web', 'dist', 'assets'),
    AIDC_OPEN: '',
  };
  child = spawn(node, [SERVER], { cwd: PAYLOAD, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  fs.mkdirSync(path.dirname(LOG), { recursive: true });
  fs.writeFileSync(LOG, `AIDC Studio server log — ${new Date().toISOString()} — port ${port}\n`);
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (d) => fs.appendFile(LOG, d, () => {}));
  child.on('exit', (code) => {
    child = null;
    if (!quitting) {
      dialog.showErrorBox('AIDC Studio', `The local server exited unexpectedly (code ${code}).\nLog: ${LOG}`);
      app.quit();
    }
  });
}

async function waitReady(port, timeoutMs = 30000) {
  const t0 = Date.now();
  for (;;) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/api/health`);
      if (r.ok) return;
    } catch { /* not up yet */ }
    if (Date.now() - t0 > timeoutMs) throw new Error('server did not become ready within 30 s');
    await new Promise((r) => setTimeout(r, 250));
  }
}

function createWindow(port) {
  win = new BrowserWindow({
    width: 1500,
    height: 940,
    minWidth: 1120,
    minHeight: 720,
    backgroundColor: '#0b0d10',
    autoHideMenuBar: true,
    icon: path.join(PAYLOAD, process.platform === 'win32' ? 'aidc-studio.ico' : 'aidc-studio.png'),
    show: false,
    title: 'AIDC Studio',
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.once('ready-to-show', () => win.show());
  // the app is a local web page; anything that would open a new window (external links) goes to the real browser
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (!url.startsWith('http://127.0.0.1')) shell.openExternal(url);
    return { action: 'deny' };
  });
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { role: 'appMenu', submenu: [{ role: 'about' }, { type: 'separator' }, { role: 'quit' }] },
    { role: 'viewMenu' },
    { role: 'help', submenu: [{ label: 'Open server log', click: () => shell.showItemInFolder(LOG) }] },
  ]));
  win.on('closed', () => { win = null; app.quit(); });
  void win.loadURL(`http://127.0.0.1:${port}/`);
}

async function main() {
  const port = await pickPort();
  startServer(port);
  try {
    await waitReady(port);
  } catch (e) {
    dialog.showErrorBox('AIDC Studio', `Failed to start the local server: ${e.message}\nLog: ${LOG}`);
    app.quit();
    return;
  }
  createWindow(port);
}

app.on('before-quit', () => {
  quitting = true;
  if (child?.exitCode === null) child.kill();
});
app.on('window-all-closed', () => app.quit());
