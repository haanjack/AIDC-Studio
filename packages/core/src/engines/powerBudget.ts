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
//   WHAT THE CONFIGURATION PRODUCES (Open Questions 1-3, all three settled by the user).
//   OQ1: the project's OWN workloads are used, and when it carries none the `production` block is
//        omitted rather than filled from a substitute workload — `engines/index.ts:78` filters to
//        workloads declaring `training` or `inference`, so an empty list is reachable, not a bug.
//   OQ2: `tokensPerKWh` is reported over BOTH divisors and neither is called the truth. The annual
//        pue matches `WorkloadAnalysis.tokensPerKWh` and the Workload panel; the design pue matches
//        what this solver sizes against. Measured 1.1489 against 1.1972, about 4 % apart.
//   OQ3: `gpusPerMW` is reported over BOTH denominators. Max-Q divides by the rack ALLOCATION
//        budget (mechanical and losses excluded) and does not move with the site budget at all;
//        this solver divides by facility power. Measured 529.4 against 455.4.
//
//   MEASURED, AND THE REASON INFERENCE IS NOT A HEADLINE: across 2 and 3 pods the inference
//   workload's `outputTokensPerSec` (180,000), `outputCapacityTokensPerSec` (180,260),
//   `requestedOutputTokensPerSec`, `servedRequestsPerSec` and `totalTokensPerSec` are ALL
//   identical while its GPUs go 691 -> 1,036 and `tokensPerKWh` FALLS 2,077,113 -> 1,391,697.
//   It is pinned by its own demand envelope (`types.ts:1501`), so more megawatts buy it nothing.
//   Training is the half that responds: 128.586 days at 2 pods, 87.506 at 3.
//
//   NO MULTI-HALL DEFAULT (settled 2026-09-23, user decision). With SEVERAL halls and no `hallId`
//   the solver returns `ambiguous-hall` and lists them; it never picks one. The candidate rules all
//   fail the same way — "largest", "most headroom" and "first" each quietly grow a hall the user did
//   not mean, and "most headroom" needs a second decision about whether headroom means power or
//   space. The caller has the context; the UI already names a hall on every solve.
//
//   ONE hall is not an exception to that. Using the only hall there is is not a default rule, it is
//   the absence of a choice, which is why `hallId` is optional rather than required.
//
// ── Monotonicity: measured, guarded, and still hedged at runtime ──────────────────────────
//
//   Bisection is only correct if admission is monotone in pod count, and admission is
//   `utilityRequiredMVA <= utilityAvailableMVA` with the available side fixed by the budget. So the
//   property reduces to one curve: `facilityKW` must not fall as pods rise.
//
//   Swept 2026-09-23 over pods 1-24 on four shapes (96 candidates) — the reference ORv3 HPR liquid
//   pod, 19-inch air, the 21-inch OU door-HX pod and the 1.2 m wide-rack pod. NO DECREASE anywhere;
//   step sizes ran 790-2,422 kW across the shapes. `test/power-budget-monotonicity.test.ts` re-runs
//   a reduced sweep so this is checked continuously instead of once.
//
//   That is evidence, not proof. Keep-outs, non-rectangular outlines, multi-column halls and pods
//   25-32 are not swept, so `verifyMonotonic` STAYS: it probes a few counts above the boundary and
//   reports a `non-monotonic` warning rather than silently trusting the bisection.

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
  /**
   * Which hall grows. Optional: with exactly one hall the solver uses it — that is the absence of a
   * choice, not a default rule. With several and no id the result is `ambiguous-hall`: the solver
   * never picks one (settled 2026-09-23), because only the caller knows which hall is meant.
   */
  hallId?: Id;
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
  code: 'single-substation' | 'peak-exceeds-design' | 'budget-limited-hall' | 'non-power-errors' | 'non-monotonic' | 'inference-demand-limited';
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
  templateId?: string;
  podsPerWave?: number;
  equipmentChanges?: { catalogId: string; name: string; before: number; after: number }[];

  // Where the power goes — the product's actual claim (see the doc's Premise 2: attribution).
  itDesignKW: number;
  itPeakKW: number;
  networkKW: number;
  mechanicalKW: number;
  lossesKW: number;
  facilityKW: number;
  designPue: number;
  pueUnavailable?: boolean;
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

  /**
   * What the configuration produces. ABSENT when the project carries no workload: the solver does
   * not invent one (user decision 2026-09-23). Everything above is still reported in that case.
   */
  production?: {
    /** The workload that responds to the budget. Measured: 128.586 days at 2 pods, 87.506 at 3. */
    training?: { workloadId: Id; gpus: number; timeToTrainDays?: number; tokensPerSec?: number };
    /**
     * `demandLimited` means the cluster already serves every requested token, so more megawatts buy
     * no more inference. Measured on the reference project across 2 and 3 pods: output stays at
     * 180,000 tok/s and capacity at 180,260 while this workload's GPUs go 691 -> 1,036, and
     * `tokensPerKWh` FALLS from 2,077,113 to 1,391,697 because only the power grew. Never present
     * these as budget-responsive.
     */
    inference?: {
      workloadId: Id;
      gpus: number;
      outputTokensPerSec?: number;
      totalTokensPerSec?: number;
      outputCapacityTokensPerSec?: number;
      demandLimited: boolean;
    };
    /**
     * The same tokens over two divisors, never reconciled to one (user decision 2026-09-23).
     * `production` divides by the ANNUAL pue, which is what `WorkloadAnalysis.tokensPerKWh` and the
     * Workload panel already use. `capacity` divides by the DESIGN pue, the basis this solver sizes
     * against. Measured 4 % apart (1.1489 vs 1.1972). Taken from the training workload when there
     * is one, else the inference workload; `workloadId` says which.
     */
    tokensPerKWh?: { workloadId: Id; production: number; capacity: number };
  };

  /**
   * Two denominators, reported side by side and never reconciled (user decision 2026-09-23).
   * `facility` divides accelerators by facility power, so mechanical and losses are INCLUDED.
   * `rack` is Max-Q's figure over the rack ALLOCATION budget, which excludes both — and which does
   * not move with the site budget at all. Measured: facility 455.4 against rack 529.4.
   */
  gpusPerMW: { facility: number; rack?: number };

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
   * There is no hall to grow. A bare site is the greenfield case and used to throw; it is an
   * ordinary answer, not a crash. `requested` is set when a hall id was given but is not in the
   * project (deleted, or a stale id from a worker message).
   */
  | { kind: 'no-hall'; requested?: Id }
  /**
   * Several halls and no `hallId`. The solver does not pick one — settled, not pending. Listing them
   * turns an unanswerable question into one the caller can answer.
   */
  | { kind: 'ambiguous-hall'; halls: { id: Id; name: string }[] }
  | { kind: 'mixed-layout' }
  /**
   * A candidate does not fit the hall geometrically. `autoSizeHall` returns `ok: false` with a
   * shortfall in metres; that is a SPACE answer, never a power answer.
   */
  | { kind: 'no-fit'; pods: number; shortfall: { width: number; depth: number } };

/** Options after the hall is resolved: everything downstream is given a real hall id. */
type ResolvedOptions = PowerBudgetOptions & { hallId: Id };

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

function hallEquipmentCounts(project: Project, hallId: Id): Map<string, number> {
  const counts = new Map<string, number>();
  for (const item of project.equipment) {
    if (item.hallId === hallId) counts.set(item.catalogId, (counts.get(item.catalogId) ?? 0) + 1);
  }
  return counts;
}

function isMixedComputeLayout(project: Project, hallId: Id): boolean {
  const hall = project.halls.find(candidate => candidate.id === hallId);
  const platforms = new Set(project.equipment.filter(e => e.hallId === hallId && findCatalogItem(e.catalogId)?.category === 'gpu-rack' && typeof e.meta?.computeSlot !== 'string').map(e => e.catalogId));
  return !!hall?.mixedScalableUnitLayout || platforms.size > 1;
}

/** One probe: the user's project, cloned, with X written into the feeds and `pods` pods grown into the hall. */
function buildCandidate(project: Project, feeds: { id: Id; capacityMVA: number }[], pods: number, opts: ResolvedOptions): Candidate {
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
  const o = layoutOptionsFromProject(clone, hall, { templateId });
  const counts = hallEquipmentCounts(clone, hall.id);
  const supportCategories = ['storage-rack', 'cpu-rack', 'mgmt-rack'];
  const installedSupport = [...counts].flatMap(([catalogId, count]) => {
    const category = findCatalogItem(catalogId)?.category;
    return category && supportCategories.includes(category) ? [{ catalogId, count }] : [];
  });
  const req: AutoSizeRequest = {
    templateId,
    template: { ...o.template, ...(installedSupport.length ? { endServiceRacks: 0 } : {}) },
    pods,
    services: { ...(o.services ?? { storageRacks: 0, cpuRacks: 0, mgmtRacks: 0 }), spineRacks: 'auto', ...(installedSupport.length ? { installedSupport } : {}) },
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
  // Placement issues alone omit the hall limits checked on the final design.
  // Keep the utility admission test independent and preview the same shortfalls as Apply.
  const issues = new Map([...c.issues, ...c.analysis.issues].map(i => [i.id, i]));
  const errors = [...issues.values()].filter(i => i.severity === 'error');
  const budgets = errors.filter(i => /^(layout-budget-limited|power-hall-budget|cooling-(liquid|air)-budget)-/.test(i.id));
  if (budgets.length)
    out.push({
      code: 'budget-limited-hall',
      message: budgets.map(i => i.message).join(' '),
      messageEn: budgets.map(i => i.messageEn ?? i.message).join(' '),
    });
  const nonPower = errors.filter(i => i.domain !== 'power' && !budgets.includes(i));
  if (nonPower.length)
    out.push({
      code: 'non-power-errors',
      message: `전원과 무관한 오류 ${nonPower.length}건이 있습니다(배치·네트워크 등). 이 구성은 레이아웃 작업이 더 필요합니다.`,
      messageEn: `${nonPower.length} non-power error(s) remain (layout, network); this configuration needs further work.`,
    });
  return out;
}

function proposalFrom(c: Candidate & { ok: true }, project: Project, availableMW: number, feeds: { id: Id; capacityMVA: number }[], opts: ResolvedOptions): PowerBudgetProposal {
  const pw = c.analysis.power;
  const gpuRacks = c.project.equipment.filter((e) => e.hallId === opts.hallId && findCatalogItem(e.catalogId)?.category === 'gpu-rack').length;
  const designPue = pw.designPue ?? (pw.itDesignKW > 0 ? pw.facilityKW / pw.itDesignKW : 0);
  const production = productionOf(c.analysis, designPue);
  const before = hallEquipmentCounts(project, opts.hallId);
  const after = hallEquipmentCounts(c.project, opts.hallId);
  const equipmentChanges = [...new Set([...before.keys(), ...after.keys()])].flatMap(catalogId => {
    const from = before.get(catalogId) ?? 0;
    const to = after.get(catalogId) ?? 0;
    return from === to ? [] : [{ catalogId, name: findCatalogItem(catalogId)?.name ?? catalogId, before: from, after: to }];
  });
  return {
    availableMW,
    hallId: opts.hallId,
    pods: c.pods,
    feeds,
    templateId: opts.templateId,
    podsPerWave: opts.podsPerWave,
    equipmentChanges,
    itDesignKW: pw.itDesignKW,
    itPeakKW: pw.itPeakKW,
    networkKW: pw.networkKW,
    mechanicalKW: pw.mechanicalKW,
    lossesKW: pw.lossesKW,
    facilityKW: pw.facilityKW,
    designPue,
    ...(c.analysis.cooling.dryChwTemperatureLimit ? { pueUnavailable: true } : {}),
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
    ...(production ? { production } : {}),
    gpusPerMW: {
      facility: pw.facilityKW > 0 ? c.analysis.summary.gpus / (pw.facilityKW / 1000) : 0,
      ...(pw.maxq ? { rack: pw.maxq.gpusPerMWStatic } : {}),
    },
    warnings: [...warningsFor(c, project), ...(production?.inference?.demandLimited ? [DEMAND_LIMITED] : [])],
  };
}

const DEMAND_LIMITED: PowerBudgetWarning = {
  code: 'inference-demand-limited',
  message: '추론 워크로드가 요청된 토큰을 이미 모두 처리하고 있습니다. 예산을 늘려도 추론 처리량은 늘지 않고 소비 전력만 커집니다.',
  messageEn: 'The inference workload already serves every requested token, so more budget adds power without adding inference throughput.',
};

/**
 * What the configuration produces, or `undefined` when the project carries no workload.
 *
 * `engines/index.ts:78` filters to workloads that declare `training` or `inference`, so an empty
 * `analysis.workloads` is a reachable state, not a defect — and the user's decision is to omit the
 * fields rather than substitute a default workload.
 */
function productionOf(analysis: ProjectAnalysis, designPue: number): PowerBudgetProposal['production'] {
  const wls = analysis.workloads ?? [];
  if (!wls.length) return undefined;
  const training = wls.find((w) => w.timeToTrainDays !== undefined || w.tokensPerSec !== undefined);
  const inference = wls.find((w) => w.outputTokensPerSec !== undefined);
  const source = training ?? inference;
  const pw = analysis.power;
  const tpk = source?.tokensPerKWh;
  const out: NonNullable<PowerBudgetProposal['production']> = {};
  if (training)
    out.training = {
      workloadId: training.workloadId,
      gpus: training.gpus,
      ...(training.timeToTrainDays !== undefined ? { timeToTrainDays: training.timeToTrainDays } : {}),
      ...(training.tokensPerSec !== undefined ? { tokensPerSec: training.tokensPerSec } : {}),
    };
  if (inference)
    out.inference = {
      workloadId: inference.workloadId,
      gpus: inference.gpus,
      ...(inference.outputTokensPerSec !== undefined ? { outputTokensPerSec: inference.outputTokensPerSec } : {}),
      ...(inference.totalTokensPerSec !== undefined ? { totalTokensPerSec: inference.totalTokensPerSec } : {}),
      ...(inference.outputCapacityTokensPerSec !== undefined ? { outputCapacityTokensPerSec: inference.outputCapacityTokensPerSec } : {}),
      // serving everything asked for: the cluster is limited by demand, not by its own size
      demandLimited:
        inference.requestedOutputTokensPerSec !== undefined && inference.outputTokensPerSec !== undefined
          ? inference.outputTokensPerSec >= inference.requestedOutputTokensPerSec - 1e-6
          : false,
    };
  // the same tokens divided by the annual pue and by the design pue; both are reported, named
  if (source && tpk !== undefined && designPue > 0) out.tokensPerKWh = { workloadId: source.workloadId, production: tpk, capacity: tpk * (pw.pue / designPue) };
  return Object.keys(out).length ? out : undefined;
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
    // Resolve the hall before anything else reads it. A bare site used to throw out of
    // `buildCandidate`, which reached the UI as a generic worker error rather than an answer.
    if (!project.halls.length) return { kind: 'no-hall', ...(opts.hallId ? { requested: opts.hallId } : {}) };
    if (opts.hallId && !project.halls.some((h) => h.id === opts.hallId)) return { kind: 'no-hall', requested: opts.hallId };
    if (!opts.hallId && project.halls.length > 1) return { kind: 'ambiguous-hall', halls: project.halls.map((h) => ({ id: h.id, name: h.name })) };
    const ropts: ResolvedOptions = { ...opts, hallId: opts.hallId ?? project.halls[0].id };
    if (isMixedComputeLayout(project, ropts.hallId)) return { kind: 'mixed-layout' };
    const maxPods = Math.max(1, Math.floor(opts.maxPods ?? DEFAULT_MAX_PODS));
    const feeds = feedsForBudget(project, availableMW);
    const at = (pods: number) => buildCandidate(project, feeds, pods, ropts);

    const one = at(1);
    if (!one.ok) return { kind: 'no-fit', pods: 1, shortfall: one.shortfall };
    if (!admits(one.analysis)) return { kind: 'below-minimum', availableMW, smallestMW: one.analysis.power.facilityKW / 1000 };
    if (maxPods === 1) return { kind: 'solved', proposal: proposalFrom(one, project, availableMW, feeds, ropts) };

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

    const proposal = proposalFrom(best, project, availableMW, feeds, ropts);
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
export function applyPowerBudgetProposal(project: Project, proposal: PowerBudgetProposal, library?: SolverLibrary): Project {
  return withCatalog(resolveCatalog(project, library), () => {
    if (isMixedComputeLayout(project, proposal.hallId)) throw new Error('The current hall now has independently configured GPU pools');
    const c = buildCandidate(project, proposal.feeds, proposal.pods, { hallId: proposal.hallId, templateId: proposal.templateId, podsPerWave: proposal.podsPerWave });
    if (!c.ok) throw new Error(`applyPowerBudgetProposal: ${proposal.pods} pods no longer fit hall ${proposal.hallId}`);
    return c.project;
  });
}
