import { resolveCatalog, withCatalog } from '../catalog/registry.ts';
import { buildComputeInventory } from '../deploy/computeInventory.ts';
import type { InferenceParallelism, Project, WorkloadAnalysis, WorkloadBlueprint } from '../model/types.ts';
import type { InferenceTopologyPatch } from '../workload/apply.ts';
import { defaultInferenceParallelism, inferenceInputValid, inferenceMemoryEstimate, inferencePromptTokens, storagePrompt, inferenceParallelismFor, inferenceReplicaGpus } from '../workload/inference.ts';
import type { InferenceXBaseline } from '../workload/inferencex.ts';
import { placeReplicas } from '../workload/rehearsal.ts';
import { buildContext } from './context.ts';
import { analyzeCoolingCtx } from './cooling.ts';
import { analyzeNetworkCtx } from './network.ts';
import { evaluateStorageScenario, type StorageScenarioHall, storagePromptPlan, storageScenarioHall, storageServingLimit, validStorageScenario } from './storageScenario.ts';
import { analyzePowerCtx } from './power.ts';
import { analyzeTraffic } from './traffic.ts';
import { analysedBlueprint, inferencePowerFloorKW, simulateControlledPd, simulateWorkload, workloadEnv } from './workload.ts';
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

export interface PdPowerPoint {
  prefill: InferenceParallelism;
  decode: InferenceParallelism;
  gpus: number;
  output: number;
  meanKW: number;
  peakKW: number;
  ttftMs: number;
  tpotMs: number;
  trace: WorkloadAnalysis['powerTrace'];
}

interface KvSweepRow {
  context: number;
  hit: number;
  readMs?: number;
  blockingMs?: number;
  maxOutput?: number;
  ioLimiter?: string;
  meanKW?: number;
  commonOutput?: number;
  commonKW?: number;
  ttftMs?: number;
  tpotMs?: number;
  breakEvenMs?: number;
}

export interface PdPowerReport {
  sweep?: { prefill: InferenceParallelism; decode: InferenceParallelism; rows: KvSweepRow[] };
  evaluated: number;
  sampled: boolean;
  minimumPeak?: PdPowerPoint;
  storage?: { hall: string; backend: string; tier: string; target: ReturnType<typeof storageServingLimit> };
  referenceGpus: [number, number];
  sameOutput: { reference?: PdPowerPoint; tuned?: PdPowerPoint };
  sameBudget: { reference?: PdPowerPoint; tuned?: PdPowerPoint };
}

const TOLERANCE = 1e-6;
// Bound the number of full performance evaluations for large or weakly constrained layouts.
const EVALUATION_LIMIT = 4096;

// A stride tied to the whole allocation can skip every even count, including
// the configured split. Keep small pools dense, then span the available
// capacity up to the last whole replica. Bound the work per parallel layout.
export function powerReplicaCounts(max: number, gpusPerReplica: number, configured?: number): number[] {
  const budget = Math.max(12, Math.floor(96 / gpusPerReplica));
  if (max <= budget) return Array.from({ length: max }, (_, i) => i + 1);
  const dense = Math.min(12, Math.floor(budget * 2 / 3));
  const counts = new Set(Array.from({ length: dense }, (_, i) => i + 1));
  for (let i = 1; i <= budget - dense; i++) {
    counts.add(dense + Math.round(i * (max - dense) / (budget - dense)));
  }
  if (configured && configured <= max) counts.add(configured);
  return [...counts].sort((a, b) => a - b);
}

/** Compare analytical inference runs at fixed latency targets on the same installed layout. */
export function analyzePdPowerStudy(project: Project, workload: WorkloadBlueprint, peakLimitKW: number, storageHallId?: string): PdPowerReport | undefined {
  const inf = workload.inference;
  if (workload.kind !== 'llm-inference' || !inf?.disaggregated || !inferenceInputValid(inf) || !(peakLimitKW > 0 && Number.isFinite(peakLimitKW))) return;
  const input = storageHallId !== undefined && Array.isArray(workload.storageScenarios)
    ? workload.storageScenarios.find(row => row?.hallId === storageHallId)?.input : undefined;
  if (storageHallId !== undefined && !validStorageScenario(input)) return;

  return withCatalog(resolveCatalog(project), () => {
    const ctx = buildContext(project);
    const network = analyzeNetworkCtx(ctx);
    const scope = workloadScope(ctx, network, workload);
    const compute = scope.rack?.compute;
    if (!compute || scope.readiness) return;
    const power = analyzePowerCtx(ctx, network, analyzeCoolingCtx(ctx, network));
    const scoped = analysedBlueprint(workloadClusterPeers(project.workloads, network.analysis, workload), workload);
    const allocated = Math.floor(scoped.gpuShare * scope.gpus);
    const fallback = defaultInferenceParallelism(workload, compute.gpuMemoryGB, compute.scaleUp.domainSize);
    const originalP = inferenceParallelismFor(inf, 'prefill', fallback);
    const originalD = inferenceParallelismFor(inf, 'decode', fallback);
    const env = workloadEnv(ctx, network, power, scoped);
    const report: PdPowerReport = {
      evaluated: 0, sampled: false,
      referenceGpus: [inferenceReplicaGpus(originalP), inferenceReplicaGpus(originalD)],
      sameOutput: {}, sameBudget: {},
    };
    let data: StorageScenarioHall | undefined;
    const promptFor = (w: WorkloadBlueprint, scenario = input) => {
      if (!scenario || !data) return;
      const timing = evaluateStorageScenario(data, w, scenario, 0).timing;
      return { ...storagePromptPlan(inferencePromptTokens(w.inference!), scenario), timing };
    };
    let ioLimit = Infinity;
    let checkedRate = inf.requestsPerSec;
    let checkStorage: ((rate: number) => ReturnType<typeof storageServingLimit>) | undefined;
    if (storageHallId !== undefined && input) {
      const hall = project.halls.find(item => item.id === storageHallId);
      if (!hall || scope.hallIds.length !== 1 || !scope.hallIds.includes(hall.id)) return;
      const nodes = buildComputeInventory(project, { clusterAnalysis: network.analysis.clusters })
        .flatMap(group => group.nodes.filter(node => scope.rackIds.has(node.rackId)));
      data = storageScenarioHall(project, hall, nodes, network.analysis, input);
      checkStorage = rate => storageServingLimit(data!, workload, input, rate, 0);
      const target = checkStorage(inf.requestsPerSec);
      report.storage = { hall: hall.name, backend: input.backend, tier: input.cacheTier, target };
      // Use the installed racks only. The I/O ceiling is independent of TP/EP under fixed client counts.
      ioLimit = target.limiter ? target.requestsPerSec : Infinity;

    }
    const plan = promptFor(workload);
    const counts = (available: number, size: number, configured?: number) => {
      const max = Math.floor(available / size);
      const choices = powerReplicaCounts(max, size, configured);
      if (choices.length < max) report.sampled = true;
      return choices;
    };
    const layouts = (stage: 'prefill' | 'decode', original: InferenceParallelism) => {
      const options = [1, 2, 4, 8];
      return [...new Set([...options, original.tp])].flatMap(tp =>
        [...new Set([...options, original.ep])].map(ep => ({ ...original, tp, ep, dp: 1 })))
        .filter(layout => inferenceReplicaGpus(layout) < allocated && inferenceMemoryEstimate(
          workload, stage, layout, compute.gpuMemoryGB, compute.scaleUp.domainSize,
        )?.fits);
    };
    const simulate = (prefill: InferenceParallelism, decode: InferenceParallelism, requestsPerSec: number, settings = inf, prompt = plan) => {
      const candidate = { ...scoped, calibration: undefined, inference: {
        ...settings, [storagePrompt]: prompt, requestsPerSec, prefillParallelism: { ...prefill }, decodeParallelism: { ...decode },
      } };
      const traffic = analyzeTraffic({ project, ctx, network, workload: candidate });
      return simulateWorkload(candidate, workloadEnv(ctx, network, power, candidate, traffic));
    };
    const passing = (a: WorkloadAnalysis, prefill: InferenceParallelism, decode: InferenceParallelism, rate: number): PdPowerPoint | undefined => {
      if (a.networkReadiness || a.inferenceXEvidence || a.details?.prefillReplicas !== prefill.dp || a.details?.decodeReplicas !== decode.dp
          || (a.servedRequestsPerSec ?? 0) + TOLERANCE < rate || a.ttftMs == null || !(a.ttftMs <= inf.ttftSloMs)
          || a.tpotMs == null || !(a.tpotMs <= inf.tpotSloMs) || !a.powerTrace.length || a.outputTokensPerSec == null) return;
      const gpus = prefill.dp! * inferenceReplicaGpus(prefill) + decode.dp! * inferenceReplicaGpus(decode);
      return { prefill, decode, gpus, output: a.outputTokensPerSec, meanKW: a.avgPowerKW,
        peakKW: a.peakPowerKW, ttftMs: a.ttftMs, tpotMs: a.tpotMs, trace: a.powerTrace };
    };
    const decodeLayouts = layouts('decode', originalD);
    const canServe = ioLimit >= Math.min(1, inf.requestsPerSec) && (!plan || plan.timing);
    for (const pLayout of canServe ? layouts('prefill', originalP) : []) for (const dLayout of decodeLayouts) {
      const pg = inferenceReplicaGpus(pLayout), dg = inferenceReplicaGpus(dLayout);
      const reference = pg === report.referenceGpus[0] && dg === report.referenceGpus[1];
      for (const p of counts(allocated - dg, pg, originalP.dp)) for (const d of counts(allocated - p * pg, dg, originalD.dp)) {
        // Counts are increasing. A larger deployment cannot beat either
        // comparison once even its minimum draw exceeds both limits.
        const floor = inferencePowerFloorKW(env, allocated, p * pg + d * dg);
        const incumbent = reference ? report.sameOutput.reference : report.sameOutput.tuned;
        const overBudget = floor > peakLimitKW + TOLERANCE;
        if (overBudget && incumbent && report.minimumPeak &&
            floor > Math.max(incumbent.meanKW, report.minimumPeak.peakKW) + TOLERANCE) break;
        const prefill = { ...pLayout, dp: p }, decode = { ...dLayout, dp: d };
        const trial = simulate(prefill, decode, inf.requestsPerSec);
        report.evaluated++;
        const atRequested = passing(trial, prefill, decode, inf.requestsPerSec);
        if (atRequested && inf.requestsPerSec <= ioLimit + TOLERANCE) {
          if (atRequested.peakKW < (report.minimumPeak?.peakKW ?? Infinity)) report.minimumPeak = atRequested;
          if (atRequested.meanKW < (report.sameOutput.tuned?.meanKW ?? Infinity)) report.sameOutput.tuned = atRequested;
          if (reference && atRequested.meanKW < (report.sameOutput.reference?.meanKW ?? Infinity)) report.sameOutput.reference = atRequested;
        }
        if (overBudget) continue;
        // With explicit replica counts, raising the offered rate raises load and the modeled latency.
        // Bound the whole-request search by the computed service capacity for this layout.
        const leader = reference ? report.sameBudget.reference : report.sameBudget.tuned;
        let low = Math.max(1, Math.round((leader?.output ?? 0) / inf.outputTokens));
        const capacity = Math.floor((trial.maxRequestsPerSec ?? 0) + TOLERANCE);
        if (checkStorage && capacity > checkedRate && !Number.isFinite(ioLimit)) {
          const limit = checkStorage(capacity);
          checkedRate = capacity;
          if (limit.limiter) ioLimit = limit.requestsPerSec;
        }
        let high = Math.min(capacity, Math.floor(ioLimit + TOLERANCE));
        let best: PdPowerPoint | undefined;
        while (low <= high) {
          const rate = Math.ceil((low + high) / 2);
          const point = rate === inf.requestsPerSec ? atRequested : passing(simulate(prefill, decode, rate), prefill, decode, rate);
          if (point && point.peakKW <= peakLimitKW) {
            best = point;
            low = rate + 1;
          } else high = rate - 1;
        }
        if (best) {
          const tuned = report.sameBudget.tuned;
          const initial = report.sameBudget.reference;
          if (!tuned || best.output > tuned.output || (best.output === tuned.output && best.meanKW < tuned.meanKW)) report.sameBudget.tuned = best;
          if (reference && (!initial || best.output > initial.output || (best.output === initial.output && best.meanKW < initial.meanKW))) report.sameBudget.reference = best;
        }
      }
    }
    if (data && input && input.cacheTier !== 'off') {
      // Freeze the selected topology so different context lengths and hit rates
      // cannot silently change replica counts. Fall back to the compute-only optimum.
      const fixed = report.sameBudget.tuned ?? analyzePdPowerStudy(project, workload, peakLimitKW)?.sameBudget.tuned;
      if (fixed) {
        const { prefill, decode } = fixed;
        const rows: KvSweepRow[] = [];
        const hits = [...new Set([0, 25, 50, 75, 100, input.restorePct ?? 0])].sort((a,b) => a-b);
        const contexts = new Set([Math.max(1, Math.floor(inf.inputTokens / 2)), inf.inputTokens, inf.inputTokens * 2]);
        for (const context of contexts) {
          const settings = { ...inf, inputTokens: context };
          const w = { ...workload, inference: settings };
          if (!inferenceInputValid(settings)) continue;
          const variants = hits.map(hit => {
            const scenario = { ...input, restorePct: hit };
            const prompt = promptFor(w, scenario)!;
            const row: KvSweepRow = { context, hit, readMs: prompt.timing?.readMs, blockingMs: prompt.timing?.tpotMs };
            rows.push(row);
            const run = (rate: number) => simulate(prefill, decode, rate, settings, prompt);
            const at = (rate: number) => {
              const point = passing(run(rate), prefill, decode, rate);
              return point && point.peakKW <= peakLimitKW ? point : undefined;
            };
            if (prompt.timing) {
              const capacity = Math.floor((run(1).maxRequestsPerSec ?? 0) + TOLERANCE);
              if (Number.isFinite(capacity) && capacity >= 1) {
                const limit = storageServingLimit(data!, w, scenario, capacity, 0);
                let lo = 1, hi = Math.floor(limit.requestsPerSec + TOLERANCE);
                const ioMaximum = hi;
                while (lo <= hi) {
                  const rate = Math.ceil((lo + hi) / 2);
                  const point = at(rate);
                  if (point) {
                    row.maxOutput = point.output;
                    row.meanKW = point.meanKW;
                    lo = rate + 1;
                  } else hi = rate - 1;
                }
                if (limit.limiter && (row.maxOutput ?? 0) === ioMaximum * inf.outputTokens) row.ioLimiter = limit.limiter;
              }
            }
            return { row, at, restored: prompt.restored };
          });
          const baseline = variants[0];
          if (!baseline.row.maxOutput) continue;
          const rate = Math.min(inf.requestsPerSec, ...variants.map(v => (v.row.maxOutput ?? Infinity) / inf.outputTokens));
          const base = baseline.at(rate);
          for (const { row, at, restored } of variants) {
            if (!row.maxOutput) continue;
            const point = at(rate);
            if (!base || !point) continue;
            row.commonOutput = point.output;
            row.commonKW = point.meanKW;
            row.ttftMs = point.ttftMs;
            row.tpotMs = point.tpotMs;
            // Total read latency (fixed overhead plus serialization) that ties recomputation.
            if (restored > 0) row.breakEvenMs = base.ttftMs - point.ttftMs + row.readMs!;
          }
        }
        report.sweep = { prefill, decode, rows };
      }
    }
    return report;
  });
}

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
