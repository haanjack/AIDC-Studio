import { describe, expect, it } from 'vitest';
import {
  analyzePdSizing, analyzeWorkload, applyModelPreset, applyWorkloadPatch, createGpuExampleProject,
  findModelPreset, pdSizingPatch, workloadPatchChanges, type InferenceXBaseline,
} from '../src/index.ts';

function servingExample(gpus = 512) {
  const project = createGpuExampleProject('mi355x', gpus);
  const workload = project.workloads[0];
  const inference = workload.inference!;
  Object.assign(inference, { disaggregated: true, requestsPerSec: 64, inputTokens: 3072, outputTokens: 1024 });
  return { project, workload, inference };
}

describe('Prefill and decode sizing', () => {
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
