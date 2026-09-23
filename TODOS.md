# TODOS

Open work only. Finished items are removed — their reasoning lives in the commit that closed
them, not here. **OPEN** — not started. **PARTLY DONE** — one case fixed, the rest still open,
and the body says which.

## OPEN · An AC rack is reported but never checked

**What is missing:** no rule checks a nineteen-inch AC rack. `PW-11` says the DC shelf rules do
not apply to one and names what would enable a real check; it checks nothing itself. 21 of the 29
platforms a template offers are AC racks, so this is the largest remaining hole in coverage.

**Catalog data comes first.** Nothing declares `rackPower.pduRatingA` / `pduCount` / `pduPhases` —
the fields exist, no item sets them — and no 19-inch rack PDU is modelled. `composeRack` already
accepts `pdu?: { count, ratingKW, rackUnits?, capexUSD? }`, unused by every seed.

**Do not fill those ratings from nothing.** EIA-310 is recorded in the catalog as a paid standard
that was not read, so it cannot supply AC limits. Inventing a PDU rating is the same act this
project refused for the vendor shelves below.

**The basis for the rule, once a rating exists:** the continuous-load derating the codebase
already cites — NEC 80 % / IEC 1.0 in `powerPaths.ts continuousLimitRule`, and `whipNecA` /
`whipIecA` in `SHELF_BASIS`.

**Note for whoever adds it:** PW-01 through PW-11 are taken, and `ruleId` is a plain `string`
(`types.ts:1104`), not a union — nothing registers or validates a new id, so a new rule must be
kept consistent by hand.

## OPEN · Vendor rack-scale shelf data is not published

**Blocked on data, not on work.** Three NVIDIA rack-scale platforms declare no power shelf, so the
shelf checks cannot run against them. Research yields `slots` 6, `psuKW` 5.5, `shelfKW` 33 and
`redundancy` N+N, but not `heightOU`, `ratedKWAtRedundancy`, the `[no-load, full-load]` output
voltage pair, `outputConnector` amps or `acInputs` — all required by `ItemPowerShelf`. The
GB300-specific DGX guide is a 404 and the GB200 safety / compliance pages carry no electrical
ratings, so the figures found are GB200's and must not be inherited across generations. Rack power
is published as 142 kW (GB300 RA) and ~120 kW (GB200 guide) against our 136 kW estimate — three
numbers, at least two products.

**Do NOT close this by inheriting ORv3 HPR parameters.** The GB200 note records a 1,400 A busbar
where ORv3 HPR declares a 100 A IT connector and a 700 A shelf output connector, and the frames
differ (44.45 mm vs 48 mm pitch, 1.2 m vs 1.068 m deep). Applying HPR shelf limits would emit a
finding citing "ORv3 HPR 33 kW Power Shelf Rev 0.3" against a rack that does not use that shelf.

**Reopen when** an OEM datasheet (Supermicro / Dell / Lenovo) supplies the missing fields with
per-field citations — the bar `pshelf-orv3-hpr-33kw` sets via `paramSources`.
