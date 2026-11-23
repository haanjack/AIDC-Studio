import { fitInferenceXRegression } from '../../packages/core/src/workload/inferencexRegression.ts';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { DEFAULTS } from '../../apps/server/src/paths.ts';
import { inferenceXBaselineFile, readInferenceXBaseline } from '../../apps/server/src/inferencexBaseline.ts';
import { INFERENCEX_MODELS, inferenceXApiUrl, inferenceXBaselineRows, type InferenceXBaseline } from '../../packages/core/src/workload/inferencex.ts';

const file = inferenceXBaselineFile(process.argv[2] ?? DEFAULTS.dataDir);
const previous = await readInferenceXBaseline(file);
const baseline: InferenceXBaseline = { datasets: { ...previous?.datasets } };
let imported = 0;
for (const [presetId, model] of Object.entries(INFERENCEX_MODELS)) {
  const sourceUrl = inferenceXApiUrl(model);
  try {
    const response = await fetch(sourceUrl, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const payload: unknown = await response.json();
    const rows = inferenceXBaselineRows(payload);
    const agenticRows = inferenceXBaselineRows(payload, 'agentic_traces');
    if (!rows.length && !agenticRows.length) throw new Error('no usable rows with official CI provenance');
    baseline.datasets[presetId] = { rows, agenticRows, fetchedAt: new Date().toISOString(), sourceUrl };
    imported++;
    console.log(`${model}: ${rows.length} single-turn, ${agenticRows.length} AgentX rows`);
  } catch (error) {
    console.error(`${model}: ${error instanceof Error ? error.message : String(error)}${previous?.datasets[presetId] ? ' (kept prior import)' : ''}`);
    process.exitCode = 1;
  }
}
if (imported) {
  const model = fitInferenceXRegression(Object.entries(baseline.datasets).map(([presetId, { rows }]) => ({ presetId, rows })));
  if (model) {
    baseline.regression = { trainedAt: new Date().toISOString(), model };
    console.log(`Regression: ${model.conditions} conditions, ${model.runs} runs`);
  }
  await mkdir(dirname(file), { recursive: true });
  const temporary = file + `.${process.pid}.tmp`;
  await writeFile(temporary, JSON.stringify(baseline));
  await rename(temporary, file);
  console.log(file);
}
