import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';

const { values } = parseArgs({ options: {
  engine: { type: 'string' }, scene: { type: 'string' }, field: { type: 'string' }, spec: { type: 'string' },
  output: { type: 'string', default: '_workspace/gpu-flow-review' },
} });
for (const name of ['engine', 'scene', 'field', 'spec']) assert.ok(values[name], `Pass --${name}`);
const output = resolve(values.output, new Date().toISOString().replace(/[:.]/g, '-'));
await mkdir(output, { recursive: true });
const hashFile = async path => createHash('sha256').update(await readFile(path)).digest('hex');
const sourceSha256 = await hashFile(values.scene), fieldSha256 = await hashFile(values.field);
const root = resolve('engines/godot');
const reports = {};

// One native GPU process at a time: simultaneous scenes invalidate performance comparisons.
async function run(name, script, args, expectedCode = 0, engineArgs = []) {
  console.log(`[GPU review] ${name}`);
  const child = spawn(resolve(values.engine), ['--path', root, ...engineArgs, ...(script ? ['--script', script] : ['--scene', 'res://fidelity.tscn']), '--', ...args], { windowsHide: true, shell: false, stdio: ['ignore', 'pipe', 'pipe'] });
  let logs = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { logs += chunk.toString(); });
  const timer = setTimeout(() => child.kill(), 240_000);
  let code;
  try { code = await new Promise((done, reject) => { child.once('error', reject); child.once('exit', done); }); }
  finally { clearTimeout(timer); await writeFile(resolve(output, `${name}.log`), logs); }
  assert.equal(code, expectedCode, `${name}: exit ${code}\n${logs.slice(-4000)}`);
  if (expectedCode === 0) assert.doesNotMatch(logs, /(?:^|\n)(?:SCRIPT )?ERROR:/, `${name}: native error; see retained log`);
}
const common = [`--handoff=${resolve(values.scene)}`, `--field=${resolve(values.field)}`, `--field-sha=${fieldSha256}`];
async function test(name, script, args, engineArgs = []) {
  const file = resolve(output, `${name}.json`);
  await run(name, script, [...common, `--output=${file}`, ...args], 0, engineArgs);
  const report = JSON.parse(await readFile(file, 'utf8'));
  assert.equal(report.passed, true, name); reports[name] = report;
  return report;
}
await test('numerics', 'res://tests/fidelity_gpu_numerics_test.gd', [`--spec=${resolve(values.spec)}`]);
await test('gpu-controls', 'res://tests/fidelity_gpu_flow_test.gd', [`--spec=${resolve(values.spec)}`, '--quality=normal', '--flow-backend=gpu']);
const compatibility = await test('compatibility-controls', 'res://tests/fidelity_flow_test.gd', ['--quality=normal'], ['--rendering-method', 'gl_compatibility']);
assert.equal(compatibility.renderer, 'gl_compatibility');
assert.equal(compatibility.field.execution, 'CPU integration + MultiMesh rendering');
await run('reject-gpu-on-compatibility', null, [...common, '--flow-backend=gpu', `--capture=${resolve(output, 'unsupported.png')}`], 2, ['--rendering-method', 'gl_compatibility']);
const unsupported = JSON.parse(await readFile(resolve(output, 'unsupported.failure.json'), 'utf8'));
assert.equal(unsupported.rendered, false);
assert.match(unsupported.error, /requires Forward\+ or Mobile/);
reports.unsupported = unsupported;

const captures = [
  ['cpu-normal-4000', 'cpu', 'normal', 4000, 1],
  ['gpu-normal-4000', 'gpu', 'normal', 4000, 1],
  ['gpu-normal-20000', 'gpu', 'normal', 20000, 1],
  ['gpu-high-20000', 'gpu', 'high', 20000, 1],
  ['gpu-high-20000-75pct', 'gpu', 'high', 20000, .75],
];
let geometry, camera, dimensions;
for (const [name, backend, quality, count, scale] of captures) {
  const png = resolve(output, `${name}.png`);
  await run(name, null, [...common, `--capture=${png}`, `--flow-backend=${backend}`, `--quality=${quality}`, `--flow-count=${count}`, `--render-scale=${scale}`]);
  const report = JSON.parse(await readFile(resolve(output, `${name}.render.json`), 'utf8'));
  assert.equal(report.rendered, true); assert.equal(report.source_sha256, sourceSha256);
  assert.equal(report.field.field_sha256, fieldSha256); assert.equal(report.field.count, count);
  assert.equal(report.resolution.render_scale, scale);
  if (backend === 'gpu') { assert.equal(report.field.gpu_ready, true); assert.equal(report.field.diagnostic_readbacks, 0); }
  geometry ??= report.statistics; camera ??= report.camera; dimensions ??= [report.width, report.height];
  assert.deepEqual(report.statistics, geometry); assert.deepEqual(report.camera, camera);
  assert.deepEqual([report.width, report.height], dimensions);
  reports[name] = report;
  console.log(JSON.stringify({ name, meanMs: report.timing.frame_mean_ms, p95Ms: report.timing.frame_p95_ms, readbacks: report.field.diagnostic_readbacks }));
}
const report = { passed: true, output, sourceSha256, fieldSha256, performanceScope: 'Sequential whole-frame comparison. CPU spheres/boxes and GPU billboards differ; this measures the complete tracer pipeline, not isolated compute time. Viewport GPU timing may omit the external compute pass.', reports };
await writeFile(resolve(output, 'gpu-flow-review.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify({ passed: true, output }));
