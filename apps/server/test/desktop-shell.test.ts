// The Electron desktop shell (tools/release/desktop-main.cjs): the window it opens and what that page may do. Electron is not
// available here, so the shell is loaded with a stand-in for the `electron` module that records what it is asked: the window
// options, the permission handlers, the handlers for new windows and navigation, and what is opened in the user's browser.
//
// Why the permission handlers are pinned: the app page is local, and it gets no camera, location, notification or clipboard
// read. It does write the clipboard — "Copy link" (navigator.clipboard.writeText), which Chromium asks for as
// 'clipboard-sanitized-write' — and the shell used to refuse that too, so in the desktop edition "Copy link" always ended in
// "could not copy". It is granted to the app's own page only.
import childProcess, { type ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const SHELL = new URL('../../../tools/release/desktop-main.cjs', import.meta.url);

const ELECTRON_STUB = `
const { resolve } = require('node:path');
const record = (globalThis.__aidcShellStub = { windows: [], opened: [], menus: [], appHandlers: {}, quit: 0 });
class BrowserWindow {
  constructor(options) {
    record.windows.push(this);
    this.options = options;
    this.handlers = {};
    this.minimized = false;
    this.focused = 0;
    this.restored = 0;
    this.shown = 0;
    const handlers = (this.session = { handlers: {} }).handlers;
    this.webContents = {
      session: {
        setPermissionRequestHandler: (fn) => { handlers.request = fn; },
        setPermissionCheckHandler: (fn) => { handlers.check = fn; },
      },
      setWindowOpenHandler: (fn) => { handlers.open = fn; },
      on: (event, fn) => { this.handlers[event] = fn; },
    };
  }
  once(event, fn) { this.handlers[event] = fn; }
  on(event, fn) { this.handlers[event] = fn; }
  isMinimized() { return this.minimized; }
  restore() { this.restored++; this.minimized = false; }
  focus() { this.focused++; }
  show() { this.shown++; }
  isDestroyed() { return false; }
  async loadFile(file) { this.splash = file; }
  loadURL(url) { this.loaded = url; }
}
module.exports = {
  app: {
    isPackaged: true,
    getAppPath: () => process.cwd(),
    setPath() {},
    getPath: () => resolve(__dirname, '..', '..'),
    // this is the one instance: the shell registers its second-instance handler
    requestSingleInstanceLock: () => true,
    quit() { record.quit++; },
    on(event, fn) { record.appHandlers[event] = fn; },
    whenReady: () => ({ then(fn) { record.start = fn; } }),
  },
  BrowserWindow,
  Menu: { buildFromTemplate: (template) => template, setApplicationMenu: (menu) => { record.menus.push(menu); } },
  dialog: { showErrorBox() {} },
  shell: { openExternal: (url) => { record.opened.push(url); return Promise.resolve(); }, showItemInFolder() {} },
};
`;

let dir: string | undefined;
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = undefined;
  delete (globalThis as unknown as { __aidcShellStub?: unknown }).__aidcShellStub;
});

/** the shell, loaded against the stand-in; its `createWindow(port)` then builds a window out of the stand-in */
function loadShell(port: number | null = 8787): { shell: { createWindow(port: number): void }; win: any; record: any } {
  dir = mkdtempSync(join(tmpdir(), 'aidc-shell-'));
  mkdirSync(join(dir, 'node_modules', 'electron'), { recursive: true });
  writeFileSync(join(dir, 'node_modules', 'electron', 'index.js'), ELECTRON_STUB);
  writeFileSync(join(dir, 'desktop-main.cjs'), readFileSync(SHELL, 'utf8'));
  const shell = createRequire(import.meta.url)(join(dir, 'desktop-main.cjs'));
  if (port !== null) shell.createWindow(port);
  const record = (globalThis as unknown as { __aidcShellStub: any }).__aidcShellStub;
  return { shell, win: record.windows.at(-1), record };
}

const APP = 'http://127.0.0.1:8787';

describe('desktop shell — the window', () => {
  it('opens the local startup screen in a sandboxed window without Node integration', () => {
    const { win } = loadShell();
    expect(win.splash).toBe(join(process.cwd(), 'apps', 'web', 'dist', 'startup.html'));
    expect(win.loaded).toBeUndefined();
    expect(win.options.webPreferences).toEqual({ contextIsolation: true, nodeIntegration: false, sandbox: true });
    // it is shown when it has painted, not as an empty frame
    expect(win.options.show).toBe(false);
    win.handlers['ready-to-show']();
    expect(win.shown).toBe(1);
  });

  it('brings its window forward when the app is launched a second time', () => {
    const { win, record } = loadShell();
    // merely behind other windows: focused, nothing restored
    record.appHandlers['second-instance']();
    expect([win.focused, win.restored]).toEqual([1, 0]);
    // minimised: restored and focused
    win.minimized = true;
    record.appHandlers['second-instance']();
    expect([win.focused, win.restored, win.minimized]).toEqual([2, 1, false]);
  });

  it('keeps the server alive until the editor acknowledges the edit lock release on Quit', async () => {
    const server = Object.assign(new EventEmitter(), {
      stdout: new EventEmitter(),
      stderr: new EventEmitter(),
      exitCode: null as number | null,
      connected: true,
      send: vi.fn(),
      kill: vi.fn(),
    });
    vi.spyOn(childProcess, 'spawn').mockReturnValue(server as unknown as ChildProcess);
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 200 })));
    const { record } = loadShell(null);
    await record.start();
    const win = record.windows.at(-1);
    expect(win.loaded).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/);
    let acknowledge!: () => void;
    const release = new Promise<void>(resolve => { acknowledge = resolve; });
    win.webContents.isDestroyed = () => false;
    win.webContents.getURL = () => win.loaded;
    win.webContents.executeJavaScript = vi.fn(() => release);
    const event = { preventDefault: vi.fn() };
    try {
      const quitting = record.appHandlers['before-quit'](event);
      expect(event.preventDefault).toHaveBeenCalledOnce();
      expect(win.webContents.executeJavaScript).toHaveBeenCalledWith('window.aidcReleaseProjectLock?.()');
      expect(server.send).not.toHaveBeenCalled();
      await record.appHandlers['before-quit'](event);
      expect(win.webContents.executeJavaScript).toHaveBeenCalledOnce();
      acknowledge();
      await quitting;
      expect(server.send).toHaveBeenCalledExactlyOnceWith({ type: 'aidc:shutdown' }, expect.any(Function));
    } finally {
      acknowledge();
      server.exitCode = 0;
      server.emit('exit', 0);
    }
    expect(record.quit).toBe(1);
  });
});

describe('desktop shell — permissions', () => {
  it('refuses everything the app page does not need', () => {
    const { win } = loadShell();
    const ask = (permission: string, details: unknown = { requestingUrl: `${APP}/layout`, isMainFrame: true }) =>
      ((win.session.handlers.request as (wc: unknown, p: string, cb: (ok: boolean) => void, d: unknown) => void)(win.webContents, permission, (ok) => (asked = ok), details), asked);
    let asked: boolean | undefined;
    for (const permission of ['media', 'geolocation', 'notifications', 'clipboard-read', 'deprecated-sync-clipboard-read', 'pointerLock', 'fullscreen', 'openExternal', 'usb', 'hid', 'serial', 'midiSysex', 'unknown']) {
      expect(ask(permission), permission).toBe(false);
    }
    // … and nothing passes the synchronous check either
    const check = win.session.handlers.check as (wc: unknown, p: string, origin: string | undefined, d: unknown) => boolean;
    for (const permission of ['clipboard-read', 'media', 'geolocation', 'notifications']) expect(check(win.webContents, permission, APP, {}), permission).toBe(false);
  });

  it("lets the app's own page write the clipboard — and no other page, web contents or origin", () => {
    const { win } = loadShell();
    const ask = win.session.handlers.request as (wc: unknown, p: string, cb: (ok: boolean) => void, d: unknown) => void;
    const granted = (wc: unknown, details: unknown) => { let ok: boolean | undefined; ask(wc, 'clipboard-sanitized-write', (v) => (ok = v), details); return ok; };
    // the app page, from its own window
    expect(granted(win.webContents, { requestingUrl: `${APP}/`, isMainFrame: true })).toBe(true);
    expect(granted(win.webContents, { requestingUrl: `${APP}/layout?hall=a`, isMainFrame: true })).toBe(true);
    // the same permission asked for by another web contents
    expect(granted({}, { requestingUrl: `${APP}/`, isMainFrame: true })).toBe(false);
    expect(granted(undefined, { requestingUrl: `${APP}/`, isMainFrame: true })).toBe(false);
    // … or by a page of another origin inside the window (a frame, a redirect), or with nothing to attribute it to
    // … including addresses that merely begin like the app's: a user-info part, a port that starts with 8787
    for (const requestingUrl of ['https://example.test/', 'http://127.0.0.1:9999/', 'http://127.0.0.1:8787@evil.test/', 'http://127.0.0.1:87870/', 'http://127.0.0.1:8787.evil.test/', 'file:///C:/Windows/win.ini', 'javascript:alert(1)', '', 'not a url']) {
      expect(granted(win.webContents, { requestingUrl, isMainFrame: false }), requestingUrl).toBe(false);
    }
    expect(granted(win.webContents, undefined)).toBe(false);
    expect(granted(win.webContents, {})).toBe(false);
    // the synchronous check agrees
    const check = win.session.handlers.check as (wc: unknown, p: string, origin: string | undefined, d: unknown) => boolean;
    expect(check(win.webContents, 'clipboard-sanitized-write', APP, {})).toBe(true);
    expect(check(win.webContents, 'clipboard-sanitized-write', 'https://example.test', {})).toBe(false);
    expect(check(win.webContents, 'clipboard-sanitized-write', 'http://127.0.0.1:8787@evil.test', {})).toBe(false);
    expect(check(win.webContents, 'clipboard-sanitized-write', 'http://127.0.0.1:87870', {})).toBe(false);
    expect(check(win.webContents, 'clipboard-sanitized-write', undefined, {})).toBe(false);
    expect(check({}, 'clipboard-sanitized-write', APP, {})).toBe(false);
  });
});

describe('desktop shell — where the page may go', () => {
  it('never opens a second window; http(s) links to other sites go to the user\'s browser, nothing else does', () => {
    const { win, record } = loadShell();
    const open = win.session.handlers.open as (details: { url: string }) => unknown;
    expect(open({ url: 'https://docs.example.com/a?b=1' })).toEqual({ action: 'deny' });
    expect(open({ url: 'http://example.com/' })).toEqual({ action: 'deny' });
    expect(record.opened).toEqual(['https://docs.example.com/a?b=1', 'http://example.com/']);
    for (const url of ['file:///C:/Windows/win.ini', 'javascript:alert(1)', 'ftp://example.com/', `${APP}/api/projects`, 'not a url', '']) {
      expect(open({ url }), url).toEqual({ action: 'deny' });
    }
    // nothing beyond the two web links was handed to the browser
    expect(record.opened).toHaveLength(2);
  });

  it('does not navigate away from the app', () => {
    const { win } = loadShell();
    const navigate = win.handlers['will-navigate'] as (event: { preventDefault(): void }, url: string) => void;
    let prevented = 0;
    const event = { preventDefault: () => { prevented++; } };
    navigate(event, `${APP}/layout?hall=a`);
    expect(prevented).toBe(0);
    for (const url of ['https://example.com/', 'http://127.0.0.1:9999/', 'file:///C:/Windows/win.ini', 'not a url', '']) navigate(event, url);
    expect(prevented).toBe(5);
  });
});
