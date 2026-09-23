import { describe, expect, it } from 'vitest';
import { addHall, createEmptyProject, solvePowerBudget, type Project } from '../src/index.ts';

/**
 * Solving on an empty site, and answering about the hall instead of throwing about it.
 *
 * Measured 2026-09-23, and it reframed this work: a greenfield project needs NO separate candidate
 * builder. `createEmptyProject` already yields one hall with a template and zero equipment, and the
 * solver already clones the caller's project and grows a hall, so it solves from a bare site as it
 * stands — 20 MW gives 12 pods and 11,520 accelerators.
 *
 * What was actually missing was the hall itself as an answer. A project with no hall threw out of
 * `buildCandidate`, which reaches a worker as a generic error rather than something a user can act
 * on, and `hallId` was required even when there was only one hall to mean.
 */

const empty = (): Project => createEmptyProject({ preset: 'orv3-hpr-liquid' });

describe('greenfield: an empty site solves as it stands', () => {
  it('turns megawatts into a configuration with no equipment to start from', () => {
    const p = empty();
    expect(p.equipment).toEqual([]);
    const r = solvePowerBudget(p, 20, { hallId: p.halls[0].id, maxPods: 32, verifyMonotonic: false });
    if (r.kind !== 'solved') throw new Error(`expected solved, got ${r.kind}`);
    // measured: 12 pods, 11,520 accelerators
    expect(r.proposal.pods).toBeGreaterThan(1);
    expect(r.proposal.gpus).toBeGreaterThan(0);
    expect(r.proposal.gpuRacks).toBeGreaterThan(0);
    expect(r.proposal.facilityKW / 1000).toBeLessThanOrEqual(20 + 1e-9);
    // the empty project keeps the reference workloads, so it still reports what it would produce
    expect(r.proposal.production?.training?.timeToTrainDays).toBeGreaterThan(0);
  });

  it('a bigger budget buys more of it', () => {
    const p = empty();
    const small = solvePowerBudget(p, 8, { hallId: p.halls[0].id, maxPods: 32, verifyMonotonic: false });
    const large = solvePowerBudget(p, 20, { hallId: p.halls[0].id, maxPods: 32, verifyMonotonic: false });
    if (small.kind !== 'solved' || large.kind !== 'solved') throw new Error('expected both solved');
    expect(large.proposal.pods).toBeGreaterThan(small.proposal.pods);
    expect(large.proposal.gpus).toBeGreaterThan(small.proposal.gpus);
  });
});

describe('the hall is an answer, not an exception', () => {
  it('a site with no hall reports no-hall instead of throwing', () => {
    const p = empty();
    p.halls = [];
    // it used to throw `solvePowerBudget: unknown hall …` out of buildCandidate
    expect(() => solvePowerBudget(p, 8, { maxPods: 2, verifyMonotonic: false })).not.toThrow();
    expect(solvePowerBudget(p, 8, { maxPods: 2, verifyMonotonic: false })).toEqual({ kind: 'no-hall' });
  });

  it('names the hall that was asked for when it is not in the project', () => {
    const r = solvePowerBudget(empty(), 8, { hallId: 'does-not-exist', maxPods: 2, verifyMonotonic: false });
    expect(r).toEqual({ kind: 'no-hall', requested: 'does-not-exist' });
  });

  it('with one hall and no id, it uses the only hall there is', () => {
    const p = empty();
    const r = solvePowerBudget(p, 8, { maxPods: 8, verifyMonotonic: false });
    if (r.kind !== 'solved') throw new Error(`expected solved, got ${r.kind}`);
    expect(r.proposal.hallId).toBe(p.halls[0].id);
  });

  it('with several halls and no id, it lists them rather than picking one', () => {
    const two = addHall(empty(), { name: 'Hall B' }).project;
    const r = solvePowerBudget(two, 8, { maxPods: 2, verifyMonotonic: false });
    if (r.kind !== 'ambiguous-hall') throw new Error(`expected ambiguous-hall, got ${r.kind}`);
    // multi-hall defaulting is still undecided; the solver does not invent a rule for it
    expect(r.halls.map((h) => h.id)).toEqual(two.halls.map((h) => h.id));
    expect(r.halls.every((h) => h.name.length > 0)).toBe(true);
  });
});
