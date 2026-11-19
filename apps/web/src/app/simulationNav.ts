import {create} from 'zustand';
import {useApp} from '../store/appStore.ts';
export type SimulationKind='workload'|'energy'|'network'|'hydraulics'|'cfd'|'operations';
export const useSimulationNav=create<{kind:SimulationKind;setKind:(kind:SimulationKind)=>void}>(set=>({kind:'workload',setKind:kind=>set({kind})}));
export function openSimulation(kind:SimulationKind){useSimulationNav.getState().setKind(kind);useApp.getState().setPage('simulation');useApp.getState().setPanelWide(true);}
