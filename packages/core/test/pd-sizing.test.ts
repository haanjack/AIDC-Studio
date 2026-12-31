import { describe, expect, it } from 'vitest';
import {
  defaultStorageScenario, inferenceKvPayload, analyzeControlledPdComparison, analyzePdPowerStudy, analyzePdSizing, analyzeWorkload, applyModelPreset, applyWorkloadPatch, createGpuExampleProject,
  findModelPreset, pdProductionLimit, pdSizingPatch, simulatePdProduction, workloadPatchChanges, type InferenceXBaseline, type PdProductionModel,
} from '../src/index.ts';
import { llamaInferenceWorkload } from './llama-inference-fixture.ts';
import { analyzeJointPd, jointDefaults, draftEstimate, powerReplicaCounts } from '../src/engines/pdSizing.ts';

function servingExample(gpus = 512) {
  const project = createGpuExampleProject('mi355x', gpus);
  const workload = llamaInferenceWorkload(project);
  const inference = workload.inference!;
  Object.assign(inference, { disaggregated: true, requestsPerSec: 64, inputTokens: 3072, outputTokens: 1024 });
  return { project, workload, inference };
}

describe('Joint offloading and parallelism', () => {
  it('accounts for rejected drafts and limits the proposal to the remaining output', () => {
    expect(draftEstimate(jointDefaults, 1024)).toEqual({ accepted: 1, factor: 1 });
    const s = { ...jointDefaults, draftTokens: 3, acceptancePct: 80 };
    expect(draftEstimate(s, 1024).accepted).toBeCloseTo(2.952);
    expect(draftEstimate({ ...s, acceptancePct: 0 }, 1024).factor).toBeCloseTo(1.75);
    expect(draftEstimate({ ...s, acceptancePct: 100 }, 2).accepted).toBe(2);
  });

  it('retunes P/D per fraction without changing the saved workload or exceeding its hit assumption', () => {
    const project = createGpuExampleProject('mi355x', 256);
    const w = project.workloads[0], h = project.halls[0];
    Object.assign(w.inference!, { disaggregated: true, requestsPerSec: 32, inputTokens: 3072,
      outputTokens: 1024, ttftSloMs: 1500, tpotSloMs: 40 });
    w.gpuShare = 32 / 256;
    w.storageScenarios = [{ hallId: h.id, input: { ...defaultStorageScenario(h, w), backend: 'rdmaFs', activeHosts: 4,
      readLatencyMs: 2, writeLatencyMs: 3, blockingSpillPct: 50, rdmaConfirmed: true, restorePct: 90, spillPct: 50, fabricCapGBps: 10 } }];
    const original = structuredClone(w);
    const settings = { ...jointDefaults, copyMsPerGB: 5, joulesPerGB: 20, draftTokens: 3, acceptancePct: 80, draftWatts: 100 };
    expect(analyzeJointPd(project, w, 60, h.id, { ...settings, acceptancePct: 101 })).toBeUndefined();
    expect(analyzeJointPd(project, w, NaN, h.id, settings)).toBeUndefined();
    const constrained = analyzeJointPd(project, w, 1, h.id, { ...settings, stepPct: 50 })!;
    expect(constrained.best).toBeUndefined();
    expect(constrained.rows.every(row => !row.point)).toBe(true);
    const result = analyzeJointPd(project, w, 60, h.id, settings)!;
    expect(result.rows.map(r => r.restorePct)).toEqual([0, 22.5, 45, 67.5, 90]);
    expect(result.best?.point?.output).toBe(Math.max(...result.rows.map(r => r.point!.output)));
    expect(new Set(result.rows.map(r => r.point?.prefill.dp)).size).toBeGreaterThan(1);
    for (const { point } of result.rows) {
      expect(point!.peakKW).toBeLessThanOrEqual(60);
      expect(point!.ttftMs).toBeLessThanOrEqual(1500);
      expect(point!.tpotMs).toBeLessThanOrEqual(40);
    }
    const compare = { ...settings, stepPct: 50, modelId: 'llama3.1-8b', handoffMs: .1 };
    const both = analyzeJointPd(project, w, 60, h.id, compare)!;
    expect(both.rows).toHaveLength(6);
    for (const { placement, point } of both.rows) {
      expect(point!.meanKW).toBeCloseTo(point!.trace.reduce((sum, t) => sum + t.powerKW, 0) / point!.trace.length);
      expect(point!.peakKW).toBe(Math.max(...point!.trace.map(t => t.powerKW)));
      const info = point!.draftInfo!;
      expect(info.weights).toBeCloseTo(9.6);
      expect(info.extraGpus).toBe(placement === 'shared' ? 0 : point!.decode.dp);
      expect(point!.gpus).toBeLessThanOrEqual(32);
      expect(point!.peakKW).toBeLessThanOrEqual(60);
      expect(info.weights + info.kv + (placement === 'shared' ? info.targetGB : 0)).toBeLessThanOrEqual(288 * .9);
    }
    const measured = analyzeJointPd(project, w, 60, h.id, { ...compare, sharedRatio: 1.1, dedicatedRatio: .8,
      sharedW: 120, dedicatedW: 240 })!;
    for (const { placement, point } of measured.rows) {
      expect(point!.draftInfo!.watts).toBeCloseTo((placement === 'shared' ? 120 : 240) * point!.decode.dp!);
    }
    expect(analyzeJointPd(project, w, 60, h.id, { ...compare, modelId: 'missing' })).toBeUndefined();
    expect(w).toEqual(original);
  }, 120000);
});

describe('P/D token production replay', () => {
  const model: PdProductionModel = {
    offeredRequestsPerSec: 12, uncachedInputTokens: 80, outputTokens: 20,
    prefillRequestsPerSec: 11, networkRequestsPerSec: 8, decodeRequestsPerSec: 6,
    prefillSeconds: 1, transferSeconds: 1, decodeTokenSeconds: 0.1,
  };

  it('starts empty, preserves stage delays, and accounts for generated tokens and queues', () => {
    const trace = simulatePdProduction(model, 11);
    expect(trace.slice(0, 3).every(p => p.outputTokensPerSec === 0)).toBe(true);
    expect(trace[1].prefillTokensPerSec).toBe(0);
    expect(trace[3].outputTokensPerSec).toBeGreaterThan(0);
    expect(trace[3].outputTokensPerSec).toBeLessThan(120);
    expect(trace[10].outputTokensPerSec).toBeCloseTo(120);
    expect(trace[10].prefillTokensPerSec).toBeCloseTo(880);
    expect(trace[10].waitingPrefill).toBeCloseTo(10);
    expect(trace[10].waitingTransfer).toBeCloseTo(27);
    expect(trace[10].waitingDecode).toBeCloseTo(16);
    expect(trace[10].cumulativeOutputTokens).toBeCloseTo(trace.reduce((total, p) => total + p.outputTokensPerSec, 0));
    expect(pdProductionLimit(model)).toBe('decode');
  });

  it('limits generation at the fabric and counts no prefill tokens for a cached prompt', () => {
    const cached = { ...model, uncachedInputTokens: 0, prefillSeconds: 0, prefillRequestsPerSec: undefined, networkRequestsPerSec: 2 };
    const sample = simulatePdProduction(cached, 20).at(-1)!;
    expect(sample.outputTokensPerSec).toBeCloseTo(40);
    expect(sample.prefillTokensPerSec).toBe(0);
    expect(sample.waitingTransfer).toBeGreaterThan(0);
    expect(sample.waitingDecode).toBe(0);
    expect(pdProductionLimit(cached)).toBe('network');
  });

  it('reuses the MI355X workload estimate and only exposes replay for a valid split', () => {
    const { project, workload, inference } = servingExample();
    inference.cachedPrefixTokens = 1536;
    const result = analyzeWorkload(project, workload);
    expect(result.pdProduction).toMatchObject({ offeredRequestsPerSec: 64, uncachedInputTokens: 1536, outputTokens: 1024 });
    const replay = simulatePdProduction(result.pdProduction!, result.powerTrace.length);
    expect(replay.at(-1)!.outputTokensPerSec).toBeCloseTo(result.outputTokensPerSec!, 4);
    inference.disaggregated = false;
    expect(analyzeWorkload(project, workload).pdProduction).toBeUndefined();
    inference.disaggregated = true;
    workload.gpuShare = 0;
    expect(analyzeWorkload(project, workload).pdProduction).toBeUndefined();
  });
});

describe('Prefill and decode sizing', () => {
  it('includes small, specified and last feasible counts in large P/D searches', () => {
    for (const n of [96, 128, 512, 8192]) {
      for (const size of [4, 8]) {
        const max = Math.floor((n - size) / size);
        const counts = powerReplicaCounts(max, size, 11);
        expect(counts.slice(0, 8)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
        expect(counts).toContain(11);
        expect(counts.at(-1)).toBe(max);
        expect(counts).toEqual([...new Set(counts)].sort((a, b) => a - b));
        expect(counts.length).toBeLessThanOrEqual(96 / size + 1);
        if (n <= 96) expect(counts).toHaveLength(max);
      }
    }
    expect(powerReplicaCounts(0, 8, 2)).toEqual([]);
  });

  it('matches output and enforces the IT budget against each power sample', () => {
    const { project, workload, inference } = servingExample(128);
    workload.gpuShare = 0.25;
    inference.requestsPerSec = 16;
    inference.cachedPrefixTokens = 1536;
    const before = structuredClone(project);
    const report = analyzePdPowerStudy(project, workload, 50)!;
    expect(project).toEqual(before);
    expect(report.sameOutput.reference?.output).toBe(16 * 1024);
    expect(report.sameOutput.tuned?.output).toBe(16 * 1024);
    expect(report.sameOutput.tuned!.meanKW).toBeLessThanOrEqual(report.sameOutput.reference!.meanKW);
    expect(report.sameBudget.tuned?.output).toBeGreaterThan(0);
    for (const point of Object.values(report.sameBudget)) {
      expect(point.trace).toHaveLength(600);
      expect(Math.max(...point.trace.map(sample => sample.powerKW))).toBe(point.peakKW);
      expect(point.peakKW).toBeLessThanOrEqual(50);
      expect(point.ttftMs).toBeLessThanOrEqual(inference.ttftSloMs);
      expect(point.tpotMs).toBeLessThanOrEqual(inference.tpotSloMs);
    }
    expect(analyzePdPowerStudy(project, workload, 1)?.sameBudget).toEqual({});
  });

  it('sizes peak IT at fixed demand independently of the cap and respects installed KV throughput', () => {
    const { project, workload, inference } = servingExample(128);
    workload.gpuShare = .25;
    inference.requestsPerSec = 16;
    const hall = project.halls[0];
    const input = { ...defaultStorageScenario(hall, workload), cacheTier: 'storage' as const, backend: 'rdmaFs' as const,
      rdmaConfirmed: true, restorePct: 50, spillPct: 0, datasetGBps: 0, checkpointTB: 0,
      fabricCapGBps: inferenceKvPayload(workload, inference.inputTokens).gb * 2.25 };
    workload.storageScenarios = [{ hallId: hall.id, input }];
    const before = structuredClone(workload);
    const free = analyzePdPowerStudy(project, workload, 1)!;
    expect(free.minimumPeak!.peakKW).toBeGreaterThan(1);
    expect(free.sameBudget.tuned).toBeUndefined();
    const capped = analyzePdPowerStudy(project, workload, 100, hall.id)!;
    expect(capped.storage?.target.limiter).toBe('stage.fabricRx');
    expect(capped.sameOutput.tuned).toBeUndefined();
    expect(capped.sameBudget.tuned?.output).toBe(4 * inference.outputTokens);
    expect(workload).toEqual(before);
    expect(analyzePdPowerStudy(project, workload, 100, 'missing')).toBeUndefined();
    input.fabricCapGBps = inferenceKvPayload(workload, inference.inputTokens).gb * 10.25;
    const above = analyzePdPowerStudy(project, workload, 100, hall.id)!;
    expect(above.minimumPeak?.output).toBe(16 * inference.outputTokens);
    expect(above.sameBudget.tuned?.output).toBe(20 * inference.outputTokens);
  });

  it('compares restored KV against recomputation at matched load and enforces storage latency SLOs', () => {
    const project = createGpuExampleProject('mi355x', 256);
    const w = project.workloads[0], hall = project.halls[0];
    Object.assign(w.inference!, { disaggregated: true, requestsPerSec: 32, inputTokens: 3072, outputTokens: 1024,
      ttftSloMs: 1500, tpotSloMs: 40 });
    w.gpuShare = 32 / 256;
    const input = { ...defaultStorageScenario(hall, w), activeHosts: 4, backend: 'rdmaFs' as const, rdmaConfirmed: true,
      readLatencyMs: 2, writeLatencyMs: 3, blockingSpillPct: 50, fabricCapGBps: 10, restorePct: 50, spillPct: 50 };
    w.storageScenarios = [{ hallId: hall.id, input }];
    const study = () => analyzePdPowerStudy(project, w, 60, hall.id)!;
    const full = study();
    const sweep = full.sweep!;
    const old = analyzePdPowerStudy(project, w, 60, hall.id, 'service')!.sweep!;
    const queued = analyzePdPowerStudy(project, w, 60, hall.id, 'queue')!.sweep!;
    const atHalf = (s: typeof sweep) => s.rows.find(row => row.context === 3072 && row.hit === 50)!;
    expect(atHalf(queued).readMs! - atHalf(old).readMs!).toBeCloseTo(atHalf(queued).queueMs!);
    expect(atHalf(sweep).commonKW! - atHalf(queued).commonKW!).toBeCloseTo(atHalf(sweep).storageKW!);
    expect(atHalf(sweep).maxOutput!).toBeLessThan(atHalf(queued).maxOutput!);
    expect(Math.max(...full.sameBudget.tuned!.trace.map(p => p.powerKW))).toBeCloseTo(full.sameBudget.tuned!.peakKW);
    expect(sweep.rows).toHaveLength(15);
    const [base, , half, , all] = sweep.rows.filter(r => r.context === 3072);
    expect(base.commonOutput).toBe(half.commonOutput);
    expect(half.commonKW!).toBeLessThan(base.commonKW!);
    expect(half.breakEvenMs! - half.readMs!).toBeCloseTo(base.ttftMs! - half.ttftMs!);
    expect(all.ioLimiter).toBe('stage.fabricRx');
    input.readLatencyMs = 1600;
    expect(study().sameBudget.tuned).toBeUndefined();
    input.readLatencyMs = 0;
    input.writeLatencyMs = 100000;
    expect(study().sameBudget.tuned).toBeUndefined();
  }, 60000);

  it('holds the GPU pool and active request population constant across P/D splits', () => {
    const { project, workload, inference } = servingExample(128);
    workload.gpuShare = 0.75;
    inference.cachedPrefixTokens = 1536;
    const before = structuredClone(project);
    const report = analyzeControlledPdComparison(project, workload, 128)!;
    expect(project).toEqual(before);
    expect(report).toMatchObject({ allocatedGpus: 96, concurrentRequests: 128, sampled: false });
    expect(report.points).toHaveLength(11);
    for (const row of report.points) {
      expect(row.prefillReplicas * report.prefillGpus + row.decodeReplicas * report.decodeGpus).toBe(96);
      expect(row.requestsPerSec * row.cycleSeconds).toBeCloseTo(128);
      expect(row.outputTokensPerSec).toBeCloseTo(row.requestsPerSec * inference.outputTokens);
      expect(row.averageItPowerKW).toBeGreaterThan(0);
      expect(row.kWhPerMillionOutputTokens * row.outputTokensPerSec * 3600).toBeCloseTo(row.averageItPowerKW * 1e6, 4);
      expect(row.queuedRequests).toBeGreaterThanOrEqual(0);
    }
    expect(new Set(report.points.map(row => row.outputTokensPerSec)).size).toBeGreaterThan(1);
    expect(new Set(report.points.map(row => row.averageItPowerKW)).size).toBeGreaterThan(1);
    inference.requestsPerSec *= 10;
    expect(analyzeControlledPdComparison(project, workload, 128)).toEqual(report);
    const small = analyzeControlledPdComparison(project, workload, 1)!;
    expect(small.points.every(row => row.queuedRequests < 1e-6)).toBe(true);
    expect(small.points[0].outputTokensPerSec).toBeLessThan(report.points[0].outputTokensPerSec);
    expect(small.points[0].averageItPowerKW).toBeLessThan(report.points[0].averageItPowerKW);
  });

  it('reuses the simulation at the real demand and applies the same fixed replica counts', () => {
    const { project, workload, inference } = servingExample();
    const before = structuredClone(project);
    const report = analyzePdSizing(project, workload)!;
    expect(project).toEqual(before);
    expect(report).toMatchObject({
      status: 'ready', searchLimited: false, allocatedGpus: 512,
      minimum: { prefillReplicas: 6, decodeReplicas: 3, nodes: 9, gpus: 72, outputTokensPerSec: 65536, basis: 'analytical' },
      extraNode: { prefillReplicas: 6, decodeReplicas: 4, nodes: 10, gpus: 80, outputTokensPerSec: 65536 },
    });
    const extra = report.extraNode!;
    expect(extra.tpotMs).toBeLessThan(report.minimum!.tpotMs);
    const patch = pdSizingPatch(report, extra);
    expect(workloadPatchChanges(project.workloads, patch)).toEqual(expect.arrayContaining([
      { field: 'prefill.dp', from: 'auto', to: '6' }, { field: 'decode.dp', from: 'auto', to: '4' },
    ]));
    const jobs = applyWorkloadPatch(project.workloads, patch);
    const fixed = jobs[0].inference!;
    expect(fixed).toMatchObject({
      inputTokens: inference.inputTokens, outputTokens: inference.outputTokens, requestsPerSec: inference.requestsPerSec,
      ttftSloMs: inference.ttftSloMs, tpotSloMs: inference.tpotSloMs, prefillParallelism: { dp: 6 }, decodeParallelism: { dp: 4 },
    });
    expect(applyWorkloadPatch(jobs, patch)).toBe(jobs);
    const replay = analyzeWorkload({ ...project, workloads: jobs }, jobs[0]);
    expect(replay).toMatchObject({
      ttftMs: extra.ttftMs, tpotMs: extra.tpotMs, outputTokensPerSec: extra.outputTokensPerSec,
      details: { prefillReplicas: 6, decodeReplicas: 4, configuredPrefillDp: 6, configuredDecodeDp: 4 },
    });
  });

  it('uses the normalized GPU share and the workload cache and request shape', () => {
    const { project, workload, inference } = servingExample(128);
    project.workloads.push({ ...structuredClone(workload), id: 'other' });
    expect(analyzePdSizing(project, workload)).toMatchObject({ allocatedGpus: 64, status: 'no-match' });
    inference.cachedPrefixTokens = 1536;
    expect(analyzePdSizing(project, workload)).toMatchObject({
      allocatedGpus: 64, minimum: { prefillReplicas: 3, decodeReplicas: 3, nodes: 6, gpus: 48 },
    });
    inference.outputTokens = 256;
    expect(analyzePdSizing(project, workload)?.minimum).toMatchObject({ prefillReplicas: 3, decodeReplicas: 1 });
  });

  it('counts physical nodes when several workers fit on the same server', () => {
    const { project, workload, inference } = servingExample(128);
    inference.requestsPerSec = 8;
    inference.prefillParallelism = { ...inference.parallelism!, tp: 4 };
    inference.decodeParallelism = { ...inference.parallelism!, tp: 2 };
    const report = analyzePdSizing(project, workload)!;
    expect(report.minimum).toMatchObject({
      prefillReplicas: 2, decodeReplicas: 2, prefillNodes: 1, decodeNodes: 1, nodes: 2, gpus: 12,
    });
    expect(report.extraNode?.nodes).toBe(3);
    expect(report.extraNode?.decodeReplicas).toBeGreaterThan(3);
  });

  it('keeps p99 interpolation distinct from a capacity-only benchmark and withholds unqualified capacity', () => {
    const { project, workload, inference } = servingExample(128);
    const preset = findModelPreset('deepseek-r1')!;
    workload.presetId = preset.id;
    workload.model = applyModelPreset(workload.model, preset);
    Object.assign(inference, { requestsPerSec: 0.25, inputTokens: 1024, weightPrecision: 'fp8', kvPrecision: 'fp8' });
    const baseline: InferenceXBaseline = { datasets: { [preset.id]: {
      fetchedAt: '2026-11-23', sourceUrl: 'https://example.test/benchmark',
      rows: [20, 70].map(output => ({
        hardware: 'mi355x', precision: 'fp8', disagg: true, prefill_tp: 8, prefill_ep: 1, decode_tp: 8, decode_ep: 1,
        num_prefill_gpu: 8, num_decode_gpu: 8, isl: 1024, osl: 1024, run_url: 'https://example.test/run',
        metrics: { output_tput_per_gpu: output, p99_ttft: .15, p99_tpot: .02 },
      })),
    } } };
    expect(analyzePdSizing(project, workload, baseline)?.minimum).toMatchObject({
      measuredP99: true, basis: 'benchmark', ttftMs: 150, tpotMs: 20,
    });
    baseline.datasets[preset.id].rows.forEach(row => { row.num_decode_gpu = 16; });
    expect(analyzePdSizing(project, workload, baseline)?.minimum).toMatchObject({
      measuredP99: false, basis: 'benchmark', evidence: 'latency-estimated',
    });
    inference.ttftSloMs = 10;
    const unqualified = analyzePdSizing(project, workload, baseline);
    expect(unqualified?.status).toBe('evidence');
    expect(unqualified?.minimum).toBeUndefined();
  });
});
