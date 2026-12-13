// The launchers of the server edition (tools/release/start.sh, tools/release/install.sh and the launcher it writes to
// /usr/local/bin). They promise "Node.js 24" and checked only that some `node` was on the PATH. On Node 18 or 20 — still the
// common LTS — the server cannot load its .ts sources and dies with Node's own report ("ERR_UNKNOWN_FILE_EXTENSION … main.ts"),
// so the installer succeeded and the app never started.
//
// `node` here is a stand-in on the PATH that answers the version questions and records what it is asked to start; `id` says
// root where a script insists on it. Nothing is installed: the installer is run from a folder that is not the package, which
// it refuses right after its Node check — before it goes anywhere near /opt.
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, expect, it } from 'vitest';

const RELEASE = fileURLToPath(new URL('../../../tools/release/', import.meta.url));
let dir: string;
let bin: string;
let started: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'aidc-launchers-'));
  bin = join(dir, 'bin');
  started = join(dir, 'started.log');
  mkdirSync(bin);
  // only the tools the launchers and the stand-ins use, from the system: no `node` of the host (it is not Node 24)
  for (const tool of ['dirname', 'pwd', 'env', 'grep', 'sort', 'cat']) for (const base of ['/usr/bin', '/bin']) {
    try { copyFileSync(join(base, tool), join(bin, tool)); break; } catch { /* not here */ }
  }
});
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

/** a stand-in `node` of major `major` (none when undefined) that logs what it is started with, and never starts a server */
function nodeStandIn(major?: number, extraEnv: Record<string, string> = {}, broken = false) {
  if (major !== undefined) {
    const file = join(bin, 'node');
    // `node -v` prints v<major>.20.4 · `node -p <expr>` answers the two expressions the launchers ask · anything else is a start
    writeFileSync(file, [
      '#!/bin/sh',
      'case "$1" in',
      '  -v) echo "v' + major + '.20.4"; exit 0 ;;',
      // `-p` with the version expression answers the major — unless the stand-in is a `node` that cannot be asked
      `  -p) ${broken ? 'exit 9' : `case "$2" in *versions.node*) echo ${major} ;; *) echo "" ;; esac; exit 0`} ;;`,
      '  --version) echo "v' + major + '.20.4"; exit 0 ;;',
      'esac',
      `{ printf '%s\\n' "$*" >> ${started}; env | grep -E '^AIDC_|^PORT=' | sort >> ${started}; }; exit 0`,
    ].join('\n'));
    chmodSync(file, 0o755);
  }
  const id = join(bin, 'id');
  writeFileSync(id, '#!/bin/sh\necho 0\n');
  chmodSync(id, 0o755);
  return { PATH: bin, ...extraEnv };
}

const run = (script: string, env: Record<string, string>, cwd = dir, args: string[] = []) =>
  // the script by its absolute path: a launcher is also called from another directory
  spawnSync('/bin/sh', [join(dir, script), ...args], { encoding: 'utf8', cwd, env: { ...env, HOME: join(dir, 'home') } });
const wasStarted = () => (readdirSync(dir).includes('started.log') ? readFileSync(started, 'utf8') : '');

it('start.sh refuses a Node.js older than 24, and says which one it found', () => {
  copyFileSync(join(RELEASE, 'start.sh'), join(dir, 'start.sh'));
  const env = nodeStandIn(18);
  const result = run('start.sh', env);
  expect(result.status).toBe(1);
  expect(result.stdout).toMatch(/Node\.js 24 or later is required/);
  expect(result.stdout).toContain('v18.20.4');
  // nothing was started
  expect(wasStarted()).not.toMatch(/^apps/);
});

it('start.sh starts the server with Node.js 24, in its own folder, with the documented defaults', () => {
  copyFileSync(join(RELEASE, 'start.sh'), join(dir, 'start.sh'));
  mkdirSync(join(dir, 'elsewhere'));
  const result = run('start.sh', nodeStandIn(24), join(dir, 'elsewhere'), ['--port', '9000']);
  expect(result.status, result.stderr).toBe(0);
  const log = wasStarted();
  expect(log.split('\n')[0]).toBe('apps/server/src/main.ts --port 9000');
  // the data directory is relative to the package, not to where the launcher was called from; the browser opens; 8787 unless set
  expect(log).toContain(`AIDC_DEFAULT_DATA_DIR=${dir}/data/projects`);
  expect(log).toContain(`AIDC_PUBLIC_ASSETS=${dir}/apps/web/dist/assets`);
  expect(log).toContain('AIDC_OPEN=1');
  expect(log).toContain('PORT=8787');
});

it('a `node` that cannot even report its version is refused, not taken for a current one', () => {
  copyFileSync(join(RELEASE, 'start.sh'), join(dir, 'start.sh'));
  const result = run('start.sh', nodeStandIn(24, {}, true));
  expect(result.status).toBe(1);
  expect(result.stdout).toMatch(/Node\.js 24 or later is required/);
  expect(wasStarted()).not.toMatch(/^apps/);
});

it('start.sh without any Node.js still says so', () => {
  copyFileSync(join(RELEASE, 'start.sh'), join(dir, 'start.sh'));
  const result = run('start.sh', nodeStandIn(undefined));
  expect(result.status).toBe(1);
  expect(result.stdout).toMatch(/Node\.js 24/);
});

it('install.sh checks the Node.js version before it installs anything', () => {
  copyFileSync(join(RELEASE, 'install.sh'), join(dir, 'install.sh'));
  // too old: refused with the version it found, and the installer did not go on to look at the package
  const old = run('install.sh', nodeStandIn(20));
  expect(old.status).toBe(1);
  expect(old.stdout + old.stderr).toMatch(/Node\.js 24 or later is required/);
  expect(old.stdout + old.stderr).toContain('v20.20.4');
  expect(old.stdout + old.stderr).not.toContain('Installing');
  // current: the Node check passes — the installer goes on, and here stops because this folder is not the package
  // … and a `node` that cannot report its version is refused as well
  const broken = run('install.sh', nodeStandIn(24, {}, true));
  expect(broken.status).toBe(1);
  expect(broken.stdout + broken.stderr).toMatch(/Node\.js 24 or later is required/);
  expect(broken.stdout + broken.stderr).not.toContain('run this script inside');
  const current = run('install.sh', nodeStandIn(24));
  expect(current.stdout + current.stderr).toContain('run this script inside the extracted aidc-studio folder');
  expect(current.stdout + current.stderr).not.toContain('Node.js 24 or later');
  expect(current.stdout + current.stderr).not.toContain('Installing');
});

it('the launcher install.sh writes checks the version too', () => {
  const install = readFileSync(join(RELEASE, 'install.sh'), 'utf8');
  const body = /cat > "\$BIN" <<'EOF'\n([\s\S]*?)\nEOF/.exec(install)?.[1];
  expect(body).toBeTruthy();
  // run the generated launcher from a stand-alone copy: with an old Node.js it stops before it changes directory
  const launcher = join(dir, 'aidc-studio');
  writeFileSync(launcher, `${body}\n`);
  const old = run('aidc-studio', nodeStandIn(18));
  expect(old.status).toBe(1);
  expect(old.stdout).toMatch(/Node\.js 24 or later is required/);
  expect(old.stdout).toContain('v18.20.4');
  expect(wasStarted()).toBe('');
  // … and with a current one it gets as far as the app folder, which does not exist here
  const current = run('aidc-studio', nodeStandIn(24));
  expect(current.status).toBe(1);
  expect(current.stdout).not.toContain('Node.js');
});
