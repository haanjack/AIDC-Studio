#!/usr/bin/env node
/** Build native release archives of AIDC Studio (no Docker needed on the target host).
 *
 *   npm run release [-- --platform win|linux|mac|all] [--edition server|desktop|all] [--arch x64|arm64] [--skip-build]
 *   Packages are written to dist-release/.
 *
 * Mirrors the Dockerfile runtime stage exactly (same boundaries as LICENSE-AUDIT M9 / R-1.6): the web bundle is
 * prebuilt, the server is precompiled with esbuild into plain ESM JavaScript (same file names and layout, so the
 * workers and the thermal module keep resolving by path), and only @aidc/server's production dependencies are
 * installed — they are pure JavaScript, so one payload serves every OS and only the launcher (start.bat /
 * start.sh) differs. Build tools (TypeScript, Vite, tsx, esbuild) and the Python asset pipeline are NOT shipped.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import * as esbuild from 'esbuild';
import { makeTarGz, makeZip } from './archive.mjs';
import { releaseTargets } from './targets.mjs';
import { stageGodotRuntime } from './native-runtime.mjs';

const ROOT = resolve(import.meta.dirname, '../..');
const STAGE = join(ROOT, '.release', 'aidc-studio');
const OUT = join(ROOT, 'dist-release');
let targets;
try { targets = releaseTargets(process.argv.slice(2)); }
catch (error) { console.error(`[release] ${error.message}`); process.exit(1); }
if (targets.help) {
  console.log('npm run release -- [--platform win|linux|mac|all] [--edition server|desktop|all] [--arch x64|arm64] [--skip-build] [--require-installers] [--dry-run]');
  console.log('Default: both editions for Windows and Linux. The mac target needs a Mac; Windows installers need Inno Setup 6 on Windows.');
  process.exit(0);
}
if (targets.dryRun) { console.log(JSON.stringify(targets, null, 2)); process.exit(0); }
const skipBuild = targets.skipBuild;
const version = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version;

const log = (m) => console.log(`[release] ${m}`);
// npm needs a shell on Windows (.cmd shim) and a single command string needs one everywhere else;
// commands are fixed strings, never user input
const run = (cmd, cwd) => {
  const r = spawnSync(cmd, { stdio: 'inherit', shell: true, cwd: cwd ?? ROOT });
  if (r.status !== 0) throw new Error(`${cmd} failed (exit ${r.status})`);
};

/** Clean staging area and build the web bundle. */
function prepare() {
  rmSync(join(ROOT, '.release'), { recursive: true, force: true });
  mkdirSync(STAGE, { recursive: true });
  mkdirSync(OUT, { recursive: true });
  if (!skipBuild) run('npm run build -w @aidc/web');
  if (!existsSync(join(ROOT, 'apps/web/dist/index.html'))) throw new Error('apps/web/dist/index.html missing — run the web build first');
}

/** Precompile the server (esbuild, same flags as the Dockerfile build stage). */
async function compileServer() {
  await esbuild.build({
    entryPoints: ['apps/server/src/main.ts', 'apps/server/src/mcp-stdio.ts', 'apps/server/src/thermal-worker.ts', 'apps/server/src/export-worker.ts', 'apps/server/src/analysis-worker.ts', 'packages/thermal/src/index.ts'],
    bundle: true,
    splitting: true,
    platform: 'node',
    format: 'esm',
    target: 'node24',
    external: ['fastify', '@fastify/cors', '@fastify/static', 'jszip', '@modelcontextprotocol/server', 'zod'],
    outbase: '.',
    outdir: STAGE,
    outExtension: { '.js': '.ts' },
    chunkNames: 'apps/server/src/chunks/[name]-[hash]',
    logLevel: 'warning',
  });
  // Bundle separately so import.meta.url resolves the same server directory as in the source tree.
  await esbuild.build({
    entryPoints: ['apps/server/src/import-inferencex.ts'],
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node24',
    outfile: join(STAGE, 'apps/server/src/import-inferencex.ts'),
    logLevel: 'warning',
  });
  log('server precompiled → plain ESM JavaScript (layout and .ts file names preserved)');
}

function copyPayload() {
  // npm ci needs the manifests of every workspace (exactly what the Dockerfile copies)
  for (const m of ['package.json', 'package-lock.json', 'packages/core/package.json', 'packages/thermal/package.json', 'apps/web/package.json', 'apps/server/package.json'])
    cpSync(join(ROOT, m), join(STAGE, m));
  const manifestPath = join(STAGE, 'package.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  manifest.scripts['benchmarks:inferencex'] = 'node apps/server/src/import-inferencex.ts';
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
  cpSync(join(ROOT, 'apps/web/dist'), join(STAGE, 'apps/web/dist'), { recursive: true });
  cpSync(join(ROOT, 'engines'), join(STAGE, 'engines'), { recursive: true, filter: source => !source.split(/[\\/]/).some(part => part === '.godot' || part === '__pycache__') });
  for (const f of ['LICENSE', 'NOTICE', 'THIRD_PARTY_NOTICES.md', 'TRADEMARKS.md']) cpSync(join(ROOT, f), join(STAGE, f));
  // launchers (zip / tar.gz) + installers (Windows setup, Linux install.sh) + icons (shortcut / .desktop)
  cpSync(join(import.meta.dirname, 'start.bat'), join(STAGE, 'start.bat'));
  cpSync(join(import.meta.dirname, 'start.sh'), join(STAGE, 'start.sh'));
  if (targets.platforms.includes('linux') || targets.platforms.includes('win')) {
    cpSync(join(import.meta.dirname, 'install.sh'), join(STAGE, 'install.sh'));
    cpSync(join(import.meta.dirname, 'uninstall.sh'), join(STAGE, 'uninstall.sh'));
  }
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
  log('production dependencies installed (pure JavaScript)');
}

/** Drop package test directories (test/tests/__tests__/test-d inside a package): ~4 MB the server never loads,
 *  and their fixtures include unicode filenames (the "@fastify/send snowman") that some Windows zip readers reject. */
function pruneTests(nmDir) {
  const NAMES = ['test', 'tests', '__tests__', 'test-d'];
  let removed = 0;
  const rec = (d) => {
    for (const name of readdirSync(d)) {
      const full = join(d, name);
      let st;
      try { st = lstatSync(full); } catch { continue; }
      if (st.isSymbolicLink() || !st.isDirectory()) continue;
      if (NAMES.includes(name)) {
        rmSync(full, { recursive: true, force: true });
        removed++;
      } else rec(full);
    }
  };
  for (const pkg of readdirSync(nmDir)) {
    if (pkg.startsWith('.') || pkg === '.bin') continue;
    const pkgPath = join(nmDir, pkg);
    let st;
    try { st = lstatSync(pkgPath); } catch { continue; }
    if (st.isSymbolicLink() || !st.isDirectory()) continue;
    if (pkg.startsWith('@')) {
      for (const scoped of readdirSync(pkgPath)) {
        const sub = join(pkgPath, scoped);
        let sst;
        try { sst = lstatSync(sub); } catch { continue; }
        if (!sst.isSymbolicLink() && sst.isDirectory()) rec(sub);
      }
    } else {
      rec(pkgPath); // iterate each package's own children — a package literally named "test" survives
    }
  }
  log(`pruned ${removed} test directories from node_modules`);
}

function archive(platform) {
  if (platform === 'win') {
    const zip = join(OUT, `aidc-studio-${version}-win64.zip`);
    const { files } = makeZip(STAGE, zip, 'aidc-studio');
    reportArtifact(zip, `zip, ${files} files`);
    return;
  }
  const suffix = platform === 'mac' ? 'macos' : 'linux64';
  const tgz = join(OUT, `aidc-studio-${version}-server-${suffix}.tar.gz`);
  const { files } = makeTarGz(STAGE, tgz, 'aidc-studio');
  reportArtifact(tgz, `tar.gz, ${files} files`);
}

/** Native Windows installer compiler; portable packages can be cross-built. */
function ISCC() {
  if (process.platform !== 'win32') return null;
  return [
    process.env.AIDC_ISCC,
    join(process.env['ProgramFiles(x86)'] ?? '', 'Inno Setup 6', 'ISCC.exe'),
    join(process.env.ProgramFiles ?? '', 'Inno Setup 6', 'ISCC.exe'),
    join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Inno Setup 6', 'ISCC.exe'),
  ].find((p) => p && existsSync(p)) ?? null;
}

function installer(script, stage, suffix, extra = []) {
  const iscc = ISCC();
  if (!iscc) {
    if (targets.requireInstallers) throw new Error('Inno Setup 6 not found; install it or set AIDC_ISCC');
    log(`${suffix} installer SKIPPED — needs Windows and Inno Setup 6; portable archive is available`);
    return;
  }
  const r = spawnSync(iscc, [`/DAppVersion=${version}`, `/DStageDir=${stage}`, `/DOutDir=${OUT}`, ...extra, join(import.meta.dirname, script)], { stdio: 'inherit' });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`ISCC ${suffix} failed (exit ${r.status})`);
  reportArtifact(join(OUT, `aidc-studio-${version}-${suffix}.exe`), 'Windows installer');
}

function reportArtifact(file, description) {
  const buf = readFileSync(file);
  log(`artifact ${file} — ${description}, ${(buf.length / 1e6).toFixed(1)} MB, sha256 ${createHash('sha256').update(buf).digest('hex').slice(0, 16)}…`);
}

function macIcon(source) {
  const iconset = join(ROOT, '.release', 'aidc-studio.iconset');
  const icon = join(ROOT, '.release', 'aidc-studio.icns');
  mkdirSync(iconset);
  for (const size of [16, 32, 128, 256, 512]) {
    for (const scale of [1, 2]) {
      const pixels = String(size * scale);
      const name = `icon_${size}x${size}${scale === 2 ? '@2x' : ''}.png`;
      execFileSync('sips', ['-z', pixels, pixels, source, '--out', join(iconset, name)]);
    }
  }
  execFileSync('iconutil', ['-c', 'icns', iconset, '-o', icon]);
  return icon;
}

function archiveMacDesktop(appPath, arch) {
  const app = join(appPath, 'AIDC Studio.app');
  const zip = join(OUT, `aidc-studio-${version}-desktop-macos-${arch}.zip`);
  // Seal the renamed bundle and helpers while retaining Electron's runtime flags and entitlements.
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', '--preserve-metadata=entitlements,flags,runtime', app], { stdio: 'inherit' });
  // The Windows ZIP writer inlines symlinks; the macOS framework needs the links intact.
  execFileSync('ditto', ['-c', '-k', '--sequesterRsrc', '--keepParent', app, zip], { stdio: 'inherit' });
  reportArtifact(zip, 'macOS desktop ZIP');
}

/** Electron desktop edition → fully standalone app (bundled Node 24: no Node.js install needed).
 *  Windows: portable ZIP + Inno setup. Linux: tar.gz. macOS: ad-hoc signed app in a ZIP. */
const ELECTRON_VERSION = '44.5.1'; // Chromium 152, bundled Node 24.21 — loads the .ts-named compiled server

async function buildDesktop() {
  let packager;
  try {
    ({ packager } = await import('@electron/packager'));
  } catch {
    throw new Error('@electron/packager not installed; run npm ci before building the desktop edition');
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
  for (const target of targets.platforms) {
    const platform = { win: 'win32', linux: 'linux', mac: 'darwin' }[target];
    const arch = target === 'mac' ? targets.arch ?? process.arch : 'x64';
    const icons = join(import.meta.dirname, 'icons');
    const icon = target === 'win' ? join(icons, 'aidc-studio.ico') : join(icons, 'aidc-studio.png');
    log(`packaging Electron ${ELECTRON_VERSION} for ${platform}-${arch}…`);
    const [appPath] = await packager({
      dir: appDir,
      out: outDir,
      electronVersion: ELECTRON_VERSION,
      download: process.env.ELECTRON_CACHE ? {cacheRoot: process.env.ELECTRON_CACHE} : undefined,
      platform,
      arch,
      asar: false,
      prune: false, // Payload deps are already production-only; the shell manifest has none.
      icon: target === 'mac' ? macIcon(icon) : icon,
      ...(target === 'mac' ? { appBundleId: 'io.github.haanjack.aidc-studio' } : {}),
      overwrite: true,
      quiet: true,
    });
    if (!appPath) throw new Error(`No packaged application returned for ${platform}`);
    if (target === 'mac') {
      archiveMacDesktop(appPath, arch);
      continue;
    }
    const host = target === 'win' ? 'WIN' : 'LINUX';
    const nativeSource = process.env[`AIDC_GODOT_BUNDLE_${host}`];
    // the publisher's checksums of that file, when the build is given them: a file that does not match stops the build
    const expected = { sha512: process.env[`AIDC_GODOT_SHA512_${host}`], sha256: process.env[`AIDC_GODOT_SHA256_${host}`] };
    const native = await stageGodotRuntime(join(appPath, 'resources', 'app', 'engines', 'godot'), nativeSource, platform, expected);
    if (!native.bundled) log(`Godot runtime not bundled for ${platform}; AIDC_GODOT_BIN is required on the target PC`);
    else if (native.integrity === 'unverified') log(`bundled Godot for ${platform}, SHA256 ${native.sha256} — NOT checked against the publisher's checksum (set AIDC_GODOT_SHA512_${host} to the line for that file in the release's SHA512-SUMS.txt)`);
    else log(`bundled Godot for ${platform}, SHA256 ${native.sha256} — matches the given ${native.integrity}`);
    if (target === 'win') {
      const exe = 'AIDC Studio.exe';
      if (!existsSync(join(appPath, exe))) throw new Error('Packaged Windows executable missing');
      cpSync(join(import.meta.dirname, 'icons', 'aidc-studio.ico'), join(appPath, 'aidc-studio.ico'));
      for (const f of ['LICENSE', 'NOTICE', 'THIRD_PARTY_NOTICES.md', 'TRADEMARKS.md']) cpSync(join(STAGE, f), join(appPath, f));
      const zip = join(OUT, `aidc-studio-${version}-desktop-win64-portable.zip`);
      makeZip(appPath, zip, 'AIDC Studio');
      reportArtifact(zip, 'Windows desktop portable ZIP');
      installer('aidc-studio-desktop.iss', appPath, 'desktop-win64-setup', [`/DAppExe=${exe}`]);
    } else {
      cpSync(join(import.meta.dirname, 'aidc-studio'), join(appPath, 'aidc-studio'));
      chmodSync(join(appPath, 'aidc-studio'), 0o755);
      const tgz = join(OUT, `aidc-studio-${version}-desktop-linux64.tar.gz`);
      makeTarGz(appPath, tgz, 'aidc-studio-desktop', (name) => /(^|\/)(aidc studio|aidc-studio|chrome_crashpad_handler|chrome-sandbox|godot)$/i.test(name));
      reportArtifact(tgz, 'Linux desktop tar.gz');
    }
  }
}

try {
  if (targets.requireInstallers && !ISCC()) throw new Error('Inno Setup 6 not found; install it or set AIDC_ISCC');
  prepare();
  await compileServer();
  copyPayload();
  installDeps();
  if (targets.editions.includes('server')) {
    for (const platform of targets.platforms) archive(platform);
    if (targets.platforms.includes('win')) installer('aidc-studio.iss', STAGE, 'server-win64-setup');
  }
  if (targets.editions.includes('desktop')) await buildDesktop();
  log(`done: dist-release/ (v${version}) — ${targets.platforms.join(', ')} / ${targets.editions.join(', ')}`);
} catch (e) {
  console.error(`[release] FAILED: ${e instanceof Error ? e.message : e}`);
  process.exit(1);
}
