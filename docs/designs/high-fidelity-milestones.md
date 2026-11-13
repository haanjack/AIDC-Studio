# High-fidelity digital twin delivery

The user subsequently required Unreal runtime integration and comparison with the reference videos.
M0–M7 below remain the completed Three.js/Blender foundation. The overall extended delivery is active
and now follows the user's selected royalty-free Godot route in
[Godot milestones](godot-fidelity-milestones.md). It is not complete without actual native-engine
execution, app integration, quality profiles and reference-shot acceptance evidence.

Owner: coding agent, working toward the user's requested completion target.
Started: 2026-11-13. This ledger records implementation and evidence, not just intentions.

## Completion criteria

1. Generic racks, server chassis, tray/support/cable assemblies and representative cooling/power
   equipment remain detailed at inspection distance, preserve engineering dimensions and export with
   portable PBR materials. Performance and presentation profiles both work.
2. One reference rack row and its aisle can be inspected in the browser and exported. The same scene
   has an actually executed Blender Cycles reference render, with resolution, device and render settings
   recorded. Syntax-only checks do not count as a renderer validation.
3. The application's high-quality view and image/export controls work through the normal UI, with
   visible quality/fallback state and a tested route for downstream renderers. Unreal/Omniverse live
   integration, if included, must be exercised against a real runtime before being called complete.
4. Airflow tracers follow actual solver fields with interpolation, bounded integration and solid-cell
   collision checks. Pause, playback speed and particle density are controllable. Illustrative paths,
   CFD tracers and contaminant-particle physics are labelled distinctly.
5. What-if runs preserve the baseline, capture their exact inputs and solver version, reject stale
   results, and compare actual solved metrics/fields. At least load, supply temperature, containment
   and cooling-loss cases are exercised on a small aisle.
6. Relevant automated checks and browser/renderer smoke tests pass. Each independently reviewable
   milestone has its own commit; user changes and unrelated deletions are excluded.

## Milestones

| ID | Deliverable | Required evidence | State |
| --- | --- | --- | --- |
| M0 | Delivery ledger and protected verification environment | Scope reviewed; baseline/deletions recorded; whitespace check | Complete — `49aae6d` |
| M1 | First portable rack/server/ladder-tray assets and graphics presets | Geometry/port/envelope tests, settings/i18n checks, web types/build, browser images and GLB | Complete — `6ce8d66` |
| M2 | Expanded modular infrastructure and service detail | Dimensional/budget tests; close-up visual checks; portable export | Complete — `984a79e` |
| M3 | Blender reference render and repeatable asset handoff | Actual Cycles render, GLB import/material checks, recorded settings and artifacts | Complete — `9f0176d` plus M3a fix |
| M3a | Preserve immutable render inputs and acceptance captures | Replacement/corruption regression tests; rerender and verify preserved source hash | Complete — `b459677` |
| M4 | Normal-UI quality/export workflow | Browser interaction tests including native 3D modal; profile and export checks | Complete — `6bc5bce` |
| M5a | Numerical tracer integration core | Analytic flow, single-cell, high-speed wall and corner collision tests | Complete — `2510dc1` |
| M5 | Solver-driven airflow playback | Real solved-field browser playback; controls and trail tests | Complete — `8f6bc95` |
| M6a | Immutable experiment contract and cooling outage boundaries | Fingerprint/cancel/stale tests; five actual solver runs | Complete — `c05924e` |
| M6 | Reproducible what-if experiments | Immutable/stale/cancel tests; actual baseline and alternative solves; comparison UI | Complete — `ff2529b` |
| M7 | Integrated regression, documentation and delivery | Focused regression suite, production build, browser/renderer acceptance captures | Complete — acceptance commit containing this ledger |

Milestones may be split when a smaller change can be verified and committed independently. A failed
check is fixed before the milestone is marked complete. Tests are broadened when changes or failures
justify it, rather than repeating unrelated suites. No push, publication or external deployment is
implied by local commits.

## Starting state and verification boundary

- Starting HEAD: `07c9415` (`Merge pull request #14 from haanjack/docs/user-manual`).
- The working tree already had 300 tracked deletions, mostly core/catalog, thermal engine and tools,
  plus an unrelated untracked `alt-tab-switcher/` directory. The user confirmed that the deletions were
  unintended and explicitly authorized restoration. Restored exactly the deleted paths from the
  repository index; existing modified files and the unrelated directory were preserved.
- Node was not on PATH. A portable Node 22.22.0 runtime and isolated dependencies are in ignored
  `_workspace/graphics-tools/`. No global runtime installation was performed.
- Initial verification used ignored `_workspace/graphics-check/`: archive the tracked HEAD, then
  overlay existing working-tree files. Missing tracked files therefore come from HEAD **only in this
  verification copy**. Its passing checks are not an original-worktree build. Following the authorized
  restoration, rerun the milestone checks against the actual working tree before committing M1.
- The first-pass browser review generated `_workspace/graphics-review/{aisle,server,tray}.png` and
  `reference-aisle.glb` (~52.4 MB). GLB contained 99 meshes, 93 materials and 24 images; browser errors
  were empty. Headless frame rates are diagnostic, not a product performance guarantee.
- Mac hardware and Unreal are not present in this environment. Do not claim their runtime validation.

## Evidence log

### M0 — scope and baseline

- Reviewed the existing working tree and staged index; index was empty.
- Confirmed that previous first-pass source changes belong to this task and are separable from the
  300 pre-existing deletions.
- Restored those 300 deletions after the user's explicit confirmation; no deletions remain.

### M1 — first asset pass

- Seven relevant test files: **83 passed** (geometry/portable assets, existing ventilation and service
  relief, settings, localization, and scene/mesh dimensional parity).
- Web TypeScript check and production build passed in the isolated verification copy.
- Real Chrome/WebGL smoke test exercised aisle/server/tray camera presets, quality switching and GLB
  export. Fixed discovered geometry-index merging, normal-map export and camera-occlusion defects.
- Blender handoff script has passed Python syntax checks; its actual renderer validation belongs to M3.
- Repeated all seven test files against the restored original working tree: **83 passed**. The full
  repository `typecheck` and web production build also passed there.
- Repeated the Chrome asset review/export smoke test against the original-worktree production build
  at port 5179: no browser errors; portable GLB and all three review images generated successfully.

### M2 — modular services and basket elbow

- Added generic CDU, CRAH/fan-wall and UPS/power cabinet models with hollow cases, service latches,
  recessed controls, geometric grilles and cooler fan apertures/guards/blades. Detailed project views
  select these assets while retaining the catalog dimensions and analytic tint behavior.
- Added a portable open wire-basket elbow, support and representative round cable jackets in the
  reference scene. Vertical basket runs are explicitly rejected by the horizontal asset generator.
- Service models have at most 16 material buckets and 80k triangles in the tested dimensions; basket
  geometry has a tested 150k triangle ceiling. Model-owned materials have explicit disposal ownership.
- Four relevant test files: **46 passed**. Web types and production build passed.
- Chrome exercised five camera views, quality switching and GLB export with no browser errors.
  Visually checked service cabinet apertures and the open basket/cable bend. Export: 144 meshes,
  134 materials, 24 images, approximately 58.6 MB.

### M3 — reproducible Cycles handoff

- Added GLB-embedded review recipes carrying the actual orbit camera, vertical FOV, canvas dimensions,
  quality and named inspection views. Blender validates the contract and uses the recorded camera.
- Corrected Blender's default horizontal sensor fitting to match Three.js's vertical FOV; the old
  camera silently cropped the reference aisle. Added source-hash/render-setting sidecar reports.
- Downloaded official Blender 4.5.3 LTS portable build and verified its published SHA256 before use.
  No system-wide installation was performed. Used an isolated Blender resource directory.
- Executed CPU Cycles at **1785 × 1500, 128 samples, AgX**, producing `cycles-aisle.png` and a packed
  `.blend`. Actual import/render/report took **74.746 s**; imported scene contained 294 mesh objects,
  1,591,288 triangles, 134 materials and 25 images. Visually inspected the generated image.
- Artifacts and detailed render metadata are in ignored `_workspace/graphics-review/`.
- Added Python container/camera contract tests, a TypeScript review-recipe test, and the tracked
  `npm run quality:assets` browser acceptance tool. Runtime Mac/Metal and Unreal remain untested.
- Python contract tests (2), review-recipe test (1), web type check, production build and the tracked
  browser acceptance command passed. A second actual Cycles server close-up rendered at 1536 × 1024,
  64 samples; generated images were visually inspected. A final hash cross-check exposed that a later
  browser run had overwritten the latest GLB; M3 is not complete until the M3a provenance fix passes.

### M3a — immutable inputs

- Blender now snapshots source bytes under their full SHA256 **before** validation/import, and records
  the preserved path. Import and render use that file even if the latest browser export is replaced.
- Browser acceptance captures and reports have per-run directories; their GLB reference points to a
  content-addressed immutable input. Existing snapshots are verified before reuse.
- Three Python tests passed, including replacement of a latest export and corruption detection. The
  browser acceptance command passed without errors. Re-executed the 1785 × 1500 / 128-sample Cycles
  render and verified the recorded SHA256 against the preserved input snapshot.

### M4 — normal project workflow

- Graphics settings report the current view's actual DPR, GPU, frame rate, geometry counters and any
  reduced-effects compatibility mode. Viewer activity resets on mount/unmount.
- Added a real-server/browser acceptance tool using an isolated project store. It opens a saved
  project through Home, opens the native 3D dialog, changes graphics in its top layer, saves PNG/GLB,
  closes the view, and verifies that the stored project remains byte-for-byte equivalent as JSON.
- That test exposed a real GLB export failure (`RangeError: Invalid string length`): equipment kept
  geometry/material bookkeeping in serialized `userData`. Moved this bookkeeping to a WeakMap and
  asserted that renderer internals no longer appear in GLB extras.
- Browser acceptance passed without errors; generated a 2157 × 1512 project image and a valid GLB.
  Settings/i18n tests passed (48 tests), with further affected rack/export regression checks run before
  the milestone commit. Web type checks and production build passed.

### M5a — numerical airflow tracer core

- Added cell-centred trilinear velocity sampling with solid-neighbour exclusion, midpoint RK2
  integration, quarter-cell substeps and an explicit work budget.
- Conservative voxel traversal prevents both fast wall tunnelling and diagonal corner penetration.
  Invalid fields and zero playback time never fabricate motion. Inner loops share scratch arrays.
- Five analytic/boundary tests passed: single-cell dimensions, spatially varying exponential flow,
  a high-speed one-cell wall, diagonal corner contact, and invalid/paused/budget-limited motion.

### M5 — solved-field playback

- Replaced extrapolated streaks with deterministic position histories; only traversable trail segments
  are drawn. Solver snapshots refresh velocity and seed pools without discarding GPU buffers.
- Added persisted pause, speed (0.25–4×) and density (4k/10k/20k) controls. Missing velocity never
  generates a substitute field. Solver, supplied and illustrative test fields have explicit labels;
  design arrows are independently selectable. These are massless tracers, not contaminant physics.
- Four affected test files passed (**46 tests**), including deterministic histories, wall checks,
  field updates, zero/invalid fields and playback limits. Web types and production build passed.
- `quality:flow` executed the production UI and actual thermal worker. The 100-step coarse test took
  2.4 s and correctly reported **not converged**; it is playback validation, not accuracy acceptance.
  Confirmed no-field state, actual-field source, movement, pause while frames continue, resume,
  density and speed changes. No browser errors or GL errors. Inspected the saved tracer image.

### M6a — experiment inputs and outage semantics

- Captures frozen project/options/effective-catalog inputs, a declared solver version and canonical
  SHA256. Context checks cover the case builder's inputs without invalidating on saved result
  snapshots or timestamps. Captured catalogs can be reloaded without registry-origin hash drift.
- Added baseline, per-rack load +20% (including explicit overrides and network-rack duty), supply
  +2 °C, containment removal and a specifically identified room-cooler outage. Unavailable cases
  remain explicit. Cancelling or invalidating a session rejects late results and pending runs.
- A failed room cooler retains its cabinet/duct geometry but supplies no cooling or airflow. An
  outage of the final real unit cannot trigger the cropped-region unlimited virtual-cooling fallback.
- Six tests passed, including five real solver runs at 0.5 m / 100 steps, input immutability, load
  effects, supply-temperature effects, containment field changes and cooler identity/count. These
  short runs test semantics; convergence remains a separate reported result. Thermal types passed.

### M6 — comparison UI and replay

- Cooling now runs baseline + four alternatives in isolated workers, compares actual inlet/heat/
  heat-balance/cooler metrics, switches completed fields in the same 3D camera and downloads exact
  inputs with full fields. Stale fields cannot be selected. Stopping terminates the active worker.
- Normal single runs also invalidate fields on design/options/catalog changes, reject late responses
  and errors, and save scenario summaries only from cloned completed inputs/results.
- Exposed solver MAC face flags so tracers respect thin containment walls as well as solid cells.
  This closes the boundary case discovered in M6a. Solver/result contract revision is now
  `cfd-lite/2026-11-13.2`.
- Affected numerical, history, experiment, localization and lifecycle tests passed (**62 tests**).
  Web types and production build passed. Full repository types are checked before commit.
- Production Chrome acceptance executed all five cases at 0.5 m / up to 600 steps. All converged:
  baseline 27.677 °C (285 steps), load +20% 27.663 °C (401), supply +2 °C 29.670 °C (407),
  containment removed 36.383 °C (204), one cooler stopped 30.771 °C (172). Heat imbalance was
  1.1–2.5%. Load-case fan scaling can offset inlet rise; no monotonic temperature result was invented.
- Browser acceptance verified exact input hashes, complete downloaded fields, fixed comparison
  camera, unchanged in-memory and stored designs, stale selection rejection and cancellation.
  No browser errors. Images and JSON: `_workspace/experiments-review/2026-11-13T01-50-26-676Z/`.
- Download/replay command executed the baseline again: same step count and exactly zero maximum
  inlet difference. These are coarse model comparisons, not a calibrated facility prediction or
  a transient failure/contaminant simulation.

### M7 — integrated verification

- Full repository type check passed. Production build passed (the existing large-chunk advisory
  remains). Python Blender contract tests: 3 passed.
- Full 172-file Vitest run: 1,452 passed, 7 skipped, 2 failed. Resolved both failures with scoped
  checks: the publication wording scan now excludes root-only ignored `_workspace/` tool/cache
  content while retaining source/public-document coverage (10 passed, 1 skipped). The folder-picker
  home-directory test required access outside the execution sandbox (8 passed there); application
  folder-browsing behavior was unchanged. Combined verified outcome: 1,454 passed, 7 skipped.
  Existing drawing-golden tests also report input-mismatch comparison skips; their snapshots were
  not regenerated to manufacture coverage for unrelated drawings work.
- Repeated the production asset review at `ff2529b`: five camera views, all quality presets,
  original PBR images and 58,607,676-byte portable GLB, no browser errors. Captures/report:
  `_workspace/graphics-review/runs/2026-11-13T03-51-12-105Z/`.
- Repeated normal project graphics/PNG/GLB acceptance: no errors, design unchanged, 2157 × 1512
  PNG. Report: `_workspace/workspace-review/2026-11-13T03-52-52-791Z/`. Executed the real plain
  renderer and verified its visible compatibility notice with `quality:workspace -- --channel chrome
  --plain`: no browser/GL errors, actual fxLevel 2, PNG/GLB export and unchanged design. Report:
  `_workspace/workspace-review/2026-11-13T04-43-10-454Z/`.
- Repeated actual-worker tracer playback after lifecycle/boundary integration: missing-field prompt,
  solver-source label, moving/paused/resumed particles, density and speed controls, no browser/GL
  errors. Report: `_workspace/flow-review/2026-11-13T03-54-10-912Z/`.
- Replay now checks the complete temperature and velocity fields, solid mask and all blocked-face
  arrays, not only one inlet metric. Replayed the successful browser bundle's baseline: **zero
  difference in every compared array**, same 285 steps and max inlet; exact input hash verified.
- Executed a final Cycles render of the latest browser GLB: **1785 × 1500, 128 samples, CPU,
  Blender 4.5.3 LTS, AgX, 77.662 s**. Verified the preserved input hash against the browser export,
  actual camera against its recipe, and PNG dimensions against metadata. Visually inspected
  `final-cycles-aisle.png`; packed scene is `final-reference-aisle.blend` under
  `_workspace/graphics-review/`. Input SHA256:
  `dfb428d5dfc6db8a451df45dd6b076fce9e766f2412e2dd3edb825283cedd8db`.
- Added a Korean workflow guide linked from README, including graphics controls, inspection views,
  Blender commands, what-if retention/replay and renderer/platform boundaries. Official macOS,
  Metal and Pixel Streaming documentation was checked; no Mac or Unreal runtime is claimed.

## Completion audit

| Requirement | Inspected evidence | Outcome |
| --- | --- | --- |
| Detailed portable assets and scalable graphics | Asset geometry/envelope/material tests; five final Chrome inspection views and three presets; GLB PBR image/material checks | Verified for the generic rack/server/tray/cable/support and representative service assets |
| Reference row and aisle in browser and actual offline renderer | Latest GLB SHA256, recipe camera, Cycles execution/report, final PNG visual inspection and packed `.blend` | Verified on Windows CPU Cycles; 1785 × 1500 / 128 samples |
| Normal UI, graphics state and image/model export | Production project browser acceptance, native-dialog settings, actual DPR/GPU, normal and plain render paths, PNG/GLB and unchanged stored project | Verified; compatibility notice exercised with actual plain rendering |
| Solved-field tracer playback | Analytic/interpolation/wall/corner/thin-face/history tests; actual worker playback and controls; explicit source/illustration/contaminant labels | Verified; massless airflow tracers only |
| Reproducible what-if comparison | Five converged browser worker cases; exact inputs/catalog/version/hash; fixed camera; stale/cancel tests; full-field replay comparison | Verified on the small reference aisle |
| Tests, milestones and workspace preservation | Full types/build, regression run plus scoped failure resolution, three Python tests, real browser/Cycles artifacts and milestone git history; no tracked deletions | Verified; unrelated `alt-tab-switcher/` remains excluded |

The delivered renderer route is Three.js + portable assets + executed Blender Cycles. This evidence
does not establish Omniverse-equivalent fidelity, manufacturer CAD completeness, full-facility asset
coverage, calibrated CFD predictions, contaminant physics, or an executed Mac/Unreal/streaming runtime.
These boundaries are also stated in the user guide; none is presented as an implemented integration.
