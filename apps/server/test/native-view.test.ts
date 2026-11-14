import { afterEach, expect, it } from 'vitest';
import Fastify from 'fastify';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { registerNativeViewRoutes } from '../src/nativeView.ts';
import { projectReviewRecipe } from '@aidc/core';

const cleanups: (() => Promise<unknown>)[] = [];
afterEach(async () => { for (const fn of cleanups.splice(0).reverse()) await fn(); });

function scene(change: (gltf: any) => void = () => {}) {
  const review = projectReviewRecipe({ position: [2, 1.7, -2], target: [4, 1.7, -2], verticalFovDeg: 45 }, 640, 480, { preset: 'balanced', detailed: true, resolution: 1, adaptive: false, ao: true, shadows: 2048 }, 1, { id: 'p1', hallId: 'h1', hallName: 'Hall', revision: 'r1', bounds: { width: 10, depth: 8, height: 4 } });
  const gltf: any = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0, extras: { aidcReview: review } }], meshes: [{ primitives: [] }] };
  change(gltf);
  const json = Buffer.from(JSON.stringify(gltf)), size = Math.ceil(json.length / 4) * 4, bytes = Buffer.alloc(20 + size, 32);
  bytes.writeUInt32LE(0x46546c67, 0); bytes.writeUInt32LE(2, 4); bytes.writeUInt32LE(bytes.length, 8); bytes.writeUInt32LE(size, 12); bytes.writeUInt32LE(0x4e4f534a, 16); json.copy(bytes, 20);
  return bytes;
}

async function fixture(mode = 'ready', timeout = 3000) {
  const dir = await mkdtemp(join(tmpdir(), 'aidc-native-'));
  cleanups.push(() => rm(dir, { recursive: true, force: true }));
  const projectDir = join(dir, 'engine'); await mkdir(projectDir); await writeFile(join(projectDir, 'fidelity.tscn'), 'test');
  const script = join(dir, 'engine.mjs');
  await writeFile(script, `import {readFileSync,writeFileSync,renameSync,existsSync} from 'node:fs';import{createHash}from'node:crypto';
const arg=k=>process.argv.find(s=>s.startsWith('--'+k+'='))?.split('=').slice(1).join('=');
if('${mode}'!=='timeout')setTimeout(()=>{const sha=createHash('sha256').update(readFileSync(arg('handoff'))).digest('hex');const state={schema:'aidc.native-state/1',sessionId:arg('bridge-session'),sourceSha256:'${mode}'==='wrong-source'?'wrong':sha,phase:'ready',rendered:true,renderer:'forward_plus',adapter:'Test renderer'};writeFileSync(arg('bridge-state')+'.tmp',JSON.stringify(state));renameSync(arg('bridge-state')+'.tmp',arg('bridge-state'));},200);
setInterval(()=>{if(existsSync(arg('bridge-control'))){try{if(JSON.parse(readFileSync(arg('bridge-control'),'utf8')).kind==='close')process.exit(0);}catch{}}},20);`);
  const app = Fastify(); cleanups.push(() => app.close());
  await registerNativeViewRoutes(app, { dataDir: dir, templatesRoot: dir }, { engine: process.execPath, engineArgs: [script], projectDir, startupTimeoutMs: timeout });
  await app.ready();
  const open = (payload = scene(), url = '/api/native-view/sessions') => app.inject({ method: 'POST', url, headers: { host: 'localhost', 'content-type': 'application/octet-stream' }, payload });
  const get = (id: string) => app.inject({ method: 'GET', url: `/api/native-view/sessions/${id}`, headers: { host: 'localhost' } });
  const control = (id: string, kind: string) => app.inject({ method: 'POST', url: `/api/native-view/sessions/${id}/control`, headers: { host: 'localhost' }, payload: { kind } });
  const wait = async (id: string, phase: string) => {
    for (let i = 0; i < 100; i++) { const response = await get(id); if (response.json().phase === phase) return response.json(); await new Promise(r => setTimeout(r, 25)); }
    throw new Error(`No ${phase}: ${(await get(id)).body}`);
  };
  return { app, dir, open, get, control, wait };
}

it('requires the local app origin and never exposes an executable launch to LAN or remote sites', async () => {
  const { app } = await fixture();
  for (const extra of [{ remoteAddress: '192.0.2.4' }, { headers: { host: 'localhost', origin: 'https://attacker.example' } }, { headers: { host: 'rebind.example' } }]) {
    const response = await app.inject({ method: 'GET', url: '/api/native-view', headers: { host: 'localhost' }, ...extra });
    expect(response.statusCode).toBe(403);
  }
  expect((await app.inject({ method: 'GET', url: '/api/native-view', headers: { host: 'localhost', origin: 'http://localhost:5173' } })).json().available).toBe(true);
});

it('waits for exact scene identity, then supports stale, single-owner and graceful close states', async () => {
  const { open, get, control, wait, dir } = await fixture();
  const response = await open(); expect(response.statusCode).toBe(202);
  const start = response.json(); expect(start.phase).toBe('starting'); expect(start.adapter).toBeUndefined();
  expect((await get(start.id)).json().phase).toBe('starting');
  expect((await open()).statusCode).toBe(409);
  expect(await wait(start.id, 'ready')).toMatchObject({ sourceSha256: start.sourceSha256, adapter: 'Test renderer' });
  expect((await control(start.id, 'stale')).json().phase).toBe('stale');
  expect((await get(start.id)).json().phase).toBe('stale');
  const command = JSON.parse(await readFile(join(dir, '.native-view', start.id, 'control.json'), 'utf8'));
  expect(command).toMatchObject({ sessionId: start.id, sequence: 1, kind: 'stale' });
  expect((await control(start.id, 'close')).json().phase).toBe('closing');
  expect((await wait(start.id, 'closed')).error).toBeUndefined();
});

it('rejects malformed, external and low-detail snapshots and invalid rendering options before launch', async () => {
  const { open } = await fixture();
  for (const bytes of [Buffer.from('invalid'), scene(g => { g.buffers = [{ uri: '../outside.bin' }]; }), scene(g => { g.nodes[0].extras.aidcReview.quality.detailed = false; })]) expect((await open(bytes)).statusCode).toBe(400);
  expect((await open(scene(), '/api/native-view/sessions?scale=4')).statusCode).toBe(400);
});

it('rejects a ready message from the wrong scene and terminates that owned process', async () => {
  const { open, wait } = await fixture('wrong-source');
  const { id } = (await open()).json();
  expect((await wait(id, 'error')).error).toMatch(/identity mismatch/);
});

it('reports a startup timeout as an error rather than treating a running PID as a rendered view', async () => {
  const { open, wait } = await fixture('timeout', 350);
  const { id } = (await open()).json();
  expect((await wait(id, 'error')).error).toMatch(/startup deadline/);
});

it('accepts ordered binary parts and starts only after the complete source hash agrees', async () => {
  const { app, wait } = await fixture();
  const bytes = scene(), sha256 = createHash('sha256').update(bytes).digest('hex');
  const created = await app.inject({ method: 'POST', url: '/api/native-view/uploads', payload: { byteLength: bytes.length, sha256 } });
  expect(created.statusCode).toBe(201);
  const path = `/api/native-view/uploads/${created.json().id}`;
  const part = (offset: number, payload: Buffer) => app.inject({ method: 'PUT', url: `${path}?offset=${offset}`, headers: { 'content-type': 'application/octet-stream' }, payload });
  expect((await app.inject({ method: 'POST', url: `${path}/open` })).statusCode).toBe(409);
  const middle = Math.floor(bytes.length / 2);
  expect((await part(1, bytes.subarray(0, middle))).statusCode).toBe(409);
  expect((await part(0, bytes.subarray(0, middle))).json().offset).toBe(middle);
  expect((await part(0, bytes.subarray(0, middle))).statusCode).toBe(409);
  expect((await part(middle, bytes.subarray(middle))).json().offset).toBe(bytes.length);
  const opened = await app.inject({ method: 'POST', url: `${path}/open` });
  expect(opened.statusCode).toBe(202);
  expect((await wait(opened.json().id, 'ready')).sourceSha256).toBe(sha256);
  expect((await app.inject({ method: 'POST', url: `${path}/open` })).statusCode).toBe(404);
});

it('rejects a corrupted completed transfer and removes cancelled partial transfers', async () => {
  const { app, dir } = await fixture();
  const bytes = scene();
  const created = await app.inject({ method: 'POST', url: '/api/native-view/uploads', payload: { byteLength: bytes.length, sha256: '0'.repeat(64) } });
  const id = created.json().id, path = `/api/native-view/uploads/${id}`;
  await app.inject({ method: 'PUT', url: `${path}?offset=0`, headers: { 'content-type': 'application/octet-stream' }, payload: bytes });
  expect((await app.inject({ method: 'POST', url: `${path}/open` })).statusCode).toBe(400);
  await expect(readFile(join(dir, '.native-view', `.upload-${id}.glb`))).rejects.toMatchObject({ code: 'ENOENT' });
  const pending = (await app.inject({ method: 'POST', url: '/api/native-view/uploads', payload: { byteLength: bytes.length, sha256: '0'.repeat(64) } })).json().id;
  expect((await app.inject({ method: 'DELETE', url: `/api/native-view/uploads/${pending}` })).json().cancelled).toBe(true);
  await expect(readFile(join(dir, '.native-view', `.upload-${pending}.glb`))).rejects.toMatchObject({ code: 'ENOENT' });
  expect((await app.inject({ method: 'GET', url: '/api/native-view' })).json().active).toEqual([]);
});
