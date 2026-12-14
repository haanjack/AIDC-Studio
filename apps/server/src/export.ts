import { Worker } from 'node:worker_threads';
import { workerExecArgv } from './worker-exec-argv.ts';
import { EXPORT_FORMATS, type CatalogLibrary, type ExportFormat, type InferenceXBaseline, type Project } from '../../../packages/core/src/index.ts';

/**
 * An export bundle — the analysis it is built from included — is made in a worker thread (export-worker.ts), as the thermal
 * solver is (thermal.ts). On the main thread it took the event loop for as long as it took to make: measured, 848 ms for a hall
 * of 82 items, 1.3 s for 143, 2.6 s for 265, and 7.9 s at a time for the 271-item example hall — with every other request,
 * the autosaves and the lock heartbeats of everyone, waiting on it.
 */
const MAX_CONCURRENT_EXPORT_JOBS = 1;
const MAX_EXPORT_TIMEOUT_MS = 10 * 60_000;

let active = 0;
const waiting: (() => void)[] = [];
const workers = new Set<Worker>();

/** Bundles being made now. */
export function activeExportJobs(): number {
  return active;
}

/** Terminate the bundles in the making (invoked during server shutdown). Their promises are rejected. */
export async function closeAllExportJobs(): Promise<void> {
  const running = [...workers];
  workers.clear();
  await Promise.allSettled(running.map((w) => w.terminate()));
}

export interface ExportJobInput {
  project: Project;
  format: ExportFormat;
  /** the server's library: the worker resolves the project's effective catalog from it (null: the built-in catalog) */
  library: CatalogLibrary | null;
  baseline?: InferenceXBaseline;
  templatesRoot: string;
  modelsDir: string;
  timeoutMs?: number;
}

type Message = { ok: true; buffer: ArrayBuffer; filename: string } | { ok: false; status: number; message: string };

/** A bundle is done (answered, failed or given up): the next one in line starts. */
const done = (): void => {
  active = Math.max(0, active - 1);
  waiting.shift()?.();
};

/** Make one export bundle in a worker thread. */
function start(input: ExportJobInput): Promise<{ buffer: Buffer; filename: string }> {
  active++;
  const { project, format, library, baseline, templatesRoot, modelsDir } = input;
  const timeoutMs = Number.isFinite(input.timeoutMs) ? Math.min(MAX_EXPORT_TIMEOUT_MS, Math.max(1, Math.floor(input.timeoutMs!))) : MAX_EXPORT_TIMEOUT_MS;
  return new Promise((resolve, reject) => {
    let settled = false;
    let worker: Worker;
    try {
      worker = new Worker(new URL('./export-worker.ts', import.meta.url), { workerData: { project, format, library, baseline, templatesRoot, modelsDir }, execArgv: workerExecArgv() });
      workers.add(worker);
    } catch (e) {
      done();
      reject(Object.assign(new Error(`export job could not start: ${e instanceof Error ? e.message : String(e)}`), { statusCode: 500 }));
      return;
    }
    const finish = (): boolean => {
      if (settled) return false;
      settled = true;
      clearTimeout(timer);
      workers.delete(worker);
      done();
      return true;
    };
    const timer = setTimeout(() => {
      if (finish()) {
        void worker.terminate();
        reject(Object.assign(new Error(`export timed out after ${timeoutMs} ms`), { statusCode: 504 }));
      }
    }, timeoutMs);
    worker.on('message', (m: Message) => {
      if (m.ok) {
        if (finish()) resolve({ buffer: Buffer.from(m.buffer), filename: m.filename });
      } else if (finish()) reject(Object.assign(new Error(m.message), { statusCode: m.status >= 400 && m.status < 600 ? m.status : 500 }));
    });
    worker.on('error', (e: Error) => {
      if (finish()) reject(Object.assign(new Error(`export worker failed: ${e.message}`), { statusCode: 500 }));
    });
    worker.on('exit', (code) => {
      if (finish()) reject(Object.assign(new Error(`export worker terminated before the bundle was made (code ${code})`), { statusCode: 500 }));
    });
  });
}

/**
 * Make an export bundle in a worker thread: the analysis of the project and the files of the format, zipped. One bundle is made
 * at a time — a deploy bundle of a large hall is gigabytes in the making —; the rest wait their turn.
 */
export function runExportJob(input: ExportJobInput): Promise<{ buffer: Buffer; filename: string }> {
  if (!EXPORT_FORMATS.includes(input.format)) {
    return Promise.reject(Object.assign(new Error(`unknown format '${input.format}' (expected ${EXPORT_FORMATS.join(', ')})`), { statusCode: 400 }));
  }
  if (active < MAX_CONCURRENT_EXPORT_JOBS) return start(input);
  return new Promise((resolve, reject) => {
    waiting.push(() => { start(input).then(resolve, reject); });
  });
}
