import {create} from 'zustand';
import {useApp} from '../store/appStore.ts';
export const SIMULATION_KINDS = ['workload', 'energy', 'network', 'hydraulics', 'cfd', 'operations'] as const;
export type SimulationKind = (typeof SIMULATION_KINDS)[number];
export const useSimulationNav=create<{kind:SimulationKind;setKind:(kind:SimulationKind)=>void}>(set=>({kind:'workload',setKind:kind=>set({kind})}));
export function openSimulation(kind:SimulationKind){useSimulationNav.getState().setKind(kind);useApp.getState().setPage('simulation');useApp.getState().setPanelWide(true);}
