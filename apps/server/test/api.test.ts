import { mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import JSZip from 'jszip';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import releaseManifest from '../../../package.json' with { type: 'json' };
import { termRe } from '../../../packages/core/test/guard-terms.ts';
import { applyModelPreset, createGpuExampleProject, findModelPreset, type InferenceXBaseline, type Project } from '../../../packages/core/src/index.ts';
import { inferenceXBaselineFile } from '../src/inferencexBaseline.ts';
import { buildServer } from '../src/app.ts';

let app: FastifyInstance;
let dir: string;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'aidc-server-'));
  app = await buildServer({ dataDir: join(dir, 'projects'), webDist: join(dir, 'no-dist'), logger: false, seed: false });
});

afterAll(async () => {
  await app.close();
  await rm(dir, { recursive: true, force: true });
});

// v2-2 project management: project names are unique (case-insensitive) → every helper call gets its own name
let created = 0;
async function createProject(pods = 1): Promise<Project> {
  const name = created++ ? `Test Hall #${created}` : 'Test Hall';
  const res = await app.inject({ method: 'POST', url: '/api/projects', payload: { template: 'nvidia-reference', pods, name } }); // stream D (P4): GB300 counts below → the vendor sample template
  expect(res.statusCode).toBe(201);
  return res.json() as Project;
}

describe('meta', () => {
  it('health', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ ok: true, name: 'aidc-studio', version: releaseManifest.version });
  });

  it('catalog', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/catalog' });
    const body = res.json() as { items: { id: string }[]; cables: unknown[] };
    expect(body.items.some((i) => i.id === 'nvidia-gb300-nvl72')).toBe(true);
    expect(body.cables.length).toBeGreaterThan(0);
  });

  it('rejects an InferenceX query without an exact preset mapping before contacting upstream', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/inferencex/benchmarks?presetId=kimi-k2' });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: expect.stringContaining('exact InferenceX model mapping') });
  });

  it('refreshes public measurements explicitly, retains fetch time on cache hits, and preserves cache on upstream failure', async () => {
    const upstream = vi.spyOn(globalThis, 'fetch');
    const url = '/api/inferencex/benchmarks?presetId=gpt-oss-120b';
    try {
      upstream.mockResolvedValueOnce(new Response(JSON.stringify([{ id: 'first', date: '2026-08-22' }])));
      const first = (await app.inject({ method: 'GET', url: `${url}&refresh=true` })).json();
      expect(first).toMatchObject({ cached: false, rows: [{ id: 'first', date: '2026-08-22' }] });
      expect(Number.isFinite(Date.parse(first.fetchedAt))).toBe(true);
      const cached = (await app.inject({ method: 'GET', url })).json();
      expect(cached).toEqual({ ...first, cached: true });
      expect(upstream).toHaveBeenCalledTimes(1);

      upstream.mockResolvedValueOnce(new Response(JSON.stringify([{ id: 'refreshed', date: '2026-11-08' }])));
      const refreshed = (await app.inject({ method: 'GET', url: `${url}&refresh=true` })).json();
      expect(refreshed).toMatchObject({ cached: false, rows: [{ id: 'refreshed', date: '2026-11-08' }] });
      expect(upstream).toHaveBeenCalledTimes(2);
      upstream.mockResolvedValueOnce(new Response('unavailable', { status: 503 }));
      expect((await app.inject({ method: 'GET', url: `${url}&refresh=true` })).statusCode).toBe(502);
      expect((await app.inject({ method: 'GET', url })).json()).toEqual({ ...refreshed, cached: true });
    } finally {
      upstream.mockRestore();
    }
  });

  it('imports official baseline rows through the installed API and retains them during an upstream outage', async () => {
    const url = '/api/inferencex/baseline/refresh';
    const sync = '/api/inferencex/baseline/sync';
    const row = {
      id: 'official', benchmark_type: 'single_turn', hardware: 'mi355x',
      run_url: 'https://github.com/SemiAnalysisAI/InferenceX/actions/runs/1', metrics: { output_tput_per_gpu: 250 },
    };
    const upstream = vi.spyOn(globalThis, 'fetch').mockImplementation(async url =>
      new URL(String(url)).searchParams.get('model') === 'DeepSeek-R1-0528'
        ? Response.json([row, { ...row, id: 'unverified', run_url: 'https://example.com/benchmark' }])
        : new Response(null, { status: 503 }));
    try {
      const imported = await app.inject({ method: 'POST', url });
      expect(imported.statusCode).toBe(200);
      expect(imported.json().imported).toBe(1);
      const snapshot = (await app.inject({ method: 'GET', url: sync })).json();
      expect(snapshot.baseline.datasets['deepseek-r1'].rows).toEqual([row]);
      upstream.mockImplementation(async () => new Response(null, { status: 503 }));
      expect((await app.inject({ method: 'POST', url })).statusCode).toBe(502);
      expect((await app.inject({ method: 'GET', url: sync })).json()).toEqual(snapshot);
    } finally {
      upstream.mockRestore();
      await rm(inferenceXBaselineFile(join(dir, 'projects')), { force: true });
    }
  });
});

describe('projects CRUD', () => {
  it('create → list → get → update → delete', async () => {
    const p = await createProject(1);
    expect(p.name).toBe('Test Hall');
    expect(p.equipment.length).toBeGreaterThan(24);

    const list = (await app.inject({ method: 'GET', url: '/api/projects' })).json() as { id: string; gpus: number }[];
    const entry = list.find((x) => x.id === p.id);
    expect(entry?.gpus).toBe(24 * 72);

    const got = await app.inject({ method: 'GET', url: `/api/projects/${p.id}` });
    expect(got.statusCode).toBe(200);
    expect((got.json() as Project).equipment.length).toBe(p.equipment.length);

    const put = await app.inject({ method: 'PUT', url: `/api/projects/${p.id}`, headers: { 'if-match': '*' }, payload: { ...p, name: 'Renamed' } });
    expect(put.statusCode).toBe(200);
    expect(((await app.inject({ method: 'GET', url: `/api/projects/${p.id}` })).json() as Project).name).toBe('Renamed');

    // v2-2: DELETE is a recoverable move to the trash (200 + manifest) and never removes the last project
    await createProject(1);
    expect((await app.inject({ method: 'DELETE', url: `/api/projects/${p.id}` })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: `/api/projects/${p.id}` })).statusCode).toBe(404);
  });

  it('rejects invalid ids and bodies', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/projects/..%2Fsecret' })).statusCode).toBe(400);
    expect((await app.inject({ method: 'PUT', url: '/api/projects/abc', payload: { hello: 1 } })).statusCode).toBe(400);
  });
});

describe('analysis', () => {
  it('analyze returns an analysis or 501 while engines are pending', async () => {
    const p = await createProject(1);
    const res = await app.inject({ method: 'POST', url: '/api/analyze', payload: p });
    expect([200, 501]).toContain(res.statusCode);
    if (res.statusCode === 200) expect((res.json() as { summary: { gpus: number } }).summary.gpus).toBe(24 * 72);
  });

  it('analyze, summary and export resolve project-scoped catalog extensions (v2 registry)', async () => {
    const p = await createProject(1);
    const gb300 = (await app.inject({ method: 'GET', url: '/api/catalog' })).json().items.find((i: { id: string }) => i.id === 'nvidia-gb300-nvl72');
    const clone = { ...gb300, id: 'srv-gb300-clone', name: 'GB300 clone (project)', source: 'user' };
    const ext: Project = { ...p, catalogExtensions: [clone], equipment: p.equipment.map((e) => (e.catalogId === 'nvidia-gb300-nvl72' ? { ...e, catalogId: 'srv-gb300-clone' } : e)) };
    const res = await app.inject({ method: 'POST', url: '/api/analyze', payload: ext });
    expect(res.statusCode).toBe(200);
    expect((res.json() as { summary: { gpus: number } }).summary.gpus).toBe(24 * 72);
    await app.inject({ method: 'PUT', url: `/api/projects/${p.id}`, headers: { 'if-match': '*' }, payload: ext });
    const sum = (await app.inject({ method: 'GET', url: `/api/projects/${p.id}/summary` })).json() as { gpus: number };
    expect(sum.gpus).toBe(24 * 72);
    const zip = await JSZip.loadAsync((await app.inject({ method: 'POST', url: '/api/export/json', payload: { project: ext } })).rawPayload);
    const layout = JSON.parse(await zip.file('aidc-json/layout.json')!.async('string'));
    expect(layout.catalog['srv-gb300-clone']).toBeDefined();
    // without the extension the same equipment is unknown to the catalog
    const bare = (await app.inject({ method: 'POST', url: '/api/analyze', payload: { ...ext, catalogExtensions: undefined } })).json() as { summary: { gpus: number } };
    expect(bare.summary.gpus).toBe(0);
  });
});

describe('exports', () => {
  async function exportZip(format: string, project: Project) {
    const res = await app.inject({ method: 'POST', url: `/api/export/${format}`, payload: { project } });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('application/zip');
    expect(String(res.headers['content-disposition'])).toContain('.zip');
    return JSZip.loadAsync(res.rawPayload);
  }

  it('json bundle', async () => {
    const p = await createProject(1);
    const zip = await exportZip('json', p);
    const layout = JSON.parse(await zip.file('aidc-json/layout.json')!.async('string'));
    expect(layout.schema).toBe('aidc.layout/1');
    expect(layout.equipment.length).toBe(p.equipment.length);
    expect(zip.file('aidc-json/project.json')).not.toBeNull();
  });

  it('usd bundle is self-contained (aidc: attributes, no third-party asset library paths)', async () => {
    const p = await createProject(1);
    const zip = await exportZip('usd', p);
    const usda = await zip.file('aidc-usd/stage.usda')!.async('string');
    expect(usda.startsWith('#usda 1.0')).toBe(true);
    expect(usda).toContain('upAxis = "Z"');
    expect(usda).not.toMatch(termRe('<T>|Library\\/Assets|aif:|SimReady'));
    expect(usda).not.toContain('aidc:assetRoot');
    expect(usda.match(/def Cube "Box"/g)?.length).toBeGreaterThan(0);
    expect(usda.match(/aidc:tag = /g)?.length).toBe(p.equipment.length);
    expect(zip.file('aidc-usd/README.md')).not.toBeNull();
  });

  it('godot bundle contains project template + scene', async () => {
    const p = await createProject(1);
    const zip = await exportZip('godot', p);
    for (const f of ['project.godot', 'main.tscn', 'scripts/aidc_loader.gd', 'layout.json', 'scene.tscn']) expect(zip.file(`aidc-godot/${f}`), f).not.toBeNull();
    expect(await zip.file('aidc-godot/scene.tscn')!.async('string')).toMatch(/^\[gd_scene/);
  });

  it('unreal bundle contains import script', async () => {
    const p = await createProject(1);
    const zip = await exportZip('unreal', p);
    expect(zip.file('aidc-unreal/aidc_import.py')).not.toBeNull();
    expect(zip.file('aidc-unreal/layout.json')).not.toBeNull();
  });

  it('rejects unknown formats', async () => {
    const p = await createProject(1);
    const res = await app.inject({ method: 'POST', url: '/api/export/fbx', payload: { project: p } });
    expect(res.statusCode).toBe(400);
  });
});

it('uses an atomically imported InferenceX snapshot on the next analysis request', async () => {
  const project = createGpuExampleProject('mi355x', 128);
  const job = project.workloads[0];
  job.kind = 'llm-inference';
  job.presetId = 'deepseek-r1';
  job.model = applyModelPreset(job.model, findModelPreset(job.presetId)!);
  delete job.calibration;
  job.gpuShare = .25;
  job.inference = {
    requestsPerSec: 10, inputTokens: 1024, outputTokens: 1024, ttftSloMs: 1000, tpotSloMs: 40,
    disaggregated: false, weightPrecision: 'fp8',
    parallelism: { tp: 8, ep: 1, pp: 1, cp: 1 },
  };
  project.workloads = [job];
  const before = await app.inject({ method: 'POST', url: '/api/analyze', payload: project });
  expect(before.statusCode).toBe(200);
  expect(before.json().workloads[0].inferenceXBasis).toBeUndefined();
  const sync = async (revision?: string) => {
    const response = await app.inject({ method: 'GET', url: '/api/inferencex/baseline/sync', query: revision ? { revision } : {} });
    expect(response.statusCode).toBe(200);
    return response.json<{ revision: string; baseline?: InferenceXBaseline }>();
  };
  const initial = await sync();
  expect(initial.baseline).toEqual({ datasets: {} });
  const dataset: InferenceXBaseline = { datasets: { 'deepseek-r1': {
    fetchedAt: '2026-11-23', sourceUrl: 'https://inferencex.semianalysis.com/api/v1/benchmarks?model=DeepSeek-R1-0528',
    rows: [{
      hardware: 'mi355x', precision: 'fp8', disagg: false, decode_tp: 8, decode_ep: 1,
      num_decode_gpu: 32, isl: 1024, osl: 1024, run_url: 'https://github.com/SemiAnalysisAI/InferenceX/actions/runs/1',
      metrics: { output_tput_per_gpu: 250, p99_ttft: .7, p99_tpot: .015 },
    }],
  } } };
  const file = inferenceXBaselineFile(join(dir, 'projects'));
  await mkdir(join(dir, 'projects', '.inferencex'), { recursive: true });
  await writeFile(file + '.tmp', JSON.stringify(dataset));
  await rename(file + '.tmp', file);
  try {
    const after = await app.inject({ method: 'POST', url: '/api/analyze', payload: project });
    expect(after.statusCode).toBe(200);
    expect(after.json().workloads[0].inferenceXBasis).toMatchObject({ decodeTokensPerSecPerGpu: 250 });
    const updated = await sync(initial.revision);
    expect(updated.revision).not.toBe(initial.revision);
    expect(updated.baseline).toEqual(dataset);
    expect(await sync(updated.revision)).toEqual({ revision: updated.revision });
  } finally {
    await rm(file);
  }
});
