import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { Color } from 'three';
import { buildServer } from '../../apps/server/src/app.ts';
import { addHall, createReferenceProject, findCatalogItem, resolveCableColorCodes } from '../../packages/core/src/index.ts';
import { inspectSceneGlb } from '../../apps/web/src/viewer/assets/sceneHandoff.ts';

const { values } = parseArgs({ options: { channel: { type: 'string' }, full: { type: 'boolean', default: false }, output: { type: 'string', default: '_workspace/cable-colors-review' } } });
const output = resolve(values.output, new Date().toISOString().replace(/[:.]/g, '-'));
await mkdir(output, { recursive: true });
const app = await buildServer({ dataDir: resolve(output, 'data/projects'), catalogDir: resolve(output, 'data/catalog'), trashDir: resolve(output, 'data/trash'), dataDirOverrideFile: resolve(output, 'data/settings/data-dir.json'), seed: false, logger: false, webDist: resolve('apps/web/dist'), publicAssets: resolve('apps/web/public/assets') });
let browser, page;
const errors = [];
try {
  const source = createReferenceProject({ pods: 1, racksPerRow: 1, calibrate: false }).project;
  if (!values.full) {
    let compute = 0, network = 0;
    source.equipment = source.equipment.filter(e => {
      const category = findCatalogItem(e.catalogId)?.category;
      if (category === 'gpu-rack') return compute++ === 0;
      if (category === 'network-rack') return network++ < 2;
      return !category?.endsWith('-rack');
    });
  }
  const project = addHall(source, { name: 'Hall B' }).project;
  project.name = 'Cable colour convention acceptance';
  const created = await app.inject({ method: 'POST', url: '/api/projects', payload: project });
  assert.equal(created.statusCode, 201, created.body);
  const id = created.json().id, hallId = project.halls[0].id;
  const address = await app.listen({ host: '127.0.0.1', port: 0 });
  browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'], ...(values.channel ? { channel: values.channel } : {}) });
  page = await browser.newPage({ viewport: { width: 1600, height: 1100 } });
  page.on('pageerror', error => errors.push(String(error)));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.addInitScript(() => localStorage.setItem('aidc:uiLocale', 'en'));
  await page.addInitScript(() => {
    const NativeReader = window.FileReader;
    window.__qualityFileReads = [];
    window.FileReader = class extends NativeReader {
      readAsArrayBuffer(blob) {
        const record = { bytes: blob.size, done: false, error: null, resultBytes: null };
        window.__qualityFileReads.push(record);
        this.addEventListener('loadend', () => { record.done = true; record.error = this.error?.name ?? null; record.resultBytes = this.result?.byteLength ?? null; });
        return super.readAsArrayBuffer(blob);
      }
    };
  });
  await page.goto(address);
  await page.locator(`[data-home-recent="${id}"]`).click({ timeout: 45_000 });
  await page.locator('[data-home-open]').click();
  await page.locator('[data-open-analysis]').click();
  console.log('[colours] Opened real project view');
  const cables = page.locator('[data-analysis-window] [data-overlay="cables"]');
  if (await cables.getAttribute('aria-pressed') !== 'true') {
    const layers = page.locator('[data-analysis-window] [data-layers-toggle]');
    if (!await cables.isVisible()) await layers.click();
    await cables.click();
    await layers.click();
  }
  await page.waitForFunction(() => document.querySelectorAll('[data-cable-legend]').length > 0);
  const role = await page.locator('[data-cable-legend]').first().getAttribute('data-cable-legend');
  const more = page.locator('[data-analysis-window] .analysis-menu > summary');
  await more.click();
  await page.locator('[data-graphics-open]').click();
  await page.locator('[data-graphics-preset]').selectOption('presentation');
  await page.locator('[data-settings-tab="colors"]').click();
  await page.locator('[data-cable-color-scope]').selectOption('');
  await page.locator(`[data-cable-hex="${role}"]`).fill('#ff6b35');
  await page.locator(`[data-cable-meaning="${role}"]`).fill('Compute fabric · project');
  await page.locator(`[data-cable-apply="${role}"]`).click();
  console.log('[colours] Project default applied');
  await page.locator('[data-cable-color-scope]').selectOption(hallId);
  assert.equal(await page.locator(`[data-cable-hex="${role}"]`).inputValue(), '#ff6b35');
  await page.locator(`[data-cable-hex="${role}"]`).fill('#bd30ff');
  await page.locator(`[data-cable-meaning="${role}"]`).fill('Hall A · compute uplink');
  await page.locator(`[data-cable-apply="${role}"]`).click();
  console.log('[colours] Hall override applied');
  await page.screenshot({ path: resolve(output, 'colour-settings.png') });
  await page.locator('[data-settings-close]').click();
  assert.match(await page.locator(`[data-cable-legend="${role}"]`).textContent(), /Hall A · compute uplink/);
  assert.equal(await page.locator(`[data-cable-legend="${role}"] i`).evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(189, 48, 255)');
  await page.waitForFunction(() => window.__viewerStatus?.quality === 'presentation' && window.__viewerStatus?.glbPending === 0);
  await page.screenshot({ path: resolve(output, 'colour-view.png') });
  const ready = page.waitForEvent('download', { timeout: 120_000 });
  await more.click();
  await page.locator('[data-analysis-glb]').click();
  const download = await Promise.race([ready, page.locator('.analysis-export-error').waitFor({ timeout: 120_000 }).then(async () => { throw new Error(await page.locator('.analysis-export-error').textContent()); })]);
  await download.saveAs(resolve(output, 'scene.glb'));
  const bytes = await readFile(resolve(output, 'scene.glb'));
  assert.ok(bytes.length >= 20, `Empty GLB: ${bytes.toString('utf8')}`);
  const gltf = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString('utf8'));
  const { review } = inspectSceneGlb(bytes);
  assert.ok(!gltf.extensionsRequired?.includes('EXT_mesh_gpu_instancing'), 'Native export still requires an unsupported instancing extension');
  assert.equal(review.representation, 'project-hall'); assert.equal(review.view, 'project');
  assert.equal(review.project.id, id); assert.equal(review.project.hallId, hallId);
  assert.ok(review.camera.up && review.camera.nearM > 0 && review.camera.farM > review.camera.nearM);
  const convention = gltf.nodes.find(node => node.extras?.aidcCableColors)?.extras.aidcCableColors;
  assert.equal(convention.hallId, hallId);
  assert.deepEqual(convention.codes[role], { color: '#bd30ff', meaning: 'Hall A · compute uplink', label: `cabling.visual.${role}` });
  const cableNodes = gltf.nodes.filter(node => node.extras?.aidcCableRole === role && node.mesh !== undefined);
  assert.ok(cableNodes.length > 0, 'No tagged detailed cable geometry');
  const roleHighlights = gltf.nodes.find(node => node.extras?.aidcCableHighlights)?.extras.aidcCableHighlights;
  assert.deepEqual(roleHighlights[role].ends.map(end=>end.side), ['A','B']);
  for (const node of cableNodes) for (const primitive of gltf.meshes[node.mesh].primitives) {
    const jacket=node.extras.aidcCableJacket.color;
    assert.notEqual(jacket,'#bd30ff', 'Cable role labels unexpectedly change the exported jacket');
    const expected = new Color(jacket).toArray();
    const rgb = gltf.materials[primitive.material].pbrMetallicRoughness.baseColorFactor;
    for (let axis = 0; axis < 3; axis++) assert.ok(Math.abs(rgb[axis] - expected[axis]) < 1e-6, 'Exported cable material disagrees with jacket metadata');
  }
  await page.waitForFunction(async ({ id, hallId, role }) => {
    const p = await fetch(`/api/projects/${id}`).then(r => r.json());
    return p.halls?.find(h => h.id === hallId)?.cableColorCodes?.[role]?.color === '#bd30ff';
  }, { id, hallId, role });
  const saved = (await app.inject({ method: 'GET', url: `/api/projects/${id}` })).json();
  assert.equal(resolveCableColorCodes(saved, project.halls[1].id)[role].color, '#ff6b35');
  assert.deepEqual(saved.equipment, project.equipment);
  assert.deepEqual(saved.network, project.network);
  await page.reload();
  const recent = page.locator(`[data-home-recent="${id}"]`);
  if (await recent.isVisible()) {
    await recent.click();
    await page.locator('[data-home-open]').click();
  }
  await page.locator('[data-settings-button]').first().click();
  await page.locator('[data-settings-tab="colors"]').click();
  await page.locator('[data-cable-color-scope]').selectOption(hallId);
  assert.equal(await page.locator(`[data-cable-hex="${role}"]`).inputValue(), '#bd30ff');
  await page.locator(`[data-cable-reset="${role}"]`).click();
  assert.equal(await page.locator(`[data-cable-hex="${role}"]`).inputValue(), '#ff6b35');
  assert.equal(await page.locator(`[data-cable-meaning="${role}"]`).inputValue(), 'Compute fabric · project');
  assert.deepEqual(errors, []);
  await writeFile(resolve(output, 'project.json'), JSON.stringify(saved, null, 2));
  const report = { output, errors, role, hallId, fullScene: values.full, sceneBytes: bytes.length, review, palette: convention.codes, cableNodes: cableNodes.length, persistedAfterReload: true, restoredInheritance: true, physicalPlanUnchanged: true };
  await writeFile(resolve(output, 'cable-colors-review.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
} catch (error) {
  await page?.screenshot({ path: resolve(output, 'failure.png') }).catch(() => {});
  const fileReads = await page?.evaluate(() => window.__qualityFileReads ?? []).catch(() => []);
  await writeFile(resolve(output, 'failure.json'), JSON.stringify({ error: String(error), errors, fileReads }, null, 2));
  throw error;
} finally { await browser?.close(); app.server.closeAllConnections?.(); await app.close(); }
