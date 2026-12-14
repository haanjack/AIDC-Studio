// Analysis jobs of the server, run on worker threads (analysis-worker.ts) — the thermal solver and the export bundle have
// theirs too. One worker is kept; a second is started while the first is busy and let go after a while idle.
import { Worker } from 'node:worker_threads';
import type { AnalyzeProjectOptions, CatalogLibrary, InferenceXBaseline, Project, ProjectAnalysis, ProjectSummaryMetrics } from '@aidc/core';
import { workerExecArgv } from './worker-exec-argv.ts';

export type AnalysisOutcome = { ok: true; analysis: ProjectAnalysis } | { ok: false; status: number; message: string };
export type AnalysisSummaryOutcome = { ok: true; summary: ProjectSummaryMetrics } | { ok: false; status: number; message: string };
export type AnalysisTextOutcome = { ok: true; json: string } | { ok: false; status: number; message: string };
export type AnalysisJob =
  /** `text`: the analysis written out as JSON by the worker, for a route that sends it as it is */
  | { kind: 'analyze'; project: Project; library: CatalogLibrary; baseline?: InferenceXBaseline; options?: AnalyzeProjectOptions; text?: true }
  | { kind: 'summary'; project: Project; library: CatalogLibrary };

interface Waiting { job: AnalysisJob; resolve: (outcome: AnalysisOutcome | AnalysisSummaryOutcome) => void; reject: (error: Error) => void }
interface Slot {
  worker: Worker;
  job: { id: number; resolve: Waiting['resolve']; reject: Waiting['reject'] } | null;
  idleTimer: ReturnType<typeof setTimeout> | undefined;
}

const MAX_WORKERS = 2;
/** a worker beyond the first costs its memory while it sits; it is let go after this long without a job */
const EXTRA_IDLE_MS = 20_000;

/** One pool for the process: jobs are queued when every worker is busy, and a worker that dies takes no job down with it. */
class AnalysisPool {
  private slots: Slot[] = [];
  private queue: Waiting[] = [];
  private seq = 0;

  run(job: AnalysisJob): Promise<AnalysisOutcome | AnalysisSummaryOutcome> {
    return new Promise((resolve, reject) => {
      this.queue.push({ job, resolve, reject });
      this.pump();
    });
  }

  private pump(): void {
    while (this.queue.length) {
      let slot = this.slots.find((s) => !s.job);
      if (!slot) {
        if (this.slots.length >= MAX_WORKERS) return;
        slot = this.spawn();
      }
      const next = this.queue.shift()!;
      clearTimeout(slot.idleTimer);
      slot.idleTimer = undefined;
      const id = ++this.seq;
      slot.job = { id, resolve: next.resolve, reject: next.reject };
      try {
        slot.worker.postMessage({ id, ...next.job });
      } catch (error) {
        // what cannot be copied to the worker (a project with something living in it): refused like an analysis that fails
        this.lost(slot, error instanceof Error ? error : new Error(String(error)));
      }
    }
  }

  private spawn(): Slot {
    const worker = new Worker(new URL('./analysis-worker.ts', import.meta.url), { execArgv: workerExecArgv() });
    const slot: Slot = { worker, job: null, idleTimer: undefined };
    worker.on('message', (message: { id: number }) => {
      const job = slot.job;
      if (!job || job.id !== message.id) return;
      slot.job = null;
      // the job's number is the pool's own: what is handed back is the outcome alone
      const { id: _id, ...outcome } = message as { id: number } & Record<string, unknown>;
      job.resolve(outcome as unknown as AnalysisOutcome | AnalysisSummaryOutcome);
      this.retireWhenIdle(slot);
      this.pump();
    });
    // the worker is gone: its job is refused, and what is queued goes to a worker started in its place
    worker.on('error', (error) => this.lost(slot, error));
    worker.on('exit', () => this.lost(slot, new Error('the analysis worker left')));
    this.slots.push(slot);
    return slot;
  }

  private lost(slot: Slot, error: Error): void {
    const index = this.slots.indexOf(slot);
    if (index < 0) return; // already accounted for
    this.slots.splice(index, 1);
    clearTimeout(slot.idleTimer);
    slot.job?.reject(error);
    slot.job = null;
    this.pump();
  }

  private retireWhenIdle(slot: Slot): void {
    if (this.slots[0] === slot) return; // the first stays
    clearTimeout(slot.idleTimer);
    slot.idleTimer = setTimeout(() => void slot.worker.terminate(), EXTRA_IDLE_MS);
  }

  /** What sits without a job is let go; a job in flight finishes (a save's summary is not dropped because the server closes). */
  retireIdle(): void {
    for (const slot of [...this.slots]) {
      if (slot.job) continue;
      clearTimeout(slot.idleTimer);
      this.slots.splice(this.slots.indexOf(slot), 1);
      void slot.worker.terminate();
    }
  }

  /** the workers at hand */
  size(): number {
    return this.slots.length;
  }

  /** stops a worker where it stands, as a crash would: its job is refused, the next one runs on a worker started in its place */
  crashOne(): boolean {
    const slot = this.slots[0];
    if (!slot) return false;
    void slot.worker.terminate();
    return true;
  }
}

export const analysisPool = new AnalysisPool();

export function analyzeInWorker(project: Project, library: CatalogLibrary, baseline?: InferenceXBaseline, options?: AnalyzeProjectOptions): Promise<AnalysisOutcome> {
  return analysisPool.run({ kind: 'analyze', project, library, baseline, options }) as Promise<AnalysisOutcome>;
}

/**
 * The analysis as JSON text, written out on the worker. POST /api/analyze sends it as it is: taken apart into an object on
 * this thread and written out again for the reply, the analysis of the 64-pod reference hall (7.4 MB) held the event loop for
 * 80 ms more after the analysis itself had left it.
 */
export function analyzeJsonInWorker(project: Project, library: CatalogLibrary, baseline?: InferenceXBaseline, options?: AnalyzeProjectOptions): Promise<AnalysisTextOutcome> {
  return analysisPool.run({ kind: 'analyze', project, library, baseline, options, text: true }) as Promise<AnalysisTextOutcome>;
}

export function analyzeSummaryInWorker(project: Project, library: CatalogLibrary): Promise<AnalysisSummaryOutcome> {
  return analysisPool.run({ kind: 'summary', project, library }) as Promise<AnalysisSummaryOutcome>;
}
