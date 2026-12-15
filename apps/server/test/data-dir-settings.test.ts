// Project storage settings (GET/PUT /api/settings/data-dir): the stored override, its precedence below
// AIDC_DATA_DIR, validation, and the loopback/secret write gate.
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildServer } from '../src/app.ts';
import { readDataDirOverride } from '../src/paths.ts';

let app: FastifyInstance;
let dir: string;
let overrideFile: string;
const prevDataDir = process.env.AIDC_DATA_DIR;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'aidc-datadir-'));
  overrideFile = join(dir, 'settings', 'data-dir.json');
  delete process.env.AIDC_DATA_DIR;
  app = await buildServer({ dataDir: join(dir, 'projects'), dataDirOverrideFile: overrideFile, webDist: join(dir, 'no-dist'), logger: false, seed: false });
});

afterAll(async () => {
  await app.close();
  await rm(dir, { recursive: true, force: true });
  if (prevDataDir !== undefined) process.env.AIDC_DATA_DIR = prevDataDir;
  else delete process.env.AIDC_DATA_DIR;
});

describe('GET /api/settings/data-dir', () => {
  it('reports the effective data dir, its source and whether the shell auto-restarts', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/settings/data-dir' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.dataDir).toBe(join(dir, 'projects'));
    expect(body.source).toBe('option'); // injected via buildServer options (tests / embedding)
    expect(body.override).toBeNull();
    expect(body.overrideFile).toBe(overrideFile);
    expect(body.envSet).toBe(false);
    expect(body.autoRestart).toBe(false);
  });
});

describe('PUT /api/settings/data-dir', () => {
  it('stores an absolute path atomically and flags the pending restart', async () => {
    const next = join(dir, 'moved-projects');
    const res = await app.inject({ method: 'PUT', url: '/api/settings/data-dir', payload: { dataDir: next } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ ok: true, dataDir: next, restartRequired: true, envPrecedence: false });
    const file = JSON.parse(await readFile(overrideFile, 'utf8'));
    expect(file.dataDir).toBe(next);
    expect(typeof file.updatedAt).toBe('string');
    const get = (await app.inject({ method: 'GET', url: '/api/settings/data-dir' })).json();
    expect(get.override).toBe(next);
    // the running server keeps its store until restart
    expect(get.dataDir).toBe(join(dir, 'projects'));
  });

  it('rejects relative paths, non-strings and non-creatable folders', async () => {
    expect((await app.inject({ method: 'PUT', url: '/api/settings/data-dir', payload: { dataDir: 'relative/path' } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'PUT', url: '/api/settings/data-dir', payload: { dataDir: 42 } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'PUT', url: '/api/settings/data-dir', payload: { dataDir: '' } })).json().cleared).toBe(true);
    // a path blocked by an existing regular file cannot become the project store
    await writeFile(join(dir, 'blocker'), 'x');
    expect((await app.inject({ method: 'PUT', url: '/api/settings/data-dir', payload: { dataDir: join(dir, 'blocker', 'projects') } })).statusCode).toBe(400);
  });

  // as root the permission of a folder does not apply
  it.skipIf(process.getuid?.() === 0)('rejects a folder that exists but cannot be written to — the store would only have failed after the restart', async () => {
    const locked = join(dir, 'locked');
    await mkdir(locked);
    await chmod(locked, 0o500); // can be read and entered, not written
    try {
      const res = await app.inject({ method: 'PUT', url: '/api/settings/data-dir', payload: { dataDir: locked } });
      expect(res.statusCode).toBe(400);
      expect(res.json().error).toMatch(/cannot write/);
      // the setting was not stored, and the folder was left as it was
      expect(readDataDirOverride(overrideFile)).not.toBe(locked);
      expect(await readdir(locked)).toEqual([]);
    } finally { await chmod(locked, 0o700); }
  });

  it('accepts a folder the server can write to, and leaves nothing behind in it', async () => {
    const open = join(dir, 'open-projects');
    await mkdir(open);
    const res = await app.inject({ method: 'PUT', url: '/api/settings/data-dir', payload: { dataDir: open } });
    expect(res.statusCode).toBe(200);
    expect(readDataDirOverride(overrideFile)).toBe(open);
    expect(await readdir(open)).toEqual([]);
  });

  it('null removes the override (reset to the deployment default)', async () => {
    await app.inject({ method: 'PUT', url: '/api/settings/data-dir', payload: { dataDir: join(dir, 'a') } });
    const res = await app.inject({ method: 'PUT', url: '/api/settings/data-dir', payload: { dataDir: null } });
    expect(res.json()).toMatchObject({ ok: true, cleared: true, restartRequired: true });
    expect((await app.inject({ method: 'GET', url: '/api/settings/data-dir' })).json().override).toBeNull();
  });

  it('reports env precedence instead of silently ignoring the setting', async () => {
    process.env.AIDC_DATA_DIR = join(dir, 'env-projects');
    try {
      const res = await app.inject({ method: 'PUT', url: '/api/settings/data-dir', payload: { dataDir: join(dir, 'b') } });
      expect(res.statusCode).toBe(200);
      expect(res.json().envPrecedence).toBe(true);
      expect((await app.inject({ method: 'GET', url: '/api/settings/data-dir' })).json().envSet).toBe(true);
    } finally {
      delete process.env.AIDC_DATA_DIR;
    }
  });
});

describe('GET /api/settings/browse (folder picker)', () => {
  it('lists directories one level at a time — files and dot-folders stay private', async () => {
    const root = await mkdtemp(join(tmpdir(), 'aidc-browse-'));
    try {
      await mkdir(join(root, 'alpha'));
      await mkdir(join(root, 'alpha', 'beta'));
      await mkdir(join(root, '.hidden'));
      await writeFile(join(root, 'afile.txt'), 'x');
      const res = await app.inject({ method: 'GET', url: `/api/settings/browse?path=${encodeURIComponent(root)}` });
      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.path).toBe(root);
      expect(body.parent).toBe(dirname(root));
      expect(body.dirs).toEqual([{ name: 'alpha', path: join(root, 'alpha') }]);
      const down = await app.inject({ method: 'GET', url: `/api/settings/browse?path=${encodeURIComponent(join(root, 'alpha'))}` });
      expect(down.json().dirs).toEqual([{ name: 'beta', path: join(root, 'alpha', 'beta') }]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('rejects relative and missing paths; defaults to the server user home folder', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/settings/browse?path=relative' })).statusCode).toBe(400);
    expect((await app.inject({ method: 'GET', url: `/api/settings/browse?path=${encodeURIComponent(join(tmpdir(), 'aidc-no-such-9f3'))}` })).statusCode).toBe(400);
    const home = await app.inject({ method: 'GET', url: '/api/settings/browse' });
    expect(home.statusCode).toBe(200);
    expect(home.json().path).toBe(homedir());
  });

  it('blocks proxied loopback bypass, cross-origin API calls, DNS rebinding hosts, Windows device IDs, and prototype preset names', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/settings/browse', headers: { 'x-forwarded-for': '203.0.113.7' } })).statusCode).toBe(403);
    expect((await app.inject({ method: 'PUT', url: '/api/settings/data-dir', headers: { forwarded: 'for=203.0.113.7' }, payload: { dataDir: null } })).statusCode).toBe(403);

    const cross = await app.inject({ method: 'GET', url: '/api/projects', headers: { host: '127.0.0.1:8787', origin: 'https://evil.example' } });
    expect(cross.statusCode).toBe(403);
    expect(cross.headers['access-control-allow-origin']).toBeUndefined();

    const rebind = await app.inject({ method: 'GET', url: '/api/projects', headers: { host: 'rebind.example' } });
    expect(rebind.statusCode).toBe(403);

    // another port of this computer is another origin too (origin-gates.test.ts)
    const otherPort = await app.inject({ method: 'GET', url: '/api/projects', headers: { host: '127.0.0.1:8787', origin: 'http://localhost:5173', 'sec-fetch-site': 'same-site' } });
    expect(otherPort.statusCode).toBe(403);

    expect((await app.inject({ method: 'GET', url: '/api/projects/CON' })).statusCode).toBe(400);
    expect((await app.inject({ method: 'GET', url: '/api/projects/nul.1' })).statusCode).toBe(400);
    expect((await app.inject({ method: 'GET', url: '/api/inferencex/benchmarks?presetId=constructor' })).statusCode).toBe(400);
  });
});

describe('readDataDirOverride (paths.ts)', () => {
  it('accepts only absolute paths from a well-formed file; absent / invalid / relative are ignored', async () => {
    const f = join(dir, 'settings', 'case.json');
    const write = async (content: string) => {
      await mkdir(join(dir, 'settings'), { recursive: true });
      await writeFile(f, content);
    };
    await write(JSON.stringify({ dataDir: '/srv/aidc/projects' }));
    expect(readDataDirOverride(f)).toBe('/srv/aidc/projects');
    await write(JSON.stringify({ dataDir: 'relative' }));
    expect(readDataDirOverride(f)).toBeUndefined();
    await write('{ not json');
    expect(readDataDirOverride(f)).toBeUndefined();
    expect(readDataDirOverride(join(dir, 'settings', 'missing.json'))).toBeUndefined();
  });
});
