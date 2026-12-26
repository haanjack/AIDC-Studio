import assert from 'node:assert/strict';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { buildServer } from '../../apps/server/src/app.ts';
import { createReferenceProject } from '../../packages/core/src/index.ts';
import { experimentDigest } from '../../packages/thermal/src/index.ts';

const { values } = parseArgs({ options: { channel: { type: 'string' }, output: { type: 'string', default: '_workspace/experiments-review' } } });
const output = resolve(values.output, new Date().toISOString().replace(/[:.]/g, '-'));
await mkdir(output, { recursive: true });
const app = await buildServer({ dataDir: resolve(output, 'data/projects'), catalogDir: resolve(output, 'data/catalog'), trashDir: resolve(output, 'data/trash'), dataDirOverrideFile: resolve(output, 'data/settings/data-dir.json'), seed: false, logger: false, webDist: resolve('apps/web/dist'), publicAssets: resolve('apps/web/public/assets') });
let browser, page;
const errors = [];
try {
  const project = createReferenceProject({ pods: 1, racksPerRow: 1, calibrate: false }).project;
  project.name = 'Reproducible what-if acceptance';
  const created = await app.inject({ method: 'POST', url: '/api/projects', payload: project });
  assert.equal(created.statusCode, 201, created.body);
  const storedBefore = (await app.inject({ method: 'GET', url: `/api/projects/${created.json().id}` })).json();
  const address = await app.listen({ host: '127.0.0.1', port: 0 });
  browser = await chromium.launch({ headless: true, ...(values.channel ? { channel: values.channel } : {}) });
  page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  page.setDefaultTimeout(120_000);
  page.on('pageerror', error => { errors.push(String(error)); console.error(String(error)); });
  page.on('console', message => { if (message.type() === 'error') { errors.push(message.text()); console.error(message.text()); } });
  await page.addInitScript(() => localStorage.setItem('aidc:uiLocale', 'en'));
  await page.goto(address);
  await page.locator(`[data-home-recent="${created.json().id}"]`).click({ timeout: 45_000 });
  await page.locator('[data-home-open]').click();
  await page.locator('[data-nav-page="simulation"]').click();
  await page.getByText('Air and temperature', { exact: true }).first().click();
  const cfd = page.locator('.section').filter({ has: page.locator('[data-cfd-run]') });
  await cfd.getByRole('radio', { name: '0.5 m', exact: true }).click();
  await cfd.getByLabel('Max steps', { exact: true }).fill('600');
  await cfd.getByLabel('Max steps', { exact: true }).press('Tab');
  const before = await page.evaluate(() => JSON.stringify(window.__aidcApp.getState().project));
  await page.locator('[data-experiments-run]').click();
  console.log('[experiments] Solving five actual worker cases (0.5 m, up to 600 steps)');
  await page.waitForFunction(() => document.querySelectorAll('[data-experiment-status="done"]').length === 5, null, { timeout: 240_000 });
  assert.equal(await page.evaluate(() => JSON.stringify(window.__aidcApp.getState().project)), before);
  const downloadReady = page.waitForEvent('download');
  await page.locator('[data-experiments-export]').click();
  const download = await downloadReady, bundlePath = resolve(output, 'experiments.json');
  await download.saveAs(bundlePath);
  const bundle = JSON.parse(await readFile(bundlePath, 'utf8'));
  for (const c of bundle.cases) {
    assert.equal(await experimentDigest(c.inputs), c.sha256);
    const n = c.result.grid.nx * c.result.grid.ny * c.result.grid.nz;
    assert.equal(c.result.temperature.length, n); assert.equal(c.result.velocity.length, n * 3);
    assert.ok(c.result.blockedFaces.x.length > n);
  }
  assert.ok(bundle.cases[1].result.metrics.airHeatKW > bundle.cases[0].result.metrics.airHeatKW);
  assert.equal(bundle.cases[4].result.metrics.coolers.length, bundle.cases[0].result.metrics.coolers.length - 1);
  await page.locator('[data-thermal-experiments]').screenshot({ path: resolve(output, 'comparison.png') });
  await page.locator('[data-experiment-open="baseline"]').click();
  await page.waitForFunction(() => (window.__viewerStatus?.flowElapsed ?? 0) > .3);
  // Wait for a stationary camera across actual draws, independent of GPU speed.
  const pose = await page.evaluate(async () => {
    const camera = () => window.__aidcApp.getState().viewerApi.getCameraPose();
    let previous = camera(), frame = window.__viewerStatus.frames, still = 0;
    const deadline = performance.now() + 120_000;
    while (still < 4) {
      await new Promise(resolve => requestAnimationFrame(resolve));
      if (performance.now() > deadline) throw new Error('Camera did not settle');
      if (window.__viewerStatus.frames === frame) continue;
      frame = window.__viewerStatus.frames;
      const current = camera();
      still = ['x', 'y', 'z', 'yaw', 'pitch'].every(key => Math.abs(current[key] - previous[key]) < 1e-6) ? still + 1 : 0;
      previous = current;
    }
    return previous;
  });
  for (const kind of ['baseline', 'load', 'supply', 'containment', 'cooling-loss']) {
    await page.locator('[data-experiment-view]').selectOption(kind);
    await page.locator(`[data-experiment-banner="${kind}"]`).waitFor();
    await page.waitForFunction(() => window.__viewerStatus.flowCount > 0);
    const current = await page.evaluate(() => window.__aidcApp.getState().viewerApi.getCameraPose());
    for (const key of ['x', 'y', 'z', 'yaw', 'pitch']) assert.ok(Math.abs(current[key] - pose[key]) < 1e-5, `Camera changed for ${kind}: ${key}`);
    await page.screenshot({ path: resolve(output, `${kind}.png`) });
  }
  await page.locator('[data-analysis-close]').click();
  await cfd.getByLabel('Max steps', { exact: true }).fill('500');
  await cfd.getByLabel('Max steps', { exact: true }).press('Tab');
  await page.locator('[data-experiments-state="stale"]').waitFor();
  assert.equal(await page.locator('[data-experiment-open]:disabled').count(), 5);
  await page.locator('[data-experiments-run]').click();
  await page.locator('[data-experiment-status="running"]').waitFor();
  await page.locator('[data-experiments-cancel]').click();
  await page.locator('[data-experiments-state="finished"]').waitFor();
  assert.equal(await page.locator('[data-experiment-status="cancelled"]').count(), 5);
  assert.equal(await page.evaluate(() => JSON.stringify(window.__aidcApp.getState().project)), before);
  const after = (await app.inject({ method: 'GET', url: `/api/projects/${created.json().id}` })).json();
  assert.deepEqual(after, storedBefore);
  assert.deepEqual(errors, []);
  const report = { output, errors, projectUnchanged: true, cameraPreserved: true, staleRejected: true, cancelled: true, cases: bundle.cases.map(c => ({ kind: c.kind, sha256: c.sha256, changedIds: c.changedIds, metrics: c.result.metrics })) };
  await writeFile(resolve(output, 'experiments-review.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ output, errors, projectUnchanged: true, cameraPreserved: true, cases: report.cases.map(c => ({ kind: c.kind, converged: c.metrics.converged, steps: c.metrics.step, maxInletC: c.metrics.maxInletC, balanceError: c.metrics.balanceError })) }, null, 2));
} catch (error) {
  await page?.screenshot({ path: resolve(output, 'failure.png') }).catch(() => {});
  await writeFile(resolve(output, 'failure.json'), JSON.stringify({ error: String(error), errors }, null, 2));
  throw error;
} finally { await browser?.close(); app.server.closeAllConnections?.(); await app.close(); }
