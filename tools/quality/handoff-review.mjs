import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import JSZip from 'jszip';
import { chromium } from 'playwright';
import { inspectSceneGlb } from '../../apps/web/src/viewer/assets/sceneHandoff.ts';

const { values } = parseArgs({ options: { url: { type: 'string', default: 'http://127.0.0.1:5179' }, cooling:{type:'string',default:'liquid'},view: {type:'string',default:'tray'}, channel: { type: 'string' }, output: { type: 'string', default: '_workspace/handoff-review' } } });
assert.ok(['liquid','air'].includes(values.cooling));
assert.ok(['aisle','server','serverRear','gpu','tray','services','basket'].includes(values.view));
const output = resolve(values.output, new Date().toISOString().replace(/[:.]/g, '-'));
await mkdir(output, { recursive: true });
const origin = new URL(values.url).origin, browser = await chromium.launch({ headless: true, ...(values.channel ? { channel: values.channel } : {}) });
const errors = [], referenceErrors = [];
let page;
try {
  page = await browser.newPage({ viewport: { width: 1700, height: 1100 } });
  page.on('pageerror', error => (String(error.stack).includes('youtube') ? referenceErrors : errors).push(String(error)));
  page.on('console', message => {
    if (message.type() === 'error') (message.location().url.startsWith(origin) ? errors : referenceErrors).push(message.text());
  });
  await page.addInitScript(() => localStorage.setItem('aidc:uiLocale', 'en'));
  await page.goto(`${origin}/asset-lab.html?cooling=${values.cooling}`);
  await page.waitForFunction(() => /^[1-9]/.test(document.querySelector('[data-lab-stats]')?.textContent ?? ''));
  const opposite=values.cooling==='air'?'liquid':'air';
  await page.locator('[data-lab-cooling]').selectOption(opposite);
  await page.waitForFunction(units=>document.querySelector('[data-lab-reference-size]')?.textContent.includes(`${units}U`),opposite==='air'?10:4);
  await page.locator('[data-lab-cooling]').selectOption(values.cooling);
  await page.waitForFunction(units=>document.querySelector('[data-lab-reference-size]')?.textContent.includes(`${units}U`),values.cooling==='air'?10:4);
  await page.locator('[data-lab-compare]').check();
  await page.locator('[data-lab-reference]').selectOption('Odve87ieiYE');
  await page.locator('[data-lab-reference-time]').fill('62');
  await page.locator('[data-lab-review-notes]').fill('Automation checks archive provenance only; visual comparison remains pending.');
  await page.locator(`[data-lab-view="${values.view}"]`).click();
  assert.match(await page.locator('[data-lab-reference-player] iframe').getAttribute('src'), /Odve87ieiYE\?start=62/);
  await page.screenshot({ path: resolve(output, 'reference-comparison.png') });
  const ready = page.waitForEvent('download', { timeout: 120_000 });
  await page.locator('[data-lab-handoff]').click();
  const download = await ready, zipPath = resolve(output, 'scene-handoff.zip');
  await download.saveAs(zipPath);
  const zip = await JSZip.loadAsync(await readFile(zipPath));
  const [scene, png, manifest] = await Promise.all([
    zip.file('scene.glb').async('nodebuffer'), zip.file('browser.png').async('nodebuffer'), zip.file('handoff.json').async('string').then(JSON.parse),
  ]);
  const { gltf, review } = inspectSceneGlb(scene);
  assert.equal(manifest.schema, 'aidc.scene-handoff/1');
  assert.equal(manifest.scene.sha256, createHash('sha256').update(scene).digest('hex'));
  assert.deepEqual(manifest.review, review);
  assert.equal(review.view, values.view); assert.equal(review.quality.detailed, true);
  assert.equal(review.referenceServer.cooling,values.cooling);
  assert.equal(review.referenceServer.units,values.cooling==='air'?10:4);
  assert.equal(review.referenceServer.nodesPerRack,values.cooling==='air'?4:8);
  assert.equal(gltf.nodes.some(n=>n.extras?.aidcGpuModule),false);
  const coolant=gltf.nodes.filter(n=>n.extras?.aidcCoolantExterior?.component==='hose');
  assert.equal(coolant.length,values.cooling==='liquid'?6:0);
  for(const node of coolant){assert.ok(node.mesh!==undefined);assert.equal(node.extras.aidcCoolantExterior.layout.hoses.length,16);}
  assert.equal(png.readUInt32BE(0), 0x89504e47);
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [review.output.width, review.output.height]);
  assert.ok(Math.abs(review.output.width / review.output.height - 16 / 9) < .01);
  assert.ok(gltf.meshes.length > 100 && gltf.images.length > 0);
  assert.ok(gltf.materials.some(m => m.normalTexture));
  assert.deepEqual(manifest.acceptance, { runtimeImport: 'pending', visualEquivalence: 'not-established' });
  assert.equal(manifest.reference.requestedStartSeconds, 62); assert.equal(manifest.reference.frameVerified, false);
  assert.deepEqual(errors, []);
  await writeFile(resolve(output, 'scene.glb'), scene); await writeFile(resolve(output, 'browser.png'), png);
  await writeFile(resolve(output, 'handoff.json'), JSON.stringify(manifest, null, 2));
  const report = { output, errors, referenceErrors, referencePlaybackVerified: false, sceneSha256: manifest.scene.sha256, meshCount: gltf.meshes.length, outputPixels: [review.output.width, review.output.height], acceptance: manifest.acceptance };
  await writeFile(resolve(output, 'handoff-review.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
} catch (error) {
  await page?.screenshot({ path: resolve(output, 'failure.png') }).catch(() => {});
  await writeFile(resolve(output, 'failure.json'), JSON.stringify({ error: String(error), errors, referenceErrors }, null, 2));
  throw error;
} finally { await browser.close(); }
