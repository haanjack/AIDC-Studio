#!/usr/bin/env node
/** Build native release archives of AIDC Studio for Windows and Linux (no Docker needed on the target host).
 *
 *   npm run release [-- --only win|linux] [-- --skip-build]   → dist-release/aidc-studio-<version>-{win64.zip,linux64.tar.gz}
 *
 * Mirrors the Dockerfile runtime stage exactly (same boundaries as LICENSE-AUDIT M9 / R-1.6): the web bundle is
 * prebuilt, the server is precompiled with esbuild into plain ESM JavaScript (same file names and layout, so the
 * worker and the thermal module keep resolving by path), and only @aidc/server's production dependencies are
 * installed — they are pure JavaScript, so one payload serves both OSes and only the launcher (start.bat /
 * start.sh) differs. Build tools (TypeScript, Vite, tsx, esbuild) and the Python asset pipeline are NOT shipped.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import * as esbuild from 'esbuild';
import { makeTarGz, makeZip } from './archive.mjs';

const ROOT = resolve(import.meta.dirname, '../..');
const STAGE = join(ROOT, '.release', 'aidc-studio');
const OUT = join(ROOT, 'dist-release');
const onlyIdx = process.argv.indexOf('--only');
const only = onlyIdx > 0 ? process.argv[onlyIdx + 1] : null; // 'win' | 'linux' | null (both)
const skipBuild = process.argv.includes('--skip-build');
const version = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version;

const log = (m) => console.log(`[release] ${m}`);
// npm needs a shell on Windows (.cmd shim); commands are fixed strings, never user input
const run = (cmd, cwd) => {
  const r = spawnSync(cmd, { stdio: 'inherit', shell: process.platform === 'win32', cwd: cwd ?? ROOT });
  if (r.status !== 0) throw new Error(`${cmd} failed (exit ${r.status})`);
};

/** Clean staging area and build the web bundle. */
function prepare() {
  rmSync(join(ROOT, '.release'), { recursive: true, force: true });
  mkdirSync(STAGE, { recursive: true });
  if (!skipBuild) run('npm run build -w @aidc/web');
  if (!existsSync(join(ROOT, 'apps/web/dist/index.html'))) throw new Error('apps/web/dist/index.html missing — run the web build first');
}

/** Precompile the server (esbuild, same flags as the Dockerfile build stage). */
async function compileServer() {
  await esbuild.build({
    entryPoints: ['apps/server/src/main.ts', 'apps/server/src/thermal-worker.ts', 'packages/thermal/src/index.ts'],
    bundle: true,
    splitting: true,
    platform: 'node',
    format: 'esm',
    target: 'node24',
    external: ['fastify', '@fastify/cors', '@fastify/static', 'jszip'],
    outbase: '.',
    outdir: STAGE,
    outExtension: { '.js': '.ts' },
    chunkNames: 'apps/server/src/chunks/[name]-[hash]',
    logLevel: 'warning',
  });
  log('server precompiled → plain ESM JavaScript (layout and .ts file names preserved)');
}

function copyPayload() {
  // npm ci needs the manifests of every workspace (exactly what the Dockerfile copies)
  for (const m of ['package.json', 'package-lock.json', 'packages/core/package.json', 'packages/thermal/package.json', 'apps/web/package.json', 'apps/server/package.json'])
    cpSync(join(ROOT, m), join(STAGE, m));
  cpSync(join(ROOT, 'apps/web/dist'), join(STAGE, 'apps/web/dist'), { recursive: true });
  cpSync(join(ROOT, 'engines'), join(STAGE, 'engines'), { recursive: true });
  for (const f of ['LICENSE', 'NOTICE', 'THIRD_PARTY_NOTICES.md', 'TRADEMARKS.md']) cpSync(join(ROOT, f), join(STAGE, f));
  // launchers (zip / tar.gz) + installers (Windows setup, Linux install.sh) + icons (shortcut / .desktop)
  cpSync(join(import.meta.dirname, 'start.bat'), join(STAGE, 'start.bat'));
  cpSync(join(import.meta.dirname, 'start.sh'), join(STAGE, 'start.sh'));
  cpSync(join(import.meta.dirname, 'install.sh'), join(STAGE, 'install.sh'));
  cpSync(join(import.meta.dirname, 'uninstall.sh'), join(STAGE, 'uninstall.sh'));
  cpSync(join(import.meta.dirname, 'icons', 'aidc-studio.ico'), join(STAGE, 'aidc-studio.ico'));
  cpSync(join(import.meta.dirname, 'icons', 'aidc-studio.png'), join(STAGE, 'aidc-studio.png'));
  cpSync(join(import.meta.dirname, 'README-RELEASE.md'), join(STAGE, 'README-RELEASE.md'));
}

function installDeps() {
  run('npm ci --omit=dev --workspace @aidc/server --include-workspace-root=false --ignore-scripts --no-audit --no-fund', STAGE);
  // npm links the @aidc/server workspace into node_modules — unused at runtime (the server runs by path and imports
  // only bare package names), and the junction crashes Windows bsdtar / duplicates zip content
  rmSync(join(STAGE, 'node_modules', '@aidc'), { recursive: true, force: true });
  pruneTests(join(STAGE, 'node_modules'));
  log('production dependencies installed (pure JavaScript — identical on Windows and Linux)');
}

/** Drop package test directories (test/tests/__tests__/test-d inside a package): ~4 MB the server never loads,
 *  and their fixtures include unicode filenames (the "@fastify/send snowman") that some Windows zip readers reject. */
function pruneTests(nmDir) {
  const NAMES = ['test', 'tests', '__tests__', 'test-d'];
  let removed = 0;
  const rec = (d) => {
    for (const name of readdirSync(d)) {
      const full = join(d, name);
      if (!statSync(full).isDirectory()) continue;
      if (NAMES.includes(name)) {
        rmSync(full, { recursive: true, force: true });
        removed++;
      } else rec(full);
    }
  };
  for (const pkg of readdirSync(nmDir)) {
    if (pkg.startsWith('.') || pkg === '.bin') continue;
    rec(join(nmDir, pkg)); // iterate each package's own children — a package literally named "test" survives
  }
  log(`pruned ${removed} test directories from node_modules`);
}

function archive(archiveOnly) {
  mkdirSync(OUT, { recursive: true });
  const files = [];
  if (!archiveOnly || archiveOnly === 'win') {
    const zip = join(OUT, `aidc-studio-${version}-win64.zip`);
    const r = makeZip(STAGE, zip, 'aidc-studio');
    files.push([zip, `zip, ${r.files} files`]);
  }
  if (!archiveOnly || archiveOnly === 'linux') {
    const tgz = join(OUT, `aidc-studio-${version}-linux64.tar.gz`);
    const r = makeTarGz(STAGE, tgz, 'aidc-studio');
    files.push([tgz, `tar.gz, ${r.files} files`]);
  }
  for (const [f, what] of files) {
    const buf = readFileSync(f);
    log(`artifact ${f} — ${what}, ${(buf.length / 1e6).toFixed(1)} MB, sha256 ${createHash('sha256').update(buf).digest('hex').slice(0, 16)}…`);
  }
}

/** Inno Setup compiler path, or null when not installed. */
function ISCC() {
  return [
    join(process.env['ProgramFiles(x86)'] ?? '', 'Inno Setup 6', 'ISCC.exe'),
    join(process.env.ProgramFiles ?? '', 'Inno Setup 6', 'ISCC.exe'),
    join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Inno Setup 6', 'ISCC.exe'), // winget per-user install
  ].find((p) => existsSync(p)) ?? null;
}

/** Inno Setup → dist-release/aidc-studio-<version>-setup-win64.exe (skipped with a warning when ISCC is absent). */
function buildInstaller() {
  const iscc = ISCC();
  if (!iscc) {
    log('installer SKIPPED — Inno Setup 6 not found (winget install JRSoftware.InnoSetup)');
    return null;
  }
  const setup = join(OUT, `aidc-studio-${version}-setup-win64.exe`);
  // ISCC.exe is a GUI-subsystem binary: it needs a shell on Windows (assumes no spaces in the repo path)
  const r = spawnSync(`"${iscc}" /DAppVersion=${version} /DStageDir=${STAGE} /DOutDir=${OUT} "${join(import.meta.dirname, 'aidc-studio.iss')}"`, {
    stdio: 'inherit',
    shell: true,
  });
  if (r.status !== 0) throw new Error(`ISCC failed (exit ${r.status})`);
  const buf = readFileSync(setup);
  log(`artifact ${setup} — setup.exe, ${(buf.length / 1e6).toFixed(1)} MB, sha256 ${createHash('sha256').update(buf).digest('hex').slice(0, 16)}…`);
  return setup;
}

/** Electron desktop edition → fully standalone app (bundled Node 24: no Node.js install needed).
 *  Windows: folder + zip + Inno setup. Linux: folder + tar.gz. macOS is not packaged (signing). */
const ELECTRON_VERSION = '44.5.1'; // Chromium 152, bundled Node 24.21 — loads the .ts-named compiled server

async function buildDesktop() {
  let packager;
  try {
    ({ packager } = await import('@electron/packager'));
  } catch {
    log('desktop SKIPPED — @electron/packager not installed (npm install)');
    return;
  }
  // desktop app staging: the shell + the exact same payload as the server edition
  const appDir = join(ROOT, '.release', 'desktop-app');
  rmSync(appDir, { recursive: true, force: true });
  mkdirSync(appDir, { recursive: true });
  cpSync(STAGE, appDir, { recursive: true });
  cpSync(join(import.meta.dirname, 'desktop-main.cjs'), join(appDir, 'desktop-main.cjs'));
  writeFileSync(join(appDir, 'package.json'), JSON.stringify({ name: 'aidc-studio', productName: 'AIDC Studio', version, main: 'desktop-main.cjs', private: true, license: 'Apache-2.0' }, null, 2));
  const outDir = join(ROOT, '.release', 'electron-out');
  rmSync(outDir, { recursive: true, force: true });
  log(`packaging Electron ${ELECTRON_VERSION} (downloads and caches the runtime on first use)…`);
  await packager({
    dir: appDir,
    out: outDir,
    electronVersion: ELECTRON_VERSION,
    platform: 'win32',
    arch: 'x64',
    asar: false,
    icon: join(import.meta.dirname, 'icons', 'aidc-studio.ico'),
    overwrite: true,
    quiet: true,
  });

  // @electron/packager names the folder (and the exe) from productName → "AIDC Studio-win32-x64"
  const winDir = readdirSync(outDir).map((d) => join(outDir, d)).find((d) => statSync(d).isDirectory() && readdirSync(d).some((f) => f.toLowerCase().endsWith('.exe')));
  if (!winDir) throw new Error('packaged Windows app folder not found');
  // the installer script and shortcuts reference these at the folder root (packager puts payload under resources/app)
  cpSync(join(import.meta.dirname, 'icons', 'aidc-studio.ico'), join(winDir, 'aidc-studio.ico'));
  for (const f of ['LICENSE', 'NOTICE', 'THIRD_PARTY_NOTICES.md', 'TRADEMARKS.md']) cpSync(join(STAGE, f), join(winDir, f));
  const exe = readdirSync(winDir).find((f) => f.toLowerCase().endsWith('.exe') && f.toLowerCase().includes('aidc'));
  const zip = join(OUT, `aidc-studio-${version}-desktop-win64-portable.zip`);
  makeZip(winDir, zip, 'AIDC Studio');
  const setup = join(OUT, `aidc-studio-${version}-desktop-win64-setup.exe`);
  const r = spawnSync(`"${ISCC()}" /DAppVersion=${version} "/DStageDir=${winDir}" "/DOutDir=${OUT}" "/DAppExe=${exe}" "${join(import.meta.dirname, 'aidc-studio-desktop.iss')}"`, { stdio: 'inherit', shell: true });
  if (r.status !== 0) throw new Error('ISCC (desktop) failed');
  for (const [f, what] of [[zip, 'desktop portable zip'], [setup, 'desktop setup.exe']]) {
    const buf = readFileSync(f);
    log(`artifact ${f} — ${what}, ${(buf.length / 1e6).toFixed(1)} MB, sha256 ${createHash('sha256').update(buf).digest('hex').slice(0, 16)}…`);
  }

  await packager({
    dir: appDir,
    out: outDir,
    electronVersion: ELECTRON_VERSION,
    platform: 'linux',
    arch: 'x64',
    asar: false,
    icon: join(import.meta.dirname, 'icons', 'aidc-studio.png'),
    overwrite: true,
    quiet: true,
  });
  const linuxDir = readdirSync(outDir).map((d) => join(outDir, d)).find((d) => /-linux-x64$/i.test(d) && statSync(d).isDirectory());
  if (!linuxDir) throw new Error('packaged Linux app folder not found');
  const tgz = join(OUT, `aidc-studio-${version}-desktop-linux64.tar.gz`);
  // the Electron binary and its crashpad handler must keep the exec bit (built on Windows, the bit cannot be stored)
  makeTarGz(linuxDir, tgz, 'aidc-studio-desktop', (name) => /(^|\/)(aidc studio|aidc-studio|chrome_crashpad_handler)$/i.test(name));
  const buf = readFileSync(tgz);
  log(`artifact ${tgz} — desktop tar.gz, ${(buf.length / 1e6).toFixed(1)} MB, sha256 ${createHash('sha256').update(buf).digest('hex').slice(0, 16)}…`);
}

try {
  prepare();
  await compileServer();
  copyPayload();
  installDeps();
  if (!only || only === 'win') archive('win');
  else if (only === 'linux') archive('linux');
  if (!only || only === 'win') buildInstaller();
  if (!only || only === 'desktop') await buildDesktop();
  log(`done: dist-release/ (v${version})${only ? ` — ${only} only` : ''}`);
} catch (e) {
  console.error(`[release] FAILED: ${e instanceof Error ? e.message : e}`);
  process.exit(1);
}
