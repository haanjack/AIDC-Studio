import type { InferenceXBaseline } from '../workload/inferencex.ts';
// Analysis engines (space, network & cabling, cooling, power, cost/BOM, schedule, workload, validation).
import type {
  CoolingAnalysis,
  CostAnalysis,
  FabricTech,
  NetworkAnalysis,
  PowerAnalysis,
  Project,
  ProjectAnalysis,
  ScheduleAnalysis,
  SpaceAnalysis,
  WorkloadAnalysis,
  WorkloadBlueprint,
} from '../model/types.ts';
import { buildContext, cableUnitUSD, type Ctx, itemPriceUSD } from './context.ts';
import { analyzeCoolingCtx } from './cooling.ts';
import { analyzeCostCtx } from './cost.ts';
import { analyzeNetworkCtx, FABRIC_LABEL, FABRIC_SWITCH } from './network.ts';
import { analyzePowerCtx } from './power.ts';
import { analyzeScheduleCtx } from './schedule.ts';
import { analyzeSpaceCtx } from './space.ts';
import { validateProjectCtx } from './validate.ts';
import { analysedBlueprint, analyzeWorkloadsCtx, simulateWorkload, workloadEnv } from './workload.ts';
import { cableTypes } from '../catalog/catalog.ts';
import { resolveCatalog, withCatalog } from '../catalog/registry.ts';
import { analyzePlacement } from './placement.ts';
import { AGGREGATE_TRAFFIC_ID, analyzeAggregateTraffic, analyzeTraffic } from './traffic.ts';
import { analyzePowerPaths } from './powerPaths.ts';
import { interHallGeometry } from './interHall.ts';
import { analyzeMaxQ } from './maxq.ts';
import { compareCoolingTopologies } from './coolingTopology.ts';
import { workloadClusterPeers } from './workloadScope.ts';

export { buildContext, type Ctx, type Placed } from './context.ts';
export { FABRIC_LABEL, FABRIC_SWITCH, FABRIC_TECH_FACTOR, cableLengthM, chooseCable, commEfficiency, railsFor, sizeFabric, type FabricPlan, type FabricKey, type NetworkResult } from './network.ts';
// v2 (S2): placement / DDC / load-balancing helpers
export { DDC_MAX_NCF, DDC_MAX_NCP, DDC_TABLE, ETA_DEFAULT, FABRIC_LB_DEFAULT, FABRIC_SPINE_SWITCH, LB_LABEL, etaFor, isHgxType, mediumOf, normalizeLeafPlacement, normalizeSpinePlacement, resolveSwitchItem, sizeDdc, type DdcOptions, type DdcSizing } from './network.ts';
export { interHallLengthM, type EtaInUse } from './network.ts'; // v2 2차 (T2)
export { AGGREGATE_TRAFFIC_ID, MFU_DEFAULT, OVERLAP_DEFAULT, analyzeAggregateTraffic, computeInferenceTraffic, computeTraffic, peakFlopsFor, type AggregateTrafficInput, type InferenceTrafficSpec, type TrafficFabric, type TrafficGpu, type TrafficSpec } from './traffic.ts';
export { OVERLAP_FRAMEWORKS, buildTrafficSpec, etaSensitivity, overlapDefaults, projectEtaSensitivity, type EtaSensitivityPoint, type OverlapDefault, type OverlapFramework, type ProjectEtaSensitivity } from './traffic.ts'; // v2 2차 (T2)
export { PLACEMENT_LABEL, evaluatePlacementCandidate, type PlacementOptions } from './placement.ts';
export { clearanceZones, findClearanceIntrusions, floorLoadKgPerM2 } from './space.ts';
export { airDeltaT, DRY_CHW_APPROACH_ISSUE_ID, dryBulbFraction, wetBulbFraction } from './cooling.ts';
export { simulateInference, simulateTraining, simulateWorkload, trainingInputsValid, type WorkloadEnv } from './workload.ts';
export { analyzeInferenceWorkloadPareto, paretoPointPatch, type InferenceWorkloadParetoPoint, type InferenceWorkloadParetoReport, type InferenceWorkloadParetoSeries } from './inferencePareto.ts';
export { analyzeJointPd, jointDefaults, type JointSettings, analyzeControlledPdComparison, analyzePdPowerStudy, analyzePdSizing, pdSizingPatch, type PdPowerPoint, type PdPowerReport, type PdSizingCandidate, type PdSizingReport } from './pdSizing.ts';
export type { ControlledPdPoint, ControlledPdReport } from './controlledPd.ts';
export { analyzeTrainingWorkloadTopologies, trainingCandidatePatch, type TrainingTopologyCandidate, type TrainingTopologyReason, type TrainingTopologyReport } from './trainingTopology.ts';
// v2 contract exports
export * from './radix.ts';
export { analyzeInferenceTraffic, analyzeTraffic, type TrafficInput } from './traffic.ts';
export { analyzePlacement, type PlacementInput } from './placement.ts';
// v2 2차 contract exports (T2 cluster/eta/links/ipplan · T3 powerPaths/maxq · T4 coolingTopology)
export * from './cluster.ts';
export { workloadClusterId, workloadClusterPeers, workloadPlatform, workloadPool } from './workloadScope.ts';
export * from './eta.ts';
export * from './links.ts';
export * from './ipplan.ts';
export * from './powerPaths.ts';
export * from './maxq.ts';
export * from './coolingTopology.ts';
// stream C (P3): standards parameter checks (RK / PW / NW, CL in cooling.ts, FC in facilityPrecheck.ts)
import { evaluateStandardsChecks, type StandardsCheckReport } from './standardsChecks.ts';
export { BBU_TRANSFER_MARGIN_S, FRAME_BASIS, HPR_AIR_BUSBAR_ROOFLINE_KW, IT_INPUT_WINDOW_V, NW_BASIS, SHELF_BASIS, SIDECAR_BBU_S, SIDECAR_RATING_KW, evaluateNetworkChecks, evaluateRackPowerChecks, evaluateStandardsChecks, frameRatingOf, interpBackupS, nodeMassOf, rackFormOf, rackPowerOf, shelfBasisFor, shelfClassOf, shelvesInRack, standardsCheckIssues, twoTierSpinesFor, type ShelfBasis, type StandardsCheckReport } from './standardsChecks.ts';
export { capSeverity, isDraftBasis, resultsToIssues, type CheckStatus, type StandardsCheckResult } from './standardsBasis.ts';
export * from './facilityPrecheck.ts';
export { ACCEL_ENVELOPE, CDU_CLASS_BASIS, CONNECTOR_BASIS, DOOR_HX_BASIS, ITE_CLASS_LIQUID_FRACTION, LOOP_REQS_APPROACH_K, MANIFOLD_BASIS, PSI_TO_KPA, TCS_STATIC_FILL_PSIG_ESTIMATE, cduUnitsOnBasis, connectorPairKW, connectorPairRating, connectorPairsNeeded, evaluateLiquidChecks, manifoldPressurePsig, uqdPairDpKPa, type ConnectorBasis, type LiquidConnector } from './cooling.ts';

/** Run `fn` with the project's effective catalog (builtin ∪ library ∪ project.catalogExtensions) active. */
function withProjectCatalog<T>(project: Project, fn: () => T): T {
  return withCatalog(resolveCatalog(project), fn);
}

export interface AnalyzeProjectOptions {
  /** Skip the 4-candidate spine-placement comparison (used by intermediate layout/remedy probes). */
  skipPlacement?: boolean;
  /** Derive workloads once the network topology & workload pools are available, avoiding a second analyzeNetwork pass. */
  resolveWorkloads?: (network: import('../model/types.ts').NetworkAnalysis) => import('../model/types.ts').WorkloadBlueprint[];
}

function pipeline(project: Project, benchmarkBaseline?: InferenceXBaseline, opts?: AnalyzeProjectOptions) {
  const ctx = buildContext(project);
  const space = analyzeSpaceCtx(ctx);
  const network = analyzeNetworkCtx(ctx);
  const cooling = analyzeCoolingCtx(ctx, network);
  const power = analyzePowerCtx(ctx, network, cooling);
  const resolvedWorkloads = opts?.resolveWorkloads ? opts.resolveWorkloads(network.analysis) : project.workloads;
  const effProject = opts?.resolveWorkloads ? { ...project, workloads: resolvedWorkloads } : project;
  const effCtx = opts?.resolveWorkloads ? { ...ctx, project: effProject } : ctx;
  // Each workload uses its own traffic estimate. The network panel can display one estimate or their aggregate.
  const eligible = resolvedWorkloads.filter(w => w.kind === 'llm-inference' ? !!w.inference : w.kind !== 'hpc-simulation' && !!w.training)
    .map(w => analysedBlueprint(workloadClusterPeers(resolvedWorkloads, network.analysis, w), w));
  const aggregateSelected = effProject.network.trafficWorkloadId === AGGREGATE_TRAFFIC_ID
    || (!effProject.network.trafficWorkloadId && eligible.length > 1);
  const selected = eligible.find((w) => w.id === effProject.network.trafficWorkloadId)
    ?? eligible.find(w => w.kind !== 'llm-inference')
    ?? eligible.find(w => w.kind === 'llm-inference');
  const trafficByWorkload = new Map(eligible.flatMap(workload => {
    const report = analyzeTraffic({ project: effProject, workload, ctx: effCtx, network });
    return report ? [[workload.id, report] as const] : [];
  }));
  const traffic = aggregateSelected
    ? analyzeAggregateTraffic({ project: effProject, workloads: eligible, ctx: effCtx, network, reports: trafficByWorkload })
    : selected && trafficByWorkload.get(selected.id);
  if (traffic) network.analysis.traffic = traffic;
  const workloads = analyzeWorkloadsCtx(effCtx, network, power, trafficByWorkload, benchmarkBaseline);
  const cost = analyzeCostCtx(effCtx, { network, cooling, power });
  const schedule = analyzeScheduleCtx(effCtx, { network, cooling, power });
  const placement = opts?.skipPlacement ? undefined : analyzePlacement({ project: effProject, ctx: effCtx, network });
  if (placement) network.analysis.placement = placement;
  return { ctx: effCtx, space, network, cooling, power, workloads, cost, schedule };
}

export function analyzeProject(project: Project, benchmarkBaseline?: InferenceXBaseline, opts?: AnalyzeProjectOptions): ProjectAnalysis {
  return withProjectCatalog(project, () => analyzeProjectInner(project, benchmarkBaseline, opts));
}

function analyzeProjectInner(project: Project, benchmarkBaseline?: InferenceXBaseline, opts?: AnalyzeProjectOptions): ProjectAnalysis {
  const p = pipeline(project, benchmarkBaseline, opts);
  const issues = validateProjectCtx(p.ctx, { space: p.space, network: p.network.analysis, cooling: p.cooling, power: p.power, schedule: p.schedule, cost: p.cost, workloads: p.workloads });
  for (const row of p.network.analysis.cablePlan?.rows ?? []) if (row.state === 'conflict') issues.push({
    id: `cable-edit-${row.connectionKey}`, domain: 'network', severity: 'error', refs: [row.fromEndpoint.equipmentId, row.toEndpoint.equipmentId],
    message: `${row.cableId}: 물리 연결을 확인하세요 (${row.problems.join(', ')}).`,
    messageEn: `${row.cableId}: review the physical connection (${row.problems.join(', ')}).`,
  });
  const racks = p.space.reduce((s, h) => s + h.rackCount, 0);
  const analysis: ProjectAnalysis = {
    generatedAt: new Date().toISOString(),
    summary: {
      halls: project.halls.length,
      racks,
      gpuRacks: p.ctx.placed.filter((x) => x.item.category === 'gpu-rack' && typeof x.e.meta?.computeSlot !== 'string').length,
      gpus: p.ctx.gpus,
      acceleratorChips: p.ctx.acceleratorChips,
      itMW: p.power.itDesignKW / 1000,
      facilityMW: p.power.facilityKW / 1000,
      pue: p.power.pue,
      capexUSD: p.cost.capexUSD,
      readyForService: p.schedule.readyForServiceDate,
      errors: issues.filter((i) => i.severity === 'error').length,
      warnings: issues.filter((i) => i.severity === 'warning').length,
    },
    space: p.space,
    power: p.power,
    cooling: p.cooling.analysis,
    network: p.network.analysis,
    cost: p.cost,
    schedule: p.schedule,
    workloads: p.workloads,
    issues,
  };
  // v2 2차 contract wiring: optional blocks are attached only when the engine returns something (stubs → unchanged output)
  const paths = analyzePowerPaths(project, analysis);
  if (paths.length) analysis.power.paths = paths;
  // finish v2 2차 (D1 / D5): trunk sleeves + site pathways between joined halls, partition sleeves for trays and cables
  const interHall = interHallGeometry(project, analysis);
  if (interHall.penetrations.length) analysis.network.penetrations = interHall.penetrations;
  if (interHall.pathways.length) analysis.network.interHallPathways = interHall.pathways;
  const maxq = analyzeMaxQ(project, analysis);
  if (maxq) analysis.power.maxq = maxq;
  const topology = compareCoolingTopologies(project, analysis);
  if (topology.length) analysis.cooling.topology = topology;
  return analysis;
}

// ───────────── per-domain entry points for UI reuse ─────────────

export function analyzeSpace(project: Project): SpaceAnalysis[] {
  return withProjectCatalog(project, () => analyzeSpaceCtx(buildContext(project)));
}

export function analyzeNetwork(project: Project): NetworkAnalysis {
  return withProjectCatalog(project, () => analyzeNetworkCtx(buildContext(project)).analysis);
}

export function analyzeCooling(project: Project): CoolingAnalysis {
  return withProjectCatalog(project, () => {
    const ctx = buildContext(project);
    return analyzeCoolingCtx(ctx, analyzeNetworkCtx(ctx)).analysis;
  });
}

export function analyzePower(project: Project): PowerAnalysis {
  return withProjectCatalog(project, () => {
    const ctx = buildContext(project);
    const net = analyzeNetworkCtx(ctx);
    return analyzePowerCtx(ctx, net, analyzeCoolingCtx(ctx, net));
  });
}

export interface ProjectSummaryMetrics {
  gpus: number;
  racks: number;
  itMW: number;
  capexUSD: number;
  readyForService?: string;
}

function coreFacilityPipeline(project: Project) {
  const ctx = buildContext(project);
  const space = analyzeSpaceCtx(ctx);
  const network = analyzeNetworkCtx(ctx);
  const cooling = analyzeCoolingCtx(ctx, network);
  const power = analyzePowerCtx(ctx, network, cooling);
  return { ctx, space, network, cooling, power };
}

/**
 * Lightweight project summary metrics (space, network, cooling, power, cost, schedule).
 * Skips traffic, workload simulations, placement comparison, validation, power paths,
 * inter-hall geometry, MaxQ and cooling-topology comparisons so autosave version summaries
 * do not run discarded analyses on the server event loop.
 */
export function analyzeProjectSummary(project: Project): ProjectSummaryMetrics {
  return withProjectCatalog(project, () => {
    const { ctx, space, network, cooling, power } = coreFacilityPipeline(project);
    const cost = analyzeCostCtx(ctx, { network, cooling, power });
    const schedule = analyzeScheduleCtx(ctx, { network, cooling, power });
    return {
      gpus: ctx.gpus,
      racks: space.reduce((s, h) => s + h.rackCount, 0),
      itMW: power.itDesignKW / 1000,
      capexUSD: cost.capexUSD,
      readyForService: schedule.readyForServiceDate,
    };
  });
}

export function analyzeCost(project: Project): CostAnalysis {
  return withProjectCatalog(project, () => {
    const { ctx, network, cooling, power } = coreFacilityPipeline(project);
    return analyzeCostCtx(ctx, { network, cooling, power });
  });
}

export function analyzeSchedule(project: Project): ScheduleAnalysis {
  return withProjectCatalog(project, () => {
    const { ctx, network, cooling, power } = coreFacilityPipeline(project);
    return analyzeScheduleCtx(ctx, { network, cooling, power });
  });
}

export function analyzeWorkloads(project: Project, benchmarkBaseline?: InferenceXBaseline): WorkloadAnalysis[] {
  return withProjectCatalog(project, () => pipeline(project, benchmarkBaseline, { skipPlacement: true }).workloads);
}

/** Simulate one blueprint (possibly not yet saved in the project) against the project's cluster. */
export function analyzeWorkload(project: Project, workload: WorkloadBlueprint, benchmarkBaseline?: InferenceXBaseline): WorkloadAnalysis {
  return analyzeWorkloadScenarios(project, [workload], benchmarkBaseline)[0];
}

/** Evaluate alternatives on the same physical layout without applying them to the project. */
export function analyzeWorkloadScenarios(project: Project, alternatives: WorkloadBlueprint[], benchmarkBaseline?: InferenceXBaseline): WorkloadAnalysis[] {
  return withProjectCatalog(project, () => {
    const ctx = buildContext(project);
    const net = analyzeNetworkCtx(ctx);
    const power = analyzePowerCtx(ctx, net, analyzeCoolingCtx(ctx, net));
    return alternatives.map(candidate => {
      const jobs = [...project.workloads.filter(workload => workload.id !== candidate.id), candidate];
      const workload = analysedBlueprint(workloadClusterPeers(jobs, net.analysis, candidate), candidate);
      const traffic = analyzeTraffic({ project, workload, ctx, network: net });
      return simulateWorkload(workload, workloadEnv(ctx, net, power, workload, traffic, benchmarkBaseline));
    });
  });
}

/**
 * Stream C (P3): full standards check report of a project — findings, passes and not-modelled rows (RK / PW / CL / NW / FC) plus the
 * facility pre-check tables. The issue list of `analyzeProject` carries the findings only.
 */
export function standardsCheckReport(project: Project): StandardsCheckReport {
  return withProjectCatalog(project, () => {
    const p = pipeline(project, undefined, { skipPlacement: true });
    return evaluateStandardsChecks(p.ctx, { network: p.network.analysis });
  });
}

export function validateProject(project: Project) {
  return withProjectCatalog(project, () => {
    const p = pipeline(project, undefined, { skipPlacement: true });
    return validateProjectCtx(p.ctx, { space: p.space, network: p.network.analysis, cooling: p.cooling, power: p.power, schedule: p.schedule, cost: p.cost, workloads: p.workloads });
  });
}

// ───────────── IB vs RoCE consulting comparison ─────────────

export interface FabricComparison {
  fabric: FabricTech;
  label: string;
  switchCatalogId: string;
  switches: number;
  tiers: number;
  cables: number;
  transceivers: number;
  networkCapexUSD: number;
  networkPowerKW: number;
  commEfficiency: number;
  /** v2: workload-driven effective efficiency (engines/traffic.ts) used for tokensPerSec / timeToTrainDays */
  commEfficiencyEffective?: number;
  tokensPerSec?: number;
  timeToTrainDays?: number;
  /** scale-out capex per GPU */
  usdPerGpu: number;
  /** false when the fabric cannot be built as sized (DDC beyond the 2-tier FSE cap, forced tiers too small) */
  feasible?: boolean;
  /** DDC sized beyond the RA-validated base clusters — switch counts and train days are an extrapolation (estimate) */
  extrapolated?: boolean;
}

export function compareFabrics(project: Project, fabrics: FabricTech[]): FabricComparison[] {
  return withProjectCatalog(project, () => compareFabricsInner(project, fabrics));
}

function compareFabricsInner(project: Project, fabrics: FabricTech[]): FabricComparison[] {
  const cableById = new Map(cableTypes().map((c) => [c.id, c]));
  const baseCtx = buildContext(project);
  const baseNet = analyzeNetworkCtx(baseCtx);
  const pue = analyzePowerCtx(baseCtx, baseNet, analyzeCoolingCtx(baseCtx, baseNet)).pue;
  const training = project.workloads.find((w) => w.kind === 'llm-pretrain' || w.kind === 'llm-finetune');
  return fabrics.map((fabric) => {
    const variant: Project = {
      ...project,
      network: { ...project.network, cableEdits: undefined, scaleOut: { ...project.network.scaleOut, fabric, switchCatalogId: FABRIC_SWITCH[fabric], spineSwitchCatalogId: undefined } },
    };
    const ctx = buildContext(variant);
    const net = analyzeNetworkCtx(ctx);
    const soPlans = net.plans.filter((p) => p.key === 'scale-out');
    const plan = soPlans[0];
    const soRuns = net.analysis.cableRuns.filter((r) => plan && (r.fabricKey === 'scale-out' || (r.fabric === plan.label && r.id.startsWith('cr-scale-out'))));
    let cables = 0;
    let transceivers = 0;
    let cableUSD = 0;
    let xcvrW = 0;
    for (const r of soRuns) {
      const t = cableById.get(r.cableTypeId)!;
      cables += r.count;
      if (t.transceiverUSD > 0) transceivers += 2 * r.count;
      cableUSD += r.count * cableUnitUSD(variant, t, r.lengthM);
      xcvrW += r.count * (r.tier === 'endpoint-leaf' ? 1 : 2) * t.transceiverW;
    }
    let switches = 0;
    let switchUSD = 0;
    let switchKW = 0;
    let maxTiers = 0;
    for (const p of soPlans) {
      const ss = p.superSpines ?? 0;
      const localUpper = p.spines + Math.max(0, p.cores - ss);
      const spineSw = p.spineSw ?? p.sw;
      const superSw = p.superSpineSw ?? spineSw;
      switches += p.leaves + p.spines + p.cores;
      switchUSD += p.leaves * itemPriceUSD(variant, p.sw) + localUpper * itemPriceUSD(variant, spineSw) + ss * itemPriceUSD(variant, superSw);
      switchKW += p.leaves * (p.sw.power?.nameplateKW ?? 0) + localUpper * (spineSw.power?.nameplateKW ?? 0) + ss * (superSw.power?.nameplateKW ?? 0);
      if (p.tiers > maxTiers) maxTiers = p.tiers;
    }
    const networkCapexUSD = switchUSD + cableUSD;
    // v2 (S2): the same traffic report the main pipeline uses, so the table's train days match the workload panel
    const trainingEff = training ? analysedBlueprint(workloadClusterPeers(project.workloads, net.analysis, training), training) : undefined;
    const traffic = trainingEff ? analyzeTraffic({ project: variant, workload: trainingEff, ctx, network: net }) : undefined;
    if (traffic) net.analysis.traffic = traffic;
    const wl = trainingEff ? simulateWorkload(trainingEff, workloadEnv(ctx, net, { pue }, trainingEff, traffic)) : undefined;
    return {
      fabric,
      label: FABRIC_LABEL[fabric],
      switchCatalogId: plan?.sw.id ?? FABRIC_SWITCH[fabric],
      switches,
      tiers: maxTiers,
      cables,
      transceivers,
      networkCapexUSD,
      networkPowerKW: switchKW + xcvrW / 1000,
      commEfficiency: net.analysis.commEfficiency,
      commEfficiencyEffective: traffic?.commEfficiencyEffective,
      tokensPerSec: wl?.tokensPerSec,
      timeToTrainDays: wl?.timeToTrainDays,
      usdPerGpu: ctx.gpus > 0 ? networkCapexUSD / ctx.gpus : 0,
      feasible: plan?.feasible ?? true,
      ...(plan?.extrapolated ? { extrapolated: true } : {}),
    };
  });
}
