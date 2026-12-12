import type { InferenceParallelism, Project, WorkloadAnalysis, WorkloadBlueprint } from '../model/types.ts';
import { resolveCatalog, withCatalog } from '../catalog/registry.ts';
import type { InferenceXBaseline } from '../workload/inferencex.ts';
import { inferenceMemoryEstimate, inferenceParallelismFor, inferenceReplicaGpus, normalizeInferenceParallelism } from '../workload/inference.ts';
import { inferenceXRegressionForBaseline, type InferenceXRegressionModel, type InferenceXRegressionPrediction } from '../workload/inferencexRegression.ts';
import { analyzeCoolingCtx } from './cooling.ts';
import { buildContext } from './context.ts';
import { analyzeNetworkCtx } from './network.ts';
import { analyzePowerCtx } from './power.ts';
import { analyzeTraffic } from './traffic.ts';
import { analysedBlueprint, simulateWorkload, workloadEnv } from './workload.ts';
import { applyWorkloadPatch, type InferenceTopologyPatch } from '../workload/apply.ts';
import { workloadClusterPeers } from './workloadScope.ts';

export interface InferenceWorkloadParetoPoint {
  id: string;
  servingMode: 'aggregated' | 'disaggregated';
  interactivityTokPerSecPerUser: number;
  outputCapacityTokensPerSec: number;
  lowerOutputCapacityTokensPerSec: number;
  upperOutputCapacityTokensPerSec: number;
  analyticalOutputCapacityTokensPerSec: number;
  /** the blueprint's own offered rate — the capacity above is a pool capacity, not what this rate achieves */
  configuredRequestsPerSec: number;
  /** saturating rate the sweep ran at to fill the placed pool (an engine input, never a demand claim) */
  poolFillRequestsPerSec: number;
  /** TPOT SLO this candidate was evaluated under — the target, not the achieved `tpotMs` */
  sweptTpotSloMs: number;
  maxRequestsPerSec: number;
  ttftMs: number;
  tpotMs: number;
  meetsCurrentSlo: boolean;
  selectedTopology: boolean;
  calibrated: boolean;
  inferenceXBasis?: WorkloadAnalysis['inferenceXBasis'];
  inferenceXEvidence?: WorkloadAnalysis['inferenceXEvidence'];
  networkReadiness?: WorkloadAnalysis['networkReadiness'];
  regression?: InferenceXRegressionPrediction;
  applied?: Pick<WorkloadAnalysis, 'servedRequestsPerSec' | 'maxRequestsPerSec' | 'ttftMs' | 'tpotMs' | 'inferenceXEvidence' | 'networkReadiness'>;
  networkLimited: boolean;
  usedGpus: number;
  allocatedGpus: number;
  prefillReplicas: number;
  decodeReplicas: number;
  prefill: InferenceParallelism;
  decode: InferenceParallelism;
}

export interface InferenceWorkloadParetoSeries {
  servingMode: 'aggregated' | 'disaggregated';
  evaluated: number;
  feasible: number;
  points: InferenceWorkloadParetoPoint[];
  frontier: InferenceWorkloadParetoPoint[];
}

export interface InferenceWorkloadParetoReport {
  workloadId: string;
  workloadName: string;
  accelerator: string;
  allocatedGpus: number;
  targetInteractivityTokPerSecPerUser: number;
  targetTtftMs: number;
  targetTpotMs: number;
  series: InferenceWorkloadParetoSeries[];
  evaluated: number;
  feasible: number;
  regression?: {
    conditions: number;
    runs: number;
    variantConditions: number;
    additionalVariants: number;
    implementationMedianError?: number;
    implementationP90Error?: number;
    models: number;
    hardware: number;
    modelHoldoutMedianError?: number;
    modelHoldoutP90Error?: number;
    hardwareHoldoutMedianError?: number;
    hardwareHoldoutP90Error?: number;
  };
}

const powers = (limit: number, configured: number) => [...new Set([1, 2, 4, 8, 16, 32, configured]
  .map((value) => Math.max(1, Math.round(value)))
  .filter((value) => value <= Math.max(1, limit)))]
  .sort((a, b) => a - b);

const topologyKey = (p: InferenceParallelism) => `${p.tp}/${p.pp}/${p.ep}/${p.cp}/${p.expertMapping ?? 'shared'}`;

function topologyCandidates(
  workload: WorkloadBlueprint,
  stage: 'aggregated' | 'prefill' | 'decode',
  base: InferenceParallelism,
  allocatedGpus: number,
  gpuMemoryGB: number,
  scaleUpDomain: number,
): InferenceParallelism[] {
  const normalized = normalizeInferenceParallelism({ ...base, dp: undefined });
  const heads = Math.max(1, Math.round(workload.model.numHeads ?? workload.model.hiddenSize / 128));
  const tpValues = powers(Math.min(32, allocatedGpus, heads), normalized.tp).filter((tp) => heads % tp === 0 || tp === normalized.tp);
  const epLimit = workload.model.moe ? Math.min(32, allocatedGpus, workload.model.moe.experts) : 1;
  const epValues = powers(epLimit, normalized.ep);
  const ppValues = powers(Math.min(8, allocatedGpus, workload.model.layers), normalized.pp).filter((pp) => workload.model.layers % pp === 0 || pp === normalized.pp);
  const cpValues = powers(Math.min(8, allocatedGpus), normalized.cp);
  const candidates = new Map<string, InferenceParallelism>();
  const add = (partial: Partial<InferenceParallelism>) => {
    const candidate = normalizeInferenceParallelism({ ...normalized, ...partial, dp: undefined });
    delete candidate.dp;
    if (inferenceReplicaGpus(candidate) > allocatedGpus) return;
    const memory = inferenceMemoryEstimate(workload, stage, candidate, gpuMemoryGB, scaleUpDomain);
    if (!memory?.fits) return;
    candidates.set(topologyKey(candidate), candidate);
  };

  add(normalized);
  for (const tp of tpValues) add({ tp });
  for (const ep of epValues) add({ ep });
  for (const pp of ppValues) add({ pp });
  for (const cp of cpValues) add({ cp });
  // TP and EP are the most consequential MoE serving axes. Include their joint combinations instead of only
  // one-factor-at-a-time changes; PP and CP remain independently swept to keep the P/D cross-product bounded.
  for (const tp of tpValues) for (const ep of epValues) add({ tp, ep });

  const baseKey = topologyKey(normalized);
  return [...candidates.values()]
    .sort((a, b) => Number(topologyKey(b) === baseKey) - Number(topologyKey(a) === baseKey)
      || inferenceReplicaGpus(a) - inferenceReplicaGpus(b)
      || a.tp - b.tp || a.ep - b.ep || a.pp - b.pp || a.cp - b.cp)
    .slice(0, 24);
}

function paretoFrontier(points: InferenceWorkloadParetoPoint[]): InferenceWorkloadParetoPoint[] {
  let bestThroughput = Number.NEGATIVE_INFINITY;
  const frontier: InferenceWorkloadParetoPoint[] = [];
  for (const point of [...points].sort((a, b) => b.interactivityTokPerSecPerUser - a.interactivityTokPerSecPerUser
    || b.outputCapacityTokensPerSec - a.outputCapacityTokensPerSec)) {
    if (point.outputCapacityTokensPerSec <= bestThroughput * (1 + 1e-9)) continue;
    frontier.push(point);
    bestThroughput = point.outputCapacityTokensPerSec;
  }
  return frontier.sort((a, b) => a.interactivityTokPerSecPerUser - b.interactivityTokPerSecPerUser);
}

/**
 * Sweep the selected workload itself on the placed cluster. Unlike the InferenceX evidence envelope, every point keeps
 * the current model, request shape, cache assumption and precision, then changes serving topology and TPOT target.
 */
export function analyzeInferenceWorkloadPareto(project: Project, workload: WorkloadBlueprint, regressionModel?: InferenceXRegressionModel, benchmarkBaseline?: InferenceXBaseline): InferenceWorkloadParetoReport | undefined {
  return withCatalog(resolveCatalog(project), () => analyzeInferenceWorkloadParetoInner(project, workload, regressionModel, benchmarkBaseline));
}

function analyzeInferenceWorkloadParetoInner(project: Project, workload: WorkloadBlueprint, regressionModel?: InferenceXRegressionModel, benchmarkBaseline?: InferenceXBaseline): InferenceWorkloadParetoReport | undefined {
  if (!workload.inference) return undefined;
  const ctx = buildContext(project);
  const network = analyzeNetworkCtx(ctx);
  const cooling = analyzeCoolingCtx(ctx, network);
  const power = analyzePowerCtx(ctx, network, cooling);
  const baseEnv = workloadEnv(ctx, network, power, workload);
  const rack = baseEnv.gpuRack;
  const compute = rack?.compute;
  if (!rack || !compute) return undefined;
  // Size the pool from the share the rest of the pipeline analyses with — engines/index.ts passes the same
  // analysedBlueprint to the traffic engine. With Σ gpuShare > 1 the stored share is scaled down, so sweeping the
  // raw share made this card contradict the simulation result printed directly above it.
  const analysed = analysedBlueprint(workloadClusterPeers(project.workloads, network.analysis, workload), workload);
  const allocatedGpus = Math.floor(Math.max(0, Math.min(1, analysed.gpuShare)) * baseEnv.clusterGpus);
  if (allocatedGpus < 1) return undefined;

  const inf = analysed.inference!;
  const targetInteractivity = 1000 / Math.max(1, inf.tpotSloMs);
  // Sweep the SLO in TPOT space rather than interactivity space: 1000 / (1000 / tpot) does not round-trip for every
  // value (30 ms → 29.999999999999996) and inferenceCalibrationSignature (workload/inference.ts) pins tpotSloMs by
  // exact equality, so a round-tripped SLO silently dropped the user's own calibration on their own configuration.
  const sloTargets = [...new Map([0.25, 0.5, 1, 2, 4]
    .map((factor) => Math.min(2000, Math.max(1, inf.tpotSloMs / factor)))
    .map((tpotSloMs) => [tpotSloMs, { tpotSloMs, interactivity: 1000 / tpotSloMs }] as const)).values()]
    .sort((a, b) => a.interactivity - b.interactivity);
  const common = inferenceParallelismFor(inf, 'aggregated');
  const configuredPrefill = inferenceParallelismFor(inf, 'prefill');
  const configuredDecode = inferenceParallelismFor(inf, 'decode');
  const aggregated = topologyCandidates(workload, 'aggregated', common, allocatedGpus, compute.gpuMemoryGB, compute.scaleUp.domainSize);
  const prefill = topologyCandidates(workload, 'prefill', configuredPrefill, allocatedGpus, compute.gpuMemoryGB, compute.scaleUp.domainSize);
  const decode = topologyCandidates(workload, 'decode', configuredDecode, allocatedGpus, compute.gpuMemoryGB, compute.scaleUp.domainSize);

  const poolFillRequestsPerSec = Math.max(inf.requestsPerSec, 1_000_000);
  const regression = regressionModel ?? inferenceXRegressionForBaseline(benchmarkBaseline);
  const simulate = (candidate: WorkloadBlueprint) => {
    const traffic = analyzeTraffic({ project, workload: candidate, ctx, network });
    return simulateWorkload(candidate, { ...workloadEnv(ctx, network, power, candidate, traffic, benchmarkBaseline), regressionModel: regression });
  };
  const run = (
    servingMode: 'aggregated' | 'disaggregated',
    p: InferenceParallelism,
    d: InferenceParallelism,
    target: { tpotSloMs: number; interactivity: number },
    index: number,
    current = false,
  ): { analysis: WorkloadAnalysis; point?: InferenceWorkloadParetoPoint } => {
    const candidate: WorkloadBlueprint = {
      ...analysed,
      model: { ...workload.model, moe: workload.model.moe ? { ...workload.model.moe } : undefined, mla: workload.model.mla ? { ...workload.model.mla } : undefined },
      inference: current ? inf : {
        ...inf,
        // A high offered rate lets the engine fill the placed pool. Network capacity is still derived by dividing
        // offered rate by calculated utilisation, so this does not claim that the demand is achieved.
        requestsPerSec: poolFillRequestsPerSec,
        tpotSloMs: target.tpotSloMs,
        disaggregated: servingMode === 'disaggregated',
        parallelism: { ...(servingMode === 'aggregated' ? d : common), dp: undefined },
        prefillParallelism: { ...p, dp: undefined },
        decodeParallelism: { ...d, dp: undefined },
      },
    };
    const analysis = simulate(candidate);
    const capacity = analysis.outputCapacityTokensPerSec ?? 0;
    if ((!current && !(capacity > 0)) || analysis.tpotMs == null || !(analysis.tpotMs > 0) || analysis.ttftMs == null) return { analysis };
    const computeCapacityRps = Number(analysis.details?.computeCapacityRequestsPerSec ?? analysis.maxRequestsPerSec ?? 0);
    const capacityRps = analysis.maxRequestsPerSec ?? 0;
    const basis = analysis.inferenceXBasis;
    const fit = analysis.inferenceXRegression;
    const lowerCapacityRps = fit?.lowerRequestsPerSec ?? basis?.lowerRequestsPerSec ?? capacityRps;
    const upperCapacityRps = fit?.upperRequestsPerSec ?? basis?.upperRequestsPerSec ?? capacityRps;
    return {
      analysis,
      point: {
        id: `${servingMode}-${index}`,
        servingMode,
        interactivityTokPerSecPerUser: 1000 / analysis.tpotMs,
        outputCapacityTokensPerSec: capacity,
        maxRequestsPerSec: capacityRps,
        ttftMs: analysis.ttftMs,
        tpotMs: analysis.tpotMs,
        meetsCurrentSlo: !analysis.networkReadiness && !analysis.inferenceXEvidence
          && capacity >= inf.requestsPerSec * inf.outputTokens - 1e-6
          && analysis.ttftMs <= inf.ttftSloMs && analysis.tpotMs <= inf.tpotSloMs,
        selectedTopology: current,
        calibrated: analysis.details?.calibrationApplied === 1,
        inferenceXBasis: basis,
        inferenceXEvidence: analysis.inferenceXEvidence,
        networkReadiness: analysis.networkReadiness,
        regression: fit,
        networkLimited: capacityRps + 1e-9 < computeCapacityRps,
        usedGpus: Number(analysis.details?.placedPoolGpus ?? analysis.gpus),
        allocatedGpus: analysis.gpus,
        prefillReplicas: Number(analysis.details?.prefillReplicas ?? 0),
        decodeReplicas: Number(analysis.details?.decodeReplicas ?? 0),
        prefill: { ...p },
        decode: { ...d },
        lowerOutputCapacityTokensPerSec: lowerCapacityRps * inf.outputTokens,
        upperOutputCapacityTokensPerSec: upperCapacityRps * inf.outputTokens,
        analyticalOutputCapacityTokensPerSec: fit?.analyticalOutputCapacityTokensPerSec ?? capacity,
        configuredRequestsPerSec: inf.requestsPerSec,
        poolFillRequestsPerSec: current ? inf.requestsPerSec : poolFillRequestsPerSec,
        sweptTpotSloMs: target.tpotSloMs,
      },
    };
  };

  const currentMode = inf.disaggregated ? 'disaggregated' : 'aggregated';
  const current = run(currentMode, configuredPrefill, inf.disaggregated ? configuredDecode : common,
    { tpotSloMs: inf.tpotSloMs, interactivity: targetInteractivity }, -1, true).point;
  const series: InferenceWorkloadParetoSeries[] = [];
  let sequence = 0;
  const aggregatedPoints: InferenceWorkloadParetoPoint[] = [];
  let aggregatedEvaluated = 0;
  for (const topology of aggregated) for (const target of sloTargets) {
    aggregatedEvaluated++;
    const result = run('aggregated', topology, topology, target, sequence++);
    if (result.point) aggregatedPoints.push(result.point);
  }
  series.push({
    servingMode: 'aggregated', evaluated: aggregatedEvaluated, feasible: aggregatedPoints.length,
    points: current && currentMode === 'aggregated' ? [current, ...aggregatedPoints] : aggregatedPoints, frontier: paretoFrontier(aggregatedPoints),
  });

  const disaggregatedPoints: InferenceWorkloadParetoPoint[] = [];
  let disaggregatedEvaluated = 0;
  for (const p of prefill) for (const d of decode) {
    if (inferenceReplicaGpus(p) + inferenceReplicaGpus(d) > allocatedGpus) continue;
    for (const target of sloTargets) {
      disaggregatedEvaluated++;
      const result = run('disaggregated', p, d, target, sequence++);
      if (result.point) disaggregatedPoints.push(result.point);
    }
  }
  series.push({
    servingMode: 'disaggregated', evaluated: disaggregatedEvaluated, feasible: disaggregatedPoints.length,
    points: current && currentMode === 'disaggregated' ? [current, ...disaggregatedPoints] : disaggregatedPoints, frontier: paretoFrontier(disaggregatedPoints),
  });

  const report: InferenceWorkloadParetoReport = {
    workloadId: workload.id,
    workloadName: workload.name,
    accelerator: compute.gpuModel,
    allocatedGpus,
    targetInteractivityTokPerSecPerUser: targetInteractivity,
    targetTtftMs: inf.ttftSloMs,
    targetTpotMs: inf.tpotSloMs,
    series,
    evaluated: series.reduce((sum, item) => sum + item.evaluated, 0),
    feasible: series.reduce((sum, item) => sum + item.feasible, 0),
    regression: regression ? {
      conditions: regression.conditions,
      runs: regression.runs,
      variantConditions: regression.variantConditions,
      additionalVariants: regression.additionalVariants,
      implementationMedianError: regression.implementationMedianError,
      implementationP90Error: regression.implementationP90Error,
      models: regression.modelIds.length,
      hardware: regression.hardwareKeys.length,
      modelHoldoutMedianError: regression.modelHoldoutMedianError,
      modelHoldoutP90Error: regression.modelHoldoutP90Error,
      hardwareHoldoutMedianError: regression.hardwareHoldoutMedianError,
      hardwareHoldoutP90Error: regression.hardwareHoldoutP90Error,
    } : undefined,
  };
  for (const point of series.flatMap(item => item.frontier)) {
    const [candidate] = applyWorkloadPatch([analysed], paretoPointPatch(report, point));
    const { servedRequestsPerSec, maxRequestsPerSec, ttftMs, tpotMs, inferenceXEvidence, networkReadiness } = simulate(candidate);
    point.applied = { servedRequestsPerSec, maxRequestsPerSec, ttftMs, tpotMs, inferenceXEvidence, networkReadiness };
  }
  return report;
}

/**
 * The patch that adopts a swept point, so a frontier row can be applied with one click instead of transcribed into
 * up to eleven fields across two stage cards.
 *
 * DP is deliberately absent. Every candidate was evaluated with DP unset so the engine fills the placed pool, so the
 * patch clears a pinned DP rather than writing back the replica count the report displayed: writing it would pin a
 * pool the sweep never assumed, and leaving an existing one in place would silently diverge from the chosen point.
 * The TPOT SLO is opt-in for the same reason it is shown separately — it restates a commitment, it is not a topology.
 */
export function paretoPointPatch(
  report: InferenceWorkloadParetoReport,
  point: InferenceWorkloadParetoPoint,
  opts: { applySlo?: boolean } = {},
): InferenceTopologyPatch {
  const disaggregated = point.servingMode === 'disaggregated';
  return {
    kind: 'inference-topology',
    workloadId: report.workloadId,
    provenance: {
      source: 'pareto-sweep',
      // An exact calibration is measured evidence; a regression-informed point is derived from measurements; the
      // bare analytical model is an estimate. The apply button is badged with this, not with the chart's headline.
      evidence: point.calibrated ? 'public-spec' : point.regression ? 'derived' : 'estimate',
      basis: `${report.accelerator} · ${report.allocatedGpus} GPU · ${point.servingMode}`,
    },
    disaggregated,
    // For aggregated serving the sweep evaluates one topology as both stages, and the candidate installs it as
    // `inference.parallelism` — so the decode slot carries it.
    ...(disaggregated ? { prefill: { ...point.prefill }, decode: { ...point.decode } } : { aggregated: { ...point.decode } }),
    ...(opts.applySlo ? { tpotSloMs: point.sweptTpotSloMs } : {}),
  };
}
