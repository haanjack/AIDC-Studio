import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { encodeNativeField, inspectSceneGlb, resolveCatalog, verifyNativeField, withCatalog } from '../../packages/core/src/index.ts';
import { canonicalJSON, captureExperiment, experimentDigest, runThermal } from '../../packages/thermal/src/index.ts';
import { advectFlow, flowScratch, sampleFlow } from '../../apps/web/src/viewer/flowAdvection.ts';

const { values } = parseArgs({ options: { project: { type: 'string' }, scene: { type: 'string' }, engine: { type: 'string' }, output: { type: 'string', default: '_workspace/native-field-review' } } });
assert.ok(values.project && values.scene && values.engine, 'Pass --project, --scene and --engine');
const output = resolve(values.output, new Date().toISOString().replace(/[:.]/g, '-')); await mkdir(output, { recursive: true });
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const arrays = data => [data.temperature, data.velocity, data.solid, data.blockedFaces.x, data.blockedFaces.y, data.blockedFaces.z];
const raw = array => Buffer.from(array.buffer, array.byteOffset, array.byteLength);
const scene = await readFile(values.scene), { review } = inspectSceneGlb(scene), sceneSha256 = hash(scene);
const project = JSON.parse(await readFile(values.project, 'utf8'));
assert.equal(project.id, review.project.id);
const hall = project.halls.find(h => h.id === review.project.hallId); assert.ok(hall);
const options = { hallId: hall.id, cellSize: .5, loadFactor: 1, supplyAirC: project.cooling.supplyAirC, maxSteps: 600, tolerance: .01, includePlenum: hall.ceilingPlenumHeight > 0, coolerReturn: hall.ceilingPlenumHeight > 0 ? 'plenum' : 'top', overrides: { containment: 'as-designed' } };
const inputs = captureExperiment(project, options), inputSha256 = await experimentDigest(inputs);
console.log('[native field] Solving the actual project baseline at 0.5 m');
const result = await withCatalog(resolveCatalog(project, inputs.library), () => runThermal(project, options));
await writeFile(resolve(output, 'solver-audit.json'), JSON.stringify({ metrics: result.metrics, nonFiniteTemperature: Array.from(result.temperature).reduce((a,v,i) => a + (!Number.isFinite(v) ? 1 : 0),0), nonFiniteFluidTemperature: Array.from(result.temperature).reduce((a,v,i) => a + (!Number.isFinite(v) && !result.solid[i] ? 1 : 0),0), nonFiniteVelocity: Array.from(result.velocity).reduce((a,v) => a + (!Number.isFinite(v) ? 1 : 0),0), maskValues: arrays(result).slice(2).map(a => [...new Set(a)]) },null,2));
const identity = { sceneSha256, projectId: project.id, hallId: hall.id, solverVersion: inputs.solverVersion, inputsJSON: canonicalJSON(inputs), inputSha256, caseKind: 'baseline', converged: result.metrics.converged, step: result.metrics.step, residual: result.metrics.residual };
const cases = [];
async function record(name, data, metadata, requests) {
  const packet = Buffer.from(encodeNativeField(data, metadata)), path = resolve(output, `${name}.aidf`);
  await writeFile(path, packet);
  const decoded = (await verifyNativeField(packet, hash(packet), metadata.sceneSha256)).data;
  const digests = arrays(data).map(a => hash(raw(a)));
  assert.deepEqual(arrays(decoded).map(a => hash(raw(a))), digests, 'Field quantized or lost masks');
  let maxSpeed = 0;
  for (let i = 0; i < data.velocity.length; i += 3) maxSpeed = Math.max(maxSpeed, Math.hypot(...data.velocity.subarray(i, i + 3)));
  const grid = { nx: data.grid.nx, ny: data.grid.ny, nz: data.grid.nz, cs: data.grid.cellSize, origin: data.grid.origin, vel: data.velocity, solid: data.solid, blockedFaces: data.blockedFaces, maxSpeed };
  const queries = requests.map(query => {
    const point = Float32Array.from(query.start), sample = new Float64Array(3), sampled = sampleFlow(grid, ...point, sample);
    const start = Array.from(point), status = advectFlow(grid, point, 0, query.seconds, flowScratch());
    return { ...query, start, expected: Array.from(point), status, ...(sampled ? { sample: Array.from(sample) } : {}) };
  });
  const item = { name, path, sha256: hash(packet), sceneSha256: metadata.sceneSha256, arrays: digests, queries }; cases.push(item); return item;
}
const queries = [];
const g = result.grid;
for (let i = 0; i < result.solid.length && queries.length < 128; i += Math.max(1, Math.floor(result.solid.length / 500))) {
  if (result.solid[i]) continue;
  const start = [g.origin.x + (i % g.nx + .5) * g.cellSize, g.origin.y + (Math.floor(i / g.nx) % g.ny + .5) * g.cellSize, g.origin.z + (Math.floor(i / (g.nx * g.ny)) + .5) * g.cellSize];
  queries.push({ start, seconds: .05 });
}
const actual = await record('baseline', result, identity, queries);
for (const name of ['uniform', 'negative', 'budget', 'thin-wall', 'prescribed-flow', 'solid-wall', 'corner', 'stationary', 'linear']) {
  const grid = { nx: 8, ny: 4, nz: 4, cellSize: .5, origin: { x: 0, y: 0, z: 0 } }, n = 128;
  const data = { grid, temperature: new Float32Array(n).fill(25), velocity: new Float32Array(n * 3), solid: new Uint8Array(n), blockedFaces: { x: new Uint8Array(9 * 4 * 4), y: new Uint8Array(8 * 5 * 4), z: new Uint8Array(8 * 4 * 5) } };
  for (let i = 0; i < n; i++) data.velocity.set(name === 'stationary' ? [0, 0, 0] : name === 'negative' ? [-.4, -.05, -.02] : name === 'corner' ? [1, 1, 0] : name === 'linear' ? [(i % 8 + .5) * .5, 0, 0] : [.4, .05, .02], i * 3);
  if (name === 'budget') data.velocity[0] = 1000;
  if (name === 'thin-wall' || name === 'prescribed-flow') for (let k = 0; k < 4; k++) for (let j = 0; j < 4; j++) data.blockedFaces.x[4 + 9 * (j + 4 * k)] = name === 'thin-wall' ? 1 : 2;
  if (name === 'solid-wall') for (let k = 0; k < 4; k++) for (let j = 0; j < 4; j++) data.solid[4 + 8 * (j + 4 * k)] = 1;
  if (name === 'corner') data.solid[2 + 8 * (1 + 4)] = 1;
  const text = canonicalJSON({ schema: 'aidc.thermal-experiment/1', solverVersion: 'cfd-lite/manufactured-test', project: { id: 'manufactured-test', halls: [{ id: 'h' }] }, options: { hallId: 'h' } });
  await record(name, data, { ...identity, sceneSha256: 'a'.repeat(64), projectId: 'manufactured-test', hallId: 'h', inputsJSON: text, inputSha256: hash(text), solverVersion: 'cfd-lite/manufactured-test' }, [{ start: [1.8, .7, .7], seconds: 1 }, { start: [.7, .7, .7], seconds: .5 }, { start: [.1, .1, .1], seconds: 0 }]);
}
const spec = { output: resolve(output, 'native-numerics.json'), cases }; await writeFile(resolve(output, 'spec.json'), JSON.stringify(spec));
const child = spawn(resolve(values.engine), ['--headless', '--path', resolve('engines/godot'), '--script', 'res://tests/fidelity_field_test.gd', '--', `--spec=${resolve(output, 'spec.json')}`], { windowsHide: true, shell: false, stdio: ['ignore', 'pipe', 'pipe'] });
let logs = ''; for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { logs = (logs + chunk).slice(-16000); });
const code = await new Promise((done, reject) => { child.on('error', reject); child.on('exit', done); });
await writeFile(resolve(output, 'native-numerics.log'), logs);
assert.equal(code, 0, logs);
const native = JSON.parse(await readFile(spec.output, 'utf8')); assert.equal(native.passed, true);
const report = { output, source: resolve(values.scene), sceneSha256, fieldPath: actual.path, fieldSha256: actual.sha256, inputSha256, solverVersion: inputs.solverVersion, metrics: result.metrics, zeroLossArrayDigests: actual.arrays, native };
await writeFile(resolve(output, 'native-field-review.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify({ output, field: actual.path, converged: result.metrics.converged, cells: result.solid.length, native: native.cases.map(c => ({ name: c.name, queries: c.queries, maxDifferenceM: c.max_position_difference_m, passed: c.passed })) }, null, 2));
