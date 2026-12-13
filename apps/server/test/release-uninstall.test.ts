// The Linux uninstaller (tools/release/uninstall.sh). --purge removes the invoking user's data directory with the app. The
// script needs root, so it is run here with `id`, `rm` and `pkill` replaced: `id` says root, and `rm` only deletes inside the
// test's own directory — nothing under /opt, /usr/local or a real home directory is ever touched.
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, expect, it } from 'vitest';

const SCRIPT = fileURLToPath(new URL('../../../tools/release/uninstall.sh', import.meta.url));
const APP = 'aidc-studio';
let dir: string;
let bin: string;
let log: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'aidc-uninstall-'));
  bin = join(dir, 'bin');
  log = join(dir, 'rm.log');
  mkdirSync(bin);
  const stub = (name: string, body: string) => { const file = join(bin, name); writeFileSync(file, `#!/bin/sh\n${body}\n`); chmodSync(file, 0o755); };
  // the uninstaller believes it is root
  stub('id', 'echo 0');
  stub('pkill', 'exit 0');
  stub('update-desktop-database', 'exit 0');
  // rm: a log of what the script wanted to delete; it deletes only inside the test directory
  stub('rm', `printf '%s\\n' "$*" >> ${log}\ncase " $* " in *" ${dir}/"*|*" ${dir} "*) exec /bin/rm "$@" ;; esac\nexit 0`);
});
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

const run = (dataBase: string, arg = '--purge') => spawnSync('sh', [SCRIPT, arg], {
  encoding: 'utf8', env: { PATH: `${bin}:/usr/bin:/bin`, HOME: join(dir, 'home'), AIDC_DATA_BASE: dataBase },
});

it('--purge with nothing to purge (the data directory, or its parent, does not exist) ends with success', () => {
  const share = join(dir, 'home', '.local', 'share');
  mkdirSync(share, { recursive: true });
  const absent = run(join(share, APP));
  expect(absent.stderr, absent.stderr).toBe('');
  expect(absent.status, absent.stderr).toBe(0);
  expect(absent.stdout).toContain('No data directory found');
  // the parent itself missing — a fresh machine that never ran the app (this used to refuse with exit 1)
  const orphan = run(join(dir, 'never', 'created', APP));
  expect(orphan.stderr, orphan.stderr).toBe('');
  expect(orphan.status, orphan.stderr).toBe(0);
  expect(orphan.stdout).toContain('No data directory found');
});

it('--purge removes the data directory and the app files', () => {
  const data = join(dir, 'home', '.local', 'share', APP);
  mkdirSync(join(data, 'projects'), { recursive: true });
  writeFileSync(join(data, 'projects', 'p.json'), '{}');
  const result = run(data);
  expect(result.status, result.stderr).toBe(0);
  expect(existsSync(data)).toBe(false);
  expect(result.stdout).toContain('Removed app and data');
  // the app files are removed too (the stub only records them)
  const removed = readLog();
  expect(removed).toContain('/opt/aidc-studio');
  expect(removed).toContain('/usr/local/bin/aidc-studio');
});

it('without --purge the data directory is kept', () => {
  const data = join(dir, 'home', '.local', 'share', APP);
  mkdirSync(join(data, 'projects'), { recursive: true });
  const result = run(data, '');
  expect(result.status, result.stderr).toBe(0);
  expect(existsSync(join(data, 'projects'))).toBe(true);
  expect(result.stdout).toContain('Your data is kept');
});

it('--purge refuses a data path that is not the app directory of an ordinary parent', () => {
  for (const unsafe of [`/${APP}`, '/usr/local', '/tmp', `${dir}/x/../${APP}`]) {
    const result = run(unsafe);
    expect(result.status, `${unsafe}: ${result.stdout}`).toBe(1);
    expect(result.stderr).toContain('Refusing to purge');
  }
  // a relative path cannot be purged either
  expect(run(`${APP}`).status).toBe(1);
  // nothing was deleted through the stub for any of them beyond the app files
  expect(readLog().split('\n').filter((line) => line && !line.includes('/opt/') && !line.includes('/usr/local/'))).toEqual([]);
});

function readLog(): string {
  try { return readFileSync(log, 'utf8'); } catch { return ''; }
}
