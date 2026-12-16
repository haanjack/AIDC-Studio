# AIDC Studio — Godot 4 viewer

Godot project verified with Godot 4.7.2 on Windows (actual Vulkan and OpenGL desktop rendering).

## Open from AIDC Studio

The desktop application keeps project editing in its Electron window and opens the detailed 3D scene
in a separate native Godot window. In **3D analysis**, choose **Godot → Normal / High**, internal 3D
resolution and renderer, then **Open Godot**. **Update Godot view** replaces an outdated project
snapshot; **Close Godot** exits the owned renderer. Changing the design marks the old view stale.
The graphics selectors do not change equipment dimensions, server heights or numerical grids.

On the verified Compatibility backend, reflection probes use the WorldEnvironment's declared
colour/energy explicitly when its ambient source is COLOR. Automatic probe ambient mode produced
black server rears in this case. Forward+ retains automatic environment mode. Both hall and local
probes expose their effective mode/energy in the native report. This preserves fallback visibility
without adding lights or changing source materials, and does not replace Forward+'s GI features.
The native snapshot restores hidden interior walls/ceiling and prepares detailed assets independently
of the browser preview preset. Initial scene composition and bloom still need visual tuning.

While a current native view is open, an unfocused editor stops its web 3D render loop and web
tracer integration after restoring two loaded preview frames. The preserved image and camera stay
available. Selecting the editor resumes rendering; stale/closed native sessions also release this
pause. Hidden/minimized documents pause directly. Native scene preparation temporarily enables the
web loop so detailed exports can finish, then restores the preview before it waits again. The adaptive
resolution monitor restarts after a pause and does not count idle time as slow rendering. Graphics
settings display **3D preview paused**. Godot's quality, resolution and GPU field playback are independent.

Development installations can set `AIDC_GODOT_BIN` to the engine executable before starting the
local app. A packaged desktop app first uses the runtime under `engines/godot/bin/` when included
at build time. The launch API accepts only local app requests and never accepts executable paths
from the UI. A SHA256-verified scene is transferred in 4 MiB parts; readiness requires an actual
desktop GPU frame after warmup. Headless import is not native-render acceptance.

```powershell
# Development desktop test (an actual Electron executable is required):
node --import tsx tools/quality/desktop-native-review.mjs --executable C:/tools/electron/electron.exe
# Packaged app test; uses its bundled Godot without AIDC_GODOT_BIN:
node --import tsx tools/quality/desktop-native-review.mjs --executable "C:/AIDC/AIDC Studio.exe" --packaged
```

After completing CFD, select **Include CFD tracers** to send its actual solved field with the scene.
The what-if selector uses the selected case's captured inputs, geometry and result. Unchecking tracers
still preserves the selected containment change. Normal-run inputs are frozen before the worker starts;
saved result snapshots and later display edits cannot rewrite their provenance.

Scene and field use bounded, ordered binary parts. Both must finish and pass packet/scene/input/case
identity checks before Godot launches. Readiness additionally requires a matching native field
acknowledgement and an actual rendered frame. A case/design/catalog change marks the old view stale
and pauses/hides its tracers. **Update Godot view** replaces the owned process with a new verified pair;
this is a full snapshot refresh, not an incremental in-place update.

Actual Electron development-app verification of the normal worker result plus all five what-if cases:
`node --import tsx tools/quality/desktop-field-review.mjs --executable /path/electron.exe`.
This also checks exact array hashes, physical containment changes, stale hiding and app-owned shutdown.
`--project /path/project.json --baseline-only` tests the actual worker/native baseline on an isolated
copy of a larger project. It preserves the source file and reports that the five what-if cases were
not rerun. Containment verification compares all planned aisles' emitted world-position geometry;
several aisles share one material-grouped visual wrapper, so wrapper count is not an aisle count.
Packaged-EXE execution remains subject to the separately recorded Windows Device Guard block.

Add `--preview-handoff=observe` to record the old continuously rendering preview or
`--preview-handoff=verify` to check background/minimized pauses, focus restoration and a detailed export
started while unfocused. This opt-in check fixes the browser graphics resolution (adaptive off), hashes
the six solved arrays and compares native ready/stale field acknowledgements. The final actual stale
command also verifies that its paused/hidden tracers release the editor preview. Focus moves to an owned blank
Electron test window while Godot stays live; it is not an OS Alt-Tab automation or a native FPS benchmark.
The current Electron automation runtime keeps document visibility `visible` even after minimize/hide;
the report records actual window minimization and does not claim to have observed the hidden-document branch.

## Numerical field playback

Detailed native scenes use ordered 4 MiB upload parts with a 1 GiB scene limit. The browser checks
that limit before hashing; the server verifies ordered completion and SHA256, and Godot checks file
size before reading it into memory. The numerical-field limit remains 256 MiB. These are transfer
budgets, not guarantees that a particular PC can load or render the largest permitted scene.

```bash
node --import tsx tools/quality/native-field-review.mjs --project /path/project.json --scene /path/scene.glb --engine /path/godot
godot --path engines/godot --scene res://fidelity.tscn -- --handoff=/path/scene.glb --field=/path/baseline.aidf --field-sha=<recorded-sha256> --quality=normal --flow-count=4000
node tools/quality/gpu-flow-review.mjs --engine /path/godot --scene /path/scene.glb --field /path/baseline.aidf --spec /path/spec.json
```

The generator solves the actual project, captures the canonical inputs and compares native numerical
queries against the web integrator. The `.aidf` format carries float32 temperature/velocity, solid cells
and all MAC face flags without quantization. Flags 0=open, 1=blocked, 2=prescribed flow remain distinct.
Native activation checks packet, exact captured-input and source-scene SHA256 plus project/hall identity.
The app writes `aidc.native-analysis/1` into the actual scene before hashing it, binding the selected
input digest, solver/case/project/hall and containment mode. Server and native readers validate the
pair independently. Manually attaching a digest to an arbitrary CLI scene is only a numerical review.

The reference uses cell-centred trilinear interpolation, midpoint RK2, quarter-cell CFL steps, solid/
thin-face traversal and a finite step budget. It transports massless tracers through a steady field;
it does not simulate dust or solve new CFD in Godot. A stationary field creates no invented motion.
Native pause, 0.25–4× speed and 1,000/4,000/10,000/20,000 density controls affect visualization only.
Forward+ and Mobile automatically use GPU compute, persistent particle buffers and two resident
RGBA32F state textures. One static MultiMesh draws head discs and depth-tested trail ribbons;
ordinary playback performs no position readback or per-particle CPU transform upload. Trails retain
up to 0.08 simulation seconds and are hidden/reset when a straight chord would cross an obstacle.
A stale command pauses and hides them. Compatibility uses the CPU reference and reports the fallback.
`--flow-backend=cpu` forces that reference; `--flow-backend=gpu` refuses unsupported renderers.

The actual GPU implementation passed all 155 numerical queries against the CPU/web reference,
including solid/corner/thin-face blocking; all six input-array hashes survived GPU upload exactly.
Native tests verify head/temperature textures, projection, opaque depth, stationary fields, movement,
pause, speed, density, stale hiding and owned device-resource release, including closing during startup.
Diagnostic readback is explicit and used only by these tests.

Sequential measurements on AMD Radeon 8060S at 1438×819, with the same source/camera/geometry:
normal CPU 4k = 130.42 ms; normal GPU 4k = 9.07 ms; normal GPU 20k = 13.05 ms;
high GPU 20k = 47.43 ms; high GPU 20k at 75% internal resolution = 29.40 ms whole-frame mean.
CPU spheres/boxes and GPU billboards differ, so this compares complete tracer pipelines, not isolated
compute speed. Viewport GPU timing may omit the external compute pass; CPU enqueue time is not GPU time.
The review script runs scenes sequentially and retains reports, logs and actual images.
The existing GI-related 7/14 texture-RID shutdown warning remains. These checks do not establish a
full-site frame rate or Omniverse parity; the current camera composition and overbright surfaces need work.
`--validate-only` checks a supplied field too, while always reporting `rendered: false`.

### Solved temperature sections

When a validated CFD field is attached, **Temperature section** offers horizontal XY and vertical
XZ/YZ sections. It starts hidden. The coordinate control uses height above FFL, hall Y or hall X,
respectively; the opacity slider preserves the physical scene behind the overlay. The label reports
both the requested section coordinate and the containing cell centre/grid spacing. Each texel holds
the original float32 Celsius value and solid mask, with nearest filtering and no invented subcell
interpolation. The 20°C blue → 32.5°C green → 45°C red palette is separate from cable conventions.
Solid cells are discarded, ordinary opaque depth testing stays enabled, and both sides are visible.
CPU/GPU tracers and sections share the same temperature palette. Analysis geometry uses a reserved
visual layer, disables GI/shadow contribution and is excluded from physical reflection-probe capture.
It remains visible to the inspection camera; toggling an analysis overlay cannot leave its colours
in the probe's static cubemap after hiding it.

The plane is cropped to the captured hall/return-plenum domain, including a partial final grid cell;
its UVs retain the original metric cell spacing. This avoids stretching a rounded-up CFD grid to fit
the ceiling. Underfloor air remains outside this solver. Changing section/quality/opacity does not
modify the field, particle state, equipment or engineering inputs. A stale command hides the section
and disables its controls. Only one section texture is retained; moving within the same layer reuses
its uploaded data. Scene/field and section texture hashes are retained in native evidence.

```bash
godot --headless --path engines/godot --script res://tests/fidelity_temperature_test.gd
godot --path engines/godot --script res://tests/fidelity_temperature_render_test.gd -- --output=/path/temperature-pixels
godot --path engines/godot --script res://tests/fidelity_analysis_reflection_test.gd -- --output=/path/analysis-reflection
godot --path engines/godot --script res://tests/fidelity_temperature_controls_test.gd -- --handoff=/path/scene.glb --field=/path/field.aidf --flow-backend=gpu --output=/path/temperature-controls
```

The synthetic GPU probe checks known Celsius colours, solid holes, opaque occlusion, alpha blending
and reverse-face viewing in all three orientations. Repeat it with `--rendering-method gl_compatibility
--rendering-driver opengl3` to exercise that backend. The actual-field controls test verifies all six
array hashes, particle/geometry invariants, native menu controls and the real stale command. Use
`--flow-backend=auto` for Compatibility's explicitly reported CPU tracer fallback.

## Hall heights and CFD domain

**Site → Height budget and vertical section** keeps structural floor-to-floor height, raised-floor
build-up, room clear height, return plenum, slab thickness, actual equipment/service tops and access
space separate. Structural floor-to-floor is explicitly measured slab-top to slab-top; adjacent
finished-floor spacing can differ. The budget is raised floor + clear room + return plenum + upper
slab. An optional entered constraint can calculate clear height through an explicit button.
It does not rescale equipment, repack services or silently change a building dimension.

FFL is z=0 across equipment, room, drawing datums and CFD. The raised-floor surface is at 0, with
the structural slab beneath its void. Low ceilings bound fixture/duct extensions; drawings no longer
invent a minimum return plenum or inflate the ceiling to fit equipment. Actual service-envelope
conflicts and requested access space are reported. Default slabs/access space are estimates.

The existing reference's 6 m clear room plus 2.38 m return plenum remains an example, not a default
requirement for all projects. The user's observed 3–4 m range is not applied as a standard or fixed target.
The current CFD domain starts at FFL and optionally includes the ceiling return plenum. Underfloor
flow is not solved. Numerical height is approximated on the selected uniform grid; domain notes
retain that difference and any cropped overheight equipment. Native tracer UI shows its grid z range.
Separate beam/panel geometry, detailed underfloor supply and service porosity require further work.

Reproduce the actual development desktop/low-ceiling verification:
`node --import tsx tools/quality/height-review.mjs --executable /path/electron.exe`.

## Detailed renderer review

The asset review scene also exports a renderer-neutral ZIP. Extract it, then open its exact
GLB/camera package in the native renderer (Godot 4.7.2 verified on Windows):

```bash
godot --path engines/godot --scene res://fidelity.tscn -- --handoff=/absolute/path/handoff.json --quality=high
node tools/quality/godot-review.mjs --engine /path/to/godot --handoff /path/to/handoff.json
# A normal project's 3D analysis → GLB export also carries its actual camera and hall identity:
godot --path engines/godot --scene res://fidelity.tscn -- --handoff=/absolute/path/project.glb --quality=normal
node tools/quality/godot-review.mjs --engine /path/to/godot --handoff /path/to/project.glb --quality=high
```

The review command renders normal and high profiles sequentially on the actual GPU, saves PNGs,
and checks source SHA256, PBR maps, camera, image dimensions and measured GPU work. Headless
`--validate-only` checks the import but cannot pass render acceptance. High evaluates
SDFGI/SSR/SSIL; the six-rack aisle can also use actual cached VoxelGI. These settings
are candidates, not a claim of equivalence to the reference videos. The capture includes at least
four seconds and 120 frames of warmup followed by at least three seconds of measurements.
Use `--driver opengl3` to exercise the explicit compatibility route.

In Forward+, **Screen-space reflections** and **Screen-space indirect light** each support
Automatic, On and Off. Automatic enables them in High. The render and walking review tools
accept `--ssr auto|on|off` and `--ssil auto|on|off`; GI can be controlled separately with
`--gi`. Use the same hall and camera route to compare visual stability and frame timings.

**Equipment indicators** is on by default. It controls server status LEDs and CDU
control screens independently of the room lights. **Rack interior lights** switches
on hidden lights aimed at nearby server and switch faces. The housings stay dark.
The lights start off. Launch with `--rack-demo` to enable the lights, equipment
indicators and demo finish together. Use `--rack-interior-lights` for lighting alone. **Demo equipment finish** is on by default and applies a charcoal finish to the CDU and rack
frame with satin steel tones on supported chassis. Turn the switch off to restore
the original finish. These controls use material roles in new exports and apply
to the current Godot session.

In freshly exported scenes, point at a mounted device within 3 m to see its rack tag
and slot in a screen-space label. In walk mode, aim the center of the view at the
device. The label uses the same slot layout as the rack elevation.

**Rack cooling routes (plan)** opens the first scalable unit when the scene has SU membership. The menu
also lists individual racks. **Frame cooling selection** fits the planned paths from the CDU ports
to the lower rack manifolds. Forward+ fades the selected racks. In a multi-rack SU, the colored
paths stay opaque and visible through trays and containment. Blue marks the planned supply route and orange marks the planned return route.
Run Liquid hydraulics in the main application for calculated flow and pressure.

**Tray route preview** toggles the representative overhead cable routes independently
of the modeled rack jackets. A physical handoff requires a verified breakout map.

The reference rig aims paired ceiling fixtures across the aisle at rack fronts and includes two
end-walkway sources. Imported fixture geometry, light positions and targets agree across renderers.
On the verified 4.7.2 runtime, high quality uses `AreaLight3D` for sources with explicit dimensions;
normal and Compatibility use spot approximations. Missing area-light capability also falls back to
spots. The status panel reports the actual area/spot counts. Older GLBs without source dimensions
keep their spot rig. `--light-model=spot|area|auto` is a review override; auto is the default.
The resolved model/direction/size/energy enter the GI cache identity, so switching quality while
using VoxelGI selects the correct cache. Returning to the previous model can reuse its valid data.
Area-light energy and Cycles watts are separately calibrated visual parameters, not equal lux.

Project GLBs now embed the same bounded sample of actual hall fixture primitives used by the
browser's detailed lighting. Source IDs, positions, length/width, aim and local up/width axes travel
with the GLB. Long Y-oriented strips retain their roll. High uses dimensioned area sources and
their explicit `areaEnergy`; normal/Compatibility use `energy` for spot approximations. These
different renderer approximations are not photometric equivalence. The recipe records the total
fixture count and the at-most-six emitted-light sample. Browser ambient/key/fill remain preview
conventions. An older GLB without this recipe retains the previous native fallback grid.

`resolved_lights` records actual native positions, orientation axes, area dimensions and energy.
Those resolved values enter cache identity, including light roll. Source bytes remain protected by
SHA256; numeric metadata comparisons allow only decimal-serialization noise, while actual float32
transforms have a separate tolerance. This avoids rejecting a valid `1.8000000000000007` → `1.8`
JSON round trip without dropping any field or identity check.

### GI selection and cache

The native GI selector offers automatic, ambient/probe, SDFGI and VoxelGI. Automatic uses
ambient/probe in normal quality and SDFGI in high quality. Only one GI method is active;
Compatibility uses ambient/probe and reports the fallback. VoxelGI performs a real bake on
first use; later launches reuse verified binary data. Defaults do not require a bake.

```bash
godot --path engines/godot --scene res://fidelity.tscn -- --handoff=/path/handoff.json --quality=high --gi=voxel
node tools/quality/gi-review.mjs --engine /path/to/godot --handoff /path/handoff.json --light-gain 1
```

`--gi-subdivisions=64|128|256` controls voxel density; the default is 128. `--gi-cache=/path`
overrides the default `user://gi-cache` directory. Cache identity includes the complete source
SHA256, actual light settings, engine build, probe bounds, density and bake revision/settings.
The binary resource checksum must also agree. Interrupted/corrupt pairs are rejected and
rebaked. Moving the native camera does not change bake geometry or lighting.

Baking uses a temporary, non-rendered mesh tree with exact world transforms and material
overrides, including expanded MultiMesh instances. Render geometry and source identity stay
untouched. This avoids the engine's generic MultiMesh bake path losing material overrides.
One-shot reflection probes refresh after a GI change.

The comparison tool tests real rendering, fresh bake, cache hit, deliberate cache corruption,
recovery, light-change invalidation and Compatibility fallback on the same scene/camera.
`--light-gain` is an explicit review calibration override, recorded with resolved lights; it
does not alter engineering heat loads or claim photometric calibration.

LightmapGI was evaluated using official documentation and the installed engine's API. It
requires editor baking and UV2 preparation; its bake method is not exposed in this runtime.
It is not offered as a runtime option for editable project handoffs. No LightmapGI bake,
image-quality or performance result is claimed.

### 3D resolution

The **3D resolution** selector offers 50%, 75%, 100% and 125%. It changes the internal 3D
raster buffer, keeping the window/output PNG dimensions and 2D controls intact. Lower scales
reduce fine detail and GPU work; 125% supersamples at a higher cost. Bilinear filtering is used
unless FSR2 is explicitly selected on Forward+. This setting does not resize equipment, change the
camera/solver grid or rebake GI. Quality and resolution are independent choices; default is 100%.

```bash
godot --path engines/godot --scene res://fidelity.tscn -- --handoff=/path/project.glb --quality=high --render-scale=0.75
node tools/quality/scaling-review.mjs --engine /path/to/godot --handoff /path/project.glb
```

`godot-review.mjs --render-scale 0.5|0.75|1|1.25` preserves the requested output/camera checks
and reports the actual scale property, filter and an explicitly estimated internal pixel size.
The scaling test separately reads the real 3D shader's `VIEWPORT_SIZE` through rendered pixels,
so an accepted property value alone cannot prove that a backend actually scales its buffer.

### Antialiasing

The native **Anti-aliasing** selector offers automatic, off, MSAA 2×, MSAA 4×, TAA and FSR2.
Automatic uses MSAA 2× for Normal/Compatibility and MSAA 4× for High/Forward+, preserving moving
cable/port detail in the reviewed aisle. TAA and FSR2 remain explicit alternatives for temporal
filtering of reflective surfaces; MSAA does not solve specular aliasing. No universal technique or
frame-rate advantage is asserted. Renderer, material and camera-path differences still matter.

```bash
godot --path engines/godot --scene res://fidelity.tscn -- --handoff=/path/project.glb --quality=high --anti-aliasing=msaa4
godot --path engines/godot --scene res://fidelity.tscn -- --handoff=/path/project.glb --quality=high --anti-aliasing=fsr2 --render-scale=0.75
```

TAA/FSR2 need Forward+. Unsupported retained/CLI choices fall back to MSAA 2× on Compatibility;
the temporal menu items are disabled there. FSR2 uses native temporal AA at 100% and upscaling below
100%. Above 100% it explicitly falls back to MSAA 4×/bilinear, preserving the requested resolution.
Applied mode/reason are visible in the status panel and native readiness/render metadata. Manual
choices survive quality/resolution changes within the native window. AA changes neither GI bake
identity, camera, lights, source geometry nor numerical arrays.

Actual native widget/profile/scale/field checks use `fidelity_antialiasing_controls_test.gd`.
The resolution shader probe also accepts `--probe-aa=fsr2 --anti-aliasing=fsr2`; it reads the real
3D `VIEWPORT_SIZE` through pixels before checking project UI invariants. Review-only AA overrides
are available as `--review-aa taa|fsr2|msaa4` in motion and walking tools. Fixed-delta capture can
yield stale GPU timestamp samples; `gpu_timing.valid` reports this. Use the uncaptured walking
traces for performance comparisons, not encoded-video FPS or repeated timestamp values.

### Asset texture sampling

The fidelity runtime prepares missing mip chains on physical GLTF materials before scene creation.
Level zero remains byte-identical: data maps filter linearly, normals renormalize, and albedo/emission
maps filter in float linear light with premultiplied alpha before encoding smaller levels back to
straight sRGB. Existing authored chains remain intact. A texture shared by incompatible colour/data
roles gets separate variants. Numerical-field shader textures are outside this path.

Normal and Compatibility use 4× anisotropic filtering; High/Forward+ uses 8×. Quality switches reuse
the prepared chains. Preparation counts, time, mode breakdown, source preservation and a digest of
the actual pyramids appear under `statistics.texture_sampling` and `features.texture_sampling`.
The digest also enters the VoxelGI cache descriptor. This consumes additional texture memory and
one-time import CPU/readback work; it does not change the original scene bytes or solver arrays.

`fidelity_textures_test.gd` checks linear-light/alpha/normal arithmetic and exact original pixels.
`fidelity_textures_controls_test.gd` checks actual GPU mip pixels with a no-mip negative control,
Normal/High switches, semantic variants, scalar/geometry/palette invariants and the actual field.
These GPU controls require the desktop renderer; numerical image arithmetic can run headless.

Motion review keeps original frame dimensions: even sizes use H.264/MP4 and odd sizes VP9/WebM.
The playback verifier reads the actual WebM timestamp scale and still checks exact container frames,
PNG differences and adjacent-frame negative controls. To finish a captured sequence after an encoder
failure, run the same `motion-review.mjs` arguments with `--resume --output <existing-timestamp-root>`.
Keep the original quality, AA, FPS, raw-format and field arguments. Raw hashes and encoded-file
identity are rechecked, while the captured runtime snapshot and completed video are retained.

### Physical linear luminaires

Detailed project snapshots replace all-sided luminous boxes with separate metal housing, a single
downward diffuser, end caps and fasteners. Project strip positions and nominal 80 mm width / 50 mm
height / actual length stay unchanged; directed source positions, energy and targets also stay unchanged.
Each `aidc.luminaire/1` component carries its nominal dimensions and physical fixture source ID through
portable instancing. Bodies/caps/fasteners have no emission. The diffuser uses original portable normal,
roughness and emission maps at a fixed generic 4 mm cell pitch. This is an unrated visual fixture,
not a manufacturer's CAD model, IES profile or photometric calculation.

Meshes are grouped by actual length, so screws/caps and texture cells are not stretched when a strip
gets longer. Both native profiles use the same detailed snapshot. The economical browser variant
retains body/diffuser/caps and omits the small fasteners and data maps. The reference aisle shares this
model, with its lower diffuser aligned to each tilted physical-source direction. Fixture bodies sit
behind the source so they cannot block their own downward beam.

`node --import tsx tools/quality/viewpoint-review.mjs --executable /path/electron.exe --engine /path/godot --fixtures`
checks actual per-fixture IDs, bounds, downward normals, material emission, close-up native renders,
saved camera controls and the Normal/High/Compatibility matrix.

### Optional depth of field

**Camera effects** expands optional background blur controls; the default is **off**. **View target**
focuses at the current inspection/orbit target, or uses an explicit 2.5 m look-ahead while walking.
**Manual** allows 0.2–50 m focus distance. Only the far background blurs: it begins 0.8 m beyond the
focus distance and transitions gradually, keeping foreground hardware/labels sharp. Blur strength is
adjustable (default 0.025). This is a practical display effect, not a calibrated physical lens.

CameraAttributesPractical preserves the exported pose/FOV/clipping and leaves automatic exposure off.
Off removes the camera attributes completely. Settings persist across Normal/High without changing
geometry, physical lighting, reflection captures, colour-code data or solved fields. The current app's
Forward+ route supports it; Compatibility explicitly reports the requested effect as off/fallback.

```bash
godot --path engines/godot --scene res://fidelity.tscn -- --handoff=/path/project.glb --dof=target
godot --path engines/godot --scene res://fidelity.tscn -- --handoff=/path/project.glb --dof=manual --focus-m=1.2
godot --path engines/godot --script res://tests/fidelity_focus_render_test.gd -- --output=/path/focus-pixels
```

### Optional room ambience

**Room ambience** expands **off / server fans / cooling plant** and a 0–100 volume control. It starts
off and allocates no PCM data until enabled. The two stereo loops are original procedural audio;
no external samples, microphone or recording are used. They are illustrative room sound, not measured
acoustics, positional equipment audio or CFD/RPM telemetry. The maximum source gain is 0.25, with
short fades for preset/volume changes. Volume zero pauses playback; raising it resumes the stream.

The native window pauses sound on losing focus and fades back in on return. Normal/High changes
retain the stream/preset/volume. Closing the viewer stops and releases its player, cache and fades.
At most two four-second 22,050 Hz stereo PCM16 loops are cached (705,600 bytes together). These
options do not change geometry, lighting, cable conventions or numerical fields. Both renderer routes
use the same ambience helper. CLI values are validated before scene import.

```bash
godot --path engines/godot --scene res://fidelity.tscn -- --handoff=/path/project.glb --ambience=fans --ambience-volume=35
godot --headless --audio-driver Dummy --path engines/godot --script res://tests/fidelity_ambience_test.gd -- --output=/path/ambience-mixer
godot --audio-driver Dummy --path engines/godot --script res://tests/fidelity_ambience_controls_test.gd -- --handoff=/path/project.glb --field=/path/field.aidf --output=/path/ambience-controls
```

The tests capture only their own Godot audio bus with Dummy output; they do not record a microphone
or play through the PC speakers. They verify actual mixed PCM, looping, mute/resume, focus signals,
rapid switching, native controls and close during a fade. This is functional mixer validation, not a
speaker/listening evaluation or acoustic calibration.

### Tone and exposure

The native **Tone** selector offers automatic, AgX and ACES. Automatic uses AgX on Forward+ to retain
bright diffuser gradients and shadow detail; Compatibility uses ACES and reports a fallback when AgX
is explicitly requested. ACES remains selectable. Forward+ ACES uses white 6; AgX uses white 16.29 /
contrast 1.25. Compatibility retains its existing white point because its LDR path does not preserve
the same high-radiance range. Bloom is restrained (intensity 0.2, whole-frame bloom 0).

**Exposure · EV** ranges from -2 to +2 in quarter-stop increments. +1 EV doubles the radiance fed to
the display transform. Tone/exposure persist while changing Normal/High and do not rebuild GI or
reflection captures. They affect displayed brightness/colour, including analysis overlays; original
cable colour values/meanings, geometry, camera poses and solved Celsius/velocity arrays are unchanged.
These are display controls, not measured fixture lumens or a new physical lighting calibration.

```bash
godot --path engines/godot --scene res://fidelity.tscn -- --handoff=/path/project.glb --tone-map=auto --exposure-ev=0
node tools/quality/godot-review.mjs --engine /path/godot --handoff /path/project.glb --tone-map=aces --exposure-ev=-0.5
godot --path engines/godot --script res://tests/fidelity_display_render_test.gd -- --output=/path/display-pixels
```

### Local reflections

**Reflections · local aisles** (default) uses oriented static volumes derived from the actual rack
faces and containment corridors in the exported hall. Capture origins avoid equipment envelopes,
containment walls/doors, physical column/shaft keepouts and room holes. Enclosed corridors use their
actual roof height; exterior service faces use the hall's current clear height. Long rows are split
into sections of at most 4 m. The reference asset aisle derives its volumes from the selected rack
depth. These are approximate reflection/parallax regions, not additional engineering or CFD geometry.

The viewer keeps the whole-hall fallback plus at most **2 local probes in Normal**, **4 in High**,
or **1 in Compatibility** (the latter keeps the two-probes-per-mesh limit including the hall probe).
Only nearby fixed regions are active. Camera movement retains selected caches through small boundary
changes, and queues new cubemaps one at a time. Static views do not repeatedly capture them. Changing
quality, GI or geometry detail rebuilds affected local captures; full detail also applies to probe
rendering. CFD tracers/temperature sections are excluded from every physical capture.

**Reflections · hall only** disables the local regions for comparison or lower capture cost. The UI
shows the effective mode and active/budget counts, including preparation. Old snapshots without the
optional `aidc.reflection-volumes/1` metadata retain hall reflection. New metadata is validated against
the same hall before import. Capturing a newly selected region can cause a temporary frame spike;
the steady-frame measurements in the milestone ledger exclude preparation and record it separately.

```bash
godot --path engines/godot --scene res://fidelity.tscn -- --handoff=/path/project.glb --reflections=local
godot --path engines/godot --scene res://fidelity.tscn -- --handoff=/path/project.glb --reflections=hall
godot --path engines/godot --script res://tests/fidelity_reflections_test.gd -- --output=/path/probe-pixels
node --import tsx tools/quality/viewpoint-review.mjs --executable /path/electron.exe --engine /path/godot --reflections
```

### Geometry detail

The **Geometry detail** selector offers **adaptive** (default) and **full** independently of
lighting quality and 3D resolution. Runtime import adds meshoptimizer LOD index buffers to large,
static triangle meshes. Every original vertex attribute, base index buffer, material and instance
transform remains available. Adaptive detail uses Godot's projected-error thresholds of 2 pixels
in normal mode and 1 pixel in high mode; full uses threshold 0, disabling automatic LOD. Small,
skinned and blend-shape meshes are excluded from preparation. This does not resize equipment or
edit CFD arrays. The current six-rack source takes about 2.5 seconds to prepare its additional LOD
buffers on the review PC; cache/memory and full-facility moving-camera budgets remain open.

```bash
godot --path engines/godot --scene res://fidelity.tscn -- --handoff=/path/project.glb --quality=high --mesh-lod=full
node tools/quality/godot-review.mjs --engine /path/godot --handoff /path/project.glb --quality=high --mesh-lod=adaptive
godot --headless --path engines/godot --script res://tests/fidelity_lod_test.gd
godot --headless --path engines/godot --script res://tests/fidelity_lod_source_test.gd -- --source=/path/project.glb --output=/path/lod-source.json
godot --path engines/godot --script res://tests/fidelity_lod_controls_test.gd -- --handoff=/path/project.glb --output=/path/lod-controls
```

The source test fingerprints all base surface arrays/material identities before and after LOD
preparation. The real-renderer controls test captures full/adaptive/full for near inspection and
aisle views, records repeat-frame temporal noise separately, and checks unchanged physical geometry.
Pass a matching `--field=/path/field.aidf --flow-backend=gpu` to verify that quality/detail changes
also preserve the paused numerical field and resident tracer object without diagnostic readback.
Inspect the resulting PNGs; reduced primitive counts alone do not establish visual acceptance.

Project GLBs preserve the node transforms, individual equipment identity, PBR textures and the
resolved hall cable convention. Native snapshots use a continuous round jacket per visible cage,
from its plug through the manager to its overhead route anchor, even when no rack is selected.
The jacket keeps its termination radius throughout. Metric shelf lanes in the side gutter and
hex-grid lanes at the anchor separate the individual jackets; source sockets and logical addresses
are preserved. Minimum-length slot assignment and separate collector elevations address roof
crossings; a handoff may continue up the existing vertical riser, bounded below the tray bend.
Detailed selection uses the same placement as the full snapshot. Shared logical
lanes keep one cage lead and their address list; a manufacturer breakout map is still unverified.
Long tray trunks remain representative bundles, so this is not an end-to-end manufactured harness,
packing/capacity certificate or exhaustive clearance result. Rack/role chunks keep bounds local,
and role materials are shared. PVC jackets are lit PBR surfaces without emission. Portable
`aidc.patch-cable-geometry/2` metadata records actual jacket/shared-cage counts, manager overflows,
packing methods, roof-space overflow, routing-section counts and the remaining representative upstream layer.
The existing installed plug geometry and addressed connections remain intact. These visual meshes
do not add new CFD solids or change the hydraulic/network bill of materials.

Other wide browser lines become standard 3D line segments. Instanced
parts become shared-mesh glTF nodes, avoiding the unsupported `EXT_mesh_gpu_instancing` extension;
the native viewer rebuilds MultiMesh groups by 2 m world-position cells, at most 256 instances each.
This improves frustum granularity for repeated hardware; source parts can extend beyond their cell.
Batching invariants run on the actual rendering backend, including nested rotation/nonuniform scale,
identity and transparent-material preservation. Viewport captures retain the requested pixel size even
when the desktop window must be smaller. Solved-field playback and full snapshot updates are
described above.

### Walking performance review

```bash
node tools/quality/walk-performance-review.mjs --engine /path/godot --handoff /path/project.glb --matrix
node tools/quality/walk-performance-review.mjs --engine /path/godot --handoff /path/project.glb --quality normal --compare-cells
node tools/quality/walk-performance-review.mjs --engine /path/godot --handoff /path/project.glb --quality high --compatibility --compare-cells
node tools/quality/walk-performance-review.mjs --engine /path/godot --handoff /path/project.glb --field /path/field.aidf --live-field
godot --path engines/godot --script res://tests/fidelity_batching_source_test.gd -- --handoff=/path/project.glb --output=/path/batch-source
```

The review runs sequential native jobs. It derives a GPU aisle and a free side corridor from the
actual scene and checks the capsule path at 80 mm intervals. The production walking capsule moves
at 1.4 m/s with test-injected held keys, retaining 1.7 m eye height. It warms for at least 4 s / 120
drawn frames and waits for initial reflections, then records wall intervals, viewport GPU timings,
visible/shadow draw/primitive counts, positions and moving reflection preparation without discarding
slow moving frames. PNG readback/encoding runs after each measured route. Checkpoint PNGs replay
the recorded metric poses; they are not motion-video frames or proof of temporal image quality.

`--compare-cells` runs 8 / 2 / 8 m groupings; this review override is separate from equipment or solver
dimensions. The source audit checks every imported instance's original Mesh/Material objects, world
transform, identity, layer and shadow/GI settings on an actual backend. Near front/rear captures and
offline before/candidate/repeat image metrics are available through `fidelity_batching_views.gd` and
`fidelity_batching_pixels.gd`; inspect the images as well as the numeric repeat envelope.

The 7,798-instance representative hall showed lower Normal GPU-aisle wall time with 2 m groups
(15.82 ms versus 17.63 / 18.27 ms controls), with little change in corridor mean. High remained within
run variation. Compatibility's aisle improved from 48.73 / 49.20 ms to 35.95 ms. These are AMD Radeon
8060S measurements at 2158×944, with unchanged base geometry and detail thresholds. They do not
establish arbitrary facility scale or a guaranteed 60 FPS. Full raw traces and p95/p99/max values
remain in the review outputs. Viewport GPU time is separate from wall time and may omit external
compute work. An attached field is paused by default; `--live-field` includes actual playback and
checks that its immutable numerical arrays and identity survive navigation.

### Offline motion and video review

```bash
node tools/quality/motion-review.mjs --engine /path/godot --blender /path/blender --handoff /path/project.glb
node tools/quality/motion-review.mjs --engine /path/godot --blender /path/blender --handoff /path/project.glb --field /path/field.aidf --quality normal
```

This runs the actual native viewer with a scripted, capsule-checked service-row camera path:
1.7 m eye height, four 2.8 m legs at 1.4 m/s, 241 frames at the default fixed 30 FPS. It is an offline
quality review, not a recording of keyboard input or a real-time performance benchmark. The earlier
walking traces measure real movement/frame timing separately. Normal/High retain identical source,
poses, geometry and palette. Optional live GPU tracers preserve their field arrays/object and record
playback progress; framebuffer capture intentionally reads pixels back, while field diagnostic
readbacks stay at zero.

The tool snapshots scripts/config into its ignored output directory and retains the source output
resolution even when the visible window is smaller. Every raw frame carries its engine frame number,
camera, simulation delta, SHA256 and capture-stage times. Uncompressed top-down RGBA8 avoids a PNG
compression stall on every frame. PNG witnesses, adjacent-frame controls and matching settled views
remain available. Raw data plus the encoder's uncompressed BMP staging uses about 3.9 GB per
2158×944 / 241-frame profile; `--raw-format png` trades slower capture for less disk use.

With `--blender`, the tool encodes H.264 using neutral sRGB/Standard settings, then uses an actual
Chrome video decoder to check exact witness frame times, pixels against original PNGs, adjacent-frame
negative controls and uninterrupted playback. `review.html`, `review.json`, each `motion.mp4`, raw
camera reports and `decoded/playback.json` remain together. Without Blender it verifies lossless
capture only. Separate stages can be run with `encode-motion.py` inside Blender and
`motion-playback-review.mjs --input /path/motion-review.json` after encoding.

For the current six-rack source, changing capture storage reduced the first-to-last-frame write span
from 177.79 s to 24.06 s; all 11 comparison witnesses retain identical RGBA8 pixels. This is capture
throughput, not an interactive rendering speedup. The former High TAA default showed moving softness;
the antialiasing comparison above informed the new High MSAA 4× default. A green encode/decode report
does not accept temporal quality or visual parity across arbitrary scenes.

### Inspection and walkthrough

In the detailed renderer, LMB drags orbit around the inspection target, RMB drags pan and the
wheel changes distance. Named views and **Restore exported camera** return to their exact poses.
**Walk at 1.7 m** enters a level-floor walk: WASD moves at 1.4 m/s, Shift at 2.8 m/s, held RMB
captures the pointer for looking, and Esc returns to inspection. Mouse release/focus loss restore
the pointer; focused text controls do not move the camera. Look uses unscaled screen motion,
independent of the exported pixel size or desktop window scaling. The panel scrolls on short windows.

Walk collision uses a 0.22 m radius / 1.8 m high Godot capsule and declared equipment envelopes
plus room walls. The reference scene supplies six rack and three service envelopes. New project
GLBs carry the same nominal picking boxes used by the browser, including instance rotation and
elevation, as metadata without added render geometry. Re-export older project GLBs to include them.
Scenes without room/envelope data disable walk explicitly. An occupied camera position searches
for a nearby free spawn. Global AABBs conservatively enclose transformed boxes; rotated layouts
can therefore block extra space. This is level-floor navigation, with no stairs, containment-panel
or cable collision coverage yet. These proxies are separate from CFD solid and thin-face boundaries.
Automated render captures disable navigation to preserve their recorded camera.

Cable inspection can derive five close views from a detailed project scene's focused GPU rack:
NIC service bends, internal manager entry, roof/tray entry, the connection face and rear management. The separate pose
recipe is bound to the original GLB SHA256; it does not rewrite the exported camera or field binding.
Profiles run sequentially on the actual GPU, preserve physical counts/output pixels and reject blank
images. Inspect the resulting PNGs as well: the first roof close view exposed an opaque vertical-drop
proxy despite passing those automatic checks. Vertical drops now use open side channels and sparse
rungs within the same planning envelope in both geometry presets.

```bash
node --import tsx tools/quality/cable-inspection-review.mjs --engine /path/to/godot --project /path/project.json --scene /path/project.glb
```

The source project must contain the scene's focused rack. The report records both input hashes and
the matched focus ID; this camera study is not a reconstruction of manufacturer CAD. The cable-bend
suite checks curvature/tangents, sampled device-body/post clearance, rotated/elevated air and liquid
presets, and actual representative-strand mesh rings. Support rungs and openings have separate ray
and metric-envelope tests. These checks are not manufacturer minimum bend-radius certification,
packing/capacity acceptance or an exhaustive cable-to-cable/support clearance analysis.
Use `--profiles high --mesh-lod full` for a source-detail control without mesh simplification.

The sampled separation audit also checks curved jacket spans. It records centreline and inside
bend radius separately, tangent joins, per-rack penetrating pairs and their coordinates. A smooth
curve can still intersect another jacket; the earlier straight-section guards do not establish this.
It hashes the project and planner files, leaves project/scene files unchanged, and excludes supports,
self-intersections, inter-rack spans and representative parent tray trunks. No manufacturer radius
is inferred from the generic cable model.

```bash
node --import tsx tools/quality/cable-clearance-review.mjs --project /path/project.json --output _workspace/clearance.json --require-clear
node --import tsx tools/quality/cable-inspection-review.mjs --engine /path/to/godot --project /path/project.json --scene /path/project.glb --clearance-report _workspace/clearance.json --profiles high
```

`--require-clear` returns exit code 2 for failed sampled separation or tangent continuity, after
writing the report. Current six-rack dressing fails separation. Do not treat its PNG/render checks
as packing acceptance. The optional native witness views validate the report's project/code hashes
and target the reported locations; they do not reconstruct the supplied GLB's curves. The report's
failed routing status remains separate from successful rendering/camera checks.

Current physical rack dressing reserves front/rear service volumes and separate incoming/vertical
passages. ORv3 uses an advisory reference envelope; generic EIA and power-shelf placement are
estimates. Known catalog-bounded component depths are not shortened to manufacture service space.
Placement and packing expose insufficient space. The current GLB marker is
`reserved-roof-bends/1`; a current clearance report cannot be applied to an older GLB. Cabinet
collectors follow their service face and rotation, retaining immutable logical anchors with an
explicitly unbound upstream handoff. The new roof-bend audit passes for the reviewed layout;
whole-jacket separation still fails in service leads and unchanged vertical stems. Its `roofBends`
result excludes those stems and does not override the overall failed result. The failure gate also
rejects service/manager/roof overflow. Sub-roof/roof-frame/body/post checks and actual
normal/high/Compatibility images pass. Close images still show disconnected transitions into
representative tray trunks. Full harness/support clearance and manufacturer bend limits remain open.

Empty/reserved rack units use physical front blanking plates at their actual U/OU pitch. The existing
rack installation flag and the selected numerical case's blanking override control the same exported
geometry; they do not add a new CFD solid or installed device. `aidc.rack-blanking/1` extras record
installation state and covered units. `desktop-field-review.mjs` audits actual exported opaque panel
triangles and accepts `--blanking on|off|as-designed` for an explicit normal-worker case.

The air-cooled rear has six removable fan carriers and four vented riser service covers, retaining
the original rear host/BMC/USB/VGA mouths. These generic covers do not declare extra NICs or PSUs.

```bash
node tools/quality/navigation-review.mjs --engine /path/to/godot --handoff /path/handoff.json --matrix
node tools/quality/navigation-review.mjs --engine /path/to/godot --handoff /path/project.glb --matrix
```

These tests run the actual desktop renderer/physics and inject native input events. They verify
walking, collision, cursor release, UI focus/scrolling, orbit/pan/zoom and camera restoration, with
actual PNGs and source identity. Their focus-loss check exercises the native signal; it is not an
automated OS Alt-Tab test. Navigation validation does not establish whole-facility frame rates.

## Use

1. In AIDC Studio choose **Export ▸ Godot** (or `GET /api/projects/<id>/export/godot`). The zip contains this
   project plus `layout.json`, a pre-built `scene.tscn` and the converted `models/*.glb`.
2. Open the folder in the Godot editor (first open imports the GLB models) and press **Play**.

Command-line (user args after `--`):

```bash
godot --path aidc-godot                                   # windowed viewer
godot --path aidc-godot -- --layout=/abs/path/layout.json --labels
godot --path aidc-godot -- --scene=res://scene.tscn       # instance the pre-built scene instead
godot --headless --path aidc-godot --import               # import models only (CI)
godot --headless --path aidc-godot -- --quit-after-load   # smoke test
```

Controls: LMB orbit · RMB/MMB pan · wheel zoom · WASD move · UI toggles for containment, labels, ceiling.

## How it maps the data

- `layout.json` (`aidc.layout/1`, see `packages/core/src/export/SCHEMA.md`) provides `transform.yUp` for every
  equipment item: position of the footprint center at the base and `rotationYDeg`.
- Models follow the glTF convention (front faces -Z, base at y=0), so they are placed without correction.
- Items without a GLB get a `BoxMesh` sized to catalog dims with the catalog color.
- `scene.tscn` is generated by `exportGodotScene()` and is equivalent to what the loader builds at runtime.

The legacy layout-only viewer does not provide the fidelity viewer's solved-field tracers or
temperature sections. The native fidelity/CFD workflow is described above.
