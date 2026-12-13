import { describe, expect, it } from 'vitest';
import { analyzeTrainingWorkloadTopologies, trainingCandidatePatch, createNvidiaReferenceProject, validateProject, type WorkloadBlueprint } from '../src/index.ts';

/**
 * Sweep guard. Before the compute path became topology-sensitive (engines/traffic.ts: η_k · κ_tp · (1 + β), scale-up
 * time exposable) the best of 328 candidates beat the configured one by 1.0002× — a ranking ordered by floating-point
 * noise. These tests fail loudly if that ever comes back, so a no-signal ranking can never ship again.
 */
const SPREAD_FLOOR = 1.02;

function trainingCase() {
  const { project } = createNvidiaReferenceProject();
  const workload = project.workloads.find((w) => w.training)!;
  return { project, workload };
}

describe('training topology sweep on the placed cluster', () => {
  it('rejects a configured pipeline depth above the layer count instead of ranking it', () => {
    const { project, workload } = trainingCase();
    const layers = workload.model.layers;
    // every stage of a pipeline needs at least one layer: a configured depth beyond the layer count cannot be built
    for (const pp of [layers * 2, layers + 7]) {
      const report = analyzeTrainingWorkloadTopologies(project, { ...workload, training: { ...workload.training!, pp } })!;
      const configured = report.rejectedList.find((c) => c.selected) ?? report.ranked.find((c) => c.selected);
      expect(configured, `pp=${pp}`).toBeDefined();
      expect(configured!.pp).toBe(pp);
      expect(configured!.status, `pp=${pp}`).toBe('rejected');
      expect(configured!.reason, `pp=${pp}`).toBe('pipeline');
      expect(report.ranked.some((c) => c.pp > layers)).toBe(false);
    }
    // a depth within the layer count stays in the sweep, uneven stages included
    const within = analyzeTrainingWorkloadTopologies(project, { ...workload, training: { ...workload.training!, pp: layers - 1 } })!;
    expect(within.selected).toBeDefined();
    expect(within.selected!.status).toBe('ok');
    expect(within.selected!.unevenStages).toBe(true);
    // one layer per stage is the largest legal depth
    const full = analyzeTrainingWorkloadTopologies(project, { ...workload, training: { ...workload.training!, pp: layers } })!;
    expect(full.selected!.status).toBe('ok');
    expect(full.selected!.unevenStages).toBe(false);
  });

  it('ranks with real signal, keeps the configured topology, and truncates nothing', () => {
    const { project, workload } = trainingCase();
    const report = analyzeTrainingWorkloadTopologies(project, workload)!;
    expect(report).toBeDefined();
    expect(report.memoryChecked).toBe(true);
    expect(report.ranked.length).toBeGreaterThan(3);
    expect(report.enumerated).toBe(report.ranked.length + report.rejectedList.length);
    for (const c of report.rejectedList) expect(c.reason).toBeTruthy();

    // the user's own configuration is always present — the dead-end the inference sweep audit found
    expect(report.selected, 'configured topology must be a candidate').toBeDefined();
    expect(report.ranked.some((c) => c.selected) || report.selected!.status === 'rejected').toBe(true);

    // SWEEP GUARD: a fixed-pool sweep must separate its candidates
    expect(report.spread).toBeGreaterThan(SPREAD_FLOOR);

    // monotone ranking, every ranked point on the traffic step model
    for (let i = 1; i < report.ranked.length; i++) {
      expect(report.ranked[i].timeToTrainDays!).toBeGreaterThanOrEqual(report.ranked[i - 1].timeToTrainDays!);
    }
    expect(report.ranked.every((c) => c.stepModel === 'traffic-v2')).toBe(true);
    // pool accounting: used + stranded = allocated, always
    for (const c of report.ranked) expect(c.usedGpus + c.strandedGpus).toBe(report.allocatedGpus);
    // memory-honest ranking: every ranked row fits HBM as ranked (with its memoryPatch applied and costed); the adopt patch carries the knobs
    for (const c of report.ranked) expect(c.memoryFits).toBe(true);
    for (const c of report.ranked.filter((x) => x.memoryPatch)) expect(Object.keys(trainingCandidatePatch(report, c)).some((k) => k in c.memoryPatch!)).toBe(true);
  });

  it('explores real alternatives to the configured tensor-parallel degree', () => {
    const { project, workload } = trainingCase();
    const report = analyzeTrainingWorkloadTopologies(project, workload)!;
    const sel = report.selected!;
    // At least one smaller-TP candidate is ranked and lands within a plausible band of the configuration: the sweep
    // must actually compare the shard-efficiency / bubble / exposed-all-reduce trade-off rather than pin TP.
    const smaller = report.ranked.filter((c) => c.tp < sel.tp && c.pp === sel.pp && c.cp === sel.cp && c.ep === sel.ep);
    expect(smaller.length).toBeGreaterThan(0);
    for (const c of smaller) expect(c.speedupVsSelected!).toBeGreaterThan(0.5);
    // TP above 8 is never silently trusted
    for (const c of report.ranked) if (c.tp > 8) expect(c.extrapolated).toBe(true);
  });

  it('is deterministic', () => {
    const { project, workload } = trainingCase();
    expect(analyzeTrainingWorkloadTopologies(project, workload)).toEqual(analyzeTrainingWorkloadTopologies(project, workload));
  });
});

/**
 * Inputs that are not numbers at all — a blueprint written by hand or by an older version; the file loader only checks that
 * `workloads` is a list. The engine refuses them with one message ("Training parameters or model specifications are invalid").
 */
describe('training topology sweep on inputs the engine refuses', () => {
  type Case = [string, WorkloadBlueprint];
  /** the sound blueprint with one input made invalid */
  const invalidCases = (workload: WorkloadBlueprint): Case[] => {
    const t = workload.training!;
    return [
    ['batch of zero tokens', { ...workload, training: { ...t, globalBatchTokensM: 0 } }],
    ['token count that is not a number', { ...workload, training: { ...t, tokensB: NaN } }],
    ['sequence length of zero', { ...workload, model: { ...workload.model, seqLen: 0 } }],
    ['parameter count of zero', { ...workload, model: { ...workload.model, paramsB: 0 } }],
    ];
  };

  it('every candidate is rejected with the reason inputs — the GPU pool is not what is too small', () => {
    const { project, workload } = trainingCase();
    for (const [label, blueprint] of invalidCases(workload)) {
      const report = analyzeTrainingWorkloadTopologies(project, blueprint)!;
      expect(report.ranked, label).toEqual([]);
      expect(report.rejected, label).toBe(report.enumerated);
      expect([...new Set(report.rejectedList.map((c) => c.reason))], label).toEqual(['inputs']);
      expect(report.selected, label).toMatchObject({ status: 'rejected', reason: 'inputs' });
      // … and the note about the configured topology no longer blames the cluster
      const notes = report.notes.join('\n');
      expect(notes, label).not.toMatch(/not legal on this cluster/);
      expect(notes, label).toMatch(/training parameter or a model specification/);
    }
  });

  it('the engine itself refuses the same inputs, with its own message (the workload result card shows it)', () => {
    const { project } = trainingCase();
    // … and so are a pipeline degree of zero and a tensor degree that is not a number, which the sweep cannot pass on
    const { workload } = trainingCase();
    const all: Case[] = [...invalidCases(workload), ['pipeline degree of zero', { ...workload, training: { ...workload.training!, pp: 0 } }], ['tensor degree that is not a number', { ...workload, training: { ...workload.training!, tp: NaN } }]];
    for (const [, blueprint] of all) {
      const issue = validateProject({ ...project, workloads: [blueprint] }).find((i) => i.id === `workload-empty-${blueprint.id}`);
      expect(issue?.messageEn).toContain('Training parameters or model specifications are invalid');
    }
  });

  it('a configured degree the simulation refuses adds no candidates and marks none; the notes say so', () => {
    const { project, workload } = trainingCase();
    const sound = analyzeTrainingWorkloadTopologies(project, workload)!;
    for (const [axis, value] of [['tp', NaN], ['tp', Infinity], ['cp', -Infinity], ['ep', NaN], ['tp', 0], ['pp', -2]] as const) {
      const report = analyzeTrainingWorkloadTopologies(project, { ...workload, training: { ...workload.training!, [axis]: value } })!;
      // the sweep over the valid values is exactly the sound one. tp 0 is rounded to 1 everywhere but in the marker: the
      // simulation refuses it, so tp1/… is not "the configured topology"
      expect(report.enumerated, axis).toBe(sound.enumerated);
      expect(report.ranked.map((c) => c.id), axis).toEqual(sound.ranked.map((c) => c.id));
      expect(report.rejectedList.map((c) => c.reason), axis).toEqual(sound.rejectedList.map((c) => c.reason));
      // … nothing is marked as the configured topology, and the notes say why — by axis, not as "NaN"
      expect(report.selected, axis).toBeUndefined();
      expect(report.notes.join('\n'), axis).toMatch(new RegExp(`configured parallelism .*not a positive finite number.*\\(${axis}\\)`));
      expect(report.notes.join('\n'), axis).not.toMatch(/NaN|Infinity/);
    }
  });
});
