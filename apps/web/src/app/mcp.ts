import { findCatalogItem } from '@aidc/core';
import { create } from 'zustand';
import type { McpSettingsView, McpSnapshot } from '../../../server/src/mcpSnapshot.ts';
import { cachedThermalContextKey, isDesignOf, useApp, type AppState } from '../store/appStore.ts';
import { useEnergy } from './energy.ts';
import { useHydraulics } from './hydraulics.ts';
import { commonHeaders } from './session.ts';
import { collabApi } from './collab.ts';
import { hallUnitSummaries } from './suSummary.ts';

function pick<T, K extends keyof T>(value: T, ...keys: K[]): Pick<T, K> {
  return Object.fromEntries(keys.map(key => [key, value[key]])) as Pick<T, K>;
}

export function currentStudies(app: AppState) {
  const { project, libraryVersion, thermal, hallId } = app;
  const e = useEnergy.getState(), h = useHydraulics.getState();
  return {
    energy: e.status === 'done' && e.sourceLibrary === libraryVersion && isDesignOf(project, e.source) &&
      (project.power.energyStudy?.loadSource !== 'workloads' || e.sourceBenchmark === app.benchmarkBaseline) ? e.result : null,
    hydraulics: h.status === 'done' && h.sourceLibrary === libraryVersion && isDesignOf(project, h.source) &&
      h.sourceHallId === hallId && h.result?.hallId === hallId ? h.result : null,
    thermal: thermal.status === 'done' && thermal.result?.options.hallId === hallId && thermal.inputKey &&
      thermal.inputKey === cachedThermalContextKey(project, thermal.options, libraryVersion) ? thermal.result.metrics : null,
  };
}

// Read the same objects the panels display, including unsaved changes. No rerun with default settings.
export function projectSnapshot(app: AppState): McpSnapshot {
  const { project, analysis: a, hallId } = app;
  const hall = project.halls.find(h => h.id === hallId);
  const space = a?.space.find(h => h.hallId === hallId);
  if (app.atHome || app.projectLoading || app.analysisPending || app.analysisError || !a || !hall || !space) {
    throw Error('No current design analysis');
  }
  const power = a.power.perHall.find(h => h.hallId === hallId);
  const cooling = a.cooling.perHall?.find(h => h.hallId === hallId);
  const equipment = project.equipment.filter(e => e.hallId === hallId);
  const tags = new Map(equipment.map(e => [e.id, e.tag]));
  const jobs = new Map(project.workloads.map(w => [w.id, w]));
  const { energy, hydraulics, thermal } = currentStudies(app);
  return {
    project: {
      name: project.name, analysisAt: a.generatedAt, unsaved: app.dirty,
      ...pick(a.summary, 'halls', 'racks', 'gpus', 'itMW', 'facilityMW', 'errors', 'warnings'),
      designPue: a.summary.pue, liquidHeatKW: a.cooling.liquidHeatKW, airHeatKW: a.cooling.airHeatKW,
      networkKW: a.power.networkKW, unconnectedLinks: a.network.unconnectedLinks ?? 0,
    },
    hall: {
      scalableUnits: hallUnitSummaries(project, hallId),
      name: hall.name, widthM: hall.width, depthM: hall.depth, heightM: hall.clearHeight, raisedFloorM: hall.raisedFloorHeight,
      rackCount: space.rackCount, gpuCount: space.gpuCount, itKW: power?.itKW, budgetKW: hall.itPowerBudgetKW,
      airKW: cooling?.airKW, liquidKW: cooling?.liquidKW,
    },
    equipment: equipment.map(e => {
      const item = findCatalogItem(e.catalogId);
      return {
        ...pick(e, 'tag', 'catalogId', 'rotationDeg'), category: item?.category ?? 'unknown',
        xM: e.position.x, yM: e.position.y, role: e.networkRole, pod: e.podId,
        suInstance: typeof e.meta?.suInstance === 'number' ? e.meta.suInstance : undefined,
        gpuCount: item?.category === 'gpu-rack' && typeof e.meta?.computeSlot !== 'string' ? item.compute?.gpus : undefined,
      };
    }),
    fabrics: a.network.fabrics.map(f => ({
      ...pick(f, 'name', 'fabric', 'plane', 'endpoints', 'linkGbps', 'totalSwitches', 'switchCatalogId', 'bisectionGbps', 'oversubscription', 'feasible'),
      tiers: f.tiers.map(t => pick(t, 'name', 'switches', 'portsPerSwitch', 'downlinks', 'uplinks')),
    })),
    links: a.network.cableRuns.filter(l => tags.has(l.fromId) && tags.has(l.toId)).map(l => ({
      fromRack: tags.get(l.fromId)!, toRack: tags.get(l.toId)!,
      ...pick(l, 'fabric', 'tier', 'count', 'speedGbps', 'cableTypeId', 'lengthM', 'railCounts'),
    })),
    workloads: a.workloads.flatMap(w => {
      const job = jobs.get(w.workloadId);
      if (!job || (w.computeHallIds?.length ? !w.computeHallIds.includes(hallId) : project.halls.length > 1)) return [];
      const i = job.inference;
      return [{
        ...pick(job, 'name', 'kind', 'presetId'),
        ...pick(w, 'gpus', 'computeRackCatalogId', 'avgPowerKW', 'peakPowerKW', 'energyMWh', 'tokensPerSec', 'stepTimeS', 'mfu',
          'servedRequestsPerSec', 'outputTokensPerSec', 'outputCapacityTokensPerSec', 'ttftMs', 'tpotMs',
          'memoryInfeasible', 'memoryOverBudget', 'inferenceXEvidence'),
        networkReadiness: w.networkReadiness?.status, ttftSloMs: i?.ttftSloMs, tpotSloMs: i?.tpotSloMs,
        disaggregated: i?.disaggregated, prefill: i?.prefillParallelism ?? i?.parallelism, decode: i?.decodeParallelism ?? i?.parallelism,
      }];
    }),
    energy: energy && {
      ...pick(energy.summary, 'facilityKWh', 'itKWh', 'coolingKWh', 'peakKW', 'pue', 'thermalIssueHours', 'overBudgetHours', 'unremovedKWh'),
      hours: energy.samples.map(s => pick(s, 'hour', 'loadPct', 'outdoorC', 'itKW', 'facilityKW', 'pue', 'overBudgetKW', 'unremovedKW', 'hydraulicConverged')),
    },
    hydraulics: hydraulics && {
      ...pick(hydraulics, 'totalFlowLpm', 'heatKW', 'estimatedPumpKW', 'converged'),
      energyHour: useHydraulics.getState().origin?.hour,
      warnings: hydraulics.warnings.map(w => pick(w, 'code', 'count')),
      racks: hydraulics.racks.map(r => pick(r, 'tag', 'heatKW', 'requiredFlowLpm', 'flowLpm', 'dpKPa', 'supplyC', 'returnC', 'status')),
      pumps: hydraulics.pumps.map(p => pick(p, 'tag', 'flowLpm', 'externalDpKPa', 'estimatedInputKW', 'offline')),
      pipes: hydraulics.pipes.map(p => ({ ...pick(p, 'runId', 'system', 'dnMM', 'flowLpm', 'temperatureC', 'velocityMs'),
        statuses: [...new Set(p.segments.map(s => s.status))] })),
    },
    thermal: thermal && {
      ...pick(thermal, 'converged', 'avgInletC', 'maxInletC', 'airHeatKW', 'removedKW', 'rciHi', 'rciLo'),
      racks: thermal.racks.map(r => pick(r, 'tag', 'inletAvgC', 'inletMaxC', 'exhaustC', 'airflowM3s')).sort((a, b) => b.inletMaxC - a.inletMaxC),
      floorSupply: thermal.raisedFloor?.placement,
      tiles: thermal.raisedFloor?.tiles.map(t => pick(t, 'column', 'row', 'airflowM3s', 'pressurePa', 'blocked')) ?? [],
    },
  };
}

export const useMcp = create<{ config: McpSettingsView | null; unavailable: boolean }>(() => ({
  config: null, unavailable: false,
}));
let revision = 0;
function update(config: McpSettingsView) {
  revision++;
  useMcp.setState({ config, unavailable: false });
}
export async function checkSharing() {
  const request = ++revision;
  const response = await collabApi.mcpStatus().catch(() => null);
  if (request !== revision) return;
  if (response?.status === 200) update(response.body);
  else useMcp.setState({ unavailable: true });
}

// A stale tab must not revoke a later grant in another window. A permanent grant
// stays pinned to its published snapshot, even if the user opens a different design.
let detach: (() => void) | undefined;
function watchSelection(id: string, expiresAt: number, projectId: string, hallId: string) {
  const close = () => {
    detach?.();
    void fetch('/api/mcp/' + id, { method: 'DELETE', headers: commonHeaders(), keepalive: true })
      .then(() => checkSharing()).catch(() => {});
  };
  const changed = (next: AppState) => next.atHome || next.hallId !== hallId || next.project.id !== projectId;
  const off = useApp.subscribe(next => { if (changed(next)) close(); });
  const timer = setTimeout(() => detach?.(), Math.max(0, expiresAt - Date.now()));
  window.addEventListener('pagehide', close);
  detach = () => { off(); clearTimeout(timer); window.removeEventListener('pagehide', close); detach = undefined; };
  if (changed(useApp.getState())) { close(); throw Error('Selection changed'); }
}

export async function shareSnapshot(persistent: boolean) {
  const source = useApp.getState();
  const response = await collabApi.shareMcp(projectSnapshot(source), persistent);
  const share = response.body.share;
  if (response.status === 200 && share) {
    detach?.();
    update(response.body);
    if (share.expiresAt !== null) watchSelection(share.id, share.expiresAt, source.project.id, source.hallId);
  }
  return response;
}

export async function stopSharing(id: string) {
  const response = await collabApi.stopMcp(id);
  if (response.status === 200) {
    if (!response.body.share) detach?.();
    update(response.body);
  }
  return response;
}
