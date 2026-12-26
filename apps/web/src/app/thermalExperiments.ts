import { create } from 'zustand';
import { captureExperiment, ThermalExperimentSession, type ExperimentKind, type ExperimentSolve, type ThermalWorkerResponse } from '@aidc/thermal';
import { randomUuid } from '../app/session.ts';
import { cachedThermalContextKey, useApp, libraryCache } from '../store/appStore.ts';

export const solveThermalInWorker: ExperimentSolve = (inputs, signal, progress) => new Promise((resolve, reject) => {
  let worker: Worker | null = null;
  const jobId = randomUuid();
  const cleanup = () => { signal.removeEventListener('abort', abort); worker?.terminate(); worker = null; };
  const abort = () => { cleanup(); reject(new DOMException('Experiment cancelled', 'AbortError')); };
  if (signal.aborted) { abort(); return; }
  signal.addEventListener('abort', abort, { once: true });
  try {
    worker = new Worker(new URL('../workers/thermal.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (event: MessageEvent<ThermalWorkerResponse>) => {
      const message = event.data;
      if (message.jobId !== jobId || signal.aborted) return;
      if (message.type === 'progress') progress(message.metrics);
      else if (message.type === 'done') { cleanup(); resolve(message.result); }
      else { cleanup(); reject(new Error(message.message || 'Thermal worker failed')); }
    };
    worker.onerror = error => { cleanup(); reject(new Error(error.message || 'Thermal worker failed')); };
    worker.onmessageerror = () => { cleanup(); reject(new Error('Thermal worker message decode failed')); };
    worker.postMessage({ type: 'run', jobId, project: inputs.project, options: inputs.options, library: inputs.library });
  } catch (err) {
    cleanup();
    reject(err instanceof Error ? err : new Error(String(err)));
  }
});

interface ExperimentState {
  session: ThermalExperimentSession | null; revision: number; activeKind: ExperimentKind | null; error: string | null;
  start(): void; cancel(): void; select(kind: ExperimentKind | null): void;
}
export const useThermalExperiments = create<ExperimentState>((set, get) => ({
  session: null, revision: 0, activeKind: null, error: null,
  start() {
    const state = useApp.getState();
    if (state.thermal.status === 'running') return;
    get().session?.cancel();
    try {
      const session = new ThermalExperimentSession(captureExperiment(state.project, state.thermal.options, libraryCache));
      set({ session, activeKind: null, error: null, revision: get().revision + 1 });
      void session.execute(solveThermalInWorker, () => {
        if (get().session === session) set({ revision: get().revision + 1 });
      }).catch(error => { if (get().session === session) set({ error: String(error) }); });
    } catch (error) { set({ error: String(error) }); }
  },
  cancel() { get().session?.cancel(); set({ revision: get().revision + 1 }); },
  select(kind) {
    const session = get().session;
    if (kind !== null && (!session || session.stale || !session.cases.some(c => c.kind === kind && c.status === 'done'))) return;
    set({ activeKind: kind });
  },
}));

useApp.subscribe((state, previous) => {
  const current = useThermalExperiments.getState(), session = current.session;
  if (!session || session.stale || (state.project === previous.project && state.thermal.options === previous.thermal.options && state.libraryVersion === previous.libraryVersion)) return;
  let same = false;
  try {
    same = cachedThermalContextKey(state.project, state.thermal.options, state.libraryVersion) === session.contextKey;
  } catch {
    same = false;
  }
  if (!same) {
    session.invalidate();
    useThermalExperiments.setState({ activeKind: null, revision: current.revision + 1 });
  }
});

/** Includes exact rerunnable inputs and the actual solved field, not reconstructed display data. */
export function experimentBundle(session: ThermalExperimentSession) {
  return {
    schema: 'aidc.thermal-experiments/1', id: session.id, at: session.at, stale: session.stale,
    cases: session.cases.map(c => ({ kind: c.kind, inputs: c.inputs, sha256: c.sha256, status: c.status, changedIds: c.changedIds, error: c.error,
      result: c.result ? { ...c.result, temperature: Array.from(c.result.temperature), velocity: Array.from(c.result.velocity), solid: Array.from(c.result.solid), blockedFaces: c.result.blockedFaces ? { x: Array.from(c.result.blockedFaces.x), y: Array.from(c.result.blockedFaces.y), z: Array.from(c.result.blockedFaces.z) } : undefined } : null })),
  };
}
