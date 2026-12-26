import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { _electron as electron } from 'playwright';
import { createReferenceProject, inspectSceneGlb, nativeFieldContext, verifyNativeField } from '../../packages/core/src/index.ts';
import { experimentDigest } from '../../packages/thermal/src/index.ts';
import {auditContainmentSource} from './containment-source-audit.mjs';
import {inspectPreviewHandoff} from './preview-handoff-review.mjs';
import {auditRackBlankingSource} from './rack-blanking-source-audit.mjs';
import {auditCompactHostSource} from './compact-host-source-audit.mjs';
import {auditRackMountingSource} from './rack-mounting-source-audit.mjs';

const { values } = parseArgs({ options: { executable: { type: 'string' }, packaged: { type: 'boolean', default: false }, project: { type: 'string' }, 'baseline-only': { type: 'boolean', default: false },'preview-handoff':{type:'string'},blanking:{type:'string',default:'as-designed'}, output: { type: 'string', default: '_workspace/desktop-field-review' } } });
assert.ok(['as-designed','on','off'].includes(values.blanking));
assert.ok(!values['preview-handoff']||['observe','verify'].includes(values['preview-handoff']));
assert.ok(values.executable, 'Pass --executable for the Electron runtime or packaged AIDC Studio executable');
const output = resolve(values.output, new Date().toISOString().replace(/[:.]/g, '-'));
const data = resolve(output, 'data/projects'); await mkdir(data, { recursive: true });
const sourceProject = values.project ? await readFile(resolve(values.project), 'utf8') : null;
const project = sourceProject ? JSON.parse(sourceProject) : createReferenceProject({ pods: 1, racksPerRow: 1, calibrate: false }).project;
project.id = 'desktop-field-review'; project.name = 'Desktop solved CFD and what-if acceptance';
await writeFile(resolve(data, `${project.id}.json`), JSON.stringify(project));
const env = { ...process.env, AIDC_DESKTOP_USER_DATA: resolve(output, 'user-data'), AIDC_DATA_DIR: data, AIDC_SEED: '0' };
delete env.ELECTRON_RUN_AS_NODE;
if(values.packaged)delete env.AIDC_GODOT_BIN;
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const rawHash = array => hash(Buffer.from(array.buffer, array.byteOffset, array.byteLength));
const arrays = result => [result.temperature, result.velocity, result.solid, result.blockedFaces.x, result.blockedFaces.y, result.blockedFaces.z];
const errors = [], cases = [];
let desktop, page, address;
async function waitFor(predicate, message, timeout = 150000) {
  const start = Date.now();
  while (Date.now() - start < timeout) { if (await predicate()) return; await new Promise(done => setTimeout(done, 200)); }
  throw new Error(message);
}
const readNative = id => readFile(resolve(data, '.native-view', id, 'state.json'), 'utf8').then(JSON.parse);
const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
let previous;
async function openAndInspect(kind, expected) {
  assert.equal(await page.locator('[data-native-field]').isChecked(), true);
  await page.waitForFunction(() => !document.querySelector('[data-native-open]')?.disabled);
  await page.locator('[data-native-open]').click({ timeout: 90000 });
  console.log(`[desktop CFD] Opening actual native ${kind}`);
  // A large immutable export can keep the renderer busy longer than a locator's default 30 s.
  // Keep one bounded readiness wait, including explicit UI errors, for the actual large fixture.
  await page.waitForFunction(() => document.querySelector('[data-native-error]') ||
    ['ready','error'].includes(document.querySelector('[data-native-view]')?.getAttribute('data-native-phase')),
  null,{timeout:180000});
  const error=page.locator('[data-native-error]');
  assert.equal(await page.locator('[data-native-view]').getAttribute('data-native-phase'),'ready',
    await error.count()?await error.textContent():`${kind} native readiness failed`);
  const info = await page.request.get(`${address}/api/native-view`).then(r => r.json());
  assert.equal(info.active.length, 1);
  const session = await page.request.get(`${address}/api/native-view/sessions/${info.active[0].id}`).then(r => r.json());
  const native = await readNative(session.id), dir = resolve(data, '.native-view', session.id);
  assert.equal(native.phase, 'ready'); assert.equal(native.rendered, true); assert.equal(native.renderer, 'forward_plus');
  assert.equal(session.field.phase, 'ready'); assert.equal(native.field.case, kind);
  assert.equal(native.field.execution, 'GPU compute + resident state textures'); assert.equal(native.field.diagnostic_readbacks, 0);
  assert.equal(native.field.input_sha256, expected.sha256); assert.equal(native.field.count, 4000);
  assert.equal(native.field.converged, true); assert.ok(native.field.elapsed_seconds > 0);
  assert.equal(native.statistics.batching.spatial_cell_m,2);
  const bytes = await readFile(resolve(dir, 'scene.glb')), scene = inspectSceneGlb(bytes);
  assert.equal(hash(bytes), session.sourceSha256); assert.equal(scene.review.quality.detailed, true);
  const field = await readFile(resolve(dir, 'field.aidf'));
  const decoded = await verifyNativeField(field, native.field.field_sha256, session.sourceSha256);
  assert.deepEqual(nativeFieldContext(decoded.header), scene.analysis);
  assert.deepEqual(arrays(decoded.data).map(rawHash), expected.hashes);
  const containments = scene.gltf.nodes.filter(n => n.extras?.aidcContainment);
  const containmentAudit=auditContainmentSource(bytes,scene.gltf,expected.inputs,scene.review.project.hallId,kind==='containment');
  const blankingAudit=auditRackBlankingSource(bytes,scene.gltf,expected.inputs,scene.review.project.hallId);
  const hostExteriorAudit=auditCompactHostSource(bytes,scene.gltf,expected.inputs.project,scene.review.project.hallId,expected.inputs.library);
  const mountingAudit=auditRackMountingSource(bytes,scene.gltf,expected.inputs.project,scene.review.project.hallId,expected.inputs.library);
  assert.ok(native.statistics.normal_mapped_materials > 0);
  if (previous) {
    assert.equal((await readNative(previous.id)).phase, 'closed');
    await waitFor(() => !alive(previous.processId), 'Previous native process remained alive', 5000);
  }
  await writeFile(resolve(output, `${kind}-native.png`), await readFile(resolve(dir, 'initial.png')));
  await page.screenshot({ path: resolve(output, `${kind}-desktop.png`) });
  const report = { kind, session, native, zeroLossArrayHashes: expected.hashes, containmentGeometry: containments.length,containmentAudit,blankingAudit,hostExteriorAudit,mountingAudit };
  cases.push(report); previous = { id: session.id, processId: native.processId };
  if(values['preview-handoff'])report.previewHandoff=await inspectPreviewHandoff({desktop,page,output,mode:values['preview-handoff'],processId:native.processId,readNative:()=>readNative(session.id),markNativeStale:async()=>{const response=await fetch(`${address}/api/native-view/sessions/${session.id}/control`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({kind:'stale'})});assert.equal(response.ok,true);},analysis:scene.analysis,source:{sha256:session.sourceSha256,meshes:scene.gltf.meshes.length,materials:scene.gltf.materials.length,images:scene.gltf.images.length}});
  await writeFile(resolve(output, 'progress.json'), JSON.stringify(cases, null, 2));
  console.log(JSON.stringify({ kind, input: native.field.input_sha256, adapter: native.adapter, instances: native.statistics.mesh_instances, containmentGeometry: containments.length }));
}
async function assertStale() {
  await waitFor(async () => (await readNative(previous.id)).phase === 'stale', 'Native view did not acknowledge stale inputs');
  const state = await readNative(previous.id);
  assert.equal(state.field.paused, true); assert.equal(state.field_visible, false);
}
try {
  desktop = await electron.launch({ executablePath: resolve(values.executable), args: values.packaged?[]:[resolve('tools/release/desktop-main.cjs')], cwd: resolve('.'), env, timeout: 60000 });
  const runtime = await desktop.evaluate(({ app }) => ({ packaged: app.isPackaged, electron: process.versions.electron }));
  assert.equal(runtime.packaged, values.packaged);
  page = await desktop.firstWindow({ timeout: 60000 });
  await page.waitForURL('http://127.0.0.1:*/**'); address = new URL(page.url()).origin;
  await page.evaluate(() => localStorage.setItem('aidc:uiLocale', 'en')); await page.reload();
  if(values['preview-handoff']){
    await page.evaluate(()=>localStorage.setItem('aidc:graphics:v1',JSON.stringify({preset:'balanced',resolution:1,adaptive:false,detailed:false,ao:true,shadows:2048})));await page.reload();
  }
  page.on('pageerror', error => errors.push(String(error)));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
  await page.locator(`[data-home-recent="${project.id}"]`).click({ timeout: 45000 });
  await page.locator('[data-home-open]').click();
  await page.locator('[data-nav-page="cooling"]').click();
  const cfd = page.locator('.section').filter({ has: page.locator('[data-cfd-run]') });
  await cfd.getByRole('radio', { name: '0.5 m', exact: true }).click();
  await cfd.getByLabel('Max steps', { exact: true }).fill('600'); await cfd.getByLabel('Max steps', { exact: true }).press('Tab');
  if(values.blanking!=='as-designed')await cfd.getByLabel('Blanking panels',{exact:true}).selectOption(values.blanking);
  await page.locator('[data-cfd-run]').click();
  console.log('[desktop CFD] Solving the normal-run worker field');
  await page.waitForFunction(() => window.__aidcApp.getState().thermal.status === 'done', null, { timeout: 180000 });
  const current = await page.evaluate(async () => {
    const { thermal, project } = window.__aidcApp.getState(), completed = thermal.completed;
    const result = completed.result;
    const hashes = await Promise.all([result.temperature, result.velocity, result.solid, result.blockedFaces.x, result.blockedFaces.y, result.blockedFaces.z].map(async array => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', array)), n => n.toString(16).padStart(2, '0')).join('')));
    return { inputs: completed.inputs, hashes, rackInlets:result.metrics.racks.map(r=>({id:r.id,inletAvgC:r.inletAvgC,inletMaxC:r.inletMaxC})),snapshotChanged: JSON.stringify(project) !== JSON.stringify(completed.inputs.project) };
  });
  assert.equal(current.snapshotChanged, true, 'Normal input capture was reconstructed after saving its result');
  current.sha256 = await experimentDigest(current.inputs);
  await writeFile(resolve(output,'normal-worker.json'),JSON.stringify(current,null,2));
  // A hidden preview overlay must not remove real physical containment from a native CFD scene.
  await page.evaluate(() => window.__aidcApp.getState().setOverlays({ containment: false }));
  if(values['preview-handoff'])await page.evaluate(()=>window.__aidcApp.getState().setOverlays({airflow:true}));
  await page.locator('[data-open-analysis]').click();
  await openAndInspect('current', current);
  if (!values['baseline-only']) {
    await page.locator('[data-analysis-close]').click();
    await page.locator('[data-experiments-run]').click();
    console.log('[desktop CFD] Solving all five actual what-if worker fields');
    await page.waitForFunction(() => document.querySelectorAll('[data-experiment-status="done"]').length === 5, null, { timeout: 240000 });
    const bundlePath = resolve(output, 'experiments.json');
    // Electron owns its native save dialog. Observe its actual DownloadItem and save only into
    // this isolated review directory; Playwright's browser download event does not acknowledge it.
    const appWindow=await desktop.browserWindow(page);
    await appWindow.evaluate((win, path) => {
      globalThis.__aidcReviewDownload = 'pending';
      win.webContents.session.once('will-download', (_event, item) => {
        item.setSavePath(path);
        item.once('done', (_event, state) => { globalThis.__aidcReviewDownload = state; });
      });
    }, bundlePath);await appWindow.dispose();
    await page.locator('[data-experiments-export]').click();
    await waitFor(async () => {
      const state = await desktop.evaluate(() => globalThis.__aidcReviewDownload);
      if (['cancelled', 'interrupted'].includes(state)) throw new Error(`Electron field download ${state}`);
      return state === 'completed';
    }, 'Electron field download did not complete', 30000);
    const bundle = JSON.parse(await readFile(bundlePath, 'utf8'));
    await page.locator('[data-experiment-open="baseline"]').click();
    // Selecting the baseline invalidates the normal-run native snapshot immediately.
    await assertStale();
    for (const item of bundle.cases) {
      assert.equal(item.status, 'done'); assert.equal(await experimentDigest(item.inputs), item.sha256);
      if (item.kind !== 'baseline') { await page.locator('[data-experiment-view]').selectOption(item.kind); await assertStale(); }
      const result = item.result;
      const typed = { ...result, temperature: Float32Array.from(result.temperature), velocity: Float32Array.from(result.velocity), solid: Uint8Array.from(result.solid), blockedFaces: { x: Uint8Array.from(result.blockedFaces.x), y: Uint8Array.from(result.blockedFaces.y), z: Uint8Array.from(result.blockedFaces.z) } };
      await openAndInspect(item.kind, { sha256: item.sha256, hashes: arrays(typed).map(rawHash),inputs:item.inputs });
    }
  }
  await page.locator('[data-analysis-close]').click();
  await page.evaluate(() => window.__aidcApp.getState().update(p => { p.cableColorCodes = { oob: { color: '#123456', meaning: 'QA management' } }; }));
  await assertStale();
  await desktop.close(); desktop = undefined;
  await waitFor(async () => (await readNative(previous.id)).phase === 'closed', 'App shutdown did not close the last native renderer', 10000);
  await waitFor(() => !alive(previous.processId), 'App shutdown left the native process alive', 5000);
  await assert.rejects(fetch(`${address}/api/health`, { signal: AbortSignal.timeout(1000) }));
  assert.deepEqual(errors, []);
  if(sourceProject)assert.equal(await readFile(resolve(values.project),'utf8'),sourceProject,'Review changed its source project file');
  const report = { passed: true, output, runtime, errors, sourceProject:values.project?resolve(values.project):null,baselineOnly:values['baseline-only'],blanking:values.blanking,exactNormalWorkerCapture: true, allFieldsLossless: true, selectedCasesBound: !values['baseline-only'], staleHidden: true, appShutdownVerified: true, cases };
  await writeFile(resolve(output, 'desktop-field-review.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ passed: true, output, cases: cases.map(c => c.kind) }));
} catch (error) {
  await page?.screenshot({ path: resolve(output, 'failure.png') }).catch(() => {});
  await writeFile(resolve(output, 'failure.json'), JSON.stringify({ error: String(error), errors, cases }, null, 2));
  throw error;
} finally { await desktop?.close(); }
