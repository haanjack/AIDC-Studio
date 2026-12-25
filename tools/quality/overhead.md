# Overhead routing checks

Run `npm run quality:overhead` for the regression tests. They include displaced and missing fittings, a lead crossing the GB300 cover, a missing support, and tray-to-rack continuity across six GPU layouts.

For a full scan of the same six example halls, run the following command. It writes one JSON file per hall and a support-review.csv file sorted by span length.

```sh
npm run quality:overhead:matrix -- --require-supported --out /tmp/aidc-overhead
```

To inspect one saved project or reproduce a finding, run

```sh
npm run --silent quality:cable-guides -- --project design.json --hall hall-a --require-clear
npm run --silent quality:cable-guides -- --gpu gb300-nvl72 --count 144 --require-clear
```

Use an unwrapped project JSON. Without a hall ID the first hall is inspected. Add `--rack <id>` to inspect a selected rack. The additional panel check covers visible port leads on front-end network racks.

- **FAIL** indicates a missing guide end, omitted or blocked route, pipe or roof issue, frame collision, or inspection failure. The matrix enables `--require-clear`, which also fails on jacket and hardware overlaps.
- **REVIEW** flags level spans longer than 375 mm where the underside of the bundle has no direct support within 3 mm at 10 mm sampling intervals. A cable can bear on another run only when the jacket surfaces are within 0.5 mm, the contact is underneath, and the lower run is supported there. The scan follows support through successive layers. An ungrounded stack cannot support itself. With `--require-supported`, unresolved spans in either the application or the independent triangle check fail the run.
- **PASS** means the enabled checks found no issues in the displayed samples.

The detailed 3D viewer settles each sampled run against the ladder and the runs beneath it. It preserves the two guide slots, limits changes in slope near crossings, and checks individual jackets against their neighbours and the frame. The ladder stays flat, with open bays for the rack drops and risers. There are no custom clips or stepped blocks between the rungs and the jackets. The cabling status lists the remaining count and first affected run if a span still lacks support. The schematic line overview skips this work. The adjustment changes only the displayed paths and leaves the saved project and cable schedule intact.

In the JSON report, `automaticSupport.review` records spans that need a contact check after routing. `stacked` means all gaps are supported through other runs, `partial` retains at least one long gap, and `free` has no verified contact. `remaining` lists unresolved locations. `supportReview` and `supportWarnings` repeat the checks on the rendered mesh using the same contact rules.

Pipe and support locations use hall coordinates in metres with Z up. Jacket pair examples use viewer coordinates with Y up and negative Z along the hall's Y axis. Distances and penetration depths marked mm are millimetres.

The scan reads the rendered jacket geometry, including same-run pairs, and uses a 5 µm tolerance for pair overlap. It checks all tray runs, full front-end branches and the upper 475 mm of other drops. It cannot establish individual patch mappings inside a covered manager. Only GB300 roof checks load the exterior GLB. Other cabinets use planning bounds. These checks do not calculate sag or certify load capacity.
