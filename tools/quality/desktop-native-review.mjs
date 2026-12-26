import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { _electron as electron } from 'playwright';
import { createReferenceProject } from '../../packages/core/src/index.ts';

const { values } = parseArgs({ options: { executable: { type: 'string' }, packaged: { type: 'boolean', default: false }, output: { type: 'string', default: '_workspace/desktop-native-review' } } });
assert.ok(values.executable, '--executable must name the Electron runtime or packaged AIDC Studio executable');
const output = resolve(values.output, new Date().toISOString().replace(/[:.]/g, '-'));
const data = resolve(output, 'data/projects');
await mkdir(data, { recursive: true });
const project = createReferenceProject({ pods: 1, racksPerRow: 1, calibrate: false }).project;
project.id = 'desktop-native-review'; project.name = 'Desktop native lifecycle acceptance';
await writeFile(resolve(data, `${project.id}.json`), JSON.stringify(project));
const env = { ...process.env, AIDC_DESKTOP_USER_DATA: resolve(output, 'user-data'), AIDC_DATA_DIR: data, AIDC_SEED: '0' };
delete env.ELECTRON_RUN_AS_NODE;
// A packaged acceptance must resolve its own copied runtime, without a development machine override.
if (values.packaged) delete env.AIDC_GODOT_BIN;
let desktop, page, native, address;
const errors = [];
process.on('uncaughtExceptionMonitor', error => {
  writeFileSync(resolve(output, 'launch-failure.json'), JSON.stringify({ error: String(error), errors, packagedExecutionVerified: false }, null, 2));
});
try {
  desktop = await electron.launch({ executablePath: resolve(values.executable), args: values.packaged ? [] : [resolve('tools/release/desktop-main.cjs')], cwd: resolve('.'), env, timeout: 60000 });
  const runtime = await desktop.evaluate(({ app }) => ({ packaged: app.isPackaged, electron: process.versions.electron, userData: app.getPath('userData') }));
  assert.equal(runtime.packaged, values.packaged);
  page = await desktop.firstWindow({ timeout: 60000 });
  await page.waitForURL('http://127.0.0.1:*/**', { timeout: 60000 });
  address = new URL(page.url()).origin;
  await page.evaluate(() => localStorage.setItem('aidc:uiLocale', 'en'));
  await page.reload();
  page.on('pageerror', error => errors.push(String(error)));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
  await page.locator(`[data-home-recent="${project.id}"]`).click({ timeout: 45000 });
  await page.locator('[data-home-open]').click();
  await page.locator('[data-open-analysis]').click();
  await page.waitForFunction(() => !document.querySelector('[data-native-open]')?.disabled);
  await page.locator('[data-native-quality]').selectOption('high');
  await page.locator('[data-native-scale]').selectOption('0.75');
  await page.locator('[data-native-open]').click({ timeout: 90000 });
  console.log('[desktop] Actual app requested the high native renderer');
  await Promise.race([
    page.waitForFunction(() => document.querySelector('[data-native-view]')?.getAttribute('data-native-phase') === 'ready', null, { timeout: 150000 }),
    page.locator('[data-native-error]').waitFor({ timeout: 150000 }).then(async () => { throw new Error(await page.locator('[data-native-error]').textContent()); }),
  ]);
  const info = await page.request.get(`${address}/api/native-view`).then(r => r.json());
  assert.equal(info.active.length, 1);
  const session = info.active[0], dir = resolve(data, '.native-view', session.id);
  native = JSON.parse(await readFile(resolve(dir, 'state.json'), 'utf8'));
  assert.equal(native.phase, 'ready'); assert.equal(native.rendered, true);
  assert.equal(native.sourceSha256, session.sourceSha256); assert.ok(native.processId > 0);
  assert.equal(native.renderer, 'forward_plus'); assert.ok(native.statistics.normal_mapped_materials > 0);
  assert.equal(native.antialiasing.requested,'auto');assert.equal(native.antialiasing.effective,'msaa4');
  assert.equal(native.antialiasing.render_scale,.75);assert.equal(native.antialiasing.taa,false);
  assert.equal(native.statistics.texture_sampling.policy,'aidc.asset-mipmaps/1');
  assert.equal(native.statistics.texture_sampling.mip0_preserved,true);
  assert.deepEqual(native.statistics.texture_sampling.failures,[]);
  assert.ok(native.statistics.texture_sampling.generated>0);
  assert.equal(native.statistics.texture_sampling.sampling.anisotropy,8);
  await page.screenshot({ path: resolve(output, 'desktop-app.png') });
  await writeFile(resolve(output, 'native-high.png'), await readFile(resolve(dir, 'initial.png')));
  console.log(`[desktop] ${runtime.electron} app + actual ${native.adapter} frame verified`);
  await desktop.close(); desktop = undefined;
  for (let i = 0; i < 80; i++) {
    const state = JSON.parse(await readFile(resolve(dir, 'state.json'), 'utf8'));
    if (state.phase === 'closed') break;
    await new Promise(r => setTimeout(r, 100));
  }
  assert.equal(JSON.parse(await readFile(resolve(dir, 'state.json'), 'utf8')).phase, 'closed', 'Closing the desktop app did not gracefully close Godot');
  let nativeAlive = true;
  try { process.kill(native.processId, 0); } catch { nativeAlive = false; }
  assert.equal(nativeAlive, false, 'Desktop shutdown left the owned Godot process running');
  await assert.rejects(fetch(`${address}/api/health`, { signal: AbortSignal.timeout(1000) }));
  assert.deepEqual(errors, []);
  const report = { output, runtime, native, errors, desktopOpened: true, nativeFrameVerified: true, nativeExitedWithApp: true, localServerStopped: true };
  await writeFile(resolve(output, 'desktop-native-review.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ output, packaged: runtime.packaged, nativeExitedWithApp: true, errors }, null, 2));
} catch (error) {
  await page?.screenshot({ path: resolve(output, 'failure.png') }).catch(() => {});
  await writeFile(resolve(output, 'failure.json'), JSON.stringify({ error: String(error), errors, native }, null, 2));
  throw error;
} finally { await desktop?.close(); }
