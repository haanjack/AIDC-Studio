import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { findCatalogItem, type CatalogItem } from '../../../packages/core/src/index.ts';
import { buildServer } from '../src/app.ts';

const item = (id: string): CatalogItem => ({ ...structuredClone(findCatalogItem('cpu-rack-2s-20')!), id, name: id });
const ids = async (file: string) => (JSON.parse(await readFile(file, 'utf8')) as { items: CatalogItem[] }).items.map((entry) => entry.id);

// Measured before this was seen to. custom.json held two good items and one bad one. At startup the server dropped the whole
// library and logged a warning. GET /api/catalog/custom answered 200 with an empty library and nothing the matter, and a
// client cached that. When a user then added one item, PUT wrote the file with that item alone: the two good ones were gone.
describe('a custom.json that is not a library', () => {
  let dir: string;
  let catalogDir: string;
  let running: FastifyInstance | undefined;
  const start = async () => {
    await running?.close();
    running = await buildServer({ dataDir: join(dir, 'projects'), catalogDir, webDist: join(dir, 'no-dist'), logger: false, seed: false });
    return running;
  };
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'aidc-catalog-load-'));
    catalogDir = join(dir, 'catalog');
    await mkdir(catalogDir, { recursive: true });
  });
  afterAll(async () => {
    await running?.close();
    await rm(dir, { recursive: true, force: true });
  });

  it('is said of: the library is empty, and why', async () => {
    await writeFile(join(catalogDir, 'custom.json'), JSON.stringify({ items: [item('good-1'), item('good-2'), { ...item('one-bad-item'), dims: { w: 0, d: 1.2, h: 2.2 } }], cables: [] }));
    const body = (await (await start()).inject({ method: 'GET', url: '/api/catalog/custom' })).json() as { items: unknown[]; loadError?: string[] };
    expect(body.items).toEqual([]);
    expect(body.loadError?.join('\n')).toMatch(/items\[2\]\.dims/);
  });

  it('is copied aside before it is replaced, so that what was good in it is not lost', async () => {
    const saved = await running!.inject({ method: 'PUT', url: '/api/catalog/custom', payload: { items: [item('new-item-3')], cables: [] } });
    expect(saved.statusCode).toBe(200);
    const { setAside } = saved.json() as { setAside?: string };
    expect(setAside).toMatch(/custom\.corrupt-[0-9TZ]+\.json$/);
    expect(await ids(join(catalogDir, 'custom.json'))).toEqual(['new-item-3']);
    expect(await ids(setAside!)).toEqual(['good-1', 'good-2', 'one-bad-item']);
    // and said of no more
    const again = (await running!.inject({ method: 'GET', url: '/api/catalog/custom' })).json() as { loadError?: string[] };
    expect(again.loadError).toBeUndefined();
  });

  it('a library that loads is not copied aside', async () => {
    await writeFile(join(catalogDir, 'custom.json'), JSON.stringify({ items: [item('good-1')], cables: [] }));
    const other = await start();
    expect(((await other.inject({ method: 'GET', url: '/api/catalog/custom' })).json() as { loadError?: string[] }).loadError).toBeUndefined();
    const saved = await other.inject({ method: 'PUT', url: '/api/catalog/custom', payload: { items: [item('good-2')], cables: [] } });
    expect((saved.json() as { setAside?: string }).setAside).toBeUndefined();
    // one copy aside, the one from before, and no other
    expect((await readdir(catalogDir)).filter((name) => name.includes('corrupt'))).toHaveLength(1);
  });
});
