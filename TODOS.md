# TODOS

Open work only. Finished items are removed — their reasoning lives in the commit that closed
them, not here. **OPEN** — not started. **PARTLY DONE** — one case fixed, the rest still open,
and the body says which.

## OPEN · The solver reports no tokens and no training time

**What:** `PowerBudgetProposal` carries the admission arithmetic, the power decomposition, and
gpus / capex — and nothing about what the compute produces. The design doc's own Success Criteria
ask for `timeToTrainDays` for a named workload. The shipped core does not have it.

**Why it matters:** "megawatts in, tokens out" is the product's stated claim. Today the solver
answers the megawatts half only.

**Blocked on Open Questions 1–3** (`docs/designs/power-budget-solver.md`). These are the
function's signature and they are product decisions, not implementation details:

1. **Default workload.** The reference project ships `wl-pretrain-405b` (gpuShare 0.8) and
   `wl-infer-moe` (0.2) with no `presetId`; pretrain returns `timeToTrainDays` 308.857 and
   `tokensPerSec` 612,490.2 at the default 4 pods. Confirm as the default, and decide what the
   solver returns when a project carries no workload at all.
2. **Capacity or production — and whose power?** `WorkloadAnalysis.tokensPerKWh`
   (`workload.ts:250`) divides by the **annual** `pue`, which is correct for an energy figure,
   while design PUE is correct for sizing against a peak budget. Reconciling them to one number
   makes one of them wrong. Decide which the headline reports. Separately, `tokensPerKWh`
   multiplies a per-workload `avgPowerKW` by a facility-wide PUE ratio, which under `gpuShare`
   0.8 / 0.2 is an allocation assumption, not an identity.
3. **Two gpus-per-MW numbers.** Max-Q publishes `gpusPerMWStatic` / `gpusPerMWDynamic` at rack
   level; the solver's figure is facility level and includes mechanical and losses. They will not
   agree, and publishing both without saying which is which invites the wrong comparison.

## OPEN · Greenfield: solving on an empty site

**What:** v1 searches by cloning the user's project and growing one hall
(`autoSizeHall(clone, hallId, { pods, budgets: 'hold' })`). Solving from bare land was explicitly
wanted ("맨땅의 부지에서 지어보기") and is NOT built.

**Needs its own candidate builder.** `createReferenceProject` cannot inherit caller settings —
`ReferenceOptions` (`layout/reference.ts:8-23`) carries no climate, power, cooling, pricing or
feed fields, so a greenfield candidate would silently ignore everything the user configured.

**Also unresolved here:** `PowerBudgetOptions.hallId` is required because multi-hall defaulting
was never decided. A greenfield project has no hall to name, so this decision cannot be deferred
any further in that path.

## OPEN · No test covers the Power panel

**What:** `apps/web` has no test for `PowerBudgetCard` or the panel around it. The UI is verified
by `tsc` and by `apps/server/test/i18n-keys.test.ts` (ko/en key, prefix and placeholder parity)
only. Nothing exercises the worker round trip, the result-kind branches (`below-minimum`,
`above-range`, `no-fit`, `no-feeds`), the staleness guard, or apply.

**The shape of the risk:** the solver core has 13 tests, so the arithmetic is covered. What is
uncovered is the wiring — which is exactly where the `Omit`-over-a-union defect lived. `tsc`
caught that one; a defect in branch selection or in the staleness guard would have no such net.

## OPEN · No AC-side power rules for 19-inch racks

**What:** of the 29 platforms a template offers, 24 get no power and no rack checks. **21 of them
are nineteen-inch `ac-pdu` racks.** PW-01 / PW-02 / PW-05 check a DC busbar power shelf, which an
AC-PDU rack does not have by design, so a `not-modelled` row there would wrongly imply missing
data — which is why they were left alone when the vendor-busbar case was fixed.

**Corrected 2026-09-23.** This entry first said the gap was "NOT a data gap", only missing rules.
That is half wrong, and measuring it before starting is what caught it. It is three gaps:

- **No rules.** Nothing checks an AC rack today.
- **No model field.** `ItemRackPower` (`standards/types.ts:149`) is
  `{ interface, nominalV, rangeV, busbarRatingA?, busbarRatingKW?, busbarCooling?, itConnectorA? }`
  — every optional field is busbar-side. There is nowhere to put a PDU rating, a phase count or a
  breaker size.
- **No catalog data.** No 19-inch rack PDU is modelled anywhere. `composeRack` already accepts a
  `pdu?: { count, ratingKW, rackUnits?, capexUSD? }` option, but no seed uses it, so every composed
  19-inch rack has zero PDU information.

**What the racks do declare:** `rack-eia310-42u` / `-48u` / `rack-48u-800x1200` carry
`rackPower: { interface: 'ac-pdu', nominalV: 415, rangeV: [380, 440] }`, and `paramSources.rackPower`
grades it `E(...)` — an estimate, "AC rack PDU class; voltage from the site power profile".

**The basis problem.** EIA-310 is a paid standard and the catalog records it as
`std('eia-310@e', ..., 'estimate', { note: 'paid standard, not read; only the unit pitch is used' })`.
It cannot supply AC limits. What CAN: the codebase already cites continuous-load rules — NEC 80 % /
IEC 1.0 in `powerPaths.ts continuousLimitRule`, and `whipNecA` / `whipIecA` in `SHELF_BASIS`. That is
a defensible anchor for per-phase continuous current, but the PDU rating it derates must first exist
as catalog data.

**Size, honestly:** model field + catalog PDU data + new PW rule ids. Not the cheap self-contained
win the first version of this entry implied.

**Why it still matters:** it is the largest remaining hole in standards coverage, 21 of 29 platforms.

## PARTLY DONE · Vendor rack-scale racks have no published shelf data

**Done:** a `vendor-busbar` rack now emits one `PW-01 / not-modelled` row naming the checks that
did not run and why (`engines/standardsChecks.ts`), covered by
`packages/core/test/standards-vendor-busbar.test.ts`.

**Still open — the data itself.** 3 NVIDIA rack-scale platforms. External research (NVL72
reference architecture "components"; DGX GB user guide "hardware") yields `slots` 6, `psuKW` 5.5,
`shelfKW` 33 and `redundancy` N+N, but not `heightOU`, `ratedKWAtRedundancy`, the
`[no-load, full-load]` output voltage pair, `outputConnector` amps or `acInputs` — all required by
`ItemPowerShelf`. The GB300-specific DGX guide is a 404 and the GB200 safety / compliance pages
carry no electrical ratings, so the figures found are GB200's and must not be inherited across
generations. Rack power is published as 142 kW (GB300 RA) and ~120 kW (GB200 guide) against our
136 kW estimate — three numbers, at least two products.

**Do NOT close this by inheriting ORv3 HPR parameters.** The GB200 note records a 1,400 A busbar
where ORv3 HPR declares a 100 A IT connector and a 700 A shelf output connector, and the frames
differ (44.45 mm vs 48 mm pitch, 1.2 m vs 1.068 m deep). Applying HPR shelf limits would emit a
finding citing "ORv3 HPR 33 kW Power Shelf Rev 0.3" against a rack that does not use that shelf.

**Reopen when** an OEM datasheet (Supermicro / Dell / Lenovo) supplies the missing fields with
per-field citations — the bar `pshelf-orv3-hpr-33kw` sets via `paramSources`.
