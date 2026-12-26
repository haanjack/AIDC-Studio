import { describe, expect, it } from 'vitest';
import {
  analyzeProject, applyPowerBudgetProposal, createGpuExampleProject, createNvidiaReferenceProject, feedsForBudget, findCatalogItem, solvePowerBudget,
  type Project, type UtilityFeed,
} from '../src/index.ts';

/**
 * Power-budget solver: available megawatts in, a configuration out.
 *
 * The two things that can silently be wrong here are the feed write and the search boundary, so
 * both are asserted on values rather than on shape.
 *
 * `analyzePowerCtx` computes firm capacity as `total - max(perSubstation)` once two substations
 * exist (`power.ts:78`). Writing the same capacity `s` into every substation gives
 * `firm = (n-1)·s`, so `s = T/(n-1)`. `s = T` is right ONLY at n = 2; at n = 3 it would hand out
 * firm 2T — twice the budget. The n = 3 case below is what pins that.
 */

const SITE_PF = 0.95;
const firmOf = (project: Project) => {
  const bySub = new Map<string, number>();
  for (const f of project.site.utility) bySub.set(f.substation, (bySub.get(f.substation) ?? 0) + f.capacityMVA);
  const total = [...bySub.values()].reduce((s, x) => s + x, 0);
  return bySub.size >= 2 ? total - Math.max(...bySub.values()) : total;
};

const feed = (id: string, substation: string, capacityMVA: number): UtilityFeed =>
  ({ id, name: id, voltageKV: 154, capacityMVA, substation, availableFrom: '2027-01-01' }) as UtilityFeed;

function withFeeds(feeds: UtilityFeed[]): Project {
  const p = structuredClone(createNvidiaReferenceProject({ pods: 1 }).project);
  p.site.utility = feeds;
  return p;
}

/** Apply the written capacities and read the firm capacity back through the real engine. */
function firmAfterWrite(project: Project, mw: number): number {
  const written = feedsForBudget(project, mw);
  const p = structuredClone(project);
  for (const f of p.site.utility) f.capacityMVA = written.find((w) => w.id === f.id)!.capacityMVA;
  return firmOf(p);
}

describe('feedsForBudget: firm N-1 capacity lands exactly on X / 0.95', () => {
  it('two substations: each carries the full target, so firm = 2T - T = T', () => {
    const p = withFeeds([feed('a', 'North', 40), feed('b', 'South', 40)]);
    // the reference shape: 38 MW / 0.95 = 40 MVA firm, from 40 + 40
    expect(feedsForBudget(p, 38).map((f) => f.capacityMVA)).toEqual([40, 40]);
    expect(firmAfterWrite(p, 38)).toBeCloseTo(40, 9);
    expect(firmAfterWrite(p, 10)).toBeCloseTo(10 / SITE_PF, 9);
    expect(firmAfterWrite(p, 60)).toBeCloseTo(60 / SITE_PF, 9);
  });

  it('three substations: each carries T/2, NOT T — s = T would give firm 2T', () => {
    const p = withFeeds([feed('a', 'North', 40), feed('b', 'South', 40), feed('c', 'East', 40)]);
    const T = 38 / SITE_PF;
    expect(feedsForBudget(p, 38).map((f) => f.capacityMVA)).toEqual([T / 2, T / 2, T / 2]);
    expect(firmAfterWrite(p, 38)).toBeCloseTo(T, 9);
    // the mistake this guards against
    expect(firmAfterWrite(p, 38)).not.toBeCloseTo(2 * T, 6);
  });

  it('one substation: firm is the total, so the single substation carries T', () => {
    const p = withFeeds([feed('a', 'North', 40)]);
    expect(firmAfterWrite(p, 38)).toBeCloseTo(38 / SITE_PF, 9);
  });

  it('several feeds in one substation split that substation evenly', () => {
    const p = withFeeds([feed('a1', 'North', 40), feed('a2', 'North', 40), feed('b', 'South', 40)]);
    const T = 38 / SITE_PF;
    // North carries T across two feeds, South carries T in one
    expect(feedsForBudget(p, 38).map((f) => f.capacityMVA)).toEqual([T / 2, T / 2, T]);
    expect(firmAfterWrite(p, 38)).toBeCloseTo(T, 9);
  });

  it('degenerate shapes with no ratio to preserve still land exactly', () => {
    // both have zero firm capacity today; proportional scaling could never fix either
    expect(firmAfterWrite(withFeeds([feed('a', 'North', 40), feed('b', 'South', 0)]), 38)).toBeCloseTo(40, 9);
    expect(firmAfterWrite(withFeeds([feed('a', 'North', 0), feed('b', 'South', 0)]), 38)).toBeCloseTo(40, 9);
  });

  it('keeps the project feed order and writes no capacity for an empty site', () => {
    const p = withFeeds([feed('z', 'South', 1), feed('a', 'North', 2)]);
    expect(feedsForBudget(p, 38).map((f) => f.id)).toEqual(['z', 'a']);
    expect(feedsForBudget(withFeeds([]), 38)).toEqual([]);
  });
});

describe('solvePowerBudget', () => {
  const base = () => createNvidiaReferenceProject({ pods: 1 }).project;
  const hallId = () => base().halls[0].id;

  it('reports no-feeds instead of inventing a site', () => {
    expect(solvePowerBudget(withFeeds([]), 10, { hallId: hallId() }).kind).toBe('no-feeds');
  });

  it('below the smallest candidate it says so, and says what one pod needs', () => {
    const r = solvePowerBudget(base(), 3, { hallId: hallId(), maxPods: 8, verifyMonotonic: false });
    expect(r.kind).toBe('below-minimum');
    if (r.kind !== 'below-minimum') throw new Error('unreachable');
    // measured 2026-09-23: one pod needs ~3.84 MW of facility load
    expect(r.smallestMW).toBeGreaterThan(3);
    expect(r.smallestMW).toBeLessThan(5);
  });

  it('still admitting at the ceiling is reported as above-range, not as the answer', () => {
    const r = solvePowerBudget(base(), 200, { hallId: hallId(), maxPods: 2, verifyMonotonic: false });
    expect(r.kind).toBe('above-range');
  });

  it('solves for a configuration that fits, and the margin is real', () => {
    const r = solvePowerBudget(base(), 8, { hallId: hallId(), maxPods: 8, verifyMonotonic: false });
    expect(r.kind).toBe('solved');
    if (r.kind !== 'solved') throw new Error('unreachable');
    const p = r.proposal;
    expect(p.pods).toBe(2); // measured
    expect(p.utilityRequiredMVA).toBeLessThanOrEqual(p.utilityAvailableMVA + 1e-9);
    expect(p.marginMVA).toBeCloseTo(p.utilityAvailableMVA - p.utilityRequiredMVA, 9);
    expect(p.facilityKW / 1000).toBeLessThanOrEqual(8 + 1e-9);
    // the decomposition is the product's actual claim
    expect(p.facilityKW).toBeCloseTo(p.itDesignKW + p.mechanicalKW + p.lossesKW, 6);
    expect(p.gpuRacks).toBeGreaterThan(0);
    expect(p.gpus).toBeGreaterThan(0);
    expect(p.capexUSD).toBeGreaterThan(0);
  });

  it('the answer is the LARGEST admitting pod count, not merely an admitting one', () => {
    const r = solvePowerBudget(base(), 8, { hallId: hallId(), maxPods: 8, verifyMonotonic: false });
    if (r.kind !== 'solved') throw new Error('expected solved');
    // raising the ceiling to exactly one pod more must not change the answer: pods + 1 was rejected
    const tighter = solvePowerBudget(base(), 8, { hallId: hallId(), maxPods: r.proposal.pods + 1, verifyMonotonic: false });
    if (tighter.kind !== 'solved') throw new Error('expected solved');
    expect(tighter.proposal.pods).toBe(r.proposal.pods);
  });

  it('never mutates the caller’s project', () => {
    const p = base();
    const before = JSON.stringify(p);
    solvePowerBudget(p, 8, { hallId: p.halls[0].id, maxPods: 4, verifyMonotonic: false });
    expect(JSON.stringify(p)).toBe(before);
  });
});

describe('round trip: solve → apply → re-analyse', () => {
  it('retains the installed MI355X rack model and the CPU, storage and management inventory', () => {
    const project = createGpuExampleProject('mi355x', 128);
    const result = solvePowerBudget(project, 4, { maxPods: 16, verifyMonotonic: false });
    expect(result.kind).toBe('solved');
    if (result.kind !== 'solved') throw new Error(result.kind);
    const applied = applyPowerBudgetProposal(project, result.proposal);
    const racks = (p: Project) => p.equipment.filter(e => findCatalogItem(e.catalogId)?.category === 'gpu-rack').map(e => e.catalogId);
    const support = (p: Project) => p.equipment.filter(e => ['cpu-rack', 'storage-rack', 'mgmt-rack'].includes(findCatalogItem(e.catalogId)?.category ?? ''))
      .map(e => e.catalogId).sort();
    expect(new Set(racks(applied))).toEqual(new Set(racks(project)));
    expect(support(applied)).toEqual(support(project));
    expect(result.proposal.equipmentChanges).toContainEqual(expect.objectContaining({ catalogId: racks(project)[0], before: 2, after: racks(applied).length }));
    expect(applied.site.utility[0].capacityMVA).toBeCloseTo(4 / SITE_PF);
  });

  it('previews the same hall shortfalls as the applied design without raising the limits', () => {
    const project = createGpuExampleProject('mi355x', 512);
    const hall = project.halls[0];
    hall.itPowerBudgetKW = 100;
    hall.liquidCoolingBudgetKW = 100;
    const r = solvePowerBudget(project, 3, { maxPods: 8, verifyMonotonic: false });
    expect(r.kind).toBe('solved');
    if (r.kind !== 'solved') return;
    const applied = applyPowerBudgetProposal(project, r.proposal);
    expect(applied.halls[0].itPowerBudgetKW).toBe(100);
    const issue = analyzeProject(applied).issues.find(i => i.id === `layout-budget-limited-${hall.id}`);
    expect(issue?.severity).toBe('error');
    expect(r.proposal.warnings.filter(w => w.code === 'budget-limited-hall')).toEqual([
      { code: 'budget-limited-hall', message: issue!.message, messageEn: issue!.messageEn },
    ]);
    expect(r.proposal.utilityRequiredMVA).toBeLessThanOrEqual(r.proposal.utilityAvailableMVA);
  });

  it('the applied feeds give exactly X / 0.95 of firm capacity, and the load still fits', () => {
    const project = createNvidiaReferenceProject({ pods: 1 }).project;
    const mw = 15;
    const r = solvePowerBudget(project, mw, { hallId: project.halls[0].id, maxPods: 8, verifyMonotonic: false });
    if (r.kind !== 'solved') throw new Error(`expected solved, got ${r.kind}`);

    const applied = applyPowerBudgetProposal(project, r.proposal);
    const a = analyzeProject(applied);

    // (i) the feed write, asserted on the re-analysed project rather than on the proposal
    expect(a.power.utilityAvailableMVA).toBeCloseTo(mw / SITE_PF, 6);
    // (ii) the solved load still fits after a real re-analysis
    expect(a.power.utilityRequiredMVA).toBeLessThanOrEqual(a.power.utilityAvailableMVA + 1e-6);
    expect(a.power.facilityKW / 1000).toBeLessThanOrEqual(mw + 1e-6);
    // applying is a new project; the input keeps its original feeds
    expect(project.site.utility.map((f) => f.capacityMVA)).toEqual([40, 40]);
  });
});
