import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { buildServer } from '../../apps/server/src/app.ts';
import { createReferenceProject, findCatalogItem, inspectSceneGlb } from '../../packages/core/src/index.ts';

const { values } = parseArgs({ options: { channel: { type: 'string', default: 'chrome' }, full: { type: 'boolean', default: false }, engine: { type: 'string' }, output: { type: 'string', default: '_workspace/native-view-review' } } });
const output = resolve(values.output, new Date().toISOString().replace(/[:.]/g, '-'));
await mkdir(output, { recursive: true });
const sessionDir = resolve(output, 'sessions');
const app = await buildServer({ dataDir: resolve(output, 'data/projects'), catalogDir: resolve(output, 'data/catalog'), trashDir: resolve(output, 'data/trash'), dataDirOverrideFile: resolve(output, 'data/settings/data-dir.json'), seed: false, logger: false, webDist: resolve('apps/web/dist'), publicAssets: resolve('apps/web/public/assets'), nativeView: { ...(values.engine ? { engine: resolve(values.engine) } : {}), sessionDir } });
let browser, page;
const errors = [], cases = [];
app.addHook('onResponse', async (req, reply) => { if (req.url.startsWith('/api/native-view') && req.method !== 'PUT' && req.method !== 'GET') console.log(`[native HTTP] ${req.method} ${req.url}: ${reply.statusCode}`); });
try {
  const project = createReferenceProject({ pods: 1, racksPerRow: 1, calibrate: false }).project;
  if (!values.full) {
    let compute = 0, network = 0;
    project.equipment = project.equipment.filter(e => {
      const category = findCatalogItem(e.catalogId)?.category;
      if (category === 'gpu-rack') return compute++ === 0;
      if (category === 'network-rack') return network++ < 2;
      return !category?.endsWith('-rack');
    });
  }
  project.name = 'Native desktop lifecycle acceptance';
  const response = await app.inject({ method: 'POST', url: '/api/projects', payload: project });
  assert.equal(response.statusCode, 201, response.body);
  const id = response.json().id;
  const before = (await app.inject({ method: 'GET', url: `/api/projects/${id}` })).json();
  const address = await app.listen({ host: '127.0.0.1', port: 0 });
  await writeFile(resolve(output, 'connection.json'), JSON.stringify({ address }));
  browser = await chromium.launch({ headless: true, channel: values.channel });
  page = await browser.newPage({ viewport: { width: 1600, height: 1100 } });
  page.on('pageerror', error => errors.push(String(error)));
  page.on('response', r => { if (new URL(r.url()).pathname === '/api/native-view/sessions') console.log(`[native browser] session response ${r.status()}`); });
  page.on('requestfailed', r => { if (r.url().includes('/api/native-view')) console.log(`[native browser] ${r.failure()?.errorText}`); });
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
  await page.addInitScript(() => { localStorage.setItem('aidc:uiLocale', 'en'); localStorage.removeItem('aidc:graphics:v1'); });
  await page.goto(address);
  console.log('[native] Local app loaded');
  await page.locator(`[data-home-recent="${id}"]`).click({ timeout: 45000 });
  await page.locator('[data-home-open]').click();
  await page.locator('[data-open-analysis]').click();
  await page.waitForFunction(() => (window.__viewerStatus?.frames ?? 0) > 20 && window.__viewerStatus?.glbPending === 0);
  const settings = await page.evaluate(() => localStorage.getItem('aidc:graphics:v1'));
  await page.waitForFunction(() => !document.querySelector('[data-native-open]')?.disabled);
  console.log('[native] Browser scene ready; preparing native detail');

  const waitPhase = async phase => {
    await Promise.race([
      page.waitForFunction(value => document.querySelector('[data-native-view]')?.getAttribute('data-native-phase') === value, phase, { timeout: 150000 }),
      page.locator('[data-native-error]').waitFor({ timeout: 150000 }).then(async () => { throw new Error(await page.locator('[data-native-error]').textContent()); }),
    ]);
  };
  const open = async (quality, scale, backend) => {
    await page.locator('[data-native-quality]').selectOption(quality);
    await page.locator('[data-native-scale]').selectOption(String(scale));
    await page.locator('[data-native-backend]').selectOption(backend);
    await page.locator('[data-native-open]').click({ timeout: 90000 });
    console.log('[native] Open click returned');
    await waitPhase('ready');
    const info = (await app.inject({ method: 'GET', url: '/api/native-view' })).json();
    assert.equal(info.active.length, 1);
    const session = info.active[0];
    console.log(`[native] ${quality}/${backend}/${scale}: ${session.id} ready in the app`);
    const status = await page.request.get(`${address}/api/native-view/sessions/${session.id}`).then(r => r.json());
    assert.equal(status.phase, 'ready'); assert.ok(status.adapter); assert.equal(status.renderer, backend);
    const source = await readFile(resolve(sessionDir, session.id, 'scene.glb'));
    const { gltf, review } = inspectSceneGlb(source);
    const native = JSON.parse(await readFile(resolve(sessionDir, session.id, 'state.json'), 'utf8'));
    assert.equal(native.sourceSha256, status.sourceSha256);
    assert.equal(native.rendered, true);
    assert.ok(native.statistics.normal_mapped_materials > 0);
    assert.equal(review.quality.detailed, true);
    assert.equal(review.project.id, id);
    assert.ok(review.camera.position[1] < before.halls[0].clearHeight, 'Native camera remained outside the restored ceiling');
    assert.ok(gltf.nodes.some(n => n.extras?.aidcInterior === 'ceiling'));
    assert.ok(gltf.nodes.some(n => n.extras?.aidcInterior === 'wall'));
    assert.ok(gltf.nodes.some(n => n.extras?.aidcNativeView?.interior === true));
    const equipment = new Set(gltf.nodes.map(n => n.extras?.aidcCollision?.equipmentId).filter(Boolean));
    assert.deepEqual([...equipment].sort(), before.equipment.filter(e => e.hallId === before.halls[0].id).map(e => e.id).sort());
    const png = await readFile(resolve(sessionDir, session.id, 'initial.png'));
    assert.equal(png.readUInt32BE(0), 0x89504e47);
    await writeFile(resolve(output, `${quality}-${backend}-${scale}.png`), png);
    await page.screenshot({ path: resolve(output, `app-${quality}-${backend}-${scale}.png`) });
    assert.equal(await page.evaluate(() => localStorage.getItem('aidc:graphics:v1')), settings, 'Native preparation changed browser graphics preferences');
    const entry = { ...status, bytes: source.length, camera: review.camera, native: native.statistics };
    cases.push(entry); console.log(`[native] ${quality}/${backend}: real ${status.adapter} frame verified`);
    return session;
  };

  await open('normal', 1, 'forward_plus');
  assert.deepEqual((await app.inject({ method: 'GET', url: `/api/projects/${id}` })).json(), before, 'Native rendering changed the engineering project');
  // Change a real persisted project property through the ordinary settings UI.
  await page.locator('[data-graphics-open]').click();
  await page.locator('[data-settings-tab="colors"]').click();
  const role = await page.locator('[data-cable-hex]').first().getAttribute('data-cable-hex');
  await page.locator(`[data-cable-hex="${role}"]`).fill('#b834ff');
  await page.locator(`[data-cable-apply="${role}"]`).click();
  await page.locator('[data-settings-close]').click();
  await waitPhase('stale');
  console.log('[native] Project change invalidated the running view');
  await open('high', .75, 'forward_plus');
  await page.locator('[data-native-close]').click(); await waitPhase('closed');
  await open('normal', .5, 'gl_compatibility');
  await page.locator('[data-native-close]').click(); await waitPhase('closed');
  await page.locator('[data-native-open]').click();
  await waitPhase('preparing');
  await page.locator('[data-native-close]').click();
  await page.waitForFunction(() => !document.querySelector('[data-native-open]')?.disabled, null, { timeout: 45000 });
  await page.waitForFunction(() => window.__viewerStatus?.glbPending === 0);
  const info = await page.request.get(`${address}/api/native-view`).then(r => r.json());
  assert.equal(info.active.length, 0, 'Cancelled preparation left a native process running');
  assert.deepEqual(errors, []);
  const report = { output, errors, browserPreferencesPreserved: true, projectUnchangedBeforeExplicitEdit: true, staleRejected: true, cancelled: true, cases };
  await writeFile(resolve(output, 'native-view-review.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ output, cases: cases.length, errors }, null, 2));
} catch (error) {
  await page?.screenshot({ path: resolve(output, 'failure.png') }).catch(() => {});
  await writeFile(resolve(output, 'failure.json'), JSON.stringify({ error: String(error), errors, cases }, null, 2));
  throw error;
} finally { await browser?.close(); app.server.closeAllConnections?.(); await app.close(); }
