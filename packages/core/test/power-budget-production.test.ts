import { describe, expect, it } from 'vitest';
import { createNvidiaReferenceProject, solvePowerBudget, type PowerBudgetProposal, type Project } from '../src/index.ts';

/**
 * What the configuration produces — Open Questions 1–3, settled 2026-09-23.
 *
 * OQ1: the project's own workloads, and NO substitute when it carries none.
 * OQ2: `tokensPerKWh` over both the annual and the design pue, neither called the truth.
 * OQ3: `gpusPerMW` over both the facility and the rack-allocation denominator.
 *
 * The inference assertions are the load-bearing ones. Measured across 2 and 3 pods, every
 * inference token field is identical while the workload's GPUs grow 691 → 1,036: it is pinned by
 * its own demand envelope, not by cluster size. Presenting it as budget-responsive would be a lie,
 * so `demandLimited` is asserted here to keep that honest.
 */

const base = () => createNvidiaReferenceProject({ pods: 1 }).project;

function solved(project: Project, mw: number, maxPods = 8): PowerBudgetProposal {
  const r = solvePowerBudget(project, mw, { hallId: project.halls[0].id, maxPods, verifyMonotonic: false });
  if (r.kind !== 'solved') throw new Error(`expected solved, got ${r.kind}`);
  return r.proposal;
}

describe('OQ1 — the project’s own workloads, never a substitute', () => {
  it('reports the training workload the project actually carries', () => {
    const t = solved(base(), 8).production?.training;
    expect(t?.workloadId).toBe('wl-pretrain-405b');
    expect(t?.gpus).toBeGreaterThan(0);
    expect(t?.timeToTrainDays).toBeGreaterThan(0);
    expect(t?.tokensPerSec).toBeGreaterThan(0);
  });

  it('a bigger budget buys a shorter training run — the half that responds', () => {
    const small = solved(base(), 8).production!.training!;
    const large = solved(base(), 15).production!.training!;
    expect(large.gpus).toBeGreaterThan(small.gpus);
    expect(large.timeToTrainDays!).toBeLessThan(small.timeToTrainDays!);
    expect(large.tokensPerSec!).toBeGreaterThan(small.tokensPerSec!);
    // measured 2026-09-23: 128.586 days at 2 pods, 87.506 at 3
    expect(small.timeToTrainDays!).toBeGreaterThan(100);
    expect(large.timeToTrainDays!).toBeLessThan(100);
  });

  it('omits the whole production block when the project carries no workload', () => {
    const bare = base();
    bare.workloads = [];
    const p = solved(bare, 8, 4);
    expect(p.production).toBeUndefined();
    // the rest of the answer still stands: this is not a refusal
    expect(p.pods).toBeGreaterThan(0);
    expect(p.facilityKW).toBeGreaterThan(0);
    expect(p.gpusPerMW.facility).toBeGreaterThan(0);
  });
});

describe('inference is demand-limited and must not read as budget-responsive', () => {
  it('serves every requested token, so more megawatts add none', () => {
    const small = solved(base(), 8).production!.inference!;
    const large = solved(base(), 15).production!.inference!;
    expect(small.demandLimited).toBe(true);
    expect(large.demandLimited).toBe(true);
    // the GPUs grow...
    expect(large.gpus).toBeGreaterThan(small.gpus);
    // ...and not one token field moves
    expect(large.outputTokensPerSec).toBe(small.outputTokensPerSec);
    expect(large.totalTokensPerSec).toBe(small.totalTokensPerSec);
    expect(large.outputCapacityTokensPerSec).toBe(small.outputCapacityTokensPerSec);
  });

  it('says so in a warning rather than leaving the flat numbers unexplained', () => {
    expect(solved(base(), 8).warnings.map((w) => w.code)).toContain('inference-demand-limited');
  });
});

describe('OQ2 — tokensPerKWh over both divisors', () => {
  it('reports production and capacity, and names the workload they came from', () => {
    const p = solved(base(), 8);
    const t = p.production!.tokensPerKWh!;
    expect(t.workloadId).toBe('wl-pretrain-405b');
    expect(t.production).toBeGreaterThan(0);
    expect(t.capacity).toBeGreaterThan(0);
  });

  it('the two differ by exactly the ratio of the two PUEs', () => {
    const p = solved(base(), 8);
    const t = p.production!.tokensPerKWh!;
    // capacity divides by the design pue, production by the annual one
    expect(t.capacity).toBeCloseTo(t.production * (p.pue / p.designPue), 6);
    // the design pue is the larger, so the capacity figure is the smaller
    expect(p.designPue).toBeGreaterThan(p.pue);
    expect(t.capacity).toBeLessThan(t.production);
  });
});

describe('OQ3 — gpusPerMW over both denominators', () => {
  it('reports the facility figure, and Max-Q’s rack figure beside it', () => {
    const p = solved(base(), 8);
    expect(p.gpusPerMW.facility).toBeCloseTo(p.gpus / (p.facilityKW / 1000), 6);
    expect(p.gpusPerMW.rack).toBeDefined();
    // the rack denominator excludes mechanical and losses, so it is always the larger number
    expect(p.gpusPerMW.rack!).toBeGreaterThan(p.gpusPerMW.facility);
  });

  it('the rack figure holds steady across budgets; the facility one is the answer here', () => {
    const small = solved(base(), 8);
    const large = solved(base(), 15);
    // Invariant because BOTH terms scale with pods: 3,456 / 6.528 and 5,184 / 9.792 are the same
    // ratio. Equal in value, not bit-identical (529.4117647058823 vs ...824), so compare closely.
    expect(large.gpusPerMW.rack!).toBeCloseTo(small.gpusPerMW.rack!, 6);
    // the facility figure does respond, because mechanical and losses do not scale linearly
    expect(large.gpusPerMW.facility).not.toBeCloseTo(small.gpusPerMW.facility, 6);
  });
});
