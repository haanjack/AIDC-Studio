// Version snapshots run on every autosave PUT /api/projects/:id. Computing their 5-field summary (gpus, racks, itMW,
// capexUSD, rfs) used to run the full analyzeProject() pipeline synchronously — including workload traffic, training/inference
// simulations, full standards validation, power paths, inter-hall geometry, MaxQ and cooling-topology comparisons whose results
// were immediately discarded. Version summaries now use the lightweight analyzeSummary path instead.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createReferenceProject, type Project } from '../../../packages/core/src/index.ts';
import { buildServer, type RouteContext } from '../src/app.ts';
import { ProjectStore } from '../src/storage.ts';
import { recordVersion } from '../src/versions.ts';

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'aidc-ver-sum-')); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

it('recordVersion uses the lightweight analyzeSummary path and never calls full ctx.analyze', async () => {
  const store = new ProjectStore(join(dir, 'projects'));
  await store.init();
  const project = createReferenceProject({ pods: 1 }).project;
  await store.put(project);

  const fullAnalyze = vi.fn(() => { throw new Error('full analyze must not be called for version summaries'); });
  const fastSummary = vi.fn(async () => ({
    ok: true as const,
    summary: { gpus: 1152, racks: 30, itMW: 2.3456, capexUSD: 12345678.9, readyForService: '2027-06-01' },
  }));
  const ctx: RouteContext = {
    dataDir: join(dir, 'projects'),
    trashDir: join(dir, 'trash'),
    dataDirOverrideFile: join(dir, 'settings', 'data-dir.json'),
    dataDirSource: 'option',
    store,
    library: { items: [], cables: [] },
    analyze: fullAnalyze,
    analyzeSummary: fastSummary,
  };

  const version = await recordVersion(ctx, project, { kind: 'autosave', savedBy: 'Engineer' });
  expect(version).not.toBeNull();
  expect(fullAnalyze).not.toHaveBeenCalled();
  expect(fastSummary).toHaveBeenCalledTimes(1);
  expect(version!.summary).toEqual({ gpus: 1152, racks: 30, itMW: 2.346, capexUSD: 12345679, rfs: '2027-06-01' });

  // When analyzeSummary fails, recordVersion still stores the snapshot with zeroed fallback summary
  const failingCtx: RouteContext = {
    ...ctx,
    analyzeSummary: async () => ({ ok: false as const, status: 500, message: 'boom' }),
  };
  const fallback = await recordVersion(failingCtx, project, { kind: 'manual', note: 'fallback' });
  expect(fallback?.summary).toEqual({ gpus: 0, racks: 0, itMW: 0, capexUSD: 0 });
});

it('autosave version summary matches POST /api/analyze summary end-to-end', async () => {
  const app = await buildServer({ dataDir: join(dir, 'projects'), seed: false });
  try {
    const created = await app.inject({ method: 'POST', url: '/api/projects', payload: { template: 'reference', name: 'Summary Parity', pods: 1 } });
    expect(created.statusCode).toBe(201);
    const project = created.json<Project>();

    // Save once to produce an autosave version
    const saved = await app.inject({ method: 'PUT', url: `/api/projects/${project.id}`, headers: { 'if-match': `"${project.updatedAt}"` }, payload: project });
    expect(saved.statusCode).toBe(200);
    const updated = saved.json<Project>();

    const versions = (await app.inject({ method: 'GET', url: `/api/projects/${project.id}/versions` })).json() as { summary: { gpus: number; racks: number; itMW: number; capexUSD: number; rfs?: string } }[];
    expect(versions).toHaveLength(1);

    const analyzed = (await app.inject({ method: 'POST', url: '/api/analyze', payload: updated })).json() as { summary: { gpus: number; racks: number; itMW: number; capexUSD: number; readyForService?: string } };
    expect(versions[0].summary).toEqual({
      gpus: analyzed.summary.gpus,
      racks: analyzed.summary.racks,
      itMW: Math.round(analyzed.summary.itMW * 1000) / 1000,
      capexUSD: Math.round(analyzed.summary.capexUSD),
      rfs: analyzed.summary.readyForService,
    });
  } finally {
    await app.close();
  }
});
