import { randomUUID } from 'node:crypto';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { INFERENCEX_MODELS, inferenceXApiUrl, inferenceXBaselineRows, type InferenceXBaseline } from '../../../packages/core/src/workload/inferencex.ts';
import { fitInferenceXRegression } from '../../../packages/core/src/workload/inferencexRegression.ts';
import { inferenceXBaselineFile, readInferenceXBaseline } from './inferencexBaseline.ts';

const MAX_INFERENCEX_BYTES = 8 * 1024 * 1024;

async function readBoundedJson(response: Response): Promise<unknown> {
  if (!response.body) return response.json();
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let total = 0;
  let text = '';
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) { text += decoder.decode(); break; }
      total += part.value.byteLength;
      if (total > MAX_INFERENCEX_BYTES) throw new Error(`InferenceX response exceeded ${MAX_INFERENCEX_BYTES} bytes`);
      text += decoder.decode(part.value, { stream: true });
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  return JSON.parse(text);
}

export async function importInferenceXBaseline(dataDir: string) {
  const file = inferenceXBaselineFile(dataDir);
  const datasets = await Promise.all(Object.entries(INFERENCEX_MODELS).map(async ([presetId, model]) => {
    const sourceUrl = inferenceXApiUrl(model);
    try {
      const response = await fetch(sourceUrl, {
        headers: { accept: 'application/json', 'user-agent': 'AIDC-Studio/0.1' },
        redirect: 'error',
        signal: AbortSignal.timeout(20_000),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const payload: unknown = await readBoundedJson(response);
      const rows = inferenceXBaselineRows(payload);
      const agenticRows = inferenceXBaselineRows(payload, 'agentic_traces');
      if (!rows.length && !agenticRows.length) throw new Error('No usable rows with official CI provenance');
      return { presetId, model, data: { rows, agenticRows, fetchedAt: new Date().toISOString(), sourceUrl } };
    } catch (error) {
      return { presetId, model, error: error instanceof Error ? error.message : String(error) };
    }
  }));
  const previous = await readInferenceXBaseline(file);
  const baseline: InferenceXBaseline = { datasets: { ...previous?.datasets } };
  const models = datasets.map(({ presetId, model, data, error }) => {
    if (!data) return { model, error, keptPrevious: !!previous?.datasets[presetId] };
    baseline.datasets[presetId] = data;
    return { model, rows: data.rows.length, agenticRows: data.agenticRows.length };
  });
  const imported = datasets.filter(({ data }) => data).length;
  if (!imported) return { file, imported, models };

  const regression = fitInferenceXRegression(Object.entries(baseline.datasets).map(([presetId, { rows }]) => ({ presetId, rows })));
  if (regression) baseline.regression = { trainedAt: new Date().toISOString(), model: regression };
  await mkdir(dirname(file), { recursive: true });
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, JSON.stringify(baseline));
    await rename(temporary, file);
  } finally {
    await rm(temporary, { force: true });
  }
  return { file, imported, models, regression: regression && { conditions: regression.conditions, runs: regression.runs } };
}
