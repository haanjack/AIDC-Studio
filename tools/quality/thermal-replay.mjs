import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { resolveCatalog, withCatalog } from '../../packages/core/src/index.ts';
import { THERMAL_SOLVER_VERSION, experimentDigest, runThermal } from '../../packages/thermal/src/index.ts';

const { values } = parseArgs({ options: { input: { type: 'string' }, case: { type: 'string', default: 'baseline' }, output: { type: 'string' } } });
assert.ok(values.input, 'Pass --input <downloaded experiment JSON>');
const bundle = JSON.parse(await readFile(values.input, 'utf8'));
assert.equal(bundle.schema, 'aidc.thermal-experiments/1');
const c = bundle.cases.find(c => c.kind === values.case);
assert.ok(c, `Case not found: ${values.case}`);
assert.equal(c.inputs.schema, 'aidc.thermal-experiment/1');
assert.equal(c.inputs.solverVersion, THERMAL_SOLVER_VERSION, 'Replay requires the recorded solver version');
assert.equal(await experimentDigest(c.inputs), c.sha256, 'Input fingerprint mismatch');
const result = await withCatalog(resolveCatalog(c.inputs.project, c.inputs.library), () => runThermal(c.inputs.project, c.inputs.options));
const report = { kind: c.kind, sha256: c.sha256, solverVersion: THERMAL_SOLVER_VERSION, metrics: result.metrics, maxInletDifferenceC: c.result ? result.metrics.maxInletC - c.result.metrics.maxInletC : null };
if (values.output) await writeFile(values.output, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
