import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';

const { values } = parseArgs({ options: { engine: { type: 'string' }, handoff: { type: 'string' }, quality: { type: 'string', default: 'all' }, driver: { type: 'string' }, output: { type: 'string', default: '_workspace/godot-review' } } });
assert.ok(values.engine && values.handoff, 'Pass --engine <Godot executable> --handoff <handoff.json>');
assert.ok(['normal', 'high', 'all'].includes(values.quality));
assert.ok(!values.driver || ['vulkan', 'd3d12', 'opengl3'].includes(values.driver));
const engine = resolve(values.engine), handoffPath = resolve(values.handoff), manifest = JSON.parse(await readFile(handoffPath, 'utf8'));
const output = resolve(values.output, new Date().toISOString().replace(/[:.]/g, '-'));
await mkdir(output, { recursive: true });
const reports = [];
for (const quality of values.quality === 'all' ? ['normal', 'high'] : [values.quality]) {
  const capture = resolve(output, `${quality}.png`);
  const args = ['--path', resolve('engines/godot'), '--scene', 'res://fidelity.tscn', '--audio-driver', 'Dummy', '--quit-after', '10000'];
  if (values.driver) args.push('--rendering-driver', values.driver);
  if (values.driver === 'opengl3') args.push('--rendering-method', 'gl_compatibility');
  args.push('--', `--handoff=${handoffPath}`, `--quality=${quality}`, `--capture=${capture}`);
  console.log(`[godot] Actual desktop ${quality} render started`);
  let log = '';
  const exit = await new Promise((done, reject) => {
    const child = spawn(engine, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const timeout = setTimeout(() => { child.kill(); reject(new Error(`Godot ${quality} capture exceeded 240 seconds`)); }, 240_000);
    const collect = bytes => { log += bytes.toString(); if (log.length > 4_000_000) log = log.slice(-4_000_000); };
    child.stdout.on('data', collect); child.stderr.on('data', collect);
    child.on('error', error => { clearTimeout(timeout); reject(error); });
    child.on('exit', code => { clearTimeout(timeout); done(code); });
  }).finally(async () => { await writeFile(resolve(output, `${quality}.log`), log); });
  assert.equal(exit, 0, log.slice(-5000));
  assert.ok(!/^SCRIPT ERROR:|^ERROR:/m.test(log), log.slice(-5000));
  const report = JSON.parse(await readFile(resolve(output, `${quality}.render.json`), 'utf8'));
  const png = await readFile(capture);
  assert.equal(report.rendered, true); assert.notEqual(report.display_driver, 'headless');
  assert.equal(report.source_sha256, manifest.scene.sha256);
  assert.equal(png.readUInt32BE(0), 0x89504e47);
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [report.width, report.height]);
  assert.deepEqual([report.width, report.height], [manifest.review.output.width, manifest.review.output.height]);
  for (let axis = 0; axis < 3; axis++) assert.ok(Math.abs(report.camera.position[axis] - manifest.review.camera.position[axis]) < 1e-5);
  assert.ok(report.statistics.normal_mapped_materials > 0 && report.statistics.roughness_mapped_materials > 0);
  assert.ok(report.image_luminance.mean > .005 && report.image_luminance.max - report.image_luminance.min > .02, 'Blank renderer image');
  assert.ok(report.timing.samples >= 120 && report.timing.frame_mean_ms > 0);
  if (report.features.renderer === 'forward_plus') assert.ok(report.timing.gpu_mean_ms > 0, 'No measured GPU work');
  reports.push(report);
  console.log(JSON.stringify({ quality, adapter: report.adapter, renderer: report.features.renderer, fallback: report.features.fallback, gpuMs: report.timing.gpu_mean_ms, frameMs: report.timing.frame_mean_ms, image: capture }));
}
await writeFile(resolve(output, 'godot-review.json'), JSON.stringify({ output, reports }, null, 2));
console.log(`[godot] Acceptance evidence: ${output}`);
