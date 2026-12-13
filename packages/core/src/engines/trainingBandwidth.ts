import { resolveCatalog, withCatalog } from '../catalog/registry.ts';
import type { Project } from '../model/types.ts';
import { trainingMemoryEstimate } from '../workload/training.ts';
import { buildContext } from './context.ts';
import { analyzeNetworkCtx } from './network.ts';
import { buildTrafficSpec, computeTraffic, contextParallelExchangeGB } from './traffic.ts';
import { analysedBlueprint } from './workload.ts';
import { workloadClusterPeers, workloadScope } from './workloadScope.ts';

export interface TrainingBandwidthRequest {
  scope: 'port' | 'server';
  referenceGbps: number;
  allowedSlowdownPct: number;
  /** An explicit step limit takes precedence over the slowdown allowance. */
  targetStepS?: number;
  exchangeWindowMs?: number;
}

/** Search the same step model as the comparison table, returning the meeting side of the bracket. */
function minimumStepPortGbps(targetStepS: number, startGbps: number, stepAt: (portGbps: number) => number) {
  let lower = 0;
  let upper = startGbps;
  for (;;) {
    const stepS = stepAt(upper);
    if (!Number.isFinite(stepS)) return undefined;
    if (stepS <= targetStepS) break;
    lower = upper;
    upper *= 2;
    if (!Number.isFinite(upper)) return undefined;
  }
  for (let i = 0; i < 52 && upper - lower > 0.001; i++) {
    const mid = lower + (upper - lower) / 2;
    if (stepAt(mid) <= targetStepS) upper = mid;
    else lower = mid;
  }
  return upper;
}

/** Vary the directional link rate of one training job while holding its placement and compute path fixed. */
export function projectTrainingBandwidthStudy(project: Project, workloadId: string, request: TrainingBandwidthRequest) {
  const { scope, referenceGbps, allowedSlowdownPct, targetStepS, exchangeWindowMs } = request;
  if (!(referenceGbps > 0 && Number.isFinite(referenceGbps) && allowedSlowdownPct >= 0 && Number.isFinite(allowedSlowdownPct))
    || (targetStepS !== undefined && !(targetStepS > 0 && Number.isFinite(targetStepS)))
    || (exchangeWindowMs !== undefined && !(exchangeWindowMs > 0 && Number.isFinite(exchangeWindowMs)))) throw new Error('training-bandwidth-input');

  return withCatalog(resolveCatalog(project), () => {
    const saved = project.workloads.find(workload => workload.id === workloadId && !!workload.training);
    if (!saved) return;
    const ctx = buildContext(project);
    const network = analyzeNetworkCtx(ctx);
    const workload = analysedBlueprint(workloadClusterPeers(project.workloads, network.analysis, saved), saved);
    const built = buildTrafficSpec({ project, ctx, network, workload });
    const compute = built?.rack.compute;
    if (!built || !compute) return;

    const { model, gpu, fabric, training } = built.spec;
    const topology = { tp: training.tp, cp: training.cp ?? 1, pp: training.pp, ep: training.ep };
    const replicas = built.spec.gpus / (topology.tp * topology.cp * topology.pp);
    const microBatchTokens = replicas * Math.max(1, Math.round(training.microBatchSeqs ?? 1)) * model.seqLen;
    const requestedBatchTokens = training.globalBatchTokensM * 1e6;
    if (!(microBatchTokens > 0 && Number.isFinite(requestedBatchTokens) && requestedBatchTokens > 0)) return;
    const batchTokens = microBatchTokens * Math.max(1, Math.round(requestedBatchTokens / microBatchTokens));
    const spec = { ...built.spec, training: { ...training, globalBatchTokensM: batchTokens / 1e6 }, inference: undefined };
    const portsPerGpu = compute.scaleOutPortsPerGpu;
    const gpusPerServer = compute.gpusPerNode
      ?? (compute.nodesPerRack ? compute.gpus / compute.nodesPerRack : gpu.scaleUpDomain);
    if (!(portsPerGpu > 0 && Number.isFinite(gpusPerServer) && gpusPerServer > 0)) return;
    const portsPerServer = gpusPerServer * portsPerGpu;
    const portFactor = scope === 'server' ? portsPerServer : 1;
    const installedPortGbps = compute.scaleOutPortGbps * (fabric.speedFactor ?? 1);
    const installedGbps = installedPortGbps * portFactor;
    const atPortRate = (portGbps: number, fixedComputeEfficiency?: number) => computeTraffic({
      ...spec,
      gpu: { ...gpu, nicGbps: portGbps * portsPerGpu, scaleOutNicPortGbps: portGbps },
      fabric: { ...fabric, speedFactor: 1 },
      fixedComputeEfficiency,
    });
    const current = atPortRate(installedPortGbps);
    const fixedComputeEfficiency = current.computeEfficiency?.value;
    const trafficAtPort = (portGbps: number) => atPortRate(portGbps, fixedComputeEfficiency);
    const maxTokensInExchange = model.attentionWindow && !model.globalLayerInterval
      ? Math.min(model.seqLen, model.attentionWindow) : model.seqLen;
    const exchangeGB = contextParallelExchangeGB(model, topology.tp, topology.cp, Math.max(1, Math.round(training.microBatchSeqs ?? 1)), maxTokensInExchange);
    const defaultRates = [100, 200, 400, 800].map(rate => rate * portFactor);
    const rates = [...new Set([...defaultRates, installedGbps, referenceGbps])].sort((a, b) => a - b);
    const trials = rates.map(rateGbps => {
      const portGbps = rateGbps / portFactor;
      const traffic = trafficAtPort(portGbps);
      const cpNetworkS = traffic.overlap?.cp.nicCommS ?? 0;
      const cpGB = cpNetworkS > 0 ? traffic.bytesPerStepByGroup.cp : 0;
      const dpNetworkS = traffic.overlap?.dp.nicCommS ?? 0;
      const exchangeMs = cpGB > 0 ? 1000 * exchangeGB * cpNetworkS / cpGB : undefined;
      const networkGB = traffic.perTier.find(tier => tier.tier === 'leaf')?.bytesPerStepGB ?? 0;
      return {
        rateGbps, portGbps, stepS: traffic.stepTimeS, cpNetworkS, dpNetworkS, cpGB, exchangeMs, networkGB,
        cpAveragePortGbps: 8 * cpGB / traffic.stepTimeS / portsPerGpu,
        scaleOutAveragePortGbps: 8 * networkGB / traffic.stepTimeS / portsPerGpu,
      };
    });
    const reference = trials.find(trial => trial.rateGbps === referenceGbps)!;
    const maxStepS = targetStepS ?? reference.stepS * (1 + allowedSlowdownPct / 100);
    // With zero scale-out transfer time the compute, scale-up collectives and scheduling still run.
    const idealStepS = trafficAtPort(Number.POSITIVE_INFINITY).stepTimeS;
    if (!Number.isFinite(idealStepS) || !Number.isFinite(maxStepS) || trials.some(trial => !Number.isFinite(trial.stepS))) return;
    const usesScaleOut = reference.networkGB > 0;
    const startPortGbps = (trials.find(trial => trial.stepS <= maxStepS) ?? trials[trials.length - 1]).portGbps;
    const stepPortGbps = maxStepS < idealStepS || (usesScaleOut && maxStepS <= idealStepS + 1e-12)
      ? undefined
      : usesScaleOut
        ? minimumStepPortGbps(maxStepS, startPortGbps, rate => trafficAtPort(rate).stepTimeS) : 0;
    const stepRateGbps = stepPortGbps === undefined ? undefined : stepPortGbps * portFactor;
    const windowRateGbps = exchangeWindowMs !== undefined && reference.exchangeMs !== undefined
      ? reference.rateGbps * (reference.exchangeMs / exchangeWindowMs) : undefined;
    const requiredGbps = stepRateGbps === undefined ? undefined : Math.max(stepRateGbps, windowRateGbps ?? 0);
    const rows = trials.map(trial => ({
      ...trial,
      stepDeltaPct: 100 * (trial.stepS - reference.stepS) / reference.stepS,
    }));
    const meetsWindow = (row: typeof rows[number]) =>
      !exchangeWindowMs || row.exchangeMs === undefined || row.exchangeMs <= exchangeWindowMs;
    const minimumGbps = usesScaleOut ? rows.find(row => row.stepS <= maxStepS && meetsWindow(row))?.rateGbps : undefined;
    const installedMeetsTarget = rows.some(row => row.rateGbps === installedGbps && row.stepS <= maxStepS && meetsWindow(row));
    const framework = spec.overlapFramework ?? 'fsdp-prefetch';
    const schedule = framework === 'dualpipe' ? 'dualpipe' : framework === 'megatron-no-overlap' ? '1f1b' : 'interleaved';
    const memory = trainingMemoryEstimate({ ...workload, training: spec.training }, topology, compute.gpuMemoryGB, gpu.scaleUpDomain,
      spec.gpus, { schedule, noProposals: true });
    return {
      rows, installedGbps, installedMeetsTarget, minimumGbps, requiredGbps, stepRateGbps, windowRateGbps, maxStepS, idealStepS, reference,
      usesScaleOut,
      portsPerServer, activeGpus: spec.gpus, topology, sequenceTokens: model.seqLen, exchangeGB,
      requestedBatchTokens, batchTokens, dataParallelReplicas: replicas,
      crossesServer: reference.cpNetworkS > 0,
      networking: workloadScope(ctx, network, workload).readiness?.status,
      memory: memory && { fits: memory.fits, totalGBPerGpu: memory.totalGBPerGpu, usableHbmGB: memory.usableHbmGB },
    };
  });
}
