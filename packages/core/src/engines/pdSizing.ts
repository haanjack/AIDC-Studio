import { resolveCatalog, withCatalog } from '../catalog/registry.ts';
import { buildComputeInventory } from '../deploy/computeInventory.ts';
import type { InferenceParallelism, Project, WorkloadAnalysis, WorkloadBlueprint } from '../model/types.ts';
import type { InferenceTopologyPatch } from '../workload/apply.ts';
import { defaultInferenceParallelism, inferenceInputValid, inferenceParallelismFor, inferenceReplicaGpus } from '../workload/inference.ts';
import type { InferenceXBaseline } from '../workload/inferencex.ts';
import { placeReplicas } from '../workload/rehearsal.ts';
import { buildContext } from './context.ts';
import { analyzeCoolingCtx } from './cooling.ts';
import { analyzeNetworkCtx } from './network.ts';
import { analyzePowerCtx } from './power.ts';
import { analyzeTraffic } from './traffic.ts';
import { analysedBlueprint, simulateControlledPd, simulateWorkload, workloadEnv } from './workload.ts';
import type { ControlledPdReport } from './controlledPd.ts';
import { workloadClusterPeers, workloadScope } from './workloadScope.ts';

export interface PdSizingCandidate {
  prefillReplicas: number;
  decodeReplicas: number;
  nodes: number;
  prefillNodes: number;
  decodeNodes: number;
  gpus: number;
  outputTokensPerSec: number;
  maxRequestsPerSec: number;
  ttftMs: number;
  tpotMs: number;
  basis: 'analytical' | 'calibrated' | 'benchmark' | 'regression';
  evidence?: WorkloadAnalysis['inferenceXEvidence'];
  measuredP99: boolean;
}

export interface PdSizingReport {
  workloadId: string;
  prefill: InferenceParallelism;
  decode: InferenceParallelism;
  allocatedGpus: number;
  evaluated: number;
  searchLimited: boolean;
  estimatedNodes: boolean;
  status: 'ready' | 'unavailable' | 'network' | 'no-match' | 'evidence';
  minimum?: PdSizingCandidate;
  extraNode?: PdSizingCandidate;
}

const TOLERANCE = 1e-6;
// Bound the number of full performance evaluations for large or weakly constrained layouts.
const EVALUATION_LIMIT = 4096;

export function analyzeControlledPdComparison(project: Project, workload: WorkloadBlueprint, concurrentRequests: number): ControlledPdReport | undefined {
  const inf = workload.inference;
  if (workload.kind !== 'llm-inference' || !inf?.disaggregated || !inferenceInputValid(inf)) return undefined;
  return withCatalog(resolveCatalog(project), () => {
    const ctx = buildContext(project);
    const network = analyzeNetworkCtx(ctx);
    const scope = workloadScope(ctx, network, workload);
    const compute = scope.rack?.compute;
    if (!compute || scope.readiness) return undefined;
    const scoped = analysedBlueprint(workloadClusterPeers(project.workloads, network.analysis, workload), workload);
    const fallback = defaultInferenceParallelism(workload, compute.gpuMemoryGB, compute.scaleUp.domainSize);
    const prefill = inferenceParallelismFor(inf, 'prefill', fallback);
    const decode = inferenceParallelismFor(inf, 'decode', fallback);
    const trafficAtUnitRate = (p?: number, d?: number) => analyzeTraffic({ project, ctx, network, workload: {
      ...scoped, calibration: undefined, inference: {
        ...inf, requestsPerSec: 1, prefillParallelism: { ...prefill, dp: p }, decodeParallelism: { ...decode, dp: d },
      },
    } });
    const env = workloadEnv(ctx, network, { pue: 1 }, scoped, trafficAtUnitRate());
    return simulateControlledPd(scoped, env, {
      concurrentRequests,
      fabricCapacity: (p, d) => {
        const report = trafficAtUnitRate(p, d);
        const utilization = Math.max(0, ...(report?.perTier.map(tier => tier.utilization) ?? []));
        return report ? (utilization > 0 ? 1 / utilization : Infinity) : 0;
      },
    });
  });
}

function minimumReplicas(demand: number, capacity?: string | number) {
  return typeof capacity === 'number' && demand > TOLERANCE
    ? Math.max(1, Math.ceil((demand - TOLERANCE) / capacity)) : 1;
}

function greatestCommonDivisor(a: number, b: number): number {
  return b === 0 ? a : greatestCommonDivisor(b, a % b);
}

/** Compare fixed replica counts using the current topology, request target and workload pool. */
export function analyzePdSizing(project: Project, workload: WorkloadBlueprint, benchmarkBaseline?: InferenceXBaseline): PdSizingReport | undefined {
  const inf = workload.inference;
  if (workload.kind !== 'llm-inference' || !inf?.disaggregated || !inferenceInputValid(inf)) return undefined;
  return withCatalog(resolveCatalog(project), () => {
    const ctx = buildContext(project);
    const network = analyzeNetworkCtx(ctx);
    const scope = workloadScope(ctx, network, workload);
    const compute = scope.rack?.compute;
    if (!compute) return undefined;
    const power = analyzePowerCtx(ctx, network, analyzeCoolingCtx(ctx, network));
    const scoped = analysedBlueprint(workloadClusterPeers(project.workloads, network.analysis, workload), workload);
    const fallback = defaultInferenceParallelism(workload, compute.gpuMemoryGB, compute.scaleUp.domainSize);
    const prefill = inferenceParallelismFor(inf, 'prefill', fallback);
    const decode = inferenceParallelismFor(inf, 'decode', fallback);
    const pGpus = inferenceReplicaGpus(prefill), dGpus = inferenceReplicaGpus(decode);
    const allocatedGpus = Math.floor(scoped.gpuShare * scope.gpus);
    const report: PdSizingReport = {
      workloadId: workload.id, prefill, decode, allocatedGpus, evaluated: 0, searchLimited: false,
      estimatedNodes: false, status: 'unavailable',
    };
    if (scope.readiness) return { ...report, status: 'network' };
    if (allocatedGpus < pGpus + dGpus) return { ...report, status: 'no-match' };

    const nodes = buildComputeInventory(project, { clusterAnalysis: network.analysis.clusters }).flatMap(group =>
      group.nodes.filter(node => scope.rackIds.has(node.rackId)));
    if (!nodes.length) return report;
    const maxNodeGpus = nodes.reduce((largest, node) => Math.max(largest, node.gpus), 0);
    const gpuBudget = Math.min(allocatedGpus, nodes.reduce((sum, node) => sum + node.gpus, 0));
    report.estimatedNodes = nodes.some(node => node.estimated);
    const localScaleUp = !compute.scaleUp.spansRacks && Math.max(pGpus, dGpus) <= compute.scaleUp.domainSize;
    const topology = localScaleUp ? compute.scaleUp.domainSize <= maxNodeGpus ? 'node' : 'rack' : 'cluster';

    const input = { ...inf, parallelism: { ...inferenceParallelismFor(inf, 'aggregated', fallback), dp: undefined } };
    const simulate = (prefillReplicas?: number, decodeReplicas?: number) => {
      const candidate = { ...scoped, inference: {
        ...input, prefillParallelism: { ...prefill, dp: prefillReplicas }, decodeParallelism: { ...decode, dp: decodeReplicas },
      } };
      const traffic = analyzeTraffic({ project, workload: candidate, ctx, network });
      const env = workloadEnv(ctx, network, power, candidate, traffic, benchmarkBaseline);
      return simulateWorkload(candidate, { ...env, includePdSizingBounds: prefillReplicas === undefined });
    };
    const auto = simulate();
    if (!auto.details) return report;

    const pFloor = minimumReplicas(inf.requestsPerSec, auto.details.analyticalPrefillCapacityPerReplica);
    const dFloor = minimumReplicas(inf.requestsPerSec, auto.details.decodeReplicaCapacityCeiling);
    const latencyUse = (candidate: PdSizingCandidate) => Math.max(candidate.ttftMs / inf.ttftSloMs, candidate.tpotMs / inf.tpotSloMs);
    const comparePerformance = (a: PdSizingCandidate, b: PdSizingCandidate) => latencyUse(a) - latencyUse(b)
      || b.maxRequestsPerSec - a.maxRequestsPerSec || a.gpus - b.gpus;
    const compareMinimum = (a: PdSizingCandidate, b: PdSizingCandidate) => a.nodes - b.nodes || a.gpus - b.gpus || comparePerformance(a, b);

    let best: PdSizingCandidate | undefined;
    let missingEvidence = false;
    const passing: PdSizingCandidate[] = [];
    const tried = new Set<string>();
    const evaluate = (p: number, d: number) => {
      const gpus = p * pGpus + d * dGpus;
      if (!Number.isSafeInteger(p) || !Number.isSafeInteger(d) || gpus > gpuBudget || p < pFloor || d < dFloor) return;
      const key = `${p}/${d}`;
      if (tried.has(key)) return;
      tried.add(key);
      report.evaluated++;
      const trial = simulate(p, d);
      if (trial.inferenceXEvidence === 'latency-unverified') missingEvidence = true;
      const { servedRequestsPerSec, ttftMs, tpotMs, outputTokensPerSec, maxRequestsPerSec } = trial;
      if (trial.networkReadiness || trial.details?.prefillReplicas !== p || trial.details?.decodeReplicas !== d
        || servedRequestsPerSec == null || servedRequestsPerSec + TOLERANCE < inf.requestsPerSec
        || ttftMs == null || !Number.isFinite(ttftMs) || ttftMs > inf.ttftSloMs + TOLERANCE
        || tpotMs == null || !Number.isFinite(tpotMs) || tpotMs > inf.tpotSloMs + TOLERANCE
        || outputTokensPerSec == null || !Number.isFinite(outputTokensPerSec)
        || maxRequestsPerSec == null || !Number.isFinite(maxRequestsPerSec)) return;
      const placement = placeReplicas(nodes, {
        replicas: d, gpusPerReplica: dGpus, prefill: { replicas: p, gpusPerReplica: pGpus }, reservedGpusPerNode: 0, topology,
      });
      if (placement.waitingReplicas) return;
      const candidate: PdSizingCandidate = {
        prefillReplicas: p, decodeReplicas: d, nodes: placement.assignedHosts,
        prefillNodes: placement.prefill!.hosts, decodeNodes: placement.primary.hosts,
        gpus, outputTokensPerSec, maxRequestsPerSec, ttftMs, tpotMs,
        basis: trial.details.calibrationApplied === 1 ? 'calibrated' : trial.inferenceXBasis ? 'benchmark'
          : trial.inferenceXRegression ? 'regression' : 'analytical',
        evidence: trial.inferenceXEvidence,
        measuredP99: trial.inferenceXBasis?.p99LatencyApplied === true,
      };
      passing.push(candidate);
      if (!best || compareMinimum(candidate, best) < 0) best = candidate;
    };

    // Start with the automatic allocation. The ordered scan can then prove the minimum
    // under the same placement rules, even when benchmark curves change by size.
    evaluate(Number(auto.details.prefillReplicas), Number(auto.details.decodeReplicas));
    const step = greatestCommonDivisor(pGpus, dGpus);
    // For a fixed GPU count, advancing prefill by this step leaves a whole number of decode replicas.
    const prefillStep = dGpus / step;
    const ceiling = () => best ? Math.min(gpuBudget, (best.nodes + 1) * maxNodeGpus) : gpuBudget;
    scan: for (let total = pFloor * pGpus + dFloor * dGpus; total <= ceiling(); total += step) {
      const maxPrefill = Math.floor((total - dFloor * dGpus) / pGpus);
      let first = pFloor;
      while (first <= maxPrefill && (total - first * pGpus) % dGpus !== 0) first++;
      for (let p = first; p <= maxPrefill; p += prefillStep) {
        const d = (total - p * pGpus) / dGpus;
        if (tried.has(`${p}/${d}`)) continue;
        if (report.evaluated === EVALUATION_LIMIT) { report.searchLimited = true; break scan; }
        evaluate(p, d);
      }
    }
    if (!best) return { ...report, status: missingEvidence ? 'evidence' : 'no-match' };

    const minimum = best;
    const extraNode = passing.filter(candidate => candidate.nodes === minimum.nodes + 1
      && candidate.prefillReplicas >= minimum.prefillReplicas && candidate.decodeReplicas >= minimum.decodeReplicas
      && (comparePerformance(candidate, minimum) < 0 || candidate.ttftMs < minimum.ttftMs - TOLERANCE
        || candidate.tpotMs < minimum.tpotMs - TOLERANCE))
      .sort(comparePerformance)[0];
    return { ...report, status: 'ready', minimum, extraNode };
  });
}

export function pdSizingPatch(report: PdSizingReport, candidate: PdSizingCandidate): InferenceTopologyPatch {
  return {
    kind: 'inference-topology', workloadId: report.workloadId, disaggregated: true,
    prefill: report.prefill, decode: report.decode,
    fixedReplicas: { prefill: candidate.prefillReplicas, decode: candidate.decodeReplicas },
    provenance: { source: 'engine-sizing', evidence: candidate.basis === 'analytical' ? 'estimate' : 'derived', basis: `${candidate.gpus} GPU` },
  };
}
