import { create } from 'zustand';
import { scalableUnitDraft, type ScalableUnitPlan } from '@aidc/core';
import { useApp, type AppState } from '../store/appStore.ts';

// The editor and the assistant share one transient draft. Saving and placing
// equipment still go through the normal Compute and Layout actions.
interface Draft {
  projectId: string;
  plan: ScalableUnitPlan;
  saved: boolean;
}
export const useSuDraft = create<{ draft: Draft | null }>(() => ({ draft: null }));

export function activeSuDraft(app: AppState, draft = useSuDraft.getState().draft) {
  return draft?.projectId === app.project.id && draft.plan.hallId === app.hallId ? draft : null;
}

export function currentSuPlan(app: AppState) {
  return activeSuDraft(app)?.plan ?? scalableUnitDraft(app.project, app.hallId);
}

export function editSuPlan(plan: ScalableUnitPlan | ((current: ScalableUnitPlan) => ScalableUnitPlan), saved = false) {
  const app = useApp.getState();
  const next = typeof plan === 'function' ? plan(currentSuPlan(app)) : plan;
  if (app.hallId === next.hallId) useSuDraft.setState({ draft: { projectId: app.project.id, plan: next, saved } });
}

useApp.subscribe((app, prev) => {
  const draft = useSuDraft.getState().draft;
  if (!draft) return;
  if (app.atHome || app.projectLoading || !activeSuDraft(app, draft) ||
    (prev.page === 'architecture' && app.page !== prev.page) ||
    (draft.saved && app.project.scalableUnits !== prev.project.scalableUnits)) {
    useSuDraft.setState({ draft: null });
  }
});
