import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CatalogItem } from '../../../packages/core/src/index.ts';
import { buildServer } from '../src/app.ts';

// The library is one file for everyone, and a save replaces it whole. Nothing said what a save replaced: two people editing
// it — or one editing it while another had edits made offline — the later save took the other's entries away, and neither
// was told. The library has a revision now (a digest of its content, in the GET body and its ETag). A save that is made on
// a revision no longer current is refused with 412 and the current library, to be merged with and saved again. A save made
// without a condition is made as before.
let app: FastifyInstance;
let dir: string;
const url = '/api/catalog/custom';
type Library = { items: CatalogItem[]; cables: unknown[]; revision: string };
const get = async (): Promise<Library> => (await app.inject({ method: 'GET', url })).json();
const ids = (lib: { items: { id: string }[] }) => lib.items.map((item) => item.id);
let proto: CatalogItem;
let cable: object;
const item = (id: string): CatalogItem => ({ ...proto, id, name: `Item ${id}`, source: 'user', origin: undefined as never });

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'aidc-catalog-revision-'));
  app = await buildServer({ dataDir: join(dir, 'projects'), catalogDir: join(dir, 'catalog'), webDist: join(dir, 'no-dist'), logger: false, seed: false });
  const all = (await app.inject({ method: 'GET', url: '/api/catalog' })).json() as { items: CatalogItem[]; cables: { id: string }[] };
  proto = all.items.find((i) => i.id === 'amd-mi355x-dlc-4x')!;
  cable = { ...all.cables[0], id: 'revision-test-cable' };
});
afterAll(async () => {
  await app.close();
  await rm(dir, { recursive: true, force: true });
});

describe('the revision of the library (GET/PUT /api/catalog/custom)', () => {
  it('is in the GET body and its ETag, and changes with the content', async () => {
    const first = await get();
    expect(first.revision).toMatch(/^[0-9a-f]{24}$/);
    expect((await app.inject({ method: 'GET', url })).headers.etag).toBe(`"${first.revision}"`);
    const put = await app.inject({ method: 'PUT', url, payload: { items: [item('base')], cables: [] } });
    expect(put.statusCode).toBe(200);
    const saved = put.json() as Library;
    expect(saved.revision).toMatch(/^[0-9a-f]{24}$/);
    expect(saved.revision).not.toBe(first.revision);
    expect(put.headers.etag).toBe(`"${saved.revision}"`);
    expect((await get()).revision).toBe(saved.revision);
    // cables count too
    const withCable = await app.inject({ method: 'PUT', url, payload: { items: [item('base')], cables: [cable] } });
    expect(withCable.json().revision).not.toBe(saved.revision);
  });

  it('a save on a revision that is no longer current is refused, with the current library', async () => {
    // two people load the same library
    const loaded = await get();
    // the first adds an entry
    const first = await app.inject({ method: 'PUT', url, headers: { 'if-match': `"${loaded.revision}"` }, payload: { items: [...loaded.items, item('first')] } });
    expect(first.statusCode).toBe(200);
    // the second, on what they loaded, adds theirs: it would have replaced the first's library
    const second = await app.inject({ method: 'PUT', url, headers: { 'if-match': `"${loaded.revision}"` }, payload: { items: [...loaded.items, item('second')] } });
    expect(second.statusCode).toBe(412);
    const refused = second.json();
    expect(refused.error).toMatch(/changed since your base revision/);
    expect(refused.revision).toBe(first.json().revision);
    expect(ids(refused)).toEqual(['base', 'first']);
    // nothing of the first's is gone
    expect(ids(await get())).toEqual(['base', 'first']);
    // the second merges and saves on the current revision: both are in
    const merged = await app.inject({ method: 'PUT', url, headers: { 'if-match': `"${refused.revision}"` }, payload: { items: [...refused.items, item('second')] } });
    expect(merged.statusCode).toBe(200);
    expect(ids(await get())).toEqual(['base', 'first', 'second']);
  });

  it('a save made without a condition, or on any version, is made as before', async () => {
    expect((await app.inject({ method: 'PUT', url, payload: { items: [item('any-1')], cables: [] } })).statusCode).toBe(200);
    expect(ids(await get())).toEqual(['any-1']);
    expect((await app.inject({ method: 'PUT', url, headers: { 'if-match': '*' }, payload: { items: [item('any-2')], cables: [] } })).statusCode).toBe(200);
    expect(ids(await get())).toEqual(['any-2']);
    expect((await app.inject({ method: 'PUT', url, headers: { 'if-match': '"0123456789abcdef01234567"' }, payload: { items: [item('never')], cables: [] } })).statusCode).toBe(412);
    expect(ids(await get())).toEqual(['any-2']);
  });

  // a digest of the content, not a timestamp written at each save: a file changed by hand, or by another tool, is a new revision too
  it('is the same after a restart, and other once the file was changed by hand', async () => {
    const restart = async () => {
      await app.close();
      app = await buildServer({ dataDir: join(dir, 'projects'), catalogDir: join(dir, 'catalog'), webDist: join(dir, 'no-dist'), logger: false, seed: false });
    };
    const before = await get();
    await restart();
    expect((await get()).revision).toBe(before.revision);
    const file = join(dir, 'catalog', 'custom.json');
    const byHand = JSON.parse(await readFile(file, 'utf8')) as { items: CatalogItem[] };
    byHand.items[0].name = 'Changed by hand';
    await writeFile(file, JSON.stringify(byHand, null, 2));
    await restart();
    expect((await get()).revision).not.toBe(before.revision);
    expect((await get()).items[0].name).toBe('Changed by hand');
  });
});
