/// <reference lib="webworker" />
import {
  applyPowerBudgetProposal, resolveCatalog, setActiveCatalog, solvePowerBudget,
  type CatalogLibrary, type PowerBudgetOptions, type PowerBudgetProposal, type PowerBudgetResult, type Project,
} from '@aidc/core';

/**
 * Power-budget worker: runs `solvePowerBudget` (and the apply that follows it) off the UI thread.
 *
 * A candidate costs 47–816 ms (1–32 pods) and a bisection runs 5–7 of them, so a solve is seconds,
 * not milliseconds — the design doc is explicit that this must not sit in `runAnalysis()`, which is
 * synchronous on the main thread. Applying is the same cost again, because
 * `applyPowerBudgetProposal` rebuilds the chosen candidate, so it runs here too.
 *
 * Same pattern as layout.worker.ts: the worker holds its own module instance of core, so the
 * project's effective catalog is activated per job. Cancel = the panel terminates the worker.
 */
export interface PowerBudgetWorkerSolve {
  type: 'solve';
  id: number;
  /** a copy of the project; the solver never mutates it */
  project: Project;
  availableMW: number;
  opts: PowerBudgetOptions;
  library?: CatalogLibrary | null;
}
export interface PowerBudgetWorkerApply {
  type: 'apply';
  id: number;
  project: Project;
  proposal: PowerBudgetProposal;
  library?: CatalogLibrary | null;
}
export type PowerBudgetWorkerRequest = PowerBudgetWorkerSolve | PowerBudgetWorkerApply;
export type PowerBudgetWorkerResponse =
  | { type: 'progress'; id: number; phase: 'catalog' | 'solve' | 'apply' | 'done'; ms: number }
  | { type: 'solved'; id: number; result: PowerBudgetResult; ms: number }
  | { type: 'applied'; id: number; project: Project; ms: number }
  | { type: 'error'; id: number; message: string };

const ctx = self as unknown as DedicatedWorkerGlobalScope;

ctx.onmessage = (ev: MessageEvent<PowerBudgetWorkerRequest>) => {
  const msg = ev.data;
  if (msg.type !== 'solve' && msg.type !== 'apply') return;
  const t0 = performance.now();
  const progress = (phase: 'catalog' | 'solve' | 'apply' | 'done') =>
    ctx.postMessage({ type: 'progress', id: msg.id, phase, ms: performance.now() - t0 } satisfies PowerBudgetWorkerResponse);
  try {
    progress('catalog');
    const library = msg.library ?? null;
    setActiveCatalog(resolveCatalog(msg.project, library));
    if (msg.type === 'solve') {
      progress('solve');
      // the library also goes through the options: the solver scopes its own catalog (rule 4)
      const result = solvePowerBudget(msg.project, msg.availableMW, { ...msg.opts, library });
      progress('done');
      ctx.postMessage({ type: 'solved', id: msg.id, result, ms: performance.now() - t0 } satisfies PowerBudgetWorkerResponse);
      return;
    }
    progress('apply');
    const project = applyPowerBudgetProposal(msg.project, msg.proposal, library);
    progress('done');
    ctx.postMessage({ type: 'applied', id: msg.id, project, ms: performance.now() - t0 } satisfies PowerBudgetWorkerResponse);
  } catch (e) {
    ctx.postMessage({ type: 'error', id: msg.id, message: (e as Error).message } satisfies PowerBudgetWorkerResponse);
  }
};
