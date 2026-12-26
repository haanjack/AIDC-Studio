import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import JSZip from 'jszip';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createReferenceProject, type Project } from '../../../packages/core/src/index.ts';
import { buildServer } from '../src/app.ts';
import { activeExportJobs, closeAllExportJobs, runExportJob } from '../src/export.ts';
import { workerExecArgv } from '../src/worker-exec-argv.ts';
import { DEFAULTS } from '../src/paths.ts';

// The export routes built the whole bundle on the server's main thread: for 'deploy' and 'all' the port-level cable schedule, the
// IP plan, the HTML renderings, the drawings, the NOS configurations of five targets and the test kit as strings, then DEFLATE —
// with every other request waiting on it. Measured, as the longest single block of the event loop: 848 ms for a hall of 82 items,
// 1.3 s for 143, 2.6 s for 265; for the 271-item example hall (helios-rd120) 7.9 s out of an 18 s 'deploy', at 2.6 GB.
// The bundle — the analysis it is built from included — is made in a worker thread now.
let app: FastifyInstance;
let dir: string;
const entries = async (buffer: Buffer) => Object.keys((await JSZip.loadAsync(buffer)).files).sort();

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'aidc-export-worker-'));
  app = await buildServer({ dataDir: join(dir, 'projects'), catalogDir: join(dir, 'catalog'), webDist: join(dir, 'no-dist'), logger: false, seed: false });
});
afterAll(async () => {
  await app.close();
  await rm(dir, { recursive: true, force: true });
});

describe('the export routes', () => {
  it('answer the bundles: json and deploy', async () => {
    const project = createReferenceProject({ pods: 1 }).project;
    const json = await app.inject({ method: 'POST', url: '/api/export/json', payload: { project } });
    expect(json.statusCode).toBe(200);
    expect(json.headers['content-type']).toBe('application/zip');
    expect(json.headers['content-disposition']).toMatch(/^attachment; filename=".+-json-\d{4}-\d{2}-\d{2}\.zip"$/);
    const jsonEntries = await entries(json.rawPayload);
    expect(jsonEntries.some((name) => name.startsWith('aidc-json/'))).toBe(true);

    const deploy = await app.inject({ method: 'POST', url: '/api/export/deploy', payload: project });
    expect(deploy.statusCode).toBe(200);
    const names = await entries(deploy.rawPayload);
    expect(names).toEqual(expect.arrayContaining(['aidc-deploy/bom-by-wave.csv', 'aidc-deploy/ip-plan.csv', 'aidc-deploy/README.html']));

    const drawings = await app.inject({ method: 'GET', url: `/api/projects/ref-neutral-hall/export/drawings` });
    expect(drawings.statusCode).toBe(404);   // not stored: the stored-project route
    expect(activeExportJobs()).toBe(0);
  });

  it('the server\'s event loop is not taken while a bundle is in the making', async () => {
    const project = createReferenceProject({ pods: 2 }).project;   // 82 items: the loop was taken for 848 ms at a time, as it was
    // A loop that is blocked runs no timer: a watchdog every 10 ms shows how long it was kept waiting. (A request sent from
    // this thread during the block would only be handled once the block is over — it cannot show it.)
    let last = performance.now(), kept = 0;
    const watchdog = setInterval(() => { const now = performance.now(); kept = Math.max(kept, now - last - 10); last = now; }, 10);
    const res = await app.inject({ method: 'POST', url: '/api/export/deploy', payload: { project } });
    clearInterval(watchdog);
    expect(res.statusCode).toBe(200);
    expect(kept, 'the longest the event loop kept a 10 ms timer waiting').toBeLessThan(300);
    expect(activeExportJobs()).toBe(0);
  });

  it('a second export waits for the first: one bundle at a time, both answered', async () => {
    const project = createReferenceProject({ pods: 1 }).project;
    let busiest = 0;
    const sampling = (async () => { while (true) { busiest = Math.max(busiest, activeExportJobs()); await new Promise((resolve) => setTimeout(resolve, 2)); } })();
    const both = await Promise.all([
      app.inject({ method: 'POST', url: '/api/export/deploy', payload: { project } }),
      app.inject({ method: 'POST', url: '/api/export/deploy', payload: { project } }),
    ]);
    expect(both.map((r) => r.statusCode)).toEqual([200, 200]);
    expect(busiest, 'bundles made at the same time').toBe(1);
    expect(activeExportJobs()).toBe(0);
  });
});

describe('the export job', () => {
  it('a worker is started with the TypeScript loader this process runs under, and with tsx when it runs under none and tsx is at hand', () => {
    expect(workerExecArgv([])).toEqual(['--import', 'tsx']);
    expect(workerExecArgv(['--import', 'tsx'])).toEqual(['--import', 'tsx']);
    const loader = ['--require', '/dev/tsx/preflight.cjs', '--import', 'file:///dev/tsx/loader.mjs'];
    expect(workerExecArgv(loader)).toEqual(loader);
  });

  it('keeps loader flags but drops process and test-runner options rejected by worker threads', () => {
    expect(workerExecArgv(['--test', '--stack-trace-limit=10', '--import=tsx', '--v8-pool-size=4',
      '--test-timeout=0', '--conditions', 'development'])).toEqual(['--import=tsx', '--conditions', 'development']);
    expect(workerExecArgv(['--input-type=module', '--conditions=node'])).toEqual(['--conditions=node', '--import', 'tsx']);
  });

  const input = (project: Project) => ({ project, format: 'deploy' as const, library: null, templatesRoot: DEFAULTS.templatesRoot, modelsDir: DEFAULTS.publicAssets });

  it('a bundle not made in time is given up — 504 — and no worker is left', async () => {
    await expect(runExportJob({ ...input(createReferenceProject({ pods: 2 }).project), timeoutMs: 30 })).rejects.toMatchObject({ statusCode: 504, message: /timed out/ });
    expect(activeExportJobs()).toBe(0);
  });

  it('closing the server ends a bundle in the making', async () => {
    const job = runExportJob(input(createReferenceProject({ pods: 2 }).project));
    const settled = job.then(() => 'answered', (e: Error) => e.message);
    await closeAllExportJobs();
    expect(await settled).toMatch(/closed|terminated/i);
    expect(activeExportJobs()).toBe(0);
  });

  it('a format there is no bundle of is said of before a worker is started', async () => {
    const project = createReferenceProject({ pods: 1 }).project;
    await expect(runExportJob({ ...input(project), format: 'no-such-format' as never })).rejects.toMatchObject({ statusCode: 400, message: /unknown format/ });
    expect(activeExportJobs()).toBe(0);
  });
});
