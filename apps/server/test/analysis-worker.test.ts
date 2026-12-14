import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { analyzeProject, analyzeProjectSummary, createNvidiaReferenceProject, createReferenceProject, findCatalogItem, resolveCatalog, withCatalog, type CatalogLibrary, type CatalogItem, type Project } from '../../../packages/core/src/index.ts';
import { analysisPool, analyzeInWorker, analyzeJsonInWorker, analyzeSummaryInWorker } from '../src/analysis-jobs.ts';
import { buildServer } from '../src/app.ts';

// Every analysis the server made ran on its main thread and held the event loop for as long as it took: POST /api/analyze, the
// check of an imported file, the diff and the restore of versions, the operations runs, and the five-number summary of every
// version snapshot — so of every save. Measured on the reference hall of 64 pods (2,050 items): the loop was held 784 ms by
// /api/analyze, 573 by an import, and 170 by every save, with every other request and everyone's lock heartbeat waiting.
// The same functions run on worker threads now (analysis-jobs.ts): 33–57 ms, 20 ms and 7–22 ms, the rest of the time serving.
const LIBRARY: CatalogLibrary = { items: [], cables: [] };
/** the analysis without what changes from one run to the next */
const canon = (value: unknown) => JSON.stringify(value, (key, v) => (/generatedAt|Ms$|elapsed/i.test(key) ? undefined : v));

/** a 5 ms ticker: how often the event loop turned while `run` was on, and the longest it did not */
async function whileTicking<T>(run: () => Promise<T>) {
  let ticks = 0;
  let last = performance.now();
  let longest = 0;
  const timer = setInterval(() => {
    const now = performance.now();
    ticks++;
    longest = Math.max(longest, now - last - 5);
    last = now;
  }, 5);
  const t0 = performance.now();
  const out = await run();
  const ms = performance.now() - t0;
  clearInterval(timer);
  return { out, ms, ticks, longest };
}

describe('the analysis on a worker thread', () => {
  const projects = [createReferenceProject({ pods: 2 }).project, createNvidiaReferenceProject({ pods: 2 }).project];
  afterAll(() => analysisPool.retireIdle());

  it.each(projects.map((p, i) => [i === 0 ? 'the reference hall' : 'the GB300 reference', p] as const))('is the analysis — %s', async (_name, project) => {
    const own = withCatalog(resolveCatalog(project, LIBRARY), () => analyzeProject(project));
    const out = await analyzeInWorker(project, LIBRARY);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(canon(out.analysis)).toBe(canon(own));
  });

  it('is the summary, and the summary as text', async () => {
    const project = projects[0];
    const out = await analyzeSummaryInWorker(project, LIBRARY);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.summary).toEqual(withCatalog(resolveCatalog(project, LIBRARY), () => analyzeProjectSummary(project)));
    const text = await analyzeJsonInWorker(project, LIBRARY);
    expect(text.ok).toBe(true);
    if (!text.ok) return;
    expect(typeof text.json).toBe('string');
    expect(canon(JSON.parse(text.json))).toBe(canon(withCatalog(resolveCatalog(project, LIBRARY), () => analyzeProject(project))));
  });

  it('lets the event loop turn while it runs', async () => {
    // ~1,500 items: about half a second of analysis. On the main thread the ticker would turn twice — before and after
    const big = createReferenceProject({ pods: 48 }).project;
    expect(big.equipment.length).toBeGreaterThan(1200);
    const { out, ms, ticks, longest } = await whileTicking(() => analyzeInWorker(big, LIBRARY));
    expect(out.ok).toBe(true);
    expect(ms).toBeGreaterThan(200);
    expect(ticks).toBeGreaterThan(ms / 5 / 4);
    expect(longest).toBeLessThan(ms / 3);
  });

  it('refuses an analysis that fails as the main thread did, and goes on', async () => {
    const out = await analyzeInWorker(projects[0], LIBRARY, 'not a baseline' as never);
    expect(out).toEqual({ ok: false, status: 500, message: 'Cannot convert undefined or null to object' });
    expect((await analyzeSummaryInWorker(projects[0], LIBRARY)).ok).toBe(true);
  });

  it('refuses what cannot be copied to the worker, and the worker is none the worse', async () => {
    const broken = { ...projects[0], get name(): string { throw new Error('getter'); } } as Project;
    await expect(analyzeInWorker(broken, LIBRARY)).rejects.toThrow('getter');
    expect((await analyzeInWorker(projects[0], LIBRARY)).ok).toBe(true);
  });

  it('starts a second worker while the first is busy, and what waits for one runs when one is free', async () => {
    const big = createReferenceProject({ pods: 16 }).project;
    const first = analyzeInWorker(big, LIBRARY);
    const second = analyzeInWorker(big, LIBRARY);
    // a third job: both workers are taken, it waits — and is started when the first of them is done
    const started = performance.now();
    const third = analyzeInWorker(big, LIBRARY);
    try {
      await new Promise((resolve) => setTimeout(resolve, 40));
      expect(analysisPool.size()).toBe(2);
      // as soon as a worker is free — not when something else happens to stir the queue (the idle worker's retirement is 20 s off)
      for (const job of [await Promise.race([first, second]), await third]) expect(job.ok).toBe(true);
      expect(performance.now() - started).toBeLessThan(10_000);
      expect((await first).ok).toBe(true);
      expect((await second).ok).toBe(true);
    } finally {
      void first.catch(() => undefined);
      void second.catch(() => undefined);
    }
  });

  it('has the server\'s library, as every request does: a custom item of it is in the analysis', async () => {
    // a rack of the hall is of a model that exists only in the server's library, drawing twice the power
    const project = structuredClone(projects[0]);
    const rack = project.equipment.find((e) => findCatalogItem(e.catalogId)?.category === 'gpu-rack')!;
    const original = findCatalogItem(rack.catalogId)!;
    const custom: CatalogItem = { ...structuredClone(original), id: 'custom-gpu-rack-2x', name: 'Custom GPU rack, 2x', origin: 'library', power: { ...original.power!, nameplateKW: (original.power!.nameplateKW ?? 0) * 2, peakKW: (original.power!.peakKW ?? 0) * 2 } };
    rack.catalogId = custom.id;
    const library: CatalogLibrary = { items: [custom], cables: [] };
    const out = await analyzeInWorker(project, library);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(canon(out.analysis)).toBe(canon(withCatalog(resolveCatalog(project, library), () => analyzeProject(project))));
    // and not the analysis made without it: that one takes the rack for the catalogue's own model
    const bare = await analyzeInWorker(project, LIBRARY);
    expect(canon(bare.ok ? bare.analysis : null)).not.toBe(canon(out.analysis));
  });

  it('a worker that dies takes no job down with it: the job is refused, the next runs on a new one', async () => {
    const big = createReferenceProject({ pods: 32 }).project;
    const doomed = analyzeInWorker(big, LIBRARY);
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(analysisPool.crashOne()).toBe(true);
    await expect(doomed).rejects.toThrow(/the analysis worker left/);
    expect((await analyzeInWorker(projects[0], LIBRARY)).ok).toBe(true);
    expect(analysisPool.size()).toBeGreaterThanOrEqual(1);
  });

  it('lets the workers without a job go', async () => {
    expect((await analyzeInWorker(projects[0], LIBRARY)).ok).toBe(true);
    expect(analysisPool.size()).toBeGreaterThanOrEqual(1);
    analysisPool.retireIdle();
    expect(analysisPool.size()).toBe(0);
    // and starts one for the next job
    expect((await analyzeSummaryInWorker(projects[0], LIBRARY)).ok).toBe(true);
  });
});

describe('the server', () => {
  let dir: string;
  let app: Awaited<ReturnType<typeof buildServer>>;
  let big: Project;
  let id: string;
  let etag: string;
  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'aidc-analysis-'));
    app = await buildServer({ dataDir: join(dir, 'projects'), catalogDir: join(dir, 'catalog'), webDist: join(dir, 'no-dist'), logger: false, seed: false });
    big = (await app.inject({ method: 'POST', url: '/api/projects', payload: { template: 'reference', pods: 64, name: 'Hall of 64 pods' } })).json<Project>();
    expect(big.equipment.length).toBeGreaterThan(2000);
    id = big.id;
    etag = `"${big.updatedAt}"`;
  });
  afterAll(async () => {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('answers POST /api/analyze with the analysis, as text from the worker, while the event loop keeps turning', async () => {
    const asObject = analyzeInWorker(big, LIBRARY);
    const asked = vi.spyOn(analysisPool, 'run');
    const { out: res, ms, ticks, longest } = await whileTicking(() => app.inject({ method: 'POST', url: '/api/analyze', payload: big }));
    const jobs = asked.mock.calls.map(([job]) => job);
    asked.mockRestore();
    // as text, from the worker: nothing of the analysis is taken apart or written out on the server's thread
    expect(jobs.some((job) => job.kind === 'analyze' && job.text === true && job.project.id === big.id)).toBe(true);
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('application/json');
    expect(res.rawPayload.length).toBeGreaterThan(1_000_000);
    // the same analysis the worker hands over as an object (the first test holds that equal to the main thread's)
    const object = await asObject;
    if (!object.ok) throw new Error(object.message);
    expect(canon(res.json())).toBe(canon(object.analysis));
    expect(ms).toBeGreaterThan(200);
    expect(ticks).toBeGreaterThan(ms / 5 / 4);
    expect(longest).toBeLessThan(ms / 3);
  });

  it('keeps serving while a large project is saved: its version summary is made on a worker', async () => {
    const saved = await whileTicking(() => app.inject({ method: 'PUT', url: `/api/projects/${id}`, headers: { 'if-match': etag }, payload: big }));
    expect(saved.out.statusCode).toBe(200);
    etag = saved.out.headers.etag ?? etag;
    // the main thread's share of the save is small: before, 85 % of it was the summary's analysis
    expect(saved.longest).toBeLessThan(saved.ms / 2);
    const versions = saved.out.json().versions ?? (await app.inject({ method: 'GET', url: `/api/projects/${id}/versions` })).json();
    const summary = Array.isArray(versions) ? versions.at(-1).summary : versions;
    expect(summary.gpus).toBeGreaterThan(0);
    expect(summary.itMW).toBeGreaterThan(1);
  });
});
