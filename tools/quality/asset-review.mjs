import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';

const { values } = parseArgs({ options: {
  url: { type: 'string', default: 'http://127.0.0.1:5173' },
  output: { type: 'string', default: '_workspace/graphics-review' },
  channel: { type: 'string' }, executable: { type: 'string' },
} });
const output = resolve(values.output);
await mkdir(output, { recursive: true });
const runOutput = resolve(output, 'runs', new Date().toISOString().replace(/[:.]/g, '-'));
await mkdir(runOutput, { recursive: true });
const browser = await chromium.launch({ headless: true, ...(values.executable ? { executablePath: values.executable } : values.channel ? { channel: values.channel } : {}) });
const errors = [], captures = [];
const hash = buffer => createHash('sha256').update(buffer).digest('hex');
try {
  const page = await browser.newPage({ viewport: { width: 1500, height: 1000 }, deviceScaleFactor: 1 });
  page.on('pageerror', error => errors.push(String(error)));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.addInitScript(() => localStorage.setItem('aidc:uiLocale', 'ko'));
  await page.goto(`${values.url.replace(/\/$/, '')}/asset-lab.html`);
  await page.waitForFunction(() => /^[1-9]/.test(document.querySelector('[data-lab-stats]')?.textContent ?? ''), null, { timeout: 60_000 });
  for (const view of ['aisle', 'server', 'serverRear', 'gpu', 'tray', 'services', 'basket']) {
    await page.locator(`[data-lab-view=${view}]`).click();
    // Allow control damping and shader compilation to settle before capturing an inspection image.
    await page.waitForTimeout(1000);
    const path = resolve(runOutput, `${view}.png`);
    const png = await page.screenshot({ path });
    await writeFile(resolve(output, `${view}.png`), png);
    captures.push({ view, file: path, sha256: hash(png), width: png.readUInt32BE(16), height: png.readUInt32BE(20) });
  }
  await page.locator('[data-lab-view=aisle]').click();
  await page.waitForTimeout(500);
  const pending = page.waitForEvent('download', { timeout: 90_000 });
  await page.locator('[data-lab-export]').click();
  const download = await Promise.race([pending, page.locator('[role=alert]').waitFor({ timeout: 90_000 }).then(async () => { throw new Error(await page.locator('[role=alert]').textContent()); })]);
  const glbPath = resolve(output, 'reference-aisle.glb');
  await download.saveAs(glbPath);
  const bytes = await readFile(glbPath);
  const snapshotPath = resolve(output, 'inputs', `${hash(bytes)}.glb`);
  await mkdir(resolve(output, 'inputs'), { recursive: true });
  try { await writeFile(snapshotPath, bytes, { flag: 'wx' }); }
  catch (error) { if (error.code !== 'EEXIST') throw error; }
  assert.equal(hash(await readFile(snapshotPath)), hash(bytes), 'Corrupt existing asset snapshot');
  assert.equal(bytes.readUInt32LE(0), 0x46546c67);
  assert.equal(bytes.readUInt32LE(8), bytes.length);
  const gltf = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString('utf8'));
  const recipe = gltf.nodes.find(node => node.extras?.aidcReview)?.extras.aidcReview;
  assert.equal(recipe?.schema, 'aidc.review/1');
  assert.equal(recipe.view, 'aisle');
  for (const name of ['open-ladder-tray', 'wire-basket-elbow', 'reference-cdu', 'reference-crah', 'reference-ups']) assert.ok(gltf.nodes.some(node => node.name === name), `Missing ${name}`);
  assert.ok(gltf.materials.some(material => material.normalTexture));
  assert.ok(gltf.materials.some(material => material.pbrMetallicRoughness?.metallicRoughnessTexture));
  assert.ok(gltf.images.length >= 1);
  for (const quality of ['performance', 'balanced', 'presentation']) {
    await page.locator('[data-lab-preset]').selectOption(quality);
    await page.waitForTimeout(800);
  }
  const renderer = await page.evaluate(() => {
    const gl = document.querySelector('canvas').getContext('webgl2');
    const extension = gl.getExtension('WEBGL_debug_renderer_info');
    return extension ? gl.getParameter(extension.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  });
  const report = {
    schema: 'aidc.asset-review/1', at: new Date().toISOString(),
    sourceCommit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
    sourceWorktreeDirty: !!execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim(),
    renderer, headless: true, performanceNote: 'Diagnostic headless frame rate, not a product performance guarantee',
    stats: await page.locator('[data-lab-stats]').textContent(), errors, captures,
    glb: { file: snapshotPath, latest: glbPath, bytes: bytes.length, sha256: hash(bytes), meshes: gltf.meshes.length, materials: gltf.materials.length, images: gltf.images.length, recipe },
  };
  await writeFile(resolve(output, 'asset-review.json'), JSON.stringify(report, null, 2));
  await writeFile(resolve(runOutput, 'asset-review.json'), JSON.stringify(report, null, 2));
  assert.deepEqual(errors, [], 'Browser errors encountered');
  console.log(JSON.stringify({ errors, glbBytes: bytes.length, renderer, output }, null, 2));
} finally { await browser.close(); }
