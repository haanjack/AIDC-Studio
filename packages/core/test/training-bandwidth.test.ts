import { describe, expect, it } from 'vitest';
import {
  analyzeProject, createGpuExampleProject, findModelPreset, presetModelFields, projectTrainingBandwidthStudy,
  type WorkloadBlueprint,
} from '../src/index.ts';

function longContextTraining(overrides: Partial<NonNullable<WorkloadBlueprint['training']>> = {}) {
  const project = createGpuExampleProject('mi355x', 128);
  const preset = findModelPreset('qwen3-30b-a3b-thinking-2507')!;
  const training: NonNullable<WorkloadBlueprint['training']> = {
    tokensB: 1, globalBatchTokensM: 262144 / 1e6, precision: 'bf16', tp: 4, pp: 1, ep: 1, cp: 4,
    zeroStage: 1, microBatchSeqs: 1, activationRecompute: true, activationRecomputeMode: 'full',
    checkpointEveryMin: 60, checkpointDurationS: 90, mtbfHoursPerGpu: 50_000, ...overrides,
  };
  const workload: WorkloadBlueprint = {
    id: 'qwen-256k', name: preset.name, presetId: preset.id, kind: 'llm-pretrain', durationDays: 1,
    gpuShare: training.tp * training.cp! * training.pp / 128,
    model: { ...presetModelFields(preset), seqLen: preset.contextLen }, training,
  };
  project.workloads = [workload];
  return { project, workload };
}

const comparison = { scope: 'port', referenceGbps: 800, allowedSlowdownPct: 5 } as const;

describe('long-context training bandwidth', () => {
  it('includes the recompute gather and the replicated KV head per TP rank', () => {
    const full = analyzeProject(longContextTraining().project).network.traffic!;
    const selective = analyzeProject(longContextTraining({ activationRecomputeMode: 'selective' }).project).network.traffic!;
    const moreTpRanks = analyzeProject(longContextTraining({ tp: 8 }).project).network.traffic!;
    expect(full.bytesPerStepByGroup.cp).toBeCloseTo(19.327352832, 9);
    expect(full.overlap!.dp.nicCommS).toBeGreaterThan(0);
    expect(selective.bytesPerStepByGroup.cp).toBeCloseTo(full.bytesPerStepByGroup.cp * 3 / 4, 9);
    expect(moreTpRanks.bytesPerStepByGroup.cp).toBeCloseTo(full.bytesPerStepByGroup.cp, 9);
  });

  it('compares throughput at the same placement and finds different rates for step and burst limits', () => {
    const { project, workload } = longContextTraining();
    const saved = JSON.stringify(project);
    const step = projectTrainingBandwidthStudy(project, workload.id, comparison)!;
    const burst = projectTrainingBandwidthStudy(project, workload.id, { ...comparison, exchangeWindowMs: 2 })!;
    const fourHundred = step.rows.find(row => row.portGbps === 400)!;
    expect(step.minimumGbps).toBe(400);
    expect(step.requiredGbps).toBe(step.stepRateGbps);
    expect(step.installedMeetsTarget).toBe(true);
    expect(fourHundred.stepDeltaPct).toBeCloseTo(2.510, 2);
    expect(step.reference.cpAveragePortGbps).toBeLessThan(20);
    expect(burst.minimumGbps).toBe(800);
    expect(burst.windowRateGbps).toBeCloseTo(423.845, 2);
    expect(burst.requiredGbps).toBe(burst.windowRateGbps);
    expect(burst.installedMeetsTarget).toBe(false);
    expect(burst.reference.exchangeMs).toBeLessThan(2);
    expect(fourHundred.exchangeMs).toBeGreaterThan(2);
    expect(step.memory?.fits).toBe(true);
    expect(JSON.stringify(project)).toBe(saved);
  });

  it('solves a fixed step limit between tested rates and beyond the tested range', () => {
    const { project, workload } = longContextTraining();
    const baseline = projectTrainingBandwidthStudy(project, workload.id, comparison)!;
    const fourHundred = baseline.rows.find(row => row.portGbps === 400)!;
    const targetStepS = (baseline.reference.stepS + fourHundred.stepS) / 2;
    const fixed = projectTrainingBandwidthStudy(project, workload.id, { ...comparison, targetStepS })!;
    expect(fixed.maxStepS).toBe(targetStepS);
    expect(fixed.requiredGbps).toBeGreaterThan(400);
    expect(fixed.requiredGbps).toBeLessThan(800);
    expect(fixed.minimumGbps).toBe(800);
    const referenceGbps = fixed.requiredGbps!;
    const at = projectTrainingBandwidthStudy(project, workload.id, { ...comparison, referenceGbps })!;
    const below = projectTrainingBandwidthStudy(project, workload.id, { ...comparison, referenceGbps: referenceGbps - 0.01 })!;
    expect(at.reference.stepS).toBeLessThanOrEqual(targetStepS);
    expect(below.reference.stepS).toBeGreaterThan(targetStepS);

    const faster = projectTrainingBandwidthStudy(project, workload.id, {
      ...comparison, targetStepS: (baseline.idealStepS + baseline.reference.stepS) / 2,
    })!;
    expect(faster.requiredGbps).toBeGreaterThan(800);
    expect(faster.minimumGbps).toBeUndefined();
    const unreachable = projectTrainingBandwidthStudy(project, workload.id, {
      ...comparison, targetStepS: baseline.idealStepS * 0.99, exchangeWindowMs: 2,
    })!;
    expect(unreachable.requiredGbps).toBeUndefined();
    expect(unreachable.minimumGbps).toBeUndefined();
    expect(unreachable.maxStepS).toBeLessThan(unreachable.idealStepS);
  });

  it('treats a server aggregate as eight evenly provisioned ports', () => {
    const { project, workload } = longContextTraining();
    const server = projectTrainingBandwidthStudy(project, workload.id, { ...comparison, scope: 'server', exchangeWindowMs: 2 })!;
    const port = projectTrainingBandwidthStudy(project, workload.id, { ...comparison, referenceGbps: 100 })!;
    expect(server.reference.portGbps).toBe(100);
    expect(server.reference.stepS).toBe(port.reference.stepS);
    expect(server.installedGbps).toBe(3200);
    expect(server.minimumGbps).toBe(6400);
    const sameReference = projectTrainingBandwidthStudy(project, workload.id, { ...comparison, exchangeWindowMs: 2 })!;
    const sameServerReference = projectTrainingBandwidthStudy(project, workload.id, {
      ...comparison, scope: 'server', referenceGbps: 6400, exchangeWindowMs: 2,
    })!;
    expect(sameServerReference.requiredGbps).toBeCloseTo(sameReference.requiredGbps! * 8, 8);
    expect(sameServerReference.stepRateGbps).toBeCloseTo(sameReference.stepRateGbps! * 8, 8);
  });

  it('holds the compute calibration constant and reports no scale-out CP on one node', () => {
    const { project, workload } = longContextTraining({ mfuAssumed: 0.23 });
    const multi = projectTrainingBandwidthStudy(project, workload.id, comparison)!;
    expect(multi.rows.find(row => row.portGbps === 400)!.stepS).toBeGreaterThan(multi.reference.stepS);
    workload.training!.cp = 2;
    workload.gpuShare = 8 / 128;
    const local = projectTrainingBandwidthStudy(project, workload.id, { ...comparison, exchangeWindowMs: 2 })!;
    expect(local.crossesServer).toBe(false);
    expect(local.reference.cpNetworkS).toBe(0);
    expect(local.windowRateGbps).toBeUndefined();
    expect(local.usesScaleOut).toBe(false);
    expect(local.requiredGbps).toBe(0);
    expect(local.minimumGbps).toBeUndefined();
  });

  it('sizes the NIC for DP even when CP remains within one server', () => {
    const { project, workload } = longContextTraining({ cp: 2, globalBatchTokensM: 4.194304 });
    workload.gpuShare = 1;
    const result = projectTrainingBandwidthStudy(project, workload.id, { ...comparison, exchangeWindowMs: 2 })!;
    expect(result.crossesServer).toBe(false);
    expect(result.reference.dpNetworkS).toBeGreaterThan(0);
    expect(result.windowRateGbps).toBeUndefined();
    expect(result.requiredGbps).toBeGreaterThan(0);
  });

  it('keeps a full 256K sequence in the compute and communication calculation', () => {
    const { project, workload } = longContextTraining({ globalBatchTokensM: 0.25 });
    const rounded = projectTrainingBandwidthStudy(project, workload.id, comparison)!;
    expect(rounded.requestedBatchTokens).toBe(250_000);
    expect(rounded.batchTokens).toBe(262_144);
    expect(rounded.reference.cpGB).toBeCloseTo(19.327352832, 9);
  });
});
