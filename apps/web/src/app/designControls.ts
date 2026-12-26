import {
  catalogItems, findCatalogItem, inferenceParallelismFor, scalableUnitLayout,
  type DesignControl, type DesignEdit, type Project, type ScalableUnitPlan, type WorkloadBlueprint,
} from '@aidc/core';
import type { AppState } from '../store/appStore.ts';
import { FABRIC_SWITCH, SCALE_OUT_FABRICS } from './derived.ts';
import { gpuChoice, gpuLabel, gpuRacks, manufacturer, selectSuPlatform } from './computePlatforms.ts';
import { hallUnitPlans } from './suSummary.ts';

export function hallJobs({ project, analysis, hallId }: AppState) {
  const jobs = new Map(project.workloads.map(w => [w.id, w]));
  return analysis?.workloads.flatMap(result => {
    const job = jobs.get(result.workloadId);
    if (!job || !(result.computeHallIds?.length ? result.computeHallIds.includes(hallId) : project.halls.length === 1)) return [];
    return [{ result, job }];
  }) ?? [];
}

// Resolve the same rack, placement template and default switch as the manual picker.
// Share only compatible choices and their effects, never private drafts or the catalog.
function gpuControl(project: Project, plan: ScalableUnitPlan, index: number): DesignControl[] {
  const current = findCatalogItem(plan.platformId);
  if (!current?.compute) return [];
  const racks = gpuRacks(catalogItems(), current.id);
  const short = (label: string) => label.replace(/^(AMD Instinct|NVIDIA) /, '');
  const options = [...new Set(racks.map(gpuLabel))].flatMap(label => {
    const value = short(label);
    if (!/^(MI\d{3}X|GB[23]00|B[23]00|[AH]\d{3}|Rubin)$/.test(value)) return [];
    const rack = label === gpuLabel(current) ? current : gpuChoice(racks, manufacturer(current), label);
    if (!rack?.compute) return [];
    const next = selectSuPlatform(project, plan, rack.id);
    if (next.platformId !== rack.id) return [];
    try { scalableUnitLayout(project, next); } catch { return []; }
    return [{ value, rack: rack.id, template: next.templateId, switchId: next.network.switchCatalogId,
      topology: next.network.topology, gpus: plan.count * plan.computeRacks * rack.compute.gpus }];
  });
  return [{ setting: 'gpu', index, scope: 'su', current: short(gpuLabel(current)), options }];
}

export function designControls(app: AppState, plans = hallUnitPlans(app.project, app.hallId)): DesignControl[] {
  const { project: p, hallId } = app;
  const hall = p.halls.find(h => h.id === hallId)!;
  const so = p.network.scaleOut, c = p.cooling;
  const controls: DesignControl[] = [
    { setting: 'itPowerBudgetKW', scope: 'hall', current: hall.itPowerBudgetKW, min: 0 },
    { setting: 'batteryMinutes', scope: 'project', current: p.power.batteryMinutes, min: 0 },
    { setting: 'powerFactor', scope: 'project', current: p.power.powerFactor, min: 0.7, max: 1 },
    { setting: 'supplyAirC', scope: 'project', current: c.supplyAirC, min: 0, max: 60 },
    { setting: 'tcsSupplyC', scope: 'project', current: c.tcsSupplyC, min: 0, max: 100 },
    { setting: 'fwsSupplyC', scope: 'project', current: c.fwsSupplyC, min: 0, max: c.fwsReturnC - 0.01 },
    { setting: 'fwsReturnC', scope: 'project', current: c.fwsReturnC, min: c.fwsSupplyC + 0.01, max: 100 },
    ...plans.flatMap((plan, index) => gpuControl(p, plan, index)),
  ];
  if (p.network.directCompute?.hallId !== hallId) {
    controls.push({ setting: 'fabric', scope: 'project', current: so.fabric,
      options: SCALE_OUT_FABRICS.map(value => ({ value, switchId: FABRIC_SWITCH[value] })) },
      { setting: 'oversubscription', scope: 'project', current: so.oversubscription, min: 0.1 });
    if (so.accessPlacement !== 'rack-top' || so.fabric === 'drivenets-fse') {
      controls.push({ setting: 'topology', scope: 'project', current: so.topology,
        options: ['rail-optimized', 'leaf-spine', 'fat-tree'].map(value => ({ value })) });
    }
  }
  if (!app.analysisPending && !app.analysisError) hallJobs(app).forEach(({ job }, index) => {
    const inf = job.inference;
    if (!inf || job.kind !== 'llm-inference') return;
    for (const setting of ['requestsPerSec', 'inputTokens', 'outputTokens', 'ttftSloMs', 'tpotSloMs'] as const) {
      const integer = setting === 'inputTokens' || setting === 'outputTokens';
      controls.push({ setting, index, scope: 'workload', current: inf[setting], min: 0, exclusiveMin: true, integer,
        max: integer ? job.model.seqLen - (setting === 'inputTokens' ? inf.outputTokens : inf.inputTokens) : undefined });
    }
    controls.push({ setting: 'serving', index, scope: 'workload', current: inf.disaggregated ? 'disaggregated' : 'aggregated',
      options: [{ value: 'aggregated' }, { value: 'disaggregated' }] });
  });
  return controls;
}

export function setServingMode(w: WorkloadBlueprint, mode: 'aggregated' | 'disaggregated') {
  const cur = w.inference;
  if (!cur || cur.disaggregated === (mode === 'disaggregated')) return;
  if (mode === 'disaggregated') {
    const common = inferenceParallelismFor(cur, 'aggregated');
    cur.prefillParallelism ??= { ...common };
    cur.decodeParallelism ??= { ...common };
  } else {
    cur.parallelism ??= { ...inferenceParallelismFor(cur, 'decode') };
  }
  cur.disaggregated = mode === 'disaggregated';
}

// Only called after preview and revalidation. Use the store's normal undo, save and analysis pipeline.
export function commitSetting(app: AppState, { setting, value, index }: DesignEdit) {
  const job = index == null ? undefined : hallJobs(app)[index]?.job;
  if (index != null && !job) return false;
  const ok = app.update(p => {
    const so = p.network.scaleOut;
    switch (setting) {
      case 'itPowerBudgetKW': p.halls.find(h => h.id === app.hallId)!.itPowerBudgetKW = Number(value); break;
      case 'powerFactor': case 'batteryMinutes': p.power[setting] = Number(value); break;
      case 'supplyAirC': case 'fwsSupplyC': case 'fwsReturnC': case 'tcsSupplyC': p.cooling[setting] = Number(value); break;
      case 'oversubscription': so.oversubscription = Number(value); break;
      case 'topology': so.topology = value as typeof so.topology; break;
      case 'fabric':
        so.fabric = value as typeof so.fabric;
        so.switchCatalogId = FABRIC_SWITCH[so.fabric];
        so.spineSwitchCatalogId = undefined;
        so.loadBalancing = undefined;
        break;
      case 'gpu': throw Error('GPU changes require an SU draft');
      default: {
        const w = p.workloads.find(w => w.id === job!.id)!;
        const inf = w.inference!;
        if (setting === 'serving') setServingMode(w, value as 'aggregated' | 'disaggregated');
        else {
          inf[setting] = Number(value);
          if (setting === 'inputTokens') inf.cachedPrefixTokens = Math.min(inf.inputTokens, inf.cachedPrefixTokens ?? 0);
        }
      }
    }
  });
  if (ok && setting === 'supplyAirC') app.setThermalOptions({ supplyAirC: Number(value) });
  return ok;
}
