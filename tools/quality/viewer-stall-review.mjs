// The 3D view must not hold the page: opening it, switching the graphics preset, switching back. A WebGL call only queues
// work, but a few need an answer from the GPU — a program's uniform list the first time it is drawn with, an error query, an
// upload with no room left — and each waits for everything queued before it. Measured before the view linked its programs
// first and kept its frames from running ahead of the GPU (apps/web/src/viewer/programGate.ts), on software rendering: a
// 20.4 s bufferData and a 1.7 s getError at one switch of the preset. Here every WebGL call is timed from inside the page,
// and none may take a quarter of a second.
// The whole reference hall is the point: a GPU falls behind a heavy frame, not a light one (with three racks the view took
// 44 ms at its slowest call before any of this was fixed). --reduced runs it with the three racks of the other reviews.
// usage: node --import tsx tools/quality/viewer-stall-review.mjs [--channel chrome] [--reduced]
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { buildServer } from '../../apps/server/src/app.ts';
import { createReferenceProject, findCatalogItem } from '../../packages/core/src/index.ts';

const { values } = parseArgs({ options: { channel: { type: 'string' }, reduced: { type: 'boolean', default: false }, output: { type: 'string', default: '_workspace/viewer-stall-review' } } });
/** No single WebGL call may take this long. */
const CALL_LIMIT_MS = 250;
/** How long each phase is watched after its first frames. The queue of work builds up over seconds, and the call that waits for it comes later: an error query every 120 frames, an upload. */
const WATCH_MS = 6000;
const output = resolve(values.output, new Date().toISOString().replace(/[:.]/g, '-'));
await mkdir(output, { recursive: true });
const app = await buildServer({ dataDir: resolve(output, 'data/projects'), catalogDir: resolve(output, 'data/catalog'), trashDir: resolve(output, 'data/trash'), dataDirOverrideFile: resolve(output, 'data/settings/data-dir.json'), webDist: resolve('apps/web/dist'), logger: false, seed: false });
let browser, page;
const errors = [];
/** What each phase's GL calls took, kept for the failure record too. */
const phases = [];
try {
  const project = createReferenceProject({ pods: 1, racksPerRow: 1, calibrate: false }).project;
  project.name = '3D view stall acceptance';
  if (values.reduced) {
    // the reduced project of the other reviews: one compute rack, two network racks
    let compute = 0, network = 0;
    project.equipment = project.equipment.filter(e => {
      const category = findCatalogItem(e.catalogId)?.category;
      if (category === 'gpu-rack') return compute++ === 0;
      if (category === 'network-rack') return network++ < 2;
      return !category?.endsWith('-rack');
    });
  }
  const created = await app.inject({ method: 'POST', url: '/api/projects', payload: project });
  assert.equal(created.statusCode, 201, created.body);
  const id = created.json().id;
  const address = await app.listen({ host: '127.0.0.1', port: 0 });
  browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'], ...(values.channel ? { channel: values.channel } : {}) });
  page = await browser.newPage({ viewport: { width: 1600, height: 1100 } });
  page.on('pageerror', error => errors.push(String(error)));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.addInitScript(() => {
    localStorage.setItem('aidc:uiLocale', 'en');
    // Timed from inside the page, on every context: the calls that can wait for the GPU. Each wrapper hands back what the
    // call returned — a wrapper that returned nothing would change what the view does.
    window.__qualityGl = { calls: 0, slow: [] };
    const timed = ['bufferData', 'bufferSubData', 'texImage2D', 'texImage3D', 'texStorage2D', 'texStorage3D', 'compressedTexImage2D', 'compressedTexImage3D',
      'getShaderParameter', 'getProgramParameter', 'getShaderInfoLog', 'getProgramInfoLog', 'getActiveUniform', 'getActiveUniforms', 'getActiveAttrib',
      'getUniformLocation', 'getAttribLocation', 'getUniformBlockIndex', 'getActiveUniformBlockParameter', 'getActiveUniformBlockName', 'getTransformFeedbackVarying',
      'getBufferSubData', 'readPixels', 'getError', 'finish', 'getSyncParameter', 'clientWaitSync', 'checkFramebufferStatus', 'getFramebufferAttachmentParameter'];
    for (const K of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
      if (!K) continue;
      for (const name of timed) {
        const original = K.prototype[name];
        if (typeof original !== 'function') continue;
        K.prototype[name] = function (...args) {
          const start = performance.now();
          const result = original.apply(this, args);
          const ms = performance.now() - start;
          window.__qualityGl.calls++;
          // A wait on a sync is as long as it is asked to wait, whatever the GPU does.
          const asked = name === 'clientWaitSync' && args[2] > 0 ? args[2] / 1e6 : 0;
          if (Math.max(ms, asked) >= 25) window.__qualityGl.slow.push({ name, ms: Math.round(ms), askedToWaitMs: Math.round(asked) });
          return result;
        };
      }
    }
  });
  await page.goto(address);
  await page.locator(`[data-home-recent="${id}"]`).click({ timeout: 45_000 });
  await page.locator('[data-home-open]').click();
  const frames = () => page.evaluate(() => window.__viewerStatus?.frames ?? -1);
  /** Watches a phase: until the view has drawn three more frames, then for ${WATCH_MS} longer. Tells what the GL calls took. */
  const measure = async label => {
    await page.evaluate(() => { window.__qualityGl.slow.length = 0; });
    const before = await frames();
    await page.waitForFunction(n => (window.__viewerStatus?.frames ?? -1) >= n, before + 3, { timeout: 180_000 });
    await page.waitForTimeout(WATCH_MS);
    const slow = await page.evaluate(() => window.__qualityGl.slow.slice());
    return { label, framesDrawn: (await frames()) - before, slow };
  };
  await page.locator('[data-open-analysis]').click();
  phases.push(await measure('opening the view'));
  for (const preset of ['presentation', 'performance', 'balanced']) {
    if (preset === 'presentation') {
      await page.locator('[data-analysis-window] .analysis-menu > summary').click({ timeout: 60_000 });
      await page.locator('[data-graphics-open]').click({ timeout: 60_000 });
    }
    await page.locator('[data-graphics-preset]').selectOption(preset, { timeout: 180_000 });
    phases.push(await measure(`switch to ${preset}`));
    assert.equal(await page.locator('[data-graphics-preset]').inputValue(), preset);
  }
  const status = await page.evaluate(() => ({ ...window.__viewerStatus, holds: { ...window.__viewerStatus.holds } }));
  const worst = phases.flatMap(phase => phase.slow.map(call => ({ phase: phase.label, ...call }))).sort((a, b) => b.ms - a.ms);
  const report = { output, reduced: values.reduced, callLimitMs: CALL_LIMIT_MS, phases: phases.map(({ label, framesDrawn, slow }) => ({ label, framesDrawn, slowCalls: slow.length, slowest: slow.sort((a, b) => b.ms - a.ms).slice(0, 5) })), errors, glError: status.glError, contextLost: status.contextLost };
  await writeFile(resolve(output, 'viewer-stall-review.json'), JSON.stringify(report, null, 2));
  assert.deepEqual(errors, []);
  assert.equal(status.contextLost, false);
  assert.equal(status.glError, 0);
  for (const phase of phases) assert.ok(phase.framesDrawn >= 3, `${phase.label}: frames were drawn`);
  assert.deepEqual(worst.filter(call => call.ms >= CALL_LIMIT_MS), [], 'WebGL calls that held the page for a quarter of a second or more');
  console.log(JSON.stringify(report, null, 2));
} catch (error) {
  await page?.screenshot({ path: resolve(output, 'failure.png') }).catch(() => {});
  const gl = await page?.evaluate(() => window.__qualityGl ?? null).catch(() => null);
  await writeFile(resolve(output, 'failure.json'), JSON.stringify({ error: String(error), errors, gl, phases }, null, 2));
  throw error;
} finally { await browser?.close(); app.server.closeAllConnections?.(); await app.close(); }
