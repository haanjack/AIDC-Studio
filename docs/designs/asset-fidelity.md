# Asset fidelity and the reference aisle

The first gate is asset quality, before selecting a final renderer. A resolution setting cannot add
missing chassis geometry, physical openings, surface variation or tray contents. The implementation
keeps the engineering dimensions and rack/U/port placement authoritative and adds visual detail.

## Implemented first pass

- Ladder trays have open rungs, C-channel side rails, splice plates and hex fasteners. The body keeps
  the scene primitive's nominal envelope; connection hardware is decoration. Hangers use the existing
  ceiling datum. Vertical drops retain their existing representation and need a later detailed asset.
- Detailed rack chassis have small edge bevels, PBR brushed/painted surfaces and physical perforated
  vent panels. Existing service cassettes, connectors, handles, coolant collars and U maps are reused.
  There is a maximum hole count per vent panel. These are generic reference details, not vendor CAD.
- Original repeatable 1024² normal and packed ORM maps distinguish brushed metal, galvanized steel,
  powder coating and epoxy. Normal/roughness textures are non-color data and have mipmaps. Device
  labels are 1024 × 128. Texture resolution is reported honestly; no claim of downloaded 4K scans.
- Detailed cable overlays retain the existing calculated routes and draw representative round jackets
  with lit polymer materials. Seven visible strands are a bundle representation, not seven actual cables.
- Browser settings have performance, balanced and presentation presets, resolution scaling, optional
  adaptation, detailed assets, AO and shadow limits. Presentation locks the requested resolution by
  default. Settings are browser preferences and do not modify project geometry or solver grid size.
- `/asset-lab.html` provides six opposing racks, an aisle, a supported tray with visible cables, camera presets,
  current-image download and GLB export. Lab choices are local to the lab and do not replace a project.
- `engines/blender/render_asset.py` can import the exported GLB and prepare a Cycles scene with packed
  textures, a camera and lighting on Windows/macOS. It is a downstream script, not a live engine bridge.
- Modular generic CDU, CRAH/fan-wall and UPS/power cabinets add physical fan apertures, guards, blades,
  latches, recessed controls and grilles. Detailed project views use these models within catalog dimensions.
  The reference scene includes a rounded open wire-basket elbow, support and representative cables.

## Visual acceptance gate

Compare both a human-eye aisle view and server/tray close-ups at the same output dimensions. Check:

1. Port openings, grilles, pull handles and labels remain distinct at an appropriate inspection distance.
2. The tray is open between rungs and cables sit inside its channel. Connection and support hardware
   are visible; no opaque floor plate hides the cable jackets.
3. Roughness and normal maps preserve detail at oblique angles without excessive bloom or moiré.
4. GLB import preserves dimensions, openings, normals, material channels and hierarchy in the target
   renderer. Live browser appearance alone does not verify Blender or Godot appearance.
5. Record output pixels, actual DPR, frame rate, triangle count, GPU and render time. Do not compare an
   offline marketing render with an interactive viewport without reporting their different conditions.

This first pass is not acceptance of Omniverse-equivalent fidelity. Manufacturer-specific equipment,
rear service geometry, wire-basket vertical risers/tees, exact routed cable counts, material scanning and
full facility asset coverage remain further asset work. There is no live Unreal/Omniverse session yet.

## CFD particles after the asset gate

The current `Airflow.tsx` already advects tracers through the solver velocity field and colors them by
temperature. They visualize airflow; they do not simulate airborne dust, particle inertia or deposition.
An attractive stream of particles must not be used as evidence that a simulation is accurate.

Next validation should use one solved aisle: keep project, boundary conditions, grid and solver revision
with every result; prevent traces crossing solids; use substeps and interpolated velocity; show playback
speed and provenance. Keep illustrative airflow paths distinct from solver-derived traces. A real
contaminant study requires particle size/density, drag, gravity, turbulence dispersion and deposition.

Implemented tracer playback now uses trilinear sampling, RK2 substeps, conservative voxel collision
checks and actual position histories. The normal 3D view exposes pause, speed and density controls.
Design paths are independent illustrations; no-result views prompt for a CFD run. Run
`npm run quality:flow -- --channel chrome` after building for actual worker/browser playback checks.

## What-if experiment matrix

Existing thermal options can express the following independent reruns, keeping the baseline immutable:

| Experiment | Input to rerun | Compare against baseline |
| --- | --- | --- |
| Increased IT load | `loadFactor`, with explicit equipment overrides accounted for | Max rack inlet, hot-spot distribution, cooler utilization |
| Warmer supply air | `supplyAirC` | Inlet limits, RCI, return temperature |
| Open containment | `overrides.containment = 'none'` | Recirculation and inlet-temperature change |
| Missing blanking | `overrides.blanking = false` | Recirculation and inlet-temperature change |
| Room cooler outage | `disabledCoolerIds`, retaining the failed cabinet/duct | Hot spots, remaining cooler duty, convergence |
| Reduced room cooling | `roomCoolerScale` (capacity and maximum airflow together) | Capacity/flow saturation, convergence |
| Utility/cooling capacity limit | Existing operations `grid-limit` / `cooling-limit` events | Admitted IT, curtailed energy, battery SOC |

The existing power scenario engine also models utility loss and component failures. These analyses have
different assumptions and time scales. A capacity-limit timeline is not a transient CFD forecast. To
validate experiments, save exact inputs, solver revision, convergence, result metrics and the compared
field; reject stale results after the design changes. A missing CFD result must never be replaced with
an invented particle field or an assumed temperature rise. Test a small row before a full facility.

The Cooling panel now includes a baseline + four-alternative experiment runner. Its load case accounts
for explicit rack load factors and heat overrides. Completed fields share the existing 3D camera;
changed design/catalog/settings invalidate selection. Downloads contain frozen inputs, the effective
catalog, solver version, SHA256, convergence, metrics and complete numerical fields. Session results
are kept in memory; download them for retention.

After building, run `npm run quality:experiments -- --channel chrome`. Replay a downloaded case with
`npm run thermal:replay -- --input <experiments.json> --case baseline --output <report.json>`.
The replay command verifies the input hash and solver version before calculating. An actual coarse
reference test converged in all five cases and reproduced the baseline exactly; this does not establish
calibration or grid independence for a real facility.

## Cross-platform renderer direction

Use Blender for authoring, material inspection and offline Cycles images; Three.js for portable editing;
use Godot for the chosen native interactive view. Use standard GLB/PBR assets first, with USD
where an Omniverse workflow needs it. The current Godot work is tracked in
[godot-fidelity-milestones.md](godot-fidelity-milestones.md); it supersedes the earlier Unreal choice.

## Repeatable acceptance commands

After `npm run build`, run `npm run quality:workspace -- --channel chrome` to exercise the normal
project → 3D → graphics → PNG/GLB workflow against an isolated local server and test data store.
Run `npm run quality:assets -- --url http://127.0.0.1:5173 --channel chrome` against a running app for
the five detailed asset views and portable export. Reports/captures are written under ignored
`_workspace/`; real project files are not used by the workspace acceptance command.

References checked 2026-11-13:

- [Epic: macOS requirements](https://dev.epicgames.com/documentation/en-us/unreal-engine/macos-development-requirements-for-unreal-engine)
- [Blender: rendering](https://www.blender.org/features/rendering/)
- [Blender: Metal GPU rendering](https://docs.blender.org/manual/en/5.1/render/cycles/gpu_rendering.html)
- [Epic: Pixel Streaming](https://dev.epicgames.com/documentation/unreal-engine/pixel-streaming-in-unreal-engine)
