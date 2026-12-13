#!/usr/bin/env node
/** Exercise the compiled server from each native package, using isolated temporary project data. */
import assert from 'node:assert/strict';
import {spawn, spawnSync} from 'node:child_process';
import {mkdtemp, readFile, writeFile} from 'node:fs/promises';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const temporary = await mkdtemp(join(tmpdir(), 'aidc-release-smoke-'));
const win = process.platform === 'win32';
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
    env: {...process.env, ...(kind === 'desktop' ? {ELECTRON_RUN_AS_NODE: '1'} : {}),
      HOST: '127.0.0.1', PORT: String(port), AIDC_OPEN: '', AIDC_SEED: '1',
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

try {
  const results = [];
  results.push(await check('server', join(root, '.release/aidc-studio'), process.execPath));
  results.push(await check('desktop', join(desktop, 'resources/app'), join(desktop, win ? 'AIDC Studio.exe' : 'AIDC Studio')));
  console.log(JSON.stringify({platform: process.platform, passed: true, results, logs: temporary}, null, 2));
} catch (error) {
  console.error(error);
  console.error(`Package logs: ${temporary}`);
  process.exitCode = 1;
}
