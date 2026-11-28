import { create } from 'zustand';
import { openSimulation } from './simulationNav.ts';

export const useWorkloadNav = create<{
  projectId: string;
  selectedId: string;
  requestedSection: 'parameters' | 'results' | null;
  choose: (projectId: string, selectedId: string) => void;
  openEditor: (projectId: string, selectedId: string) => void;
  clearRequest: () => void;
}>(set => ({
  projectId: '', selectedId: '', requestedSection: null,
  choose: (projectId, selectedId) => set({ projectId, selectedId, requestedSection: null }),
  openEditor: (projectId, selectedId) => set({ projectId, selectedId, requestedSection: 'parameters' }),
  clearRequest: () => set({ requestedSection: null }),
}));

export function openWorkloadResults(projectId: string, selectedId: string) {
  useWorkloadNav.setState({ projectId, selectedId, requestedSection: 'results' });
  openSimulation('workload');
}
