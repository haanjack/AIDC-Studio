import type { DesignComparisonScenario, DesignComparisonSummary, Project } from '@aidc/core';
import { create } from 'zustand';
import { useApp } from '../store/appStore.ts';
import type { DesignComparisonRequest, DesignComparisonResponse } from '../workers/designComparison.worker.ts';

export type DesignSelection = { source: string; hallId?: string; cduId?: string };

interface ComparisonDraft {
  a: DesignSelection;
  b: DesignSelection;
  scenario: DesignComparisonScenario;
  workloadKey?: string;
  rateOverride?: { key: string; value: string };
  outdoorOverride?: string;
  limit?: string;
  recordId?: string;
  mode?: 'plan' | 'volume';
  visibleSlot?: 'A' | 'B';
  metricKey?: keyof DesignComparisonSummary;
}

interface ComparisonJob {
  key: string;
  currentProject?: Project;
  response?: DesignComparisonResponse;
}

interface ComparisonStudy {
  draft: ComparisonDraft;
  job?: ComparisonJob;
}

const emptyStudy: ComparisonStudy = { draft: { a: { source: 'current' }, b: { source: '' }, scenario: 'normal' } };
const studies = create<{ projects: Map<string, ComparisonStudy> }>(() => ({ projects: new Map() }));
const workers = new Map<string, Worker>();

export const useDesignComparison = (id: string) => studies(state => state.projects.get(id) ?? emptyStudy);

const MAX_CACHED_STUDIES = 4;

function updateStudy(id: string, update: (study: ComparisonStudy) => ComparisonStudy) {
  studies.setState(({ projects }) => {
    const next = new Map(projects);
    const updated = update(next.get(id) ?? emptyStudy);
    next.delete(id);
    next.set(id, updated);
    while (next.size > MAX_CACHED_STUDIES) {
      const oldest = next.keys().next().value!;
      if (oldest === id) break;
      workers.get(oldest)?.terminate();
      workers.delete(oldest);
      next.delete(oldest);
    }
    return { projects: next };
  });
}

export function updateComparisonDraft(id: string, patch: Partial<ComparisonDraft>) {
  updateStudy(id, state => ({ ...state, draft: { ...state.draft, ...patch } }));
}

export function cancelDesignComparison(id: string) {
  workers.get(id)?.terminate();
  workers.delete(id);
  updateStudy(id, state => ({ ...state, job: undefined }));
}

export function startDesignComparison(id: string, key: string, input: DesignComparisonRequest, currentProject?: Project) {
  workers.get(id)?.terminate();
  workers.delete(id);
  const job = { key, currentProject };
  updateStudy(id, state => ({ draft: { ...state.draft, recordId: '' }, job }));
  let worker: Worker | undefined;
  const receive = (response: DesignComparisonResponse) => {
    if (workers.get(id) !== worker) return;
    if (!('completed' in response)) {
      worker?.terminate();
      workers.delete(id);
    }
    updateStudy(id, state => ({ ...state, job: { ...job, response } }));
  };
  try {
    worker = new Worker(new URL('../workers/designComparison.worker.ts', import.meta.url), { type: 'module' });
    workers.set(id, worker);
    worker.onmessage = (event: MessageEvent<DesignComparisonResponse>) => receive(event.data);
    worker.onerror = event => receive({ error: event.message || 'comparison-worker' });
    worker.onmessageerror = () => receive({ error: 'comparison-worker-decode' });
    worker.postMessage(input);
  } catch (error) {
    receive({ error: error instanceof Error ? error.message : String(error) });
  }
}

useApp.subscribe((state, prev) => {
  if (state.project.id !== prev.project.id && workers.has(prev.project.id)) {
    cancelDesignComparison(prev.project.id);
  }
});
