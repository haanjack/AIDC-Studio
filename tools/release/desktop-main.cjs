// AIDC Studio — Electron desktop shell (plain CommonJS, shipped uncompiled inside the desktop package).
//
// The shell keeps zero server knowledge: it spawns the precompiled payload server (apps/server/src/main.ts,
// plain-ESM JavaScript with .ts names — the bundled Node 24 loads it exactly like a system Node 24) as a child
// process with ELECTRON_RUN_AS_NODE=1, waits for /api/health and shows it in an app window. Live data goes to
// the per-user app-data folder (%APPDATA%\AIDC Studio — Electron derives it from productName). Dev mode
// (electron tools/release/desktop-main.cjs): uses its own Node runtime plus the repo's tsx loader.
const { app, BrowserWindow, Menu, dialog, shell } = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');

const PAYLOAD = app.isPackaged ? app.getAppPath() : path.resolve(__dirname, '..', '..');
const SERVER = path.join(PAYLOAD, 'apps', 'server', 'src', 'main.ts');
if (process.env.AIDC_DESKTOP_USER_DATA) {
  const userData = path.resolve(process.env.AIDC_DESKTOP_USER_DATA);
  fs.mkdirSync(userData, { recursive: true }); app.setPath('userData', userData);
}
const DATA_DIR = process.env.AIDC_DATA_DIR || path.join(app.getPath('userData'), 'data', 'projects');
const LOG = path.join(app.getPath('userData'), 'server.log');

let win = null;
/** the origin of the page the window shows — the only origin that is ever granted a permission */
let appOrigin = '';
let child = null;
let quitting = false;
let shutdownDone = false;

if (!app.requestSingleInstanceLock()) app.quit();
else {
  // the app is launched again: its window comes forward — restored when minimised, focused when merely behind other windows
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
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
  const node = process.execPath; // the same Electron binary, running its bundled Node
  const env = {
    ...process.env,
    ELECTRON_RUN_AS_NODE: '1',
    PORT: String(port),
    HOST: '127.0.0.1', // desktop shell: loopback only
    AIDC_DEFAULT_DATA_DIR: DATA_DIR,
    AIDC_MCP_PRIVATE_DIR: path.join(app.getPath('userData'), 'mcp'),
    ...(process.env.AIDC_DATA_DIR ? { AIDC_DATA_DIR: process.env.AIDC_DATA_DIR } : {}),
    AIDC_RELEASE_EDITION: 'desktop',
    AIDC_PUBLIC_ASSETS: path.join(PAYLOAD, 'apps', 'web', 'dist', 'assets'),
    AIDC_OPEN: '',
  };
  child = spawn(node, [...(app.isPackaged ? [] : ['--import', 'tsx']), SERVER], { cwd: PAYLOAD, env, stdio: ['ignore', 'pipe', 'pipe', 'ipc'], windowsHide: true });
  fs.mkdirSync(path.dirname(LOG), { recursive: true });
  const MAX_LOG_BYTES = 10 * 1024 * 1024;
  let logBytes = 0;
  let logTruncated = false;
  const header = `AIDC Studio server log — ${new Date().toISOString()} — port ${port}\n`;
  fs.writeFileSync(LOG, header);
  logBytes = Buffer.byteLength(header);
  const appendLog = (d) => {
    if (logTruncated) return;
    if (logBytes + d.length > MAX_LOG_BYTES) {
      logTruncated = true;
      fs.appendFile(LOG, '\n[server log truncated at 10 MB]\n', () => {});
      return;
    }
    logBytes += d.length;
    fs.appendFile(LOG, d, () => {});
  };
  for (const stream of [child.stdout, child.stderr]) stream.on('data', appendLog);
  child.on('exit', (code) => {
    child = null;
    if (!quitting) {
      dialog.showErrorBox('AIDC Studio', `The local server exited unexpectedly (code ${code}).\nLog: ${LOG}`);
      app.quit();
    }
  });
  child.on('error', error => {
    if (!quitting) dialog.showErrorBox('AIDC Studio', `The local server could not start: ${error.message}`);
    app.quit();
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

function isAppOrigin(url) {
  try { return new URL(url).origin === appOrigin; } catch { return false; }
}

/**
 * Whether a permission is granted. The app is a local page with no use for the camera, the location, notifications or the
 * clipboard to read from: all of those are refused, as are requests and checks that cannot be attributed to the app's window.
 *
 * The one exception is writing the clipboard. "Copy link" (navigator.clipboard.writeText) makes Chromium ask for
 * 'clipboard-sanitized-write'; refusing it — as this shell used to refuse everything — made "Copy link" fail every time in the
 * desktop edition. It is granted to the app's own page only: another web contents, or a page of another origin, gets nothing.
 * (Electron 44 names the permission in shell/common/gin_converters/content_converter.cc.)
 *
 * `from` is what the request is attributed to: the requesting origin of a check, the page URL (`details.requestingUrl`) of
 * a request. It is required — a request that names no page is refused.
 */
function grantPermission(webContents, permission, from, details) {
  if (permission !== 'clipboard-sanitized-write' || !win || webContents !== win.webContents) return false;
  const attributed = typeof from === 'string' && from ? from : details?.requestingUrl;
  return typeof attributed === 'string' && isAppOrigin(attributed);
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
  appOrigin = `http://127.0.0.1:${port}`;
  win.webContents.session.setPermissionRequestHandler((wc, permission, callback, details) => callback(grantPermission(wc, permission, undefined, details)));
  win.webContents.session.setPermissionCheckHandler((wc, permission, requestingOrigin, details) => grantPermission(wc, permission, requestingOrigin, details));
  // the app is a local web page; only http(s) links to other origins open in the user's browser
  win.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url);
      if ((parsed.protocol === 'https:' || parsed.protocol === 'http:') && parsed.origin !== appOrigin) {
        void shell.openExternal(parsed.href).catch(() => {});
      }
    } catch {
      /* ignore malformed URLs */
    }
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (!isAppOrigin(url)) event.preventDefault();
  });
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { role: 'appMenu', submenu: [{ role: 'about' }, { type: 'separator' }, { role: 'quit' }] },
    { role: 'viewMenu' },
    { role: 'help', submenu: [{ label: 'Open server log', click: () => shell.showItemInFolder(LOG) }] },
  ]));
  win.on('closed', () => { win = null; app.quit(); });
  const splash = path.join(PAYLOAD, 'apps', 'web', app.isPackaged ? 'dist' : 'public', 'startup.html');
  return win.loadFile(splash).catch(() => {});
}

async function main() {
  const port = await pickPort();
  startServer(port);
  try {
    await Promise.all([waitReady(port), createWindow(port)]);
  } catch (e) {
    dialog.showErrorBox('AIDC Studio', `Failed to start the local server: ${e.message}\nLog: ${LOG}`);
    app.quit();
    return;
  }
  if (win && !win.isDestroyed()) void win.loadURL(`${appOrigin}/`);
}

async function releaseProjectLock() {
  const page = win?.webContents;
  if (!page || page.isDestroyed() || !isAppOrigin(page.getURL())) return;
  let deadline;
  try {
    await Promise.race([
      page.executeJavaScript('window.aidcReleaseProjectLock?.()'),
      new Promise(resolve => { deadline = setTimeout(resolve, 5000); }),
    ]);
  } catch {
    // The renderer may have closed or crashed while the app was quitting.
  } finally {
    clearTimeout(deadline);
  }
}

app.on('before-quit', async event => {
  if (shutdownDone || !child || child.exitCode !== null) { quitting = true; return; }
  event.preventDefault();
  if (quitting) return;
  quitting = true;
  const server = child;
  // Quit is emitted before pagehide; keep the server open until the editor releases its lock.
  await releaseProjectLock();
  if (child !== server) { app.quit(); return; }
  let forceKill = null;
  const terminate = () => {
    server.kill();
    if (!forceKill) {
      forceKill = setTimeout(() => {
        if (server.exitCode === null) server.kill('SIGKILL');
      }, 2000);
      forceKill.unref();
    }
  };
  const deadline = setTimeout(terminate, 7000);
  server.once('exit', () => { clearTimeout(deadline); if (forceKill) clearTimeout(forceKill); shutdownDone = true; app.quit(); });
  if (server.connected) server.send({ type: 'aidc:shutdown' }, error => { if (error) terminate(); });
  else terminate();
});
app.on('window-all-closed', () => app.quit());

// Electron loads this file as the main script; the tests load it against a stand-in for the electron module (apps/server/test/desktop-shell.test.ts).
module.exports = { createWindow, grantPermission };
