import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Project } from '../../../packages/core/src/index.ts';
import { buildServer } from '../src/app.ts';

// The gates of the API — the shared secret, the LAN rule of the AI routes, the advisory project lock on the catalog library, the
// operations project-id check — decided by comparing the raw text of the request's URL with a prefix. The router resolves
// percent-encoding when it matches a route: `/api/%6C%6Cm/settings` and `/%61pi/llm/settings` are dispatched to
// `/api/llm/settings`, and the gates, reading the raw text, did not recognise them. Measured before this was seen to, from
// another machine on the LAN and without the shared secret, on a server shared behind one:
//   GET  /%61pi/projects            200   the project list
//   GET  /%61pi/llm/settings        200
//   PUT  /api/catalog/%63ustom      200   while another editor held the project's lock (the plain path: 423)
const LAN = { remoteAddress: '192.168.1.25' };
const HOST = { host: '192.168.1.10:8787' };
const SECRET = 'lan-secret-7';
const options = (dir: string) => ({ dataDir: join(dir, 'projects'), catalogDir: join(dir, 'catalog'), webDist: join(dir, 'no-dist'), logger: false, seed: false });

describe('the gates of the API decide on the route a request was dispatched to, not on the text of its URL', () => {
  let app: FastifyInstance;
  let dir: string;
  let project: Project;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'aidc-gates-'));
    process.env.AIDC_SHARED_SECRET = SECRET;
    app = await buildServer(options(dir));
    const created = await app.inject({ method: 'POST', url: '/api/projects', headers: { 'x-aidc-secret': SECRET }, payload: { template: 'reference', pods: 1, name: 'Gates' } });
    expect(created.statusCode).toBe(201);
    project = created.json() as Project;
  });
  afterAll(async () => {
    delete process.env.AIDC_SHARED_SECRET;
    await app.close();
    await rm(dir, { recursive: true, force: true });
  });

  it('with the server shared behind a secret, a letter of the path percent-encoded does not step around the secret', async () => {
    const paths = ['/%61pi/projects', `/%61pi/projects/${project.id}`, '/%61pi/llm/settings', '/api/%6C%6Cm/settings', '/%61pi/catalog/custom'];
    for (const url of paths) {
      const res = await app.inject({ method: 'GET', url, headers: { ...HOST, ...LAN } });
      expect(res.statusCode, url).toBe(401);
      expect(res.json(), url).toMatchObject({ sharedSecret: true });
    }
    // every letter of the prefix, a slash read out of %2F, a parameter after a semicolon, another case of hex, HEAD
    for (const [method, url] of [['GET', '/%61%70%69/projects'], ['GET', '/%61pi%2Fprojects'], ['GET', '/api/%6c%6cm/settings'], ['HEAD', '/api/%6C%6Cm/settings'], ['POST', '/%61pi/chat'], ['POST', '/api/chat;x=1'], ['PUT', '/%61pi/catalog/custom'], ['DELETE', `/%61pi/projects/${project.id}`]] as const) {
      const res = await app.inject({ method, url, headers: { ...HOST, ...LAN }, ...(method === 'POST' ? { payload: {} } : {}) });
      expect([401, 403], `${method} ${url}`).toContain(res.statusCode);
      expect(res.headers['access-control-allow-origin'], `${method} ${url}`).toBeUndefined();
    }
    // the health of the server stays public, by its own route and by the encoded path
    expect((await app.inject({ method: 'GET', url: '/%61pi/health', headers: { ...HOST, ...LAN } })).statusCode).toBe(200);
    // a cross-origin preflight of the AI routes is refused before CORS, for the encoded path too
    const foreign = { ...HOST, ...LAN, origin: 'https://unrelated.example', 'access-control-request-method': 'POST' };
    for (const url of ['/api/chat', '/%61pi/chat', '/api/%63hat']) {
      const res = await app.inject({ method: 'OPTIONS', url, headers: foreign });
      expect(res.statusCode, url).toBe(403);
      expect(res.headers['access-control-allow-origin'], url).toBeUndefined();
    }
    // the same paths with the secret reach their routes: encoding is not refused — it is just no way around the gate
    for (const url of paths) {
      const res = await app.inject({ method: 'GET', url, headers: { ...HOST, ...LAN, 'x-aidc-secret': SECRET } });
      expect(res.statusCode, url).toBe(200);
    }
    // the secret does not make a request from another origin all right: the origin is looked at for the encoded path too
    const foreignOrigin = await app.inject({ method: 'GET', url: '/%61pi/projects', headers: { ...HOST, ...LAN, 'x-aidc-secret': SECRET, origin: 'https://unrelated.example' } });
    expect(foreignOrigin.statusCode).toBe(403);
    // and what would change the data
    const gone = await app.inject({ method: 'DELETE', url: `/%61pi/projects/${project.id}`, headers: { ...HOST, ...LAN } });
    expect(gone.statusCode).toBe(401);
    const still = await app.inject({ method: 'GET', url: `/api/projects/${project.id}`, headers: { 'x-aidc-secret': SECRET } });
    expect(still.statusCode).toBe(200);
  });

  it('the advisory project lock on the catalog library holds for an encoded path', async () => {
    const locked = await app.inject({ method: 'POST', url: `/api/projects/${project.id}/lock`, headers: { 'x-aidc-secret': SECRET }, payload: { holder: 'Bob', clientId: 'gates-bob-0001' } });
    expect(locked.statusCode).toBe(200);
    const headers = { 'x-aidc-secret': SECRET, 'x-aidc-project': project.id };
    const plain = await app.inject({ method: 'PUT', url: '/api/catalog/custom', headers, payload: { items: [], cables: [] } });
    expect(plain.statusCode).toBe(423);
    const encoded = await app.inject({ method: 'PUT', url: '/api/catalog/%63ustom', headers, payload: { items: [], cables: [] } });
    expect(encoded.statusCode).toBe(423);
  });

  it('the operations routes check their project id for an encoded path too', async () => {
    const res = await app.inject({ method: 'POST', url: '/%61pi/operations/-not-an-id/runs', headers: { 'x-aidc-secret': SECRET }, payload: {} });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: 'operations-project-id' });
  });

  it('with the server shared without a secret, the AI routes stay local for an encoded path too', async () => {
    const plain = await mkdtemp(join(tmpdir(), 'aidc-gates-plain-'));
    delete process.env.AIDC_SHARED_SECRET;
    const open = await buildServer(options(plain));
    try {
      const asked = [['GET', '/api/%6C%6Cm/settings'], ['GET', '/%61pi/llm/settings'], ['POST', '/api/%63hat'], ['POST', '/api/ll%6D/test'], ['POST', '/%61pi/llm/ask']] as const;
      for (const [method, url] of asked) {
        const res = await open.inject({ method, url, headers: { ...HOST, ...LAN }, ...(method === 'POST' ? { payload: {} } : {}) });
        expect(res.statusCode, `${method} ${url}`).toBe(401);
      }
      // a page on another site, having the visitor's browser post to this server (a request that needs no preflight), is refused
      // for the encoded path too: no project is made
      const before = ((await open.inject({ method: 'GET', url: '/api/projects', headers: { 'x-aidc-secret': SECRET } })).json() as unknown[]).length;
      const forged = await open.inject({ method: 'POST', url: '/%61pi/projects', headers: { ...HOST, ...LAN, origin: 'https://evil.example', 'content-type': 'text/plain' }, payload: 'x' });
      expect(forged.statusCode).toBe(403);
      const crossSite = await open.inject({ method: 'GET', url: '/%61pi/projects', headers: { ...HOST, ...LAN, 'sec-fetch-site': 'cross-site' } });
      expect(crossSite.statusCode).toBe(403);
      const after = ((await open.inject({ method: 'GET', url: '/api/projects', headers: { 'x-aidc-secret': SECRET } })).json() as unknown[]).length;
      expect(after).toBe(before);
      // the owner's browser, on the server itself, is not asked for anything
      const local = await open.inject({ method: 'GET', url: '/api/%6C%6Cm/settings', headers: { host: '127.0.0.1:8787', remoteAddress: '127.0.0.1' } });
      expect(local.statusCode).toBe(200);
    } finally {
      await open.close();
      await rm(plain, { recursive: true, force: true });
    }
  });
});
