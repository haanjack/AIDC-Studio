# TODOS

Open work only. Finished items are removed — their reasoning lives in the commit that closed
them, not here. **OPEN** — not started. **PARTLY DONE** — one case fixed, the rest still open,
and the body says which.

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

## PARTLY DONE · No AC-side power rules for 19-inch racks

**The gap:** of the 29 platforms a template offers, 24 get no power and no rack rows, and **21 of
them are nineteen-inch `ac-pdu` racks**. The DC shelf rules genuinely do not apply to them —
PW-01 / PW-02 / PW-05 judge a DC busbar power shelf, which an AC rack has none of by design — but
saying nothing reads as "checked and clean".

**DONE 2026-09-23 — two of the three gaps.**

- **The silence.** A declared AC compute rack now emits one `PW-11 / not-modelled` row naming the
  checks that do not apply and why. No standard is cited: EIA-310 is recorded in the catalog as a
  paid standard that was not read (only its unit pitch is used), so nothing describes an AC rack's
  limits. Report-only, never an `Issue`. Covered by `packages/core/test/standards-ac-racks.test.ts`.
- **The model field.** `ItemRackPower` (`standards/types.ts`) gained optional `pduRatingA`,
  `pduCount` and `pduPhases`. Every other optional on that type is busbar-side, so before this an
  AC rack had nowhere to declare what feeds it.

**Two decisions worth keeping.**

- The row is gated to `item.category === 'gpu-rack'`, matching the RK-01 not-modelled row. Measured:
  without that gate a generated hall went from 1 row to 4, because its storage, CPU, management and
  network racks are AC too — noise that says nothing about a platform choice.
- It is gated on the ITEM declaring AC, not on the hall profile (`!inheritedIdentity`). A rack that
  declares nothing is AC only because the profile says so, and the hall does not decide what a rack
  is. Same line drawn for the shelf path.

**Still open — the third gap, which is the actual checking.**

- **No AC rule exists.** `PW-11` reports that nothing was checked; it does not check anything.
- **No catalog data.** No item declares the new fields yet, and no 19-inch rack PDU is modelled.
  `composeRack` already accepts `pdu?: { count, ratingKW, rackUnits?, capexUSD? }`, unused by every
  seed.
- **The basis for a real rule** is the continuous-load derating the codebase already cites — NEC 80 %
  / IEC 1.0 in `powerPaths.ts continuousLimitRule`, and `whipNecA` / `whipIecA` in `SHELF_BASIS`. It
  derates a rating that has to exist first, so catalog data comes before the rule.
- **Note for whoever adds it:** PW-01 through PW-10 were already taken, and `ruleId` is a plain
  `string` (`types.ts:1104`), not a union — nothing registers or validates a new id, so a new rule
  must be kept consistent by hand.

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
