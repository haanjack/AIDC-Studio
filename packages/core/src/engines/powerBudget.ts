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
// ── Settled 2026-09-23 (user decision) ────────────────────────────────────────────────────
//
//   THE FEED WRITE EQUALISES PER SUBSTATION. `analyzePowerCtx` computes firm capacity as
//   `total - max(perSubstation)` once two substations exist (`power.ts:78`). With every
//   substation carrying `s`:
//       n >= 2 → firm = n·s − s = (n−1)·s   so   s = T/(n−1)
//       n == 1 → firm = total                so   s = T
//   Note s = T holds ONLY at n = 2. Writing s = T at n = 3 would hand out firm 2T — twice the
//   budget. That class of arithmetic is what produced the N-1-violating answers the design doc
//   records at X = 38.0 MW, so the general form is used, not the two-substation shortcut.
//
//   No rounding. `remedies.ts:104 utilityTargets` rounds up to 0.5 MVA steps because it is an
//   expansion heuristic; here the round-trip criterion asserts `utilityAvailableMVA == X/0.95`
//   exactly, and a 0.5 step would break it.
//
// ── Still unresolved (see the design doc's Open Questions) ────────────────────────────────
//
//   - Monotonicity over arbitrary user projects and halls. The sweep that justifies bisection
//     covers one project, so `verifyMonotonic` probes above the boundary and reports a
//     `non-monotonic` warning rather than silently trusting the bisection.
//   - `hallId` defaulting when a project has several halls. Still required from the caller.
//   - Open Questions 1–3 (workload default, capacity vs production PUE, the two gpus-per-MW
//     numbers) govern fields that are NOT in `PowerBudgetProposal`; they gate the headline, not
//     this slice.

import type { Id, Issue, Project, ProjectAnalysis } from '../model/types.ts';
import { resolveCatalog, withCatalog } from '../catalog/registry.ts';
import { findCatalogItem } from '../catalog/catalog.ts';
import { autoSizeHall, type AutoSizeRequest } from '../layout/autosize.ts';
import { defaultWaveStart, layoutOptionsFromProject } from '../layout/fit.ts';
import { resolveLayoutTemplate } from '../layout/templates/index.ts';
import { SITE_PF } from './power.ts';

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
  code: 'single-substation' | 'peak-exceeds-design' | 'budget-limited-hall' | 'non-power-errors' | 'non-monotonic';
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

const EPS = 1e-9;
const DEFAULT_MAX_PODS = 32;

/**
 * Feed capacities that give exactly the firm N-1 capacity X demands.
 *
 * `engines/power.ts:78` computes firm as `total - max(perSubstation)` once two substations
 * exist, so this is not a simple proportional scale. `layout/remedies.ts:103 utilityTargets` is
 * an upward-rounded expansion heuristic, not an exact normalisation, and is NOT the rule here.
 *
 * Every substation is given the same capacity `T/(n-1)` (or `T` when there is only one), which
 * is the minimum total that reaches firm `T` and is defined for every shape — including the
 * degenerate `[40, 0]` and `[0, 0]`, which have no ratio to preserve.
 */
export function feedsForBudget(project: Project, availableMW: number): { id: Id; capacityMVA: number }[] {
  const feeds = project.site.utility;
  if (!feeds.length) return [];
  const targetFirmMVA = availableMW / SITE_PF;
  const bySubstation = new Map<string, Id[]>();
  for (const f of feeds) bySubstation.set(f.substation, [...(bySubstation.get(f.substation) ?? []), f.id]);
  const n = bySubstation.size;
  const perSubstation = n >= 2 ? targetFirmMVA / (n - 1) : targetFirmMVA;
  const write = new Map<Id, number>();
  for (const ids of bySubstation.values()) for (const id of ids) write.set(id, perSubstation / ids.length);
  // keep the project's own feed order, so applying a proposal is a readable diff
  return feeds.map((f) => ({ id: f.id, capacityMVA: write.get(f.id) ?? 0 }));
}

/** Admission: numbers off `PowerAnalysis`, never issue ids (rule 1). */
const admits = (a: ProjectAnalysis) => a.power.utilityRequiredMVA <= a.power.utilityAvailableMVA + EPS;

type Candidate =
  | { ok: true; pods: number; analysis: ProjectAnalysis; issues: Issue[]; project: Project }
  | { ok: false; pods: number; shortfall: { width: number; depth: number } };

/** One probe: the user's project, cloned, with X written into the feeds and `pods` pods grown into the hall. */
function buildCandidate(project: Project, feeds: { id: Id; capacityMVA: number }[], pods: number, opts: PowerBudgetOptions): Candidate {
  const clone = structuredClone(project);
  const hall = clone.halls.find((h) => h.id === opts.hallId);
  if (!hall) throw new Error(`solvePowerBudget: unknown hall ${opts.hallId}`);
  const write = new Map(feeds.map((f) => [f.id, f.capacityMVA]));
  for (const f of clone.site.utility) {
    const mva = write.get(f.id);
    if (mva !== undefined) f.capacityMVA = mva;
  }
  const templateId = opts.templateId ?? hall.layoutPolicy?.templateId;
  const tpl = templateId ? resolveLayoutTemplate(templateId, { project: clone }) : undefined;
  if (!tpl || !templateId) throw new Error(`solvePowerBudget: hall ${opts.hallId} has no layout template; pass opts.templateId`);
  const o = layoutOptionsFromProject(clone, hall);
  const req: AutoSizeRequest = {
    templateId,
    template: { ...tpl.pod, cduCatalogId: o.template.cduCatalogId, cduRedundancy: o.template.cduRedundancy, oversubscription: o.template.oversubscription },
    pods,
    services: { spineRacks: 'auto', storageRacks: 0, cpuRacks: 0, mgmtRacks: 0 },
    crahCatalogId: o.crahCatalogId,
    marginM: 1,
    podsPerWave: opts.podsPerWave ?? 2,
    waveStart: defaultWaveStart(clone, hall.id),
    autoSize: true,
    crahStrategy: tpl.defaults.crahStrategy,
    servicesZone: 'auto',
    grid: { auto: true, orientation: 'x', columns: 1 },
    crahWalls: 'auto',
    budgets: 'hold', // rule 2: the solver owns the feeds, so the autosizer must not raise them
  };
  const r = autoSizeHall(clone, hall.id, req);
  return r.ok ? { ok: true, pods, analysis: r.analysis, issues: r.issues, project: clone } : { ok: false, pods, shortfall: r.shortfall };
}

function warningsFor(c: Candidate & { ok: true }, project: Project): PowerBudgetWarning[] {
  const out: PowerBudgetWarning[] = [];
  const pw = c.analysis.power;
  if (new Set(project.site.utility.map((f) => f.substation)).size < 2)
    out.push({
      code: 'single-substation',
      message: '변전소가 하나뿐이라 N-1 여유가 없습니다. 가용 용량이 전체 용량과 같게 계산됩니다.',
      messageEn: 'Only one substation, so there is no N-1 diversity: available capacity equals total capacity.',
    });
  if (pw.itPeakKW > pw.itDesignKW + EPS)
    out.push({
      code: 'peak-exceeds-design',
      message: `IT 피크 ${Math.round(pw.itPeakKW)} kW가 설계 ${Math.round(pw.itDesignKW)} kW를 넘습니다. 예산은 설계 부하 기준입니다.`,
      messageEn: `IT peak ${Math.round(pw.itPeakKW)} kW exceeds the design ${Math.round(pw.itDesignKW)} kW; the budget is met at the design load.`,
    });
  if (c.issues.some((i) => i.id.startsWith('layout-budget-limited-')))
    out.push({
      code: 'budget-limited-hall',
      message: '홀 예산(IT·액체·공기)이 이 구성에 부족합니다. 유틸리티 판정과는 별개입니다.',
      messageEn: 'A hall budget (IT, liquid or air) is short for this configuration. That is separate from the utility verdict.',
    });
  const nonPower = c.issues.filter((i) => i.severity === 'error' && i.domain !== 'power');
  if (nonPower.length)
    out.push({
      code: 'non-power-errors',
      message: `전원과 무관한 오류 ${nonPower.length}건이 있습니다(배치·네트워크 등). 이 구성은 레이아웃 작업이 더 필요합니다.`,
      messageEn: `${nonPower.length} non-power error(s) remain (layout, network); this configuration needs further work.`,
    });
  return out;
}

function proposalFrom(c: Candidate & { ok: true }, project: Project, availableMW: number, feeds: { id: Id; capacityMVA: number }[], opts: PowerBudgetOptions): PowerBudgetProposal {
  const pw = c.analysis.power;
  const gpuRacks = c.project.equipment.filter((e) => e.hallId === opts.hallId && findCatalogItem(e.catalogId)?.category === 'gpu-rack').length;
  return {
    availableMW,
    hallId: opts.hallId,
    pods: c.pods,
    feeds,
    itDesignKW: pw.itDesignKW,
    itPeakKW: pw.itPeakKW,
    networkKW: pw.networkKW,
    mechanicalKW: pw.mechanicalKW,
    lossesKW: pw.lossesKW,
    facilityKW: pw.facilityKW,
    designPue: pw.designPue ?? pw.pue,
    pue: pw.pue,
    utilityRequiredMVA: pw.utilityRequiredMVA,
    // Peak variant: the IT peak with mechanical and losses HELD AT DESIGN. `facilityKW` is
    // `itDesignKW + mechanicalKW + lossesKW` (`power.ts:62`), and neither term is re-derived at
    // peak IT, so this is an approximation and is labelled as one — not a second analysis.
    utilityRequiredPeakMVA: (pw.itPeakKW + pw.mechanicalKW + pw.lossesKW) / SITE_PF / 1000,
    utilityAvailableMVA: pw.utilityAvailableMVA,
    marginMVA: pw.utilityAvailableMVA - pw.utilityRequiredMVA,
    gpuRacks,
    gpus: c.analysis.summary.gpus,
    capexUSD: c.analysis.cost.capexUSD,
    usdPerMWIT: c.analysis.cost.usdPerMWIT,
    warnings: warningsFor(c, project),
  };
}

/**
 * Solve for the largest pod count whose facility load fits within X megawatts.
 *
 * Pure: `project` is never mutated. Deterministic: two identical solves produce byte-identical
 * proposals (verified 2026-09-21 over facilityKW, utilityRequiredMVA, gpuRacks, lost, feed
 * capacities, hall envelopes and the sorted issue-id list).
 *
 * A probe that does not fit geometrically ends the search with `no-fit` rather than being
 * folded into "the budget ran out" — a space limit is not a power answer.
 */
export function solvePowerBudget(project: Project, availableMW: number, opts: PowerBudgetOptions): PowerBudgetResult {
  return withCatalog(resolveCatalog(project, opts.library), (): PowerBudgetResult => {
    if (!project.site.utility.length) return { kind: 'no-feeds' };
    const maxPods = Math.max(1, Math.floor(opts.maxPods ?? DEFAULT_MAX_PODS));
    const feeds = feedsForBudget(project, availableMW);
    const at = (pods: number) => buildCandidate(project, feeds, pods, opts);

    const one = at(1);
    if (!one.ok) return { kind: 'no-fit', pods: 1, shortfall: one.shortfall };
    if (!admits(one.analysis)) return { kind: 'below-minimum', availableMW, smallestMW: one.analysis.power.facilityKW / 1000 };
    if (maxPods === 1) return { kind: 'solved', proposal: proposalFrom(one, project, availableMW, feeds, opts) };

    const top = at(maxPods);
    if (top.ok && admits(top.analysis)) return { kind: 'above-range', availableMW, maxPods, admittedMW: top.analysis.power.facilityKW / 1000 };
    if (!top.ok) return { kind: 'no-fit', pods: maxPods, shortfall: top.shortfall };

    // invariant: `lo` admits, `hi` does not
    let lo = 1;
    let hi = maxPods;
    let best: Candidate & { ok: true } = one;
    while (hi - lo > 1) {
      const mid = Math.floor((lo + hi) / 2);
      const c = at(mid);
      if (!c.ok) return { kind: 'no-fit', pods: mid, shortfall: c.shortfall };
      if (admits(c.analysis)) {
        lo = mid;
        best = c;
      } else hi = mid;
    }

    const proposal = proposalFrom(best, project, availableMW, feeds, opts);
    if (opts.verifyMonotonic !== false) {
      // The bisection is only correct if admission is monotone in pod count. That is measured on
      // one project, so probe a few counts ABOVE the boundary: any that admits is a real
      // counter-example and is reported rather than silently dropped.
      for (const pods of [hi + 1, Math.floor((hi + maxPods) / 2), maxPods].filter((p, i, xs) => p > hi && p <= maxPods && xs.indexOf(p) === i)) {
        const c = at(pods);
        if (c.ok && admits(c.analysis)) {
          proposal.warnings.push({
            code: 'non-monotonic',
            message: `${pods} 팟도 예산에 들어갑니다. 팟 수에 대한 단조성이 깨져 이 답이 최대가 아닐 수 있습니다.`,
            messageEn: `${pods} pods also fits the budget: admission is not monotone in pod count here, so this answer may not be the maximum.`,
          });
          break;
        }
      }
    }
    return { kind: 'solved', proposal };
  });
}

/**
 * Apply a proposal, returning a new project. Separate from `workload/apply.ts:152
 * applyWorkloadPatch`, which takes `WorkloadBlueprint[]` and whose change model is a blueprint
 * dotted path — a feed write has no representation there.
 *
 * A proposal is a PROPOSAL, not an authority: applying one is an ordinary user edit on the
 * normal undo path, and it writes only fields the user could have typed.
 */
export function applyPowerBudgetProposal(project: Project, proposal: PowerBudgetProposal): Project {
  return withCatalog(resolveCatalog(project), () => {
    const c = buildCandidate(project, proposal.feeds, proposal.pods, { hallId: proposal.hallId });
    if (!c.ok) throw new Error(`applyPowerBudgetProposal: ${proposal.pods} pods no longer fit hall ${proposal.hallId}`);
    return c.project;
  });
}
