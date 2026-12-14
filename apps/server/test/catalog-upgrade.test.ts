import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { builtinCatalog, createReferenceProject, type CatalogItem, type Project } from '../../../packages/core/src/index.ts';
import { buildServer } from '../src/app.ts';

// Measured before this was seen to: `store.read` and `readVersion` called `upgradeProject` outside `withCatalog`.
// For a legacy project without `standards` whose placed compute racks live in the server library (not built-in),
// `inferProfile` called `resolveCatalog(p)` without the server library, failed to resolve the racks, and inferred
// `rackForm: 'mixed', liquid.connector: 'none'` instead of the library rack's actual standards profile.
let app: FastifyInstance;
let dir: string;
const libRackId = 'lib-orw-upgrade-rack';

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'aidc-catalog-upgrade-'));
  app = await buildServer({ dataDir: join(dir, 'projects'), catalogDir: join(dir, 'catalog'), webDist: join(dir, 'no-dist'), logger: false, seed: false });
  const all = (await app.inject({ method: 'GET', url: '/api/catalog' })).json() as { items: CatalogItem[] };
  const base = all.items.find((i) => i.category === 'gpu-rack' && (i.cooling?.liquidFraction ?? 0) >= 0.5)!;
  const libRack: CatalogItem = {
    ...base,
    id: libRackId,
    name: 'Library ORW Liquid Rack',
    source: 'user',
    origin: undefined,
    formFactor: { ...(base.formFactor ?? { unitPitchMm: 48 }), rack: 'orw' },
    cooling: { ...base.cooling!, liquidFraction: 0.9 },
    compute: { ...base.compute!, scaleUp: { kind: 'ualink', domainSize: 64, gbpsPerGpu: 800 } },
  };
  const put = await app.inject({ method: 'PUT', url: '/api/catalog/custom', payload: { items: [libRack], cables: [] } });
  expect(put.statusCode).toBe(200);
});

afterAll(async () => {
  await app.close();
  await rm(dir, { recursive: true, force: true });
});

describe('upgradeProject runs with the server catalog library active', () => {
  it('store.read (GET /api/projects/:id) infers standards from a server-library rack', async () => {
    const { project } = createReferenceProject({ pods: 1 });
    const legacy = structuredClone(project);
    legacy.id = 'legacy-lib-rack';
    legacy.name = 'Legacy Library Rack';
    delete legacy.standards;
    const refGpuIds = new Set(project.equipment.filter((e) => builtinCatalog().items.get(e.catalogId)?.category === 'gpu-rack').map((e) => e.id));
    legacy.equipment = structuredClone(project.equipment).map((e) => (refGpuIds.has(e.id) ? { ...e, catalogId: libRackId } : e));
    expect(legacy.equipment.some((e) => e.catalogId === libRackId)).toBe(true);

    await writeFile(join(dir, 'projects', `${legacy.id}.json`), JSON.stringify(legacy, null, 2));

    const res = await app.inject({ method: 'GET', url: `/api/projects/${legacy.id}` });
    expect(res.statusCode).toBe(200);
    const loaded = res.json() as Project;
    expect(loaded.standards?.rackForm).toBe('orw');
    expect(loaded.standards?.rackPower).toBe('dc-busbar-50v-hpr');
    expect(loaded.standards?.liquid.connector).not.toBe('none');
  });

  it('readVersion (GET /api/projects/:id/versions/:vid) infers standards from a server-library rack', async () => {
    // create a snapshot of the project and strip `standards` from the stored snapshot file to simulate a legacy snapshot
    const snap = await app.inject({ method: 'POST', url: '/api/projects/legacy-lib-rack/versions', payload: { note: 'legacy snap' } });
    expect(snap.statusCode).toBe(201);
    const vid = (snap.json() as { id: string }).id;
    const snapFile = join(dir, 'projects', 'legacy-lib-rack.versions', `${vid}.json`);
    const raw = JSON.parse(await (await import('node:fs/promises')).readFile(snapFile, 'utf8')) as Project;
    delete raw.standards;
    await writeFile(snapFile, JSON.stringify(raw, null, 2));

    const getSnap = await app.inject({ method: 'GET', url: `/api/projects/legacy-lib-rack/versions/${vid}` });
    expect(getSnap.statusCode).toBe(200);
    const loaded = getSnap.json() as Project;
    expect(loaded.standards?.rackForm).toBe('orw');
    expect(loaded.standards?.rackPower).toBe('dc-busbar-50v-hpr');
    expect(loaded.standards?.liquid.connector).not.toBe('none');
  });
});
