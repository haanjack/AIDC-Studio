import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { analyzeHydraulics, analyzeProject, findCatalogItem, NEUTRAL_REFERENCE_NAME, type Project } from '../../../packages/core/src/index.ts';
import { heliosCapacityFixture } from '../../../packages/core/test/fixtures/heliosCapacity.ts';
import { buildServer } from '../src/app.ts';

// Stream D (P4; DECISIONS-v2-2 §I DO-1, DO-7): new-project starting points — the vendor-neutral reference (default), an empty site
// with a standards profile preset (orv3-hpr-liquid preselected), and the vendor sample "NVIDIA reference".

let app: FastifyInstance;
let dir: string;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'aidc-server-tpl-'));
  app = await buildServer({ dataDir: join(dir, 'projects'), webDist: join(dir, 'no-dist'), logger: false, seed: false });
});

afterAll(async () => {
  await app.close();
  await rm(dir, { recursive: true, force: true });
});

const create = (payload: Record<string, unknown> | Project) => app.inject({ method: 'POST', url: '/api/projects', payload });

describe('POST /api/projects starting points', () => {
  it('reference (default): the vendor-neutral reference with its confirmed standards profile and default name', async () => {
    const res = await create({ pods: 1 });
    expect(res.statusCode).toBe(201);
    const p = res.json() as Project;
    expect(p.name).toBe(NEUTRAL_REFERENCE_NAME);
    expect(p.standards?.id).toBe('orv3-hpr-liquid');
    expect(p.halls[0].layoutPolicy?.templateId).toBe('std-orv3-hpr-liquid-du');
    expect(p.equipment.some((e) => e.catalogId === 'ubb8-oam-dlc-hpr-5x')).toBe(true);
    expect(p.equipment.some((e) => /nvidia|gb300/i.test(e.catalogId))).toBe(false);
  });

  it('nvidia-reference: the vendor sample with its exact name', async () => {
    const res = await create({ template: 'nvidia-reference', pods: 1 });
    expect(res.statusCode).toBe(201);
    const p = res.json() as Project;
    expect(p.name).toBe('GB300 NVL72 cluster');
    expect(p.equipment.some((e) => e.catalogId === 'nvidia-gb300-nvl72')).toBe(true);
    expect(p.halls[0].layoutPolicy?.templateId).toBe('rack-scale-liquid-du');
  });

  it('creates and saves the selected DGX B300 GPU quantity', async () => {
    const res = await create({ template: 'gpu-example', gpuExampleId: 'dgx-b300', gpuCount: 32 });
    expect(res.statusCode).toBe(201);
    const project = res.json() as Project;
    expect(project.name).toBe('NVIDIA DGX B300 · 32 GPU');
    expect(project.equipment.filter((item) => item.catalogId === 'nvidia-dgx-b300-4x')).toHaveLength(1);
    const saved = await app.inject({ method: 'GET', url: `/api/projects/${project.id}` });
    expect(analyzeProject(saved.json() as Project).summary.gpus).toBe(32);
  });

  it('creates and reloads the 8K AMD sample with its complete GPU count', async () => {
    const response = await create({ template: 'gpu-example', gpuExampleId: 'mi355x', gpuCount: 8192 });
    expect(response.statusCode).toBe(201);
    const project = response.json() as Project;
    const saved = await app.inject({method: 'GET', url: `/api/projects/${project.id}`});
    expect(saved.statusCode).toBe(200);
    expect(analyzeProject(saved.json() as Project).summary).toMatchObject({gpus: 8192, gpuRacks: 128, errors: 0});
  });

  it.each([4,6,8])('configures %i independent Helios SU cooling zones from the GPU example', async count => {
    const gpus=count*1008;
    const res=await create({template:'gpu-example',gpuExampleId:'helios-mi455x',gpuCount:gpus});
    expect(res.statusCode).toBe(201);
    const p=res.json() as Project;
    expect(p.scalableUnits?.[0]).toMatchObject({count,computeRacks:14});
    expect(p.network.scaleOut).toMatchObject({planes:8,planesPerNic:4,closWiring:{racksPerLeafGroup:14}});
    const cdus=p.equipment.filter(e=>findCatalogItem(e.catalogId)?.category==='cdu');
    expect(cdus).toHaveLength(count*4);
    const standby=new Set(p.cooling.hydraulics?.offlineCduIds);
    for(let su=1;su<=count;su++){
      const members=cdus.filter(unit=>unit.meta?.suInstance===su);
      expect(members).toHaveLength(4);
      expect(new Set(members.map(unit=>unit.meta?.coolingZone)).size).toBe(1);
      expect(members.filter(unit=>standby.has(unit.id))).toHaveLength(1);
    }
    expect(analyzeProject(p).summary).toMatchObject({gpus,gpuRacks:count*14,errors:0});
    const hydraulics=analyzeHydraulics(p,p.halls[0].id);
    expect(hydraulics.warnings).toEqual([]);
    expect(hydraulics.racks.every(rack=>rack.flowLpm>=rack.requiredFlowLpm)).toBe(true);
  },20000);

  it('rejects missing, invalid and cross-model GPU quantities before saving', async () => {
    const unknown = await create({ template: 'gpu-example', gpuExampleId: 'unknown', gpuCount: 8 });
    expect(unknown.statusCode).toBe(400);
    expect(unknown.json().code).toBe('unknown-gpu-example');
    for (const gpuCount of [undefined, -8, 0, 9, 72, '32', 32.5]) {
      const res = await create({ template: 'gpu-example', gpuExampleId: 'dgx-b300', gpuCount });
      expect(res.statusCode).toBe(400);
      expect(res.json().code).toBe('invalid-gpu-count');
    }
  });

  it.each([[864,5000,12],[3456,20000,48]] as const)('retires the Helios %i-GPU example and keeps its saved project data usable', async (gpuCount, supplyKW, racks) => {
    const retired = await create({template:'gpu-example', gpuExampleId:'helios-mi455x', gpuCount});
    expect(retired.statusCode).toBe(400);
    expect(retired.json().code).toBe('invalid-gpu-count');
    const response = await create(heliosCapacityFixture(gpuCount));
    expect(response.statusCode).toBe(201);
    const saved = await app.inject({method:'GET', url:`/api/projects/${response.json().id}`});
    const project = saved.json() as Project;
    expect(project.halls[0].facilityPowerBudgetKW).toBe(supplyKW);
    expect(project.network.scaleOut.planes).toBe(2);
    const analysis = analyzeProject(project);
    expect(analysis.summary).toMatchObject({gpus:gpuCount, gpuRacks:racks, errors:0});
    expect(analysis.power.facilityKW).toBeLessThan(supplyKW);
    expect(analysis.network.fabrics.filter(f=>f.plane).map(f=>f.plane)).toEqual([1,2]);
  });

  it('empty + preset: the preset profile and its standard template; default preset orv3-hpr-liquid; unknown presets are refused', async () => {
    const air = (await create({ template: 'empty', preset: 'eia-air', name: 'Air site' })).json() as Project;
    expect(air.standards?.id).toBe('eia-air');
    expect(air.halls[0].layoutPolicy?.templateId).toBe('std-eia-air-du');
    expect(air.equipment).toEqual([]);
    const def = (await create({ template: 'empty', name: 'Default site' })).json() as Project;
    expect(def.standards?.id).toBe('orv3-hpr-liquid');
    const bad = await create({ template: 'empty', preset: 'no-such-preset', name: 'Bad preset' });
    expect(bad.statusCode).toBe(400);
    expect(bad.json()).toMatchObject({ code: 'unknown-preset' });
    expect((await create({ template: 'gb300', name: 'Bad template' })).statusCode).toBe(400);
  });
});
