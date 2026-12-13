// Deep links into the Reports workspace (the connection review lives under Reports › Cables).
import { create } from 'zustand';
import { useApp } from '../store/appStore.ts';

export type ReportsTab = 'cost' | 'cables' | 'su';

export const useReportsNav = create<{ tab: ReportsTab; request: number; setTab: (tab: ReportsTab) => void }>(set => ({
  tab: 'cost',
  /** bumped by openReports() so a repeated request for the same tab re-applies */
  request: 0,
  setTab: tab => set({ tab }),
}));

/** Open the Reports workspace ('cost' page id) on a tab — e.g. the cable review after "Inspect / edit connection". */
export function openReports(tab: ReportsTab) {
  useReportsNav.setState(s => ({ tab, request: s.request + 1 }));
  useApp.getState().setPage('cost');
}
