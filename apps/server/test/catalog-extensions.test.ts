import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { findCatalogItem, type Project } from '../../../packages/core/src/index.ts';
import { buildServer } from '../src/app.ts';
import { projectCatalogImageErrors as extensionErrors } from '../src/catalogStore.ts';

// A project may extend the catalog. An extension takes the place of the item with the same id, whole. Measured before this:
// a project saved with { id: 'nvidia-gb300-nvl72' } among its extensions — no category, no dims — took the built-in rack's
// place; its summary and its analysis answered 500, and the project list left the project out. Nothing had checked it.
describe("what a project may carry as catalog extensions", () => {
  // What older files carry of an item: analysis reads these of every item, and nothing else for certain.
  const older = { id: 'custom-rack-1', category: 'gpu-rack', name: 'Custom rack', dims: { w: .6, d: 1.2, h: 2.2 } };

  it('an item without what analysis reads of every item is refused', () => {
    const errors = extensionErrors({ catalogExtensions: [{ id: 'nvidia-gb300-nvl72' }] });
    expect(errors).toHaveLength(3);
    expect(errors.join('\n')).toMatch(/\.category:/);
    expect(errors.join('\n')).toMatch(/\.name:/);
    expect(errors.join('\n')).toMatch(/\.dims:/);
    expect(extensionErrors({ catalogExtensions: [{ ...older, dims: { w: 0, d: 1.2, h: 2.2 } }] })).toEqual(['catalogExtensions[0].dims: w/d/h must be positive numbers ≤ 100']);
    expect(extensionErrors({ catalogExtensions: [{ ...older, category: '' }] })).toEqual(['catalogExtensions[0].category: required']);
  });

  it("an older file's item, with what analysis reads, is not refused for what it never had", () => {
    expect(extensionErrors({ catalogExtensions: [older] })).toEqual([]);
    expect(extensionErrors({ catalogExtensions: [structuredClone(findRack())] })).toEqual([]);
  });

  it('a field that is there and malformed is refused', () => {
    expect(extensionErrors({ catalogExtensions: [{ ...older, power: { nameplateKW: 'x' } }] })).toEqual([expect.stringMatching(/^catalogExtensions\[0\]\.power: nameplateKW\/typicalKW/)]);
    expect(extensionErrors({ catalogExtensions: [{ ...older, cooling: { liquidFraction: 5 } }] }).sort()).toEqual(['catalogExtensions[0].cooling.liquidFraction: 0..1', 'catalogExtensions[0].cooling: airflowM3s/liquidFlowLpm/maxInletC required']);
    expect(extensionErrors({ catalogExtensions: [{ ...older, asset: { color: 'red' } }] })).toEqual(['catalogExtensions[0].asset.color: expected #RRGGBB']);
    expect(extensionErrors({ catalogExtensions: [older, { ...older, compute: { gpus: -1 } }] })).toHaveLength(3);   // compute twice over, and the id twice
  });

  it('the same id twice, and too many', () => {
    expect(extensionErrors({ catalogExtensions: [older, older] })).toEqual(['catalogExtensions[1].id: custom-rack-1 twice']);
    expect(extensionErrors({ catalogExtensions: 'no' })).toEqual(['catalogExtensions: must be an array']);
    expect(extensionErrors({ catalogExtensions: [null] })).toEqual(['catalogExtensions[0]: not an object']);
    expect(extensionErrors({ catalogExtensions: Array(2001).fill(older) })).toEqual(['catalogExtensions: at most 2000 entries allowed']);
    expect(extensionErrors({ cableExtensions: Array(501).fill({}) })).toEqual(['cableExtensions: at most 500 entries allowed']);
  });

  it('cable extensions likewise', () => {
    const errors = extensionErrors({ cableExtensions: [{ id: 'fibre-1' }] });
    expect(errors.join('\n')).toMatch(/\.kind: required/);
    expect(errors.join('\n')).toMatch(/\.name: required/);
    expect(extensionErrors({ cableExtensions: [{ id: 'fibre-1', kind: 'fibre', name: 'Fibre' }] })).toEqual([]);
    expect(extensionErrors({ cableExtensions: [{ id: 'fibre-1', kind: 'fibre', name: 'Fibre', gbps: 'fast' }] })).toEqual(['cableExtensions[0].gbps: number required']);
  });
});

const findRack = () => findCatalogItem('nvidia-gb300-nvl72');

describe('a project saved with an extension that is not whole', () => {
  let app: FastifyInstance;
  let dir: string;
  let project: Project;
  const put = (p: Project) => app.inject({ method: 'PUT', url: `/api/projects/${p.id}`, headers: { 'if-match': '*' }, payload: p });

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'aidc-catalog-ext-'));
    app = await buildServer({ dataDir: join(dir, 'projects'), webDist: join(dir, 'no-dist'), seed: false });
    project = (await app.inject({ method: 'POST', url: '/api/projects', payload: { template: 'empty', name: 'Extension check' } })).json<Project>();
  });
  afterAll(async () => {
    await app.close();
    await rm(dir, { recursive: true, force: true });
  });

  it('is refused, and the project stays as it was — listed, its summary answered', async () => {
    // (typed loosely: a project file may carry anything, which is the point)
    const refused = await put({ ...project, catalogExtensions: [{ id: 'nvidia-gb300-nvl72' }] } as unknown as Project);
    expect(refused.statusCode).toBe(400);
    expect(refused.json().error).toMatch(/catalog extension/);
    const list = await app.inject({ method: 'GET', url: '/api/projects' });
    expect(list.json().map((entry: { id: string }) => entry.id)).toContain(project.id);
    expect((await app.inject({ method: 'GET', url: `/api/projects/${project.id}/summary` })).statusCode).toBe(200);
  });

  it("an older file's extension is saved, and its summary and analysis answered", async () => {
    const saved = await put({ ...project, catalogExtensions: [{ id: 'custom-rack-1', category: 'gpu-rack', name: 'Custom rack', dims: { w: .6, d: 1.2, h: 2.2 } }] } as unknown as Project);
    expect(saved.statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: `/api/projects/${project.id}/summary` })).statusCode).toBe(200);
  });
});
