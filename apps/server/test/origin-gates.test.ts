import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildServer } from '../src/app.ts';

// A page open on the same computer under another port — a dev server, any local app serving HTML — is another origin. Its
// requests were let through while both it and the server were on loopback ("same-site"): CORS being off, the page could not
// read an answer, so what the allowance let through was blind requests with side effects. Measured, from
// http://localhost:3000 to http://127.0.0.1:8787, as a text/plain form submits:
//   POST /api/projects                        201   a project created
//   POST /api/projects/<id>/versions          201   a version snapshot taken
//   POST /api/inferencex/baseline/refresh     (8 fetches to the benchmark site)
//   GET  /api/settings/browse?path=/          200   the root of the file system listed (unreadable there, but asked)
// Nothing needs it: the app is served by the server itself, and in development the dev server proxies /api under its own
// origin. An origin is allowed its own requests only.
const SERVER = { remoteAddress: '127.0.0.1', host: '127.0.0.1:8787' };
/** what the browser sends for a form submitted by a page on another port of this computer */
const OTHER_PORT = { ...SERVER, origin: 'http://localhost:3000', 'sec-fetch-site': 'same-site' };
const OWN = { ...SERVER, origin: 'http://127.0.0.1:8787', 'sec-fetch-site': 'same-origin' };

describe('a page under another port of this computer', () => {
  let app: FastifyInstance;
  let dir: string;
  let fetchSpy: ReturnType<typeof vi.fn>;
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'aidc-origin-'));
    delete process.env.AIDC_SHARED_SECRET;
    fetchSpy = vi.fn(async () => new Response(JSON.stringify({ data: [] }), { status: 200, headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchSpy);
    app = await buildServer({ dataDir: join(dir, 'projects'), catalogDir: join(dir, 'catalog'), webDist: join(dir, 'no-dist'), logger: false, seed: false });
  });
  afterAll(async () => {
    vi.unstubAllGlobals();
    await app.close();
    await rm(dir, { recursive: true, force: true });
  });
  const projectCount = async () => ((await app.inject({ method: 'GET', url: '/api/projects', headers: SERVER })).json() as unknown[]).length;
  const versionCount = async (id: string) => ((await app.inject({ method: 'GET', url: `/api/projects/${id}/versions`, headers: SERVER })).json() as unknown[]).length;

  beforeEach(() => { fetchSpy.mockClear(); });

  it('makes the server do nothing: its form posts are refused, and nothing is created or fetched', async () => {
    const created = await app.inject({ method: 'POST', url: '/api/projects', headers: OWN, payload: { template: 'reference', pods: 1, name: 'Origin gates' } });
    expect(created.statusCode).toBe(201);
    const id = (created.json() as { id: string }).id;
    const projects = await projectCount();
    const versions = await versionCount(id);

    const refused = async (method: 'GET' | 'POST', url: string, payload?: string) => {
      const res = await app.inject({ method, url, headers: { ...OTHER_PORT, 'content-type': 'text/plain' }, ...(payload !== undefined ? { payload } : {}) });
      expect(res.statusCode, `${method} ${url}`).toBe(403);
      expect(res.json(), `${method} ${url}`).toMatchObject({ error: 'Cross-origin API requests are not allowed' });
      expect(res.headers['access-control-allow-origin']).toBeUndefined();
    };
    await refused('POST', '/api/projects', 'x');
    await refused('POST', `/api/projects/${id}/versions`, 'x');
    await refused('POST', '/api/inferencex/baseline/refresh', 'x');
    await refused('GET', '/api/settings/browse?path=/');
    await refused('GET', '/api/projects');

    expect(await projectCount()).toBe(projects);
    expect(await versionCount(id)).toBe(versions);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('nor one that carries the other origin without the same-site mark (a browser that sends no Sec-Fetch-*, or no browser at all)', async () => {
    const projects = await projectCount();
    for (const method of ['GET', 'POST'] as const) {
      const res = await app.inject({ method, url: '/api/projects', headers: { ...SERVER, origin: 'http://localhost:3000', 'content-type': 'text/plain' }, ...(method === 'POST' ? { payload: 'x' } : {}) });
      expect(res.statusCode, method).toBe(403);
    }
    expect(await projectCount()).toBe(projects);
  });

  it('and neither a request that carries no origin, only the same-site mark of a sibling port', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/projects', headers: { ...SERVER, 'sec-fetch-site': 'same-site', 'content-type': 'text/plain' }, payload: 'x' });
    expect(res.statusCode).toBe(403);
  });

  it('localhost and 127.0.0.1 are two origins too', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/projects', headers: { ...SERVER, origin: 'http://localhost:8787', 'sec-fetch-site': 'same-site' } });
    expect(res.statusCode).toBe(403);
  });

  it('the app, from its own origin, goes on as before — by either loopback name', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/projects', headers: OWN })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/api/projects', headers: { ...SERVER, host: 'localhost:8787', origin: 'http://localhost:8787', 'sec-fetch-site': 'same-origin' } })).statusCode).toBe(200);
    // a request with no Origin at all (not from a browser page): as before
    expect((await app.inject({ method: 'GET', url: '/api/projects', headers: SERVER })).statusCode).toBe(200);
    const saved = await app.inject({ method: 'POST', url: '/api/projects', headers: OWN, payload: { template: 'reference', pods: 1, name: 'Own origin' } });
    expect(saved.statusCode).toBe(201);
  });

  afterEach(() => { vi.stubGlobal('fetch', fetchSpy); });
});
