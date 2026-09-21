// Power-budget solver: available megawatts in, compute + cost out.
//
// Every other engine in this package runs forward — you place racks, it tells you the load.
// This one runs the pipeline backward under a power budget X: given the megawatts a site can
// actually get, how much compute fits, what does it cost, and where does the power go.
//
//   X → feed write → candidate build → analyze → admit/reject → bisect → proposal
//
// Design doc: docs/designs/power-budget-solver.md (Amendment 11 carries the 2026-09-21
// measurements that produced the rules below).
//
// ── Rules this file must not break ────────────────────────────────────────────────────────
//
// 1. THE PREDICATE READS NUMBERS, NEVER ISSUES. Admission is
//    `power.utilityRequiredMVA <= power.utilityAvailableMVA`, read off `PowerAnalysis`.
//    It is NOT "no power-domain errors". Two measurements force this:
//      - `validate.ts:76` files a hall's air-cooling shortfall into `budgetShort`, and
//        `validate.ts:159` (`if (!budgetShort.size)`) then drops EVERY utility issue. Measured
//        on hall-b with 10/10 MVA feeds: at 10 pods the air budget (4,000 kW) is exceeded at
//        4,067 kW, the N-1 violation is real (22.91 vs 10.00 MVA) and the issue count is zero.
//        The shortfall survives only as prose inside `layout-budget-limited-<hall>`.
//      - The issue identity drifts: `power-utility-firm` at 8 pods becomes
//        `power-utility-total` at 9 (`validate.ts:90-91`) when the requirement crosses total
//        rather than firm capacity. Keying on one id is wrong even with nothing suppressed.
//
// 2. THE SOLVER OWNS `site.utility[].capacityMVA`. Candidates are built with
//    `budgets: 'hold'`, which makes `autosize.ts:405` unreachable — verified, feeds unchanged
//    in 8 of 8 runs. The only other production write is `remedies.ts:501`; a project carrying a
//    solver result must make that path warn or refuse rather than silently overwrite X.
//
// 3. CANDIDATES ARE THE USER'S PROJECT, CLONED. `autoSizeHall` mutates its argument in place
//    (`autosize.ts:296`, `:335`), so every probe gets its own `structuredClone`. The input
//    project is never touched. `createReferenceProject` is NOT used: `ReferenceOptions`
//    (`layout/reference.ts:8-23`) has no field that carries a caller's climate, power, cooling,
//    pricing or feeds, so it could never have inherited the input.
//
// 4. THE CATALOG IS AN ARGUMENT, NOT AMBIENT STATE. `engines/index.ts:66-68` resolves the
//    catalog from the module-global `active` (`catalog/registry.ts:84`), so the same input can
//    answer differently depending on what the process last published. Wrap the whole solve in
//    one `withCatalog(resolveCatalog(project, library), ...)` and hoist the index out of the
//    probe loop — `resolveCatalog` rebuilds the index via `makeIndex` whenever any extension is
//    present, and only `builtinCatalog()` is memoised.
//
// ── Measured, 2026-09-21, hall-b of a 4-pod reference project ─────────────────────────────
//
//   cost per candidate (includes the analysis, which `AutoSizeResult` already carries):
//     1 pod 93 ms · 8 pods 114 ms · 16 pods 289 ms · 32 pods 816 ms
//   so a 6-probe bisection over 1–32 is roughly 2.4 s.
//
//   `lost` is a constant 2 from 2 pods up — `autosize.ts:366` notches around hall-b's two
//   columns (`reference.ts:111-112`). It does not mean requested pods differ from delivered.
//
// ── Unresolved (see the design doc's UNRESOLVED DECISIONS) ────────────────────────────────
//
//   - Monotonicity over arbitrary user projects and halls. The sweep that justifies bisection
//     covers one project. Until that is settled, `verifyMonotonic` below is not optional.
//   - What the X-to-feed writer does with shapes proportional scaling cannot serve — `[40, 0]`
//     and `[0, 0]` both have zero firm capacity. The analysis reports them correctly; the
//     writer's rule is undecided, so `feedsForBudget` is specified but not chosen.
//   - `hallId` defaulting when a project has several halls. Currently required from the caller.

import type { Id, Project } from '../model/types.ts';
import { resolveCatalog } from '../catalog/registry.ts';

/** The catalog library argument, taken structurally so this file cannot drift from `resolveCatalog`. */
export type SolverLibrary = Parameters<typeof resolveCatalog>[1];

export interface PowerBudgetOptions {
  /** Explicit catalog library. Never rely on the module-global active catalog (rule 4). */
  library?: SolverLibrary;
  /** Which hall grows. Required while multi-hall defaulting is unresolved. */
  hallId: Id;
  /** Search ceiling in pods. 32 is the range monotonicity was measured over. */
  maxPods?: number;
  /** Layout template for generated pods; defaults to the hall's own `layoutPolicy.templateId`. */
  templateId?: string;
  podsPerWave?: number;
  /**
   * Re-verify that admission is monotone in pod count for THIS project before trusting the
   * bisection. Default true until the monotonicity concern is closed.
   */
  verifyMonotonic?: boolean;
}

/** Why a solved result is not as clean as it looks. Advisory — never changes admission. */
export interface PowerBudgetWarning {
  code: 'single-substation' | 'peak-exceeds-design' | 'budget-limited-hall' | 'non-power-errors';
  message: string;
  messageEn: string;
}

export interface PowerBudgetProposal {
  /** The budget this was solved for, in MW. */
  availableMW: number;
  hallId: Id;
  pods: number;
  /** Feed capacities the proposal writes. Applying is what makes them real. */
  feeds: { id: Id; capacityMVA: number }[];

  // Where the power goes — the product's actual claim (see the doc's Premise 2: attribution).
  itDesignKW: number;
  itPeakKW: number;
  networkKW: number;
  mechanicalKW: number;
  lossesKW: number;
  facilityKW: number;
  designPue: number;
  pue: number;

  // Admission arithmetic, both numbers (Amendment 10).
  utilityRequiredMVA: number;
  utilityRequiredPeakMVA: number;
  utilityAvailableMVA: number;
  marginMVA: number;

  // What the budget bought.
  gpuRacks: number;
  gpus: number;
  capexUSD: number;
  usdPerMWIT: number;

  warnings: PowerBudgetWarning[];
}

export type PowerBudgetResult =
  | { kind: 'solved'; proposal: PowerBudgetProposal }
  /** X is below the smallest candidate. `smallestMW` is what one pod would need. */
  | { kind: 'below-minimum'; availableMW: number; smallestMW: number }
  /** X still admits at `maxPods`; the answer is outside the searched range. */
  | { kind: 'above-range'; availableMW: number; maxPods: number; admittedMW: number }
  /** `project.site.utility` is empty — there is nothing to write X into. */
  | { kind: 'no-feeds' }
  /**
   * A candidate does not fit the hall geometrically. `autoSizeHall` returns `ok: false` with a
   * shortfall in metres; that is a SPACE answer, never a power answer.
   */
  | { kind: 'no-fit'; pods: number; shortfall: { width: number; depth: number } };

/**
 * Feed capacities that give exactly the firm N-1 capacity X demands.
 *
 * `engines/power.ts:78` computes firm as `total - max(perSubstation)` once two substations
 * exist, so this is not a simple proportional scale. `layout/remedies.ts:103 utilityTargets` is
 * an upward-rounded expansion heuristic, not an exact normalisation, and is NOT the rule here.
 *
 * UNRESOLVED: zero-capacity shapes. `[40, 0]` and `[0, 0]` both have zero firm capacity and no
 * ratio to preserve.
 */
export declare function feedsForBudget(project: Project, availableMW: number): { id: Id; capacityMVA: number }[];

/**
 * Solve for the largest pod count whose facility load fits within X megawatts.
 *
 * Pure: `project` is never mutated. Deterministic: two identical solves produce byte-identical
 * proposals (verified 2026-09-21 over facilityKW, utilityRequiredMVA, gpuRacks, lost, feed
 * capacities, hall envelopes and the sorted issue-id list).
 */
export declare function solvePowerBudget(
  project: Project,
  availableMW: number,
  opts: PowerBudgetOptions,
): PowerBudgetResult;

/**
 * Apply a proposal, returning a new project. Separate from `workload/apply.ts:152
 * applyWorkloadPatch`, which takes `WorkloadBlueprint[]` and whose change model is a blueprint
 * dotted path — a feed write has no representation there.
 *
 * A proposal is a PROPOSAL, not an authority: applying one is an ordinary user edit on the
 * normal undo path, and it writes only fields the user could have typed.
 */
export declare function applyPowerBudgetProposal(project: Project, proposal: PowerBudgetProposal): Project;
