import { create } from 'zustand';
import { useApp } from '../store/appStore.ts';

export const SIMULATION_KINDS = ['workload', 'energy', 'network', 'hydraulics', 'cfd', 'operations'] as const;
export type SimulationKind = (typeof SIMULATION_KINDS)[number];
export type PowerStudy = 'circuit' | 'time' | 'maintenance';

export const useSimulationNav = create<{
  kind: SimulationKind;
  powerStudyRequest: PowerStudy | null;
  setKind: (kind: SimulationKind) => void;
}>(set => ({
  kind: 'workload',
  powerStudyRequest: null,
  setKind: kind => set({ kind, powerStudyRequest: null }),
}));

export function openSimulation(kind: SimulationKind) {
  useSimulationNav.getState().setKind(kind);
  useApp.getState().setPage('simulation');
  useApp.getState().setPanelWide(true);
}

export function openPowerStudy(study: PowerStudy) {
  openSimulation('operations');
  useSimulationNav.setState({ powerStudyRequest: study });
}
