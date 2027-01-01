#!/usr/bin/env node
/** Exercise the compiled server from each native package, using isolated temporary project data. */
import assert from 'node:assert/strict';
import {execFileSync, spawn, spawnSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {mkdir, mkdtemp, readFile, writeFile} from 'node:fs/promises';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const temporary = await mkdtemp(join(tmpdir(), 'aidc-release-smoke-'));
const win = process.platform === 'win32';
const mac = process.platform === 'darwin';
// every request of this test times out on its own, so a packaged server that accepts the connection and then stalls is
// reported as that — instead of holding each attempt for the client default (300 s) until the CI job times out with no diagnostic
const REQUEST_TIMEOUT_MS = 30_000;
const ASSET_TIMEOUT_MS = 120_000; // the rack model is the largest file the server hands out
const desktop = join(root, '.release/electron-out', `AIDC Studio-${win ? 'win32' : 'linux'}-x64`);
const freePort = () => new Promise((resolve, reject) => {
  const socket = createServer();
  socket.once('error', reject);
  socket.listen(0, '127.0.0.1', () => {
    const port = socket.address().port;
    socket.close(() => resolve(port));
  });
});

async function check(kind, payload, runtime) {
  const port = await freePort(), base = `http://127.0.0.1:${port}`;
  const child = spawn(runtime, [join(payload, 'apps/server/src/main.ts')], {
    cwd: payload,
    env: {...process.env, ELECTRON_RUN_AS_NODE: '1', AIDC_RELEASE_EDITION: 'desktop',
      HOST: '127.0.0.1', PORT: String(port), AIDC_OPEN: '0', AIDC_SEED: '1',
      AIDC_DATA_DIR: join(temporary, kind, 'projects'),
      AIDC_PUBLIC_ASSETS: join(payload, 'apps/web/dist/assets'), AIDC_WEB_DIST: join(payload, 'apps/web/dist')},
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  let logs = '', spawnError;
  child.stdout.on('data', b => { logs += b; });
  child.stderr.on('data', b => { logs += b; });
  child.on('error', e => { spawnError = e; });
  const exited = new Promise(resolve => child.once('exit', resolve));
  try {
    let ready = false;
    for (let i = 0; i < 120; i++) {
      if (spawnError) throw spawnError;
      if (child.exitCode !== null) throw new Error(`Server exited: ${child.exitCode}\n${logs}`);
      // a short timeout of its own: a packaged server that accepts the connection and must not hold an attempt for the client default
      try { ready = (await fetch(base + '/api/health', { signal: AbortSignal.timeout(2000) })).ok; } catch { /* starting */ }
      if (ready) break;
      await new Promise(resolve => setTimeout(resolve, 250));
    }
    assert(ready, `${kind}: server did not start`);
    const health = await (await fetch(base + '/api/health', { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })).json();
    const manifest = JSON.parse(await readFile(join(payload, 'package.json'), 'utf8'));
    assert.equal(health.version, manifest.version);
    assert.equal(health.webBuilt, true);
    assert.equal(health.releaseRuntime.edition, 'desktop');
    for (const file of ['startup.html', 'startup.css', 'launch.svg']) {
      assert(existsSync(join(payload, 'apps/web/dist', file)), 'Missing startup asset: ' + file);
    }
    assert(existsSync(join(payload, 'apps/server/src/mcp-stdio.ts')), 'Missing MCP entry point');
    assert(health.features.includes('inferencex-baseline-import'), 'InferenceX importer missing from server');
    const importer = spawnSync(runtime, [join(payload, 'apps/server/src/import-inferencex.ts'), '--help'], {
      env: {...process.env, ...(kind === 'desktop' ? {ELECTRON_RUN_AS_NODE: '1'} : {})},
      encoding: 'utf8',
      timeout: 10_000,
      windowsHide: true,
    });
    assert.equal(importer.status, 0, `Packaged benchmark importer failed: ${importer.stderr || importer.error}`);
    assert.match(importer.stdout, /npm run benchmarks:inferencex/);
    const projects = await (await fetch(base + '/api/projects', { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })).json();
    assert(Array.isArray(projects) && projects.length > 0, 'Reference project was not seeded');
    const project = await (await fetch(base + `/api/projects/${projects[0].id}`, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })).json();
    assert(project.halls.length > 0, 'Reference project did not load');
    const index = await fetch(base + '/', { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    assert(index.ok, 'Web index was not served');
    const html = await index.text();
    const chunks = Array.from(html.matchAll(/(?:src|href)="([^"]+\.js)"/g), m => m[1]);
    assert(chunks.length > 0, 'Application script missing');
    for (const chunk of chunks) {
      const response = await fetch(base + chunk, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
      assert(response.ok, `Missing application chunk: ${chunk}`);
      const served = Buffer.from(await response.arrayBuffer());
      const expected = await readFile(join(payload, 'apps/web/dist', chunk));
      assert(served.equals(expected), `Application chunk mismatch: ${chunk}`);
    }
    const model = await fetch(base + '/assets/models/generic_rack_orw_44ou_dlc.glb', { signal: AbortSignal.timeout(ASSET_TIMEOUT_MS) });
    assert(model.ok, 'Rack model missing');
    assert.equal(Buffer.from(await model.arrayBuffer()).subarray(0, 4).toString(), 'glTF');
    return {kind, passed: true, version: health.version, chunks: chunks.length, seededProjects: projects.length, rackModel: true};
  } finally {
    child.kill('SIGTERM');
    let timer;
    await Promise.race([exited, new Promise(resolve => { timer = setTimeout(resolve, 5000); })]);
    clearTimeout(timer);
    if (child.exitCode === null && !spawnError) child.kill('SIGKILL');
    await writeFile(join(temporary, `${kind}.log`), logs);
  }
}

async function checkDesktopWindow(executable, version) {
  const { _electron: electron } = await import('playwright');
  const { Client } = await import('@modelcontextprotocol/client');
  const { StdioClientTransport } = await import('@modelcontextprotocol/client/stdio');
  const payload = resolve(executable, '..', mac ? '../Resources/app' : 'resources/app');
  const manifest = JSON.parse(await readFile(join(payload, 'package.json'), 'utf8'));
  const sourceManifest = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
  assert.equal(manifest.license, sourceManifest.license);
  for (const [source, web] of [['LICENSE', 'LICENSE.txt'], ['NOTICE', 'NOTICE.txt']]) {
    const expected = await readFile(join(root, source));
    assert.deepEqual(await readFile(join(payload, source)), expected, `Packaged ${source} differs from the release source`);
    assert.deepEqual(await readFile(join(payload, 'apps/web/dist', web)), expected, `Packaged ${web} differs from the release source`);
  }
  const client = new Client({ name: 'release-check', version });
  try {
    await client.connect(new StdioClientTransport({
      command: executable, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      args: [join(payload, 'apps/server/src/mcp-stdio.ts'), join(temporary, 'mcp.json')],
    }));
    assert((await client.listTools()).tools.some(tool => tool.name === 'aidc_preview_setting'));
  } finally {
    await client.close();
  }
  const env = { ...process.env, AIDC_SEED: '1', AIDC_DESKTOP_USER_DATA: join(temporary, 'profile'), AIDC_DATA_DIR: join(temporary, 'window/projects') };
  delete env.ELECTRON_RUN_AS_NODE;
  const application = await electron.launch({ executablePath: executable, env, timeout: 45_000 });
  try {
    assert.equal(await application.evaluate(({ app }) => app.isPackaged && app.getVersion()), version);
    const page = await application.firstWindow({ timeout: 45_000 });
    await page.waitForURL('http://127.0.0.1:*/**');
    await page.locator('[data-home-tutorial]').waitFor();
    assert.equal(await page.locator('[data-home-step]').count(), 6);
    const recent = page.locator('[data-home-recent]').first();
    await recent.click();
    await page.locator('[data-home-plan-state=drawn]').waitFor();
    await page.locator('[data-home-back]').click();
    await page.locator('[data-home-step=cooling]').click();
    await page.locator('[data-tutorial-step=cooling]').waitFor();
    await page.reload();
    await recent.click();
    await page.locator('[data-home-open]').click();
    await page.locator('[data-open-analysis]').waitFor();
    console.log('MCP, tutorial, floor plan and project open passed', process.platform, process.arch, version);
    const health = await page.request.get(new URL('/api/health', page.url()).href, { timeout: REQUEST_TIMEOUT_MS });
    assert(health.ok());
    assert.equal((await health.json()).version, version);
    const exited = application.waitForEvent('close', { timeout: 15_000 });
    await application.evaluate(({ app }) => { setTimeout(() => app.quit(), 50); });
    await exited;
    return { windowLaunched: true, version };
  } finally {
    await application.close();
  }
}

async function checkMacPackages() {
  const { version } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
  const dist = join(root, 'dist-release');
  const results = [];
  for (const arch of ['x64', 'arm64']) {
    const zip = join(dist, `aidc-studio-${version}-desktop-macos-${arch}.zip`);
    if (arch !== process.arch && !existsSync(zip)) continue;
    const folder = join(temporary, `mac-desktop-${arch}`);
    await mkdir(folder);
    execFileSync('ditto', ['-x', '-k', zip, folder], { stdio: 'inherit' });
    const app = join(folder, 'AIDC Studio.app');
    const executable = join(app, 'Contents/MacOS/AIDC Studio');
    const bundleVersion = execFileSync('/usr/libexec/PlistBuddy', ['-c', 'Print :CFBundleShortVersionString', join(app, 'Contents/Info.plist')], { encoding: 'utf8' });
    assert.equal(bundleVersion.trim(), version);
    const slice = arch === 'x64' ? 'x86_64' : 'arm64';
    execFileSync('lipo', [executable, '-verify_arch', slice], { stdio: 'inherit' });
    execFileSync('lipo', [join(app, 'Contents/Frameworks/Electron Framework.framework/Electron Framework'), '-verify_arch', slice], { stdio: 'inherit' });
    execFileSync('codesign', ['--verify', '--deep', '--strict', app], { stdio: 'inherit' });
    if (arch === process.arch) {
      const runtime = await check('desktop', join(app, 'Contents/Resources/app'), executable);
      await checkDesktopWindow(executable, version);
      results.push({ ...runtime, arch, verifiedArchive: true, windowLaunched: true });
    } else {
      results.push({ kind: 'desktop', arch, version, verifiedArchive: true, windowLaunched: false });
    }
  }
  return results;
}

try {
  const results = process.argv[2] === '--window' ? [
    await checkDesktopWindow(resolve(process.argv[3]), JSON.parse(await readFile(join(root, 'package.json'), 'utf8')).version),
  ] : mac ? await checkMacPackages() : [
    await check('desktop', join(desktop, 'resources/app'), join(desktop, win ? 'AIDC Studio.exe' : 'AIDC Studio')),
  ];
  console.log(JSON.stringify({platform: process.platform, passed: true, results, logs: temporary}, null, 2));
} catch (error) {
  console.error(error);
  console.error(`Package logs: ${temporary}`);
  process.exitCode = 1;
}
