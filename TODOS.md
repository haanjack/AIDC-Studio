# TODOS

Headings carry the status; the body carries the evidence. **OPEN** — not started.
**PARTLY DONE** — one case fixed, the general mechanism or the remaining cases still open,
and the body says which. **DONE** — finished and verified; kept for the reasoning.
## DONE · Power-budget solver UI (deferred from the core PR)

**What:** Wire the power-budget solver into the web app — a solver worker, an available-MW
input and result display in `PowerPanel`, and the en/ko strings.

**Why:** Deferred by name, not cut. The core PR ships `solvePowerBudget` and
`applyPowerBudgetProposal` in `packages/core` with tests; without the UI the feature exists
only in a test file. Recorded here so it does not quietly disappear.

**Pros:** Completes the feature — a user can type an available megawatt figure and see the
configuration, tokens, cost and the mechanical/losses/IT decomposition.
**Cons:** Touches 4 more files (worker, panel, `en/power.ts`, `ko/power.ts`) and can only
start once the core signature is settled.

**Context:**
- Follow `apps/web/src/workers/layout.worker.ts` — it already does progress phases,
  cancel-by-terminate, and the per-job `setActiveCatalog(resolveCatalog(msg.project, msg.library))`
  that a worker needs because it holds its own core module instance.
- **Do not put the solver in `runAnalysis()` (`apps/web/src/store/appStore.ts:448`)** — that is
  synchronous on the main thread. A 10–20 probe search is 12–23 s at ~900-rack scale.
- Strings go in the existing `power` namespace (`apps/web/src/i18n/locales/{en,ko}/power.ts`).
  `apps/server/test/i18n-keys.test.ts` enforces ko+en parity, placeholder parity and namespace
  prefixes — a missing key fails the suite.
- The allocation display already exists at `apps/web/src/panels/PowerPanel.tsx:161`
  (stacked bar over `{it, net, mech, loss}`); the solver result should sit next to it rather
  than duplicating it.
- Design doc: `docs/designs/power-budget-solver.md`. Test plan:
  `~/.gstack/projects/haanjack-AIDC-Studio/hanjack-main-eng-review-test-plan-20260920-134303.md`.

**Depends on / blocked by:** the core slice — `engines/powerBudget.ts`, its result union,
`applyPowerBudgetProposal`, and `packages/core/test/power-budget.test.ts`. The solver's return
type must be settled first (Open Questions 1–3 in the design doc), or the panel gets rewritten.

**Changed 2026-09-21 — read this before starting.** The solver no longer generates a sample
project. The user chose "사용자 프로젝트 존중": a candidate is the user's own project,
`structuredClone`d and grown with `autoSizeHall(clone, hallId, { pods, budgets: 'hold' })`.
Consequences for the UI PR:
- The panel must let the user pick WHICH hall grows — `PowerBudgetOptions.hallId` is required
  (multi-hall defaulting is still an open decision).
- The result is about the project on screen, so the panel can show a real before/after instead
  of a generated sample. `PowerPanel.tsx:161` already stacks `{it, net, mech, loss}`.
- **Do not surface "no power errors" as the admission verdict.** Admission is
  `utilityRequiredMVA <= utilityAvailableMVA`. From ~10 pods a real N-1 violation reports ZERO
  power-domain issues, because `validate.ts:159` drops them once a hall budget is short.
- A candidate can fail on SPACE (`kind: 'no-fit'`, shortfall in metres). That is a different
  message from failing on power.
- The 12–23 s figure above is stale: a candidate measured 47–816 ms (1–32 pods), so a
  6-probe bisection is about 2.4 s. The worker is still right, but for responsiveness rather
  than to avoid a freeze.

**Second follow-up PR, named so it does not disappear:** project-respecting search is v1, but
greenfield ("맨땅의 부지에서 지어보기") was explicitly wanted too and is NOT built. It needs
its own candidate builder — `createReferenceProject` cannot inherit caller settings
(`ReferenceOptions`, `layout/reference.ts:8-23`, has no such fields).

**DONE 2026-09-23 — core and UI both landed.**

The core was never built: `powerBudget.ts` carried three `export declare` signatures, no body, no
test file and zero references. Both halves are now in.

**Core** (`engines/powerBudget.ts`, `packages/core/test/power-budget.test.ts`, 13 tests). The one
blocking decision was `feedsForBudget`, marked "specified but not chosen". The user chose
**equalise per substation**. Firm capacity is `total - max(perSubstation)`, so with every
substation carrying `s`:

    n >= 2  ->  firm = n*s - s = (n-1)*s   so   s = T/(n-1)
    n == 1  ->  firm = total               so   s = T

`s = T` is right ONLY at n = 2; at n = 3 it would hand out firm 2T. That is the arithmetic class
the design doc records as producing N-1-violating answers at X = 38 MW, so the general form is
used and the n = 3 case is pinned by its own test. No rounding — `utilityTargets` rounds to 0.5
MVA steps as an expansion heuristic, but the round-trip criterion asserts firm capacity is exactly
`X / 0.95`. Measured exact at 10, 38 and 60 MW, and again after apply + re-analyse.

Measured on the reference project: 8 MW → 2 pods (7.99 of 8.42 MVA firm); 15 MW → 3 pods, where
4 pods would need ~15.87 MVA against 15.79 available; 3 MW → `below-minimum` at 3.84 MW for one
pod. Input project never mutated.

**UI** (`workers/powerBudget.worker.ts`, `PowerPanel.tsx`, ko + en strings). The worker handles
solve AND apply, because `applyPowerBudgetProposal` rebuilds the chosen candidate and costs the
same again — the "not on the main thread" rule applies to the apply path too. Hall choice reuses
the store's existing `s.hallId` rather than adding a second notion of the current hall.

**The design doc is partly stale — do not follow D4 or D5 literally.** D4 says candidates come from
`createReferenceProject`; the 2026-09-21 decision ("사용자 프로젝트 존중") overrides it and the
implementation clones the user's project and grows it with `autoSizeHall(..., budgets: 'hold')`.
D5's "12–23 s per search" is superseded: a candidate measures 47–816 ms.

**Still open, deliberately.**
- **Open Questions 1–3** (default workload, capacity vs production PUE, the two gpus-per-MW
  numbers). They govern fields that are NOT in `PowerBudgetProposal` — it carries the admission
  arithmetic, the decomposition, gpus/capex, and no tokens or `timeToTrainDays`. They gate the
  headline, not this slice, which is why the core could ship without them.
- **Greenfield** ("맨땅의 부지에서 지어보기") is still NOT built; see the follow-up note above.
- **No web test covers the panel.** `apps/web` has no test for it, so the UI is verified by `tsc`
  and by `i18n-keys.test.ts` (24 tests, ko/en parity) only — not by a rendering test.

## DONE · Generator issues on the real generate path

**DONE 2026-09-22.** The diagnosis was narrower than this entry first assumed:
`GenerationReportCard` already rendered issues, but it was blocked twice over — it read
`analysis.issues` (the PROJECT analysis, which generator layout rows never reach) and its
`useMemo` filtered out `severity !== 'info'`, which is the severity both new generator notes use.

Fixed in three places: `finishGenerate` now carries `r.issues` into `genReport`; the card takes an
optional `genIssues` prop and renders the generator's own rows in their own block above the live
issue list; and the preview line's colour branch (`LayoutPanel.tsx`) gained a third arm so `info`
no longer renders in the warning colour. New key `autosize.report.genNotes` in en + ko.

This is what makes `layout-zone-support-empty-<hall>` (empty support HAC) and the vendor-busbar
`PW-01 / not-modelled` row actually reach a user who clicks Generate rather than only previews.

**What:** `AutoSizeResult.issues` (the generator's own layout issues) is surfaced only in the
Auto-size **preview** (`LayoutPanel.tsx:309` puts `issues: l.issues` on the preview object,
`:740` renders `previewOnly.issues`). The actual generate path, `finishGenerate`, uses only
`r.report` and a toast — it never shows `r.issues`.

**Why it matters now:** the 2026-09-21 empty-support-HAC fix emits
`layout-zone-support-empty-<hall>` at `severity: 'info'` to explain why no support HAC was
generated. A user who clicks Generate (rather than previewing) never sees that explanation.
Generator issues also do NOT reach `ProjectAnalysis.issues` — verified: the layout domain of
`analysis.issues` is empty while `AutoSizeResult.issues` carries the info — so there is no
second chance to see it in project validation.

**Also:** `LayoutPanel.tsx:740` colours issues `i.severity === 'error' ? danger : warn`, so an
`info` issue renders in the **warning** colour. Needs a third branch.

**Pros:** small, self-contained UI fix; makes an already-emitted explanation visible.
**Cons:** touches the generate path's result handling, which is on the undo path — verify the
toast and the report card still behave.

## PARTLY DONE · Racks that skip the shelf-based power checks

**What:** Selecting a vendor rack-scale platform (`nvidia-gb300-nvl72`, `-gb200-`, `-vr-`) drops
**PW-01, PW-02, PW-05, PW-06, PW-07, RK-01, RK-02** — the whole power and rack check family —
with no message at all. Measured 2026-09-21 on the same hall and profile:

| platform | checks | power | rack |
|---|---|---|---|
| `rackscale-liquid-72` (Generic, 97.35 kW) | 18 | 5 | 2 |
| `nvidia-gb300-nvl72` (136 kW) | 10 | **0** | **0** |

The generic rack reports real findings there: PW-01 **rack 97.4 kW vs 82.5 kW shelf N+1 capacity**,
RK-02 **1,371 kg vs the 1,400 kg frame limit**. The vendor rack at 136 kW says nothing.

**Cause (isolated by control experiment):** the TEMPLATE is irrelevant — swapping the platform
inside one template reproduces it exactly (generic 5+2 under both templates, NVIDIA 0+0 under
both). The catalog item simply declares no `rackPower` / `powerShelf`, so the checks have no
data to read.

**Do NOT fix by inheriting ORv3 HPR parameters.** `std-classification.ts` already maps GB300 to
`classId: 'rackscale-liquid-72'` but grades it `contributed-design` / `unverified` and notes that
inheritance by this generation is not verified. The GB200 note records a **1,400 A busbar** where
ORv3 HPR declares a 100 A IT connector and a 700 A shelf output connector, and the frames differ
(44.45 mm vs 48 mm pitch, 1.2 m vs 1.068 m deep). Applying HPR shelf limits would emit a finding
citing "ORv3 HPR 33 kW Power Shelf Rev 0.3" against a rack that does not use that shelf.

**Fix:** emit `not-modelled` instead of silence. That status already exists
(`standardsBasis.ts:19` `CheckStatus = 'finding' | 'pass' | 'not-modelled'`), PW-06 already uses
it, and both locales already carry `checkStatus.not-modelled`. No new concept needed.

**DONE 2026-09-21 for the vendor-busbar racks** (`engines/standardsChecks.ts`, at the
`if (!shelf || !shelves || !shelfKey)` bail): a `vendor-busbar` rack now emits one
`PW-01 / not-modelled` row naming the checks that did not run and why. Report-only — verified it
never becomes an `Issue`. Covered by `packages/core/test/standards-vendor-busbar.test.ts`.

**Deliberately NOT done — the other 20 silent platforms.** Measured: of the 29 platforms a template
offers, **24 get no power and no rack checks**. They split into two unrelated cases:
- **3 NVIDIA rack-scale** (`vendor-busbar`) — a real data gap, now reported. External research
  (NVL72 reference architecture "components"; DGX GB user guide "hardware") yields `slots` 6,
  `psuKW` 5.5, `shelfKW` 33 and `redundancy` N+N, but not `heightOU`, `ratedKWAtRedundancy`, the
  `[no-load, full-load]` output voltage pair, `outputConnector` amps or `acInputs` — all required
  by `ItemPowerShelf`. The GB300-specific DGX guide is a 404 and the GB200 safety / compliance
  pages carry no electrical ratings, so the figures found are GB200's and must not be inherited
  across generations. Rack power is published as 142 kW (GB300 RA) / ~120 kW (GB200 guide) against
  our 136 kW estimate — three numbers, at least two products. Reopen if an OEM datasheet
  (Supermicro / Dell / Lenovo) supplies the missing fields with per-field citations, which is the
  bar `pshelf-orv3-hpr-33kw` sets via `paramSources`.
- **21 nineteen-inch `ac-pdu` racks** — NOT a data gap. PW-01/02/05 check a DC busbar power shelf,
  which an AC-PDU rack does not have by design. A "not modelled" row there would wrongly imply
  missing data. If AC racks should be checked, that needs its own rules (rack PDU capacity,
  per-phase current), not these.

## DONE · Undeclared racks inherit the hall profile

**What:** `rackFormOf` falls back to the hall profile when an item declares no rack form
(`if (declared) return declared; return profile.rackForm`). `rackPowerOf` then derives a busbar
from that form and `shelfClassOf` hands it a shelf class, so `shelfBasisFor` — with no
`item.powerShelf` to overlay — returns the **pure ORv3 class values**.

Measured on `sambanova-sn40l-16`, a 10 kW RDU appliance that declares no rack form:

```
PW-02 [pass] basis=standard standardId=orv3-hpr-shelf-33kw@0.3
  "…(ORv3 HPR 33 kW Power Shelf Rev 0.3 기준, PW-02): SambaNova SN40L-16 rack (16 RDU, ~10 kW):
   셸프 출력 33 kW / 49 V = 673.5 A / 출력 커넥터 700 A."
```

That rack has no 33 kW shelf, no 49 V output and no 700 A connector. Every number is ORv3's, and a
real document is cited for it. PW-01 marks itself `basis=estimate`; PW-02 / PW-05 / PW-07 say
`basis=standard`.

**Exposure:** small but real — two catalog GPU racks declare no form (`sambanova-sn40l-16`,
`nvidia-groq3-lpx`); the mechanism is general to any undeclared rack.

**Partly DONE 2026-09-22.** `sambanova-sn40l-16` now declares `formFactor: { rack: 'eia-310-19' }`
(`catalog/seeds/std-classification.ts`), which its own data already implied four ways: 0.6 × 1.2 ×
2.0 m is exactly `rack-eia310-42u`, `power.voltageV` 415 with two AC feeds, `cooling.liquidFraction`
0, and the description says air-cooled. Verified: `rackPowerOf` → `ac-pdu`, `shelfClassOf` →
undefined, so the ORv3 attribution is gone and it joins the 19-inch racks that correctly get no
shelf checks.

`nvidia-groq3-lpx` was declared the same way and then REVERTED — it is 130 kW at
`liquidFraction` 0.9, a rack-scale liquid system, and its 0.6 × 1.2 × 2.3 dims are the `rack()`
helper's placeholder default, not measured; its own classification note says "physical values not
published". Declaring a 19-inch form for it would have invented the very data this file refuses to
invent elsewhere.

**DONE 2026-09-23 — the general mechanism.** Designed together with the vendor-busbar fix above, as
this entry asked. New `declaresRackIdentity(item)` (`engines/standardsChecks.ts`) is true when the
ITEM declares a rack form, a power interface or a power shelf. When it is false the shelf path is
skipped and the same `not-modelled` PW-01 row is emitted with its own reason. No standard is cited,
for the same reason as the vendor-busbar row: no document describes that rack.

The two fixes pull the same way, not opposite ways, once the line is drawn at **what the hall can
know**. The frame checks still inherit the profile — a rack does physically stand in whatever frame
the hall uses — but a power shelf is a component *inside* the rack, which the hall cannot determine.

Measured before the fix on a 10 kW rack declaring nothing, and now covered by
`packages/core/test/standards-undeclared-rack.test.ts` (7 tests):

| profile | rule | before | after |
|---|---|---|---|
| `orv3-hpr-liquid` | PW-02 | `pass` basis=**standard**, cites ORv3 HPR 33 kW Power Shelf Rev 0.3: "shelf output 33 kW / 49 V = 673.5 A vs output connector 700 A" | not emitted |
| `orv3-air-dhx` | PW-02 | **`finding`** basis=standard, cites ORv3 48V Power Output Connector Rev 2.0: "378.9 A vs output connector 360 A" | not emitted |
| both | PW-01 | shelf-based `pass` | one `not-modelled` row, no `standardId` |
| `eia-air` | — | no rows | unchanged (AC-PDU has no DC shelf by design) |

The second row is the one that mattered: a **false finding** — it became an Issue — built entirely
from profile defaults and cited against a real document, for a rack with no declared shelf at all.

Exposure now closed for `nvidia-groq3-lpx` (the one remaining catalog rack declaring nothing) and
for any user-added rack, which was the general case this entry was about.

## DONE · No template or compute rack for the plain `orv3` rack form

**What:** `orv3` (21-inch OU, 48 V busbar, non-HPR) has a standards preset (`orv3-air-dhx`), a
rack model (`rack-orv3`), a power shelf (`pshelf-orv3-18kw`), a purpose-built door heat exchanger
(`rdhx-door-orv3`, "21-inch OU rack") and a live CL-11 check — but **zero layout templates and
zero placeable compute racks**. The only catalog item declaring the form is the empty rack model
(`category: 'other'`, `placeable: false`). A user who selects the `orv3-air-dhx` profile cannot
build the pod it describes.

**Why it is cheap and defensible:** every supporting part exists and is open-spec, so this is not
inventing a vendor product (unlike a 21-inch OU AMD rack, which AMD has never published).
`SHELF_BASIS['orv3-18kw']` is complete, so a new pod would be **fully checked** — the opposite of
the vendor-rack hole above. Compose a rack from `node-ubb8-oam-air` (or `node-ubb8-sxm`) on
`rack-orv3` (`supportsMixedPitch: true`) plus two 18 kW shelves, then add the template.

**Sizing note:** 2 shelves × 15 kW at N+1 = **30 kW per rack**, which is exactly the
`rdhx-door-orv3` rating — the set was designed together. PW-02 computes shelf current as
18 kW / 47.5 V = **379 A** against a **360 A** still-air connector rating (500 A at ≥ 300 LFM), so
a full-power shelf carries an airflow condition.

**Blocked by / needs:** the exact-array assertions (`STANDARD_IDS` and the `LAYOUT_TEMPLATES` id
list) must be updated with the new template.

**DONE 2026-09-23.** Two additions, no invented vendor product:

- `ubb8-oam-air-orv3-4x` (`catalog/seeds/std-compute-network.ts`) — 4 × `node-ubb8-oam-air` on
  `rack-orv3` with 2 × 18 kW shelves and 2 battery shelves. **38 of 44 units**, **27.2 kW**.
- `std-orv3-air-dhx-du` (`layout/templates/index.ts`) — 2 × 10 racks, `containment: 'none'`,
  V1 aisles, `cdu-inrack-rpu`, new `ACCEPTS_ORV3_AIR` slot rule.

The 30 kW interlock this entry predicted holds, and is now asserted
(`packages/core/test/templates-orv3-air.test.ts`, 8 tests): PW-01 limit **2 × 15 = 30 kW** against
27.2 kW, which is exactly the `rdhx-door-orv3` rating. The rack is **fully checked**, the opposite of
the vendor-rack hole above.

The PW-02 caveat is real and kept visible rather than tuned away: a full 18 kW shelf draws
18 kW / 47.5 V = **378.9 A against a 360 A still-air connector**, and passes at limit 500 A only with
`shelfAirflowLFM` ≥ 300. Both branches are asserted, and the template notes say so.

**Containment is `none` on purpose.** `PodTemplate.containment` accepts only
`hot-aisle | cold-aisle | none` (`layout/generate.ts:46`) — the `'rdhx'` value in `types.ts:1137` is
a facility white-space attribute, a different field. Rear doors remove heat at the rack, which is the
reason to deploy them, so there is no aisle to contain.

**Known limitation, stated in the template notes:** the layout generator never writes
`meta.rdhxDoorKW` — only `engines/coolingTopology.ts:523` does, when the user applies the rack-door
topology from the Cooling panel. So the template lays out the racks; it does not attach the doors.

One stale test expectation was updated rather than worked around: `templates-standard.test.ts` had
`expect(templateIdForPreset('orv3-air-dhx')).toBe(DEFAULT_TEMPLATE_ID)` — the fallback that existed
*because* this gap existed. The test is named "every preset maps to a standard template"; for this
preset that is only true now.
