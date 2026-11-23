import { readFileSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { InferenceXBaseline } from '../../../packages/core/src/workload/inferencex.ts';

export function inferenceXBaselineFile(dataDir: string): string {
  return join(dataDir, '.inferencex', 'baseline.json');
}

function parseBaseline(text: string): InferenceXBaseline | undefined {
  const data: InferenceXBaseline = JSON.parse(text);
  return data?.datasets && Object.values(data.datasets).every(dataset =>
    Array.isArray(dataset?.rows) && typeof dataset.fetchedAt === 'string' && typeof dataset.sourceUrl === 'string') ? data : undefined;
}

export async function readInferenceXBaseline(file: string): Promise<InferenceXBaseline | undefined> {
  try { return parseBaseline(await readFile(file, 'utf8')); }
  catch { return undefined; }
}

/** Check publication identity at each analysis, and parse once per atomic snapshot replacement. */
export function createInferenceXBaselineReader(file: string): () => { revision: string; snapshot?: InferenceXBaseline } {
  let key: string | undefined;
  let snapshot: InferenceXBaseline | undefined;
  return () => {
    try {
      const stat = statSync(file, { bigint: true });
      const revision = `${stat.dev}:${stat.ino}:${stat.mtimeNs}:${stat.size}`;
      if (key !== revision) {
        const data = parseBaseline(readFileSync(file, 'utf8'));
        snapshot = data;
        key = revision;
      }
      return { revision, snapshot };
    } catch {
      key = undefined;
      snapshot = undefined;
      return { revision: 'missing' };
    }
  };
}
