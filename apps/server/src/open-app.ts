import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Desktop "app window" opening (installer shortcut / start scripts).
 *
 * `AIDC_OPEN=1` opens the UI as a standalone Chromium app window (`chrome|msedge --app=…`: no tabs, no address bar,
 * own taskbar entry — Edge ships with Windows 10/11, so this works on stock machines). `AIDC_OPEN=tab` always opens
 * the default browser. When no Chromium-family browser is found, `AIDC_OPEN=1` falls back to the default browser.
 */

function windowsCandidates(): string[] {
  const pf = process.env.ProgramFiles ?? 'C:\\Program Files';
  const pf86 = process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)';
  const local = process.env.LOCALAPPDATA;
  return [
    local ? join(local, 'Google', 'Chrome', 'Application', 'chrome.exe') : '',
    join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
  ].filter(Boolean);
}

function macCandidates(): string[] {
  return [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
  ];
}

/** First installed Chromium-family browser (for the --app window), or null. */
export function findChromiumApp(): string | null {
  if (process.platform === 'win32') return windowsCandidates().find((p) => existsSync(p)) ?? null;
  if (process.platform === 'darwin') return macCandidates().find((p) => existsSync(p)) ?? null;
  const r = spawnSync('sh', ['-c', 'for c in google-chrome google-chrome-stable chromium-browser chromium microsoft-edge; do command -v "$c" 2>/dev/null && exit 0; done; exit 1'], { encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim().split('\n')[0] : null;
}

/** Open the UI after listen: app window when possible (mode '1'), default-browser tab otherwise. Detached: never blocks shutdown. */
export function openUi(url: string, mode: string): ChildProcess | null {
  const appBin = mode === '1' ? findChromiumApp() : null;
  const child = appBin
    ? spawn(appBin, [`--app=${url}`, '--window-size=1440,900'], { detached: true, stdio: 'ignore' })
    : spawn(process.platform === 'win32' ? `start "" ${url}` : process.platform === 'darwin' ? `open ${url}` : `xdg-open ${url}`, { detached: true, stdio: 'ignore', shell: true });
  child.on('error', () => {});
  return child;
}
