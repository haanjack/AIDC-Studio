import { resolveCatalog, withCatalog, type CatalogLibrary } from '../catalog/registry.ts';
import { energyNetworkInput, energySnapshot, prepareEnergy } from '../energy/index.ts';
import { analyzeProject } from '../engines/index.ts';
import { cableViewRuns } from '../engines/cableView.ts';
import { workloadPlatform, workloadPool } from '../engines/workloadScope.ts';
import { cableRunPaths } from '../layout/geometry3d.ts';
import type { Project, Vec3, WorkloadBlueprint } from '../model/types.ts';
import type { InferenceXBaseline } from '../workload/inferencex.ts';

export interface DesignComparisonConditions {
  outdoorC: number;
  facilityLimitKW?: number;
  workload?: WorkloadBlueprint;
  requestsPerSec?: number;
}

export interface DesignComparisonSide {
  project: Project;
  hallId: string;
  offlineCduId?: string;
}

export interface DesignComparisonSummary {
  gpus: number;
  outputTokensPerSec?: number;
  meanItKW?: number;
  energyPerMillionKWh?: number;
  tpotMs?: number;
  evidence?: import('../model/types.ts').WorkloadAnalysis['inferenceXEvidence'];
  servedRequestsPerSec?: number;
  ttftMs?: number;
  ttftP99: boolean;
  workloadBasis?: 'benchmark' | 'regression' | 'calibrated' | 'analytical';
  pool?: { name: string; gpus: number; halls: string[] };
  networkStatus?: 'incomplete' | 'unverified';
  facilityKW?: number;
  facilityLimitKW?: number;
  liquidMarginKW?: number;
  unremovedHeatKW?: number;
  coolingConverged?: boolean;
  coolingLimitedRacks?: number;
  fiberM: number;
  fabricCostUSD: number;
}

export interface DesignComparisonResult extends DesignComparisonSummary {
  refs: { workload: string[]; power: string[]; cooling: string[]; fiber: string[] };
  offlineCduId?: string;
  fiberPaths: Vec3[][];
  omittedFiberBundles: number;
}

export type DesignComparisonScenario = 'normal' | 'peak' | 'maintenance';

export interface DesignComparisonSource {
  projectId: string;
  projectName: string;
  projectUpdatedAt: string;
  versionId?: string;
  source: 'current' | 'project' | 'version' | 'browser';
  hallId: string;
  hallName: string;
  offlineCduId?: string;
  offlineCduName?: string;
}

export interface DesignComparisonRun {
  id: string;
  name: string;
  createdAt: string;
  appVersion: string;
  benchmarkRevision?: string;
  scenario: DesignComparisonScenario;
  conditions: DesignComparisonConditions;
  sides: [DesignComparisonSource, DesignComparisonSource];
  results: [DesignComparisonSummary, DesignComparisonSummary];
}

/** Evaluate a project snapshot with shared inputs. Only the previews and workload target depend on the selected hall. */
export function evaluateDesignComparison(
  { project, hallId, offlineCduId }: DesignComparisonSide,
  conditions: DesignComparisonConditions,
  library?: CatalogLibrary,
  benchmark?: InferenceXBaseline,
): DesignComparisonResult {
  const hall = project.halls.find(candidate => candidate.id === hallId);
  if (!hall) throw new Error('comparison-hall');
  const catalog = resolveCatalog(project, library ?? null);
  if (offlineCduId && !project.equipment.some(item => item.id === offlineCduId && item.hallId === hallId
    && catalog.items.get(item.catalogId)?.category === 'cdu')) throw new Error('comparison-cdu');

  return withCatalog(catalog, () => {
    const study: Project = {
      ...project,
      workloads: [],
      network: { ...project.network, trafficWorkloadId: undefined },
      cooling: { ...project.cooling, hydraulics: { ...project.cooling.hydraulics, offlineCduIds: offlineCduId ? [offlineCduId] : [] } },
    };
    const blueprint = conditions.workload;
    let selectedPool: ReturnType<typeof workloadPool>;
    const analysis = analyzeProject(study, benchmark, {
      skipPlacement: true,
      resolveWorkloads: blueprint?.inference ? (network) => {
        const pinned = workloadPool(network, blueprint);
        selectedPool = pinned && pinned.hallIds.includes(hallId) ? pinned
          : network.workloadPools?.find(candidate => candidate.hallIds.includes(hallId));
        if (!selectedPool) return [];
        const calibration = blueprint.calibration?.targetRackCatalogId === selectedPool.rackCatalogId ? blueprint.calibration : undefined;
        study.workloads = [{
          ...blueprint, calibration, clusterId: selectedPool.clusterId, computePoolId: selectedPool.id, targetHallChoices: undefined,
          durationDays: Math.max(1 / 24, blueprint.durationDays),
          inference: { ...blueprint.inference!, requestsPerSec: conditions.requestsPerSec ?? blueprint.inference!.requestsPerSec },
        }];
        return study.workloads;
      } : undefined,
    });
    const pool = selectedPool;
    const workload = analysis.workloads[0];
    const equipment = new Map(study.equipment.map(item => [item.id, item]));
    const opticalRuns = cableViewRuns(study, analysis, 'scale-out-optical');
    const geometry = cableRunPaths(hall, study.equipment, opticalRuns, study.trays, {
      allEquipment: study.equipment, trunkSleeves: analysis.network.penetrations, containments: study.containments,
    });
    const fiberRefs = new Set(opticalRuns.flatMap(run => [run.fromId, run.toId]));
    const networkRacks = [...fiberRefs].filter(id => {
      const item = equipment.get(id);
      return item && catalog.items.get(item.catalogId)?.category === 'network-rack';
    });

    // A shared job supplies the load for both sides. A side without a usable pool has no job-based energy result.
    const energyInput = energyNetworkInput(study, analysis);
    const facilityLimitKW = conditions.facilityLimitKW ?? energyInput.supplyLimitKW;
    const energy = !blueprint || energyInput.workloads?.length
      ? energySnapshot(prepareEnergy(study, {
        ...study.power.energyStudy, durationHours: 1, loadSource: blueprint ? 'workloads' : 'manual',
        workloadStarts: {}, workloadTargets: {}, points: [{ hour: 0, loadPct: 100, outdoorC: conditions.outdoorC }],
      }, { ...energyInput, supplyLimitKW: facilityLimitKW }), 0)
      : undefined;
    const sample = energy?.sample;
    const limited = energy?.hydraulics.flatMap(result => result.racks.filter(rack => rack.status !== 'ok').map(rack => rack.equipmentId));
    const margins = energy?.hydraulics.flatMap(result => {
      const loopRacks = new Set(result.loops.flatMap(loop => loop.rackIds));
      return [
        ...result.loops.map(loop => loop.capacityKW - Math.max(loop.heatKW, loop.transportedHeatKW)),
        ...result.racks.filter(rack => !loopRacks.has(rack.equipmentId) && rack.heatKW > 0).map(rack => -rack.heatKW),
      ];
    });

    return {
      gpus: analysis.summary.gpus,
      outputTokensPerSec: workload?.outputTokensPerSec,
      meanItKW: workload?.avgPowerKW,
      energyPerMillionKWh: workload?.outputTokensPerSec && workload.outputTokensPerSec > 0
        ? workload.avgPowerKW * 1e6 / (3600 * workload.outputTokensPerSec) : undefined,
      tpotMs: workload?.tpotMs,
      evidence: workload?.inferenceXEvidence,
      servedRequestsPerSec: workload?.servedRequestsPerSec,
      ttftMs: workload?.ttftMs,
      ttftP99: !!workload?.inferenceXBasis?.p99LatencyApplied,
      workloadBasis: workload && (workload.inferenceXBasis ? 'benchmark' : workload.inferenceXRegression ? 'regression'
        : workload.details?.calibrationApplied === 1 ? 'calibrated' : 'analytical'),
      pool: pool && { name: catalog.items.get(pool.rackCatalogId)?.name ?? pool.rackCatalogId, gpus: pool.gpus,
        halls: pool.hallIds.map(id => project.halls.find(candidate => candidate.id === id)?.name ?? id) },
      networkStatus: workload?.networkReadiness?.status,
      facilityKW: sample?.facilityKW,
      facilityLimitKW: facilityLimitKW ?? undefined,
      liquidMarginKW: sample?.hydraulicConverged && margins?.length ? Math.min(...margins) : undefined,
      unremovedHeatKW: sample?.unremovedKW,
      coolingConverged: sample?.hydraulicConverged,
      coolingLimitedRacks: limited?.length,
      fiberM: opticalRuns.reduce((total, run) => total + run.lengthM * run.count, 0),
      fabricCostUSD: analysis.network.costUSD,
      refs: {
        workload: pool ? study.equipment.filter(item => pool.hallIds.includes(item.hallId) && typeof item.meta?.computeSlot !== 'string'
          && catalog.items.get(item.catalogId)?.category === 'gpu-rack'
          && workloadPlatform(item.catalogId) === workloadPlatform(pool.rackCatalogId)
          && (!pool.fabricId || item.meta?.suFabricId === pool.fabricId)).map(item => item.id) : [],
        power: study.equipment.filter(item => (catalog.items.get(item.catalogId)?.power?.nameplateKW ?? 0) > 0).map(item => item.id),
        cooling: [
          ...study.equipment.filter(item => catalog.items.get(item.catalogId)?.category === 'cdu').map(item => item.id),
          ...(limited ?? []),
        ],
        fiber: networkRacks.length ? networkRacks : [...fiberRefs],
      },
      offlineCduId,
      fiberPaths: geometry.paths.map(path => path.points),
      omittedFiberBundles: Object.values(geometry.skipped).reduce((total, count) => total + count, 0),
    };
  });
}
