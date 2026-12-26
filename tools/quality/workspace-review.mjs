import assert from 'node:assert/strict';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { buildServer } from '../../apps/server/src/app.ts';
import { buildHallPrims,createReferenceProject } from '../../packages/core/src/index.ts';
import {lightStrips} from '../../apps/web/src/viewer/geometry/primMeshes.ts';
import {hallLightingRig} from '../../apps/web/src/viewer/hallLighting.ts';

const { values } = parseArgs({ options: { channel: { type: 'string' }, output: { type: 'string', default: '_workspace/workspace-review' }, plain: { type: 'boolean', default: false } } });
const output = resolve(values.output, new Date().toISOString().replace(/[:.]/g, '-'));
await mkdir(output, { recursive: true });
const app = await buildServer({
  dataDir: resolve(output, 'data/projects'), catalogDir: resolve(output, 'data/catalog'),
  trashDir: resolve(output, 'data/trash'), dataDirOverrideFile: resolve(output, 'data/settings/data-dir.json'),
  seed: false, logger: false, webDist: resolve('apps/web/dist'), publicAssets: resolve('apps/web/public/assets'),
});
let browser;
const errors = [];
try {
  const project = createReferenceProject({ pods: 1, racksPerRow: 1, calibrate: false }).project;
  project.name = 'Graphics acceptance fixture';
  const created = await app.inject({ method: 'POST', url: '/api/projects', payload: project });
  assert.equal(created.statusCode, 201, created.body);
  const id = created.json().id;
  const before = (await app.inject({ method: 'GET', url: `/api/projects/${id}` })).json();
  const address = await app.listen({ host: '127.0.0.1', port: 0 });
  browser = await chromium.launch({ headless: true, ...(values.channel ? { channel: values.channel } : {}) });
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  page.setDefaultTimeout(120_000);
  page.on('pageerror', error => { errors.push(String(error)); console.error(String(error)); });
  page.on('console', message => { if (message.type() === 'error') { errors.push(message.text()); console.error(message.text()); } });
  await page.addInitScript(() => localStorage.setItem('aidc:uiLocale', 'en'));
  if (values.plain) await page.addInitScript(() => { window.__AIDC_VIEWER_FLAGS = { postfx: false }; });
  await page.goto(address);
  await page.locator(`[data-home-recent="${id}"]`).click({ timeout: 45_000 });
  await page.locator('[data-home-open]').click();
  await page.locator('[data-open-analysis]').click();
  await page.locator('[data-analysis-window][open]').waitFor();
  console.log('[quality] Project 3D view opened');
  await page.waitForFunction(() => (window.__viewerStatus?.frames ?? 0) > 30 && window.__viewerStatus.glbPending === 0, null, { timeout: 240_000 });
  const menu = page.locator('[data-analysis-window] .analysis-menu');
  const openMenu = async () => {
    if (await menu.getAttribute('open') === null) await menu.locator(':scope > summary').click();
  };
  await openMenu();
  await page.locator('[data-graphics-open]').click();
  assert.equal(await page.locator('[data-analysis-window] [data-settings-dialog]').count(), 1);
  await page.locator('[data-graphics-preset]').selectOption('presentation');
  await page.waitForFunction(() => window.__viewerStatus?.quality === 'presentation' && window.__viewerStatus?.dpr === 1.5);
  if (values.plain) await page.locator('[data-graphics-fallback]').waitFor();
  await page.screenshot({ path: resolve(output, 'graphics-settings.png') });
  await page.locator('[data-settings-close]').click();
  console.log('[quality] Presentation settings applied');
  await openMenu();
  const pngReady = page.waitForEvent('download');
  await page.locator('[data-analysis-png]').click();
  const png = await pngReady, pngPath = resolve(output, 'project-view.png');
  await png.saveAs(pngPath);
  const pngBytes = await readFile(pngPath);
  assert.equal(pngBytes.readUInt32BE(0), 0x89504e47);
  console.log('[quality] PNG saved; checking project GLB');
  await openMenu();
  const glbReady = page.waitForEvent('download', { timeout: 240_000 });
  await page.locator('[data-analysis-glb]').click();
  const glb = await Promise.race([glbReady, page.locator('.analysis-export-error').waitFor({ timeout: 240_000 }).then(async () => { throw new Error(await page.locator('.analysis-export-error').textContent()); })]), glbPath = resolve(output, 'project-view.glb');
  await glb.saveAs(glbPath);
  const glbBytes = await readFile(glbPath);
  assert.equal(glbBytes.readUInt32LE(0), 0x46546c67);
  const gltf = JSON.parse(glbBytes.subarray(20, 20 + glbBytes.readUInt32LE(12)).toString('utf8'));
  assert.ok(gltf.nodes.every(node => !node.extras?.part), 'Renderer internals leaked into GLB extras');
  const envelopes=gltf.nodes.filter(node=>node.extras?.aidcCollision);
  assert.ok(envelopes.length>0&&envelopes.every(node=>node.mesh===undefined),'Collision envelopes must be metadata without render geometry');
  assert.deepEqual([...new Set(envelopes.map(node=>node.extras.aidcCollision.equipmentId))].sort(),[...new Set(gltf.nodes.map(node=>node.extras?.equipmentId).filter(Boolean))].sort(),'Visible equipment and collision envelope identities differ');
  const rigs=gltf.nodes.filter(node=>node.extras?.aidcLighting);assert.equal(rigs.length,1);
  const expectedRig=hallLightingRig(lightStrips(buildHallPrims(before,null,{hallId:before.halls[0].id}).prims),before.halls[0].clearHeight);
  assert.deepEqual(rigs[0].extras.aidcLighting,expectedRig,'Project export lost its actual fixture-derived lighting rig');
  const runtime = await page.evaluate(() => ({ ...window.__viewerStatus }));
  if (values.plain) assert.equal(runtime.fxLevel, 2);
  assert.equal(runtime.glError, 0);
  await page.locator('[data-analysis-close]').click();
  await page.waitForFunction(() => window.__viewerStatus?.active === false);
  const after = (await app.inject({ method: 'GET', url: `/api/projects/${id}` })).json();
  assert.deepEqual(after, before, 'Graphics preferences changed the stored design');
  const report = { errors, projectUnchanged: true, plain: values.plain, runtime, collisionEnvelopes:envelopes.length, declaredLights:expectedRig.lights.length,lightingRevision:expectedRig.revision, pngPixels: [pngBytes.readUInt32BE(16), pngBytes.readUInt32BE(20)], output };
  await writeFile(resolve(output, 'workspace-review.json'), JSON.stringify(report, null, 2));
  assert.deepEqual(errors, []);
  console.log(JSON.stringify(report, null, 2));
} catch (error) {
  await writeFile(resolve(output, 'failure.json'), JSON.stringify({ error: String(error), errors }, null, 2));
  throw error;
} finally { await browser?.close(); app.server.closeAllConnections?.(); await app.close(); }
