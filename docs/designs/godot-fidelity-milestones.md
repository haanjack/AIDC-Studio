# Godot high-fidelity delivery

## Current goal (Godot)

AIDC Studio의 기존 Three.js·Blender 구현을 이어 Godot 기반 고품질 데스크톱 뷰와
앱·CFD·what-if 연동을 완성하고, 실제 Godot 런타임과 GPU에서 검증한다. 일반·고성능·호환
그래픽 모드와 상면별 케이블 색상 설정을 제공한다. 사용자가 제시한 두 영상과 비교 가능한
구도·자산·재질·조명·출력 조건을 정리하고 실제 렌더 결과로 Omniverse 예시와의 품질 차이를
줄인다. 작은 마일스톤마다 테스트와 로컬 커밋을 수행하며, 동급 품질 여부는 비교 증거로
판단한다. 미검증 항목과 필수 자산·런타임·영상 접근의 부족을 완료로 간주하지 않는다.

This is the authoritative current development objective. The user updated the app's Goal to Godot
and resumed it on 2026-11-16, matching the development direction and this ledger. The earlier Unreal
wording was not marked achieved to replace it. Existing pending outcomes and acceptance requirements
below remain in scope.

The user selected a royalty-free desktop application, then explicitly requested Godot, realistic
lighting/materials/walkthrough, normal and high-performance modes, evaluation of better alternatives,
and configurable colour codes by data-hall context. This supersedes the engine choice in the earlier
Unreal-stage ledger. The fidelity/runtime/CFD/reference-comparison requirements remain in scope.
Do not mark delivery complete from scaffolding, syntax checks or a different renderer's image.

## Required outcomes

1. Execute the real Godot desktop renderer with imported detailed GLB/PBR assets. Preserve graph
   transforms/material slots and record source hashes, camera, pixels, GPU/driver and render method.
2. Tune one opposing-row aisle (six racks, 1.7 m eye height), with open trays/cables/supports, service
   cabinets, complete room context, metric texture scale, readable labels and restrained status LEDs.
   Generic indicators must not pretend to be live telemetry.
3. Provide normal/high graphics modes on the same geometry, plus a capability-aware compatibility
   route. Actual enabled features and fallback state must be visible. Profile changes must not change
   engineering dimensions, colour meaning or numerical analysis values.
4. Evaluate SDFGI, VoxelGI and LightmapGI rather than stacking them indiscriminately. Test real bake
   operations before claiming baked GI support. Cache keys must identify scene/lighting inputs and
   prevent stale GI after edits. Baked LightmapGI is a candidate for low-cost static scenes; changing
   layouts need a dynamic/preview path. GPU/frame measurements and images determine defaults.
5. Evaluate ACES, exposure, SSAO/SSIL, SSR, local ReflectionProbes, glow and shadows. Avoid crushed
   blacks, blown highlights and obscured ports. Fog/flow shaders are analysis overlays with explicit
   provenance, not evidence of a physical simulation. Optional DOF must preserve inspection clarity.
6. Add collision-aware eye-level walkthrough, orbit/inspection views and optional ambient sound using
   owned/generated audio. Test navigation and controls in the running app.
7. Batch repeated geometry/LEDs/cables with MultiMesh where it helps; keep culling/LOD/shadow/update
   costs bounded. Add appropriate floor/label decals. Record actual frame timing and counts; do not
   promise 60 FPS from polygon counts or the phrase "high-performance GPU".
8. Project-default plus hall-specific cable colour/meaning settings persist in project data, appear in
   legends and exports, and agree between Three.js and Godot. Temperature colours remain separate.
9. Connect the app's selected project and solved CFD/what-if fields to Godot. Preserve case/input
   identity, units/axes, solid/thin-face collision rules, pause/speed/density and stale/cancel rejection.
10. Compare the user-supplied videos/available official frames at recorded shots and output conditions.
    Record visible gaps and iterate. "Omniverse-equivalent" remains unproven until actual comparable
    evidence supports it; renderer choice alone does not pass this requirement.
11. Test and locally commit small milestones; preserve unrelated `alt-tab-switcher/`. No paid engine
    subscriptions, third-party reference media or engine binaries enter git.

## Milestones

| ID | Deliverable | Evidence | State |
| --- | --- | --- | --- |
| G0a | Restore full scope and evaluate engine choice | User steering, runtime inventory and official licensing/capability references | `f35ffe4` plus this ledger |
| G0b | Renderer-neutral scene/camera/reference package | Contract/graph/provenance tests, browser ZIP and matching PNG/GLB camera | `31bf73b` |
| G1 | Real Godot GLB import and renderer capture | Verified official runtime, full scene import, source hash/camera/PBR checks and actual GPU PNG | `4c30bd5` |
| G2 | Six-rack aisle and lighting/GI comparison | Normal/high/compatibility images and measurements; real GI bake experiments | Pending |
| G2a | Original server exterior, cooling/height and GPU/NIC/host tier distinction | Catalog dimensions/port alignment tests, browser variant switching and native matrices | Verified in this milestone commit |
| G2b | Runtime GI choices and verified VoxelGI cache | Actual bake/hit/corruption/recovery/light-change captures; real-backend transform/material tests | Verified in this milestone commit |
| G2c | Directed shared fixtures and high-quality area lights | Same-source spot/area/Cycles renders, native profile/cache switching and Compatibility fallback | Verified in this milestone commit |
| G2d | Fixture-derived lighting in actual project handoffs | Browser primitive/source audit, native roll/dimension checks, project GI cache matrix and actual Cycles render | Verified in this milestone commit |
| G2e | Enclosed-aisle light sources and physical blanking gaps | Same-source light ablation, actual nine-light desktop captures and low-ceiling CFD regression | See enclosed-aisle stage below |
| G2f | Liquid-only exterior hoses and manifold service hardware | Shared coupling anchors, geometric clearance/curve checks and actual project/variant native renders | See coolant-exterior stage below |
| G2g | Physical native patch leads | Actual metric port rings, rack/role geometry bounds, non-emissive PBR jackets, full native captures and low-ceiling CFD regression | See physical-patch stage below |
| G2h | Layout-derived local reflection regions | Actual cubemap pixel controls, bounded native selection/UI, same-source hall/local/hall images and unchanged CFD arrays | See local-reflection stage below |
| G2i | Highlight rolloff and native exposure controls | Actual HDR ramp, same-source ACES/AgX views, native UI/profile/CFD invariants and renderer matrix | See display-transform stage below |
| G2j | Physical linear-luminaire assets | Metric component/map tests, actual fixture-source/normal/bounds audit, close renders, unchanged non-fixture assets and fresh low-ceiling CFD | See luminaire stage below |
| G2k | Internal rack cable management | Short port service exits, chassis/post guides, internal side channels and roof entries; actual before/after native views and CFD regression | See internal-routing stage below |
| G2l | Smooth physical cable bends | Curvature/tangent/post-clearance checks, bend-aware tube sampling, relaxed service slack and native exterior review | See cable-bend stage below |
| G2m | Serviceable GPU-server rears | Shared USB/VGA cutouts, formed panels/pulls, air/DLC fan distinction, actual native variants and unchanged CFD/source contracts | See rear-service stage below |
| G2n | Open vertical cable drops and close bend inspection | Device-clearance/strand/rung checks, unchanged support envelopes and actual same-source native close views | See cable-inspection stage below |
| G2o | Constant-radius individual rack jackets | Physical cage deduplication, separated metric lanes, selection/rotation tests and native/field refresh | See individual-jacket stage below; upstream harness fidelity remains open |
| G2p | Curved-jacket fault localization | Sampled segment/capsule distances, bend/inside-radius diagnostics, failing separation gate and actual GPU witness views | Diagnostic milestone verified; physical dressing fails separation and remains open |
| G2q | Reserved rack service volumes and separate return/riser passages | Shared body/socket placement, sub-roof containment guards, actual profile/close captures and current-field refresh | Interim placement verified; full separation still fails, including a roof regression |
| G2r | Reserved curved roof bends and cabinet collectors | Independent curved-capsule/frame guards, rotated/elevated variants, actual profile/close renders and field refresh | Roof bend separation verified; service/stem contacts and upstream harness remain open |
| G2s | Physical rack blanking and revised air-server rears | Actual empty-unit/installation-state audits, both cooling-profile matrices and full app/CFD refresh | Verified for reviewed layouts; broader harness/reference acceptance remains open |
| G2t | Isolated GPU service leads and cooling-fixture clearance | Bounded service heights, actual coolant-triangle guards, strict GPU separation and six-case native refresh | Reviewed geometry/profiles/field handoff verified; broader harness acceptance remains open |
| G2u | Continuous addressed local patch cords | Actual end-to-end cord joins, preserved unresolved peers, native inspection and six-case refresh | Five reviewed joins verified; unresolved peers remain open |
| G2v | Reserved CPU/storage service fans | Strict compute-cord separation, native close views and six-case refresh | Reviewed compute scope verified; broader harness acceptance remains open |
| G2w | Compact host exteriors and node allocation | CPU/storage front/rear hardware, catalog/address conservation and six-case refresh | Reviewed exteriors and field handoff verified; manufacturer equivalence remains open |
| G2x | Nominal 19-inch mounting interfaces | Actual punched rails/blank slots, mounting states and cord-to-metal checks | See mounting stage below; broader fit/performance/harness acceptance remains open |
| G2y | Brushed-metal finish without coherent scanlines | Controlled cooling-profile render pairs, exact asset conservation and actual app viewpoints | Reviewed finish verified; broader asset/reference/performance acceptance remains open |
| G2z | Managed-switch port banks and reusable project validation | Actual catalog-driven app handoff and High close inspection | `f1e8fa2`; dense network dressing remains open |
| G2aa | Component-level routing diagnosis | Actual curve-role attribution and selected-rack/full failed reports | `32f1f0c`; diagnostic acceptance only |
| G2ab | Ordered network side grids and complementary roof bends | Strict grid/metal guards, actual app handoff, controlled High comparison and Compatibility capture | Reviewed grid verified; 85 whole-harness contacts and upstream continuity remain open |
| G2ac | Reserved composite local patch cords | Actual project-wide local/metal guards, preserved context on selection, rotations/cache/failure checks and controlled native views | Reviewed local scope verified; 45 default/49 strict whole-harness contacts remain |
| G2ad | Separate collectors for unresolved local branches | All located cabinet cords and actual network metal clear; source inventory conserved; real native warning and controlled views | Geometry scope verified; two shared-cage connections, missing interfaces and upstream continuity remain open |
| G2ae | Reusable pluggable exteriors and lit PBR materials | Mating/exit/template guards, actual app export conservation and controlled native close views | Reviewed connector scope verified; broader asset fidelity and harness acceptance remain open |
| G2af | Occupancy-aware network cable retention | Actual manager-interference finding, full network cord/metal guards and controlled native views | Upper retention verified; intermediate support planes and full harness remain open |
| G2ag | Continuous support-height intervals and flush feet | Actual straight-chain basis, pierced anchors, unchanged cable export and controlled native views | 25 bands fitted; one nominal plane and wider harness/fidelity acceptance remain open |
| G2ah | Metric jacket UVs and shared polymer PBR finish | Exact shape/colour conservation, current native pairs and air/liquid reference output | Surface pipeline verified; visual gain is subtle and mesh/asset fidelity remains open |
| G2ai | Refined jacket silhouettes and native detail budgets | Nested 8/16 sections, actual native source/pixels and Normal/High/full primitive counts | Detail pipeline and LOD verified; frame time and broader image fidelity remain open |
| G2aj | Shared reference harness planning and sidewall GPU managers | Air/DLC before/after fronts/rears; 156 reference and 390 project GPU cord surface checks | Reference routing and current GPU surface clearance verified; upstream binding/realism remain open |
| G2ak | Registered tray backbones and ordinary-sized representative jackets | Actual app source conservation, same-camera native pairs and reusable route diagnostics | 51/56 representative corridors found; five schematic fallbacks and full physical continuity remain open |
| G2al | Tray intakes, signed riser facing and landing openings | Nine focused cases, actual app handoff and five native High views | Bounded exterior correction reviewed; installed upper-harness clearance remains unestablished |
| G3 | Walkthrough, surfaces, LEDs, labels and sound | Actual controls/collision/inspection evidence; owned/generated assets | Pending |
| G3a | Native inspection and level-floor collision walkthrough | Native input/physics matrices for reference and actual project, exact camera restoration and geometry audit | Verified in this milestone commit |
| G3b | Height budget and common finished-floor datum | Actual desktop structural/clear-height examples, 3 m native CFD, underfloor/grid notes and unchanged equipment | See height stage below |
| G3c | Physical GPU/service inspection viewpoints | Actual five-view controls, exact poses/free spawns and normal/high/Compatibility captures | `90288f8` |
| G3d | Optional background depth of field | Actual focus-plane/background GPU pixels, native controls/performance and unchanged geometry/CFD data | See focus stage below |
| G3e | Optional original room ambience | Actual own-bus mixed PCM, native preset/volume/focus/quality/close controls and preserved CFD arrays | See ambience stage below |
| G4a | Project/hall colour semantics | Persistence/inheritance/export tests, actual browser edit/reload and native palette intake | `af32eee` |
| G4b | Custom project convention in the native project scene | G5a project handoff and actual native render/material audit of the edited project | `14db84f` |
| G5a | Exact project scene/camera handoff | Actual edited project GLB in native normal/high/compatibility, full instance/material/identity checks | `14db84f` |
| G5b1 | Actual app/native launch bridge | Detailed interior, verified GPU readiness, stale/update/close/cancel and full 250 MB transfers | `29ee748` |
| G5b2 | Actual desktop shell and runtime package | Development Electron + native high/exit passed; archive verified; packaged EXE execution blocked by Device Guard | See desktop stage below |
| G5b3 | Native numerical-field reference | Lossless actual baseline, numerical comparison, visible GPU tracers and controls; CPU bottleneck measured | See numerical-field stage below |
| G5b4 | GPU-resident tracer integration | Actual GPU numerical/input-hash/control/projection/depth tests and sequential whole-frame measurements | `f22412b` |
| G5b5 | Desktop field/selected-case binding | Actual Electron normal worker + five what-if fields, lossless hashes, physical containment and stale/exit acknowledgements | Verified in this milestone commit |
| G5b6 | Native solved temperature sections | Exact grid/solid textures, three orientations, actual GPU depth/colour tests, field controls and desktop stale binding | See temperature-section stage below |
| G5b7 | Analysis illumination isolation | Shared temperature palette, explicit GI/shadow exclusion and actual physical-reflection positive controls | See analysis-isolation stage below |
| G5b | CFD/what-if and app lifecycle connection | Real app/native handshake, numerical field identity, playback and stale/cancel tests | G2t current + five-case refresh verified; G2s removed-panel case verified; larger acceptance remains open |
| G6 | Performance and reference iterations | MultiMesh/LOD/culling budgets, measured timings, comparable shots and documented gaps | Pending |
| G6a | Native 3D resolution control | Actual shader-buffer probes, UI/geometry/camera/GI invariants and same-source scale captures | Verified in this milestone commit |
| G6b | Runtime mesh LOD and full-detail override | Unchanged source surfaces, actual near-view/UI/CFD invariants and sequential normal/high/Compatibility measurements | See geometry-detail stage below |
| G6c | Finer native batches and measured walking routes | Actual capsule traces, 8/2/8 controls, complete source-resource audit and close hardware images | See walking-performance stage below |
| G6d | Verified native motion clips and efficient capture | Fixed-delta camera/field evidence, encoded/decoded frame checks, same-pose temporal comparison and lossless raw capture | Capture/codec verified; native AA follow-up in G6e |
| G6e | Native AA choices and sharper High motion | Same-source TAA/FSR2/MSAA4 movies, uncaptured walking traces, actual UI/field/backend checks and desktop startup | See antialiasing stage below; broader aliasing/reference acceptance remains open |
| G6f | Asset mipmaps and GPU sampling | Original pixels preserved, role-aware pyramids, native GPU pixel controls, same-source timing and solved-field video | See texture-sampling stage below |
| G6g | Pause duplicate web preview during native viewing | Actual focus/frame/field/image controls, minimized-window observation and unfocused detailed export | See preview-handoff stage below |
| G6h | Preserve colour ambient lighting in Compatibility probes | Actual backend pixel controls, same-scene probe ablation and visible native air-server rear | See probe-ambient stage below |
| G6i | Bound decoded cable-plan candidate storage | Float64/pinning regressions, identical plan diagnostics, actual native source comparison and field refresh | See candidate-storage stage below; whole-app/GPU performance remains open |
| G6j | Independent native lighting choice | Same-source render-cost experiments, actual widget/cache/backend controls and field preservation | Reviewed controls and six-case refresh verified; facility/motion performance remains open |
| G7 | Integrated acceptance and delivery | Current runtime artifacts, regression checks, guides and milestone commits | Pending |
| G7a | Current review materials and Windows portable build | Current worker/native baseline, five-case input reuse, Normal/High walks, encoded motion and standalone comparison | Materials verified; Windows executable launch blocked by Application Control; full goal remains open |

## Evidence log

- Godot is the chosen native engine. Unreal has not been installed; no paid purchase was made.
- Downloaded Godot 4.7.2 stable from official `godotengine/godot-builds` release assets into ignored
  `_workspace/graphics-tools/godot/`. Verified the archive against official SHA512-SUMS before
  extracting inside that directory. Actual binary reports `4.7.2.stable.official.ed1daf0bf`.
  Archive SHA512:
  `83decd58fdf67b9d657958a1ae6bf1929c20785315a81effe245874cdc57acb709bf868e00778a96984338c1b29dafdb453c6847747694621c6ecf5da2259993`.
- G0b: exported scene package contains exact GLB, browser PNG, camera/quality/units/hash manifest and
  optional reference-video request/notes. Graph validation rejects cycles/multiple parents, malformed
  transforms/roots and external asset dependencies. Export freezes quality/navigation controls.
- G0b: four affected test files passed (42 tests); web types and production build passed. Actual Chrome
  downloaded and verified a package with 144 meshes, 134 materials, 24 images and matching 1042×586
  PNG/recipe. Report: `_workspace/handoff-review/2026-11-13T05-24-34-668Z/`.
- Reference-video selection and requested start positions are recorded honestly: the requested start
  is not verified playback time. The headless capture did not show a decoded reference frame, so
  runtime import and visual-equivalence acceptance remain pending. No media playback was mocked.
- G1: actual Godot 4.7.2 Vulkan/Forward+ captures on AMD Radeon 8060S, using the G0b GLB
  SHA256 `298af6a2de91e79b873fbf39e1aed277aa2193c6aae92b0b03b01a63c325d9d2` and its
  exact 1042×586 tray camera. Imported 294 mesh instances / 1,591,288 triangles, 134 materials,
  74 normal-mapped and 74 roughness-mapped materials. Actual desktop rendering, not dummy mode.
  `_workspace/godot-review/2026-11-13T12-38-55-240Z/`: normal GPU mean 1.70 ms / wall-frame
  mean 2.23 ms; high GPU mean 2.73 ms / wall-frame mean 3.31 ms. At least four seconds/120 frames
  of warmup and three seconds of sampling. Small stationary scene results do not establish whole
  facility or moving-camera performance. The initial cold capture contained compilation stalls;
  retained logs are not silently treated as steady-state measurements.
- G1: actual OpenGL compatibility capture passed, explicitly reports `fallback: true` and disables
  unsupported GI/SSR/SSIL. `_workspace/godot-review/2026-11-13T12-40-09-214Z/`; wall mean
  4.26 ms on this GPU. Normal/high preserve the same geometry and source camera.
- G1 visual inspection: detailed trays/cable jackets/perforations survived import, but the initial
  open-room lighting is too bright on metal and lacks room depth. G2 must address this. Godot emits
  a seven-texture RID warning on Forward+ process shutdown despite explicit scene/probe retirement;
  captures and validation pass, but the warning is an unresolved runtime limitation to investigate.
- Supporting fix `5860e06`: first-edit autosaves now await the outstanding edit-lock acquisition before
  capturing save headers. The actual colour-editor review exposed a self-lock race; a focused API
  test checks no premature request and the final token/base revision. Existing lock conflict rules remain.
- Reference inspection: NVIDIA's [facility design article](../../README.md#third-party-content-and-provenance) links the user's `Odve87ieiYE` video and publishes
  an associated 5.4054-second local-review clip. Decoded actual frames with HTTP byte-range seeking;
  the tool rejects a decoded time more than 0.12 s from the requested shot (an initial stale-frame run
  is not accepted). Verified evidence: `_workspace/reference-frames/2026-11-13T14-37-33-444Z/`;
  decoded times 0.367, 1.034, 1.702, 2.369, 3.070, 3.737, 4.404 and 5.072 s. Source SHA256
  `584af861a025e59de7cdee97834ebf1356d45883ba0b764764df35278185a675`.
  This is a related official clip, not verified playback of either complete user-supplied YouTube video.
  Reference media remains in ignored `_workspace/`; only the repeatable inspection tool enters git.
- Visible reference gaps: densely dressed per-port cables, dark powder-coated rack frames with
  contrasting metal sleds, real backplane/manifold/rail detail and bounded LED emission. Official
  equipment stills also show bright maintenance lighting and restrained floor reflections. Do not adopt
  the suggestion that 90% of a data centre must be dark, excessive bloom or fog that obscures inspection.
  Six opposing generic racks will test room depth, not reproduce the vendor-specific rack geometry
  or establish numerical-analysis accuracy from a promotional image.
- G4a: Settings → Colour codes provides a colour picker/HEX and meaning per stable cable role;
  project defaults and hall overrides persist in project JSON, are undoable, respect read-only mode
  and preserve inheritance on reset/duplication/export. Cable jackets, boots, hardware bands and
  the legend share the palette. The resolved convention enters layout JSON and GLB extras; native
  legend swatches are unlit sRGB while jacket surfaces retain PBR lighting. CFD context keys exclude
  hall display conventions, so recolouring does not cancel a numerical solve.
- G4a tests: 9 affected files / 67 tests passed; full package typecheck and web production build passed.
  Actual Chrome colour edit/reload/reset and 117,524,976-byte detailed GLB passed at
  `_workspace/cable-colors-review/2026-11-13T14-42-42-811Z/`. One compute rack, two network racks
  and service equipment form the representative fixture; `--full` retains the full reference fixture.
  The GLB's tagged RoCE bundle material and legend agree with hall override `#bd30ff` and meaning
  `Hall A · compute uplink`; Hall B inherits project `#ff6b35`. Routes/equipment/network data unchanged.
- G4a native intake: actual Forward+ capture checked all six convention values against the source
  GLB (default reference colours) at `_workspace/godot-review/2026-11-13T15-04-50-317Z/`.
  Custom-project GLBs still need the project-camera/native handoff in G5; do not count this default
  reference render as proof of that remaining integration.
- Export robustness: the full fixture exposed a real Chrome final-Blob `NotReadableError` on a
  259,778,012-byte GLB even outside the sandbox. Added direct standard GLB packing from the same
  generated JSON/chunks, independently imported with GLTFLoader (including Unicode metadata and
  world coordinates), and extended the Blob URL lifetime for large downloads. The representative
  fixture passes; the full fixture's end-to-end download must be rechecked in G6. Failed/null exports
  are never accepted as valid files. Keep this stress case visible rather than claiming it passed.
- G5a/G4b: actual normal-project GLB now embeds its own project/hall/revision, camera position,
  target/up vector, FOV, clipping planes, output pixels and quality. The asset-lab presets are not
  substituted for a project camera. Capture uses an immutable node/material snapshot and imports
  the verified byte buffer, avoiding a second file read after SHA validation. Large capture pixels
  are independent of the desktop window size.
- Runtime gap fixed: Godot rejected `EXT_mesh_gpu_instancing` from the initial Three.js export.
  Portable snapshots now expand shared-mesh nodes with exact per-instance matrices/colours and
  equipment IDs; wide Line2 shader geometry becomes real 3D line segments. Native spatial batching
  reconstructs MultiMesh groups. A real-backend test verifies nested rotated/nonuniform-scaled
  transforms, identity and transparent-material preservation. Dummy/headless MultiMesh returns
  identity matrices and is explicitly not accepted for this test. GLTFState's runtime scene-node map
  also exposed stale importer IDs on one run; native identity reads now traverse the generated tree.
- Edited-project source: `_workspace/cable-colors-review/2026-11-13T15-45-14-961Z/scene.glb`,
  SHA256 `de7f226e2568190ef17df84d538017571cc595aefdde0cb8ac59e40ae18df998`,
  117,706,012 bytes. Browser edit/save/reload/inheritance/material export passed, with actual camera
  and 2157×1512 pixels. Current focused web contract/snapshot tests passed, with web types/build.
- Native renders keep all 2,120 physical mesh instances / 1,263,354 triangles, 164 materials,
  43 images and 83 mapped PBR materials. 1,886 repeated instances become 16 batches; render nodes
  decrease to 250. Source equipment-identity count (152) and native jacket albedos are checked:
  RoCE sRGB `[0.74117649,0.18823530,1]` agrees with `#bd30ff` and the custom legend meaning.
  Normal (current importer): `_workspace/godot-review/2026-11-13T16-53-37-450Z/`, wall mean
  5.96 ms / GPU 4.79 ms; earlier baseline 4.95 / 4.45 ms. Both are short-run measurements.
  High: `_workspace/godot-review/2026-11-13T16-31-18-505Z/`, wall mean 10.35 ms / GPU 9.11 ms.
  Compatibility: `_workspace/godot-review/2026-11-13T16-48-09-243Z/`, wall mean 7.82 ms / GPU
  7.66 ms, explicit fallback. Timings cover a stationary representative fixture after warmup, not a
  whole-facility performance promise. Forward+ shutdown still emits the known texture-RID warning.
- G5a is a usable scene-file handoff. It does not complete G5b's solved fields, what-if identity,
  stale/cancel handling or launch/live-update workflow, nor G2/G3's visual/navigation acceptance.

## G2 prototype checkpoint

G2 prototype checkpoint (2026-11-14): six opposing racks, 1.5 m clear aisle and a 1.7 m
camera now share room bounds, six ceiling-light positions and exact per-socket reference
patching between browser and native runtime. Rack feet contact the floor. Focused aisle,
asset and camera tests passed (8 tests); types/build passed. Source package
`_workspace/handoff-review/2026-11-14T02-51-45-620Z/`, SHA256
`a2a5c52f79dbfabf61b6bbf25a1369f653ffe1296642a6260a798856d8e642a4`.
Actual three-profile GPU matrix: `_workspace/godot-review/2026-11-14T03-01-18-538Z/`.
Normal/high/compatibility GPU means 4.53/5.64/13.00 ms at 1042×586, with explicit
compatibility fallback. These are short stationary measurements, not a facility benchmark.
Visual inspection and user feedback reject the current generic server/rack/wiring shape
quality. G2 visual acceptance remains open. Next priority is an original Dell/Supermicro
inspired chassis, especially credible connector placement shared with the cable anchors.

## G2a server exterior, cooling and height

The current scope is exterior geometry. An upper GPU tray, middle RoCE/IB adapter tier and
bottom approximately 1U CPU/host tray are distinct. Rear BMC/USB/VGA share the host level.
No internal module layout or cutaway is included. Original details and the official air/DLC
reference inspection are documented in [server-hybrid-chassis.md](server-hybrid-chassis.md).

The asset lab selects two existing eight-GPU-node planning presets: liquid 4U / 177.8 mm /
8 nodes per rack; air 10U / 444.5 mm / 4 nodes per rack. The same catalog/U map supplies
all geometry and cable sockets. Height is not a graphics scale or a universal cooling rule.
Liquid service covers/couplings/auxiliary fans differ from air intake/fan trays. Accelerator
module classification takes precedence over rack liquid heat-capture fraction.

Focused checks passed: 11 files / 48 tests, including real front/rear plate ray tests in both
geometry modes, rotated sockets/exits, separate GPU/NIC/host bounds, 1U host dimensions,
catalog heights/populations, rear-door classification and paths outside chassis bodies.
Full package typecheck and web production build passed. Actual Chrome selector round-trip, portable ZIP and source
PBR/camera checks passed for both profiles at 1042×586, with no browser errors:

- Liquid: `_workspace/handoff-review/2026-11-14T05-32-16-049Z/`, source SHA256
  `7d16e5d3448d6a6f65b09370688203c366aff9349df9490c5f2bd5c0462df0f6`.
- Air: `_workspace/handoff-review/2026-11-14T05-32-25-801Z/`, source SHA256
  `5ce3cc30b5882d407d3fed70137922cda2aedf4a11284112d973486434c7dd93`.

Actual Godot normal/high/OpenGL compatibility matrices for both variants passed at
`_workspace/server-cooling-review/2026-11-14T05-49-34-734Z/`. Source hashes, camera,
1042×586 output, physical instance/material counts, cable albedos and cooling/height/population
metadata agree with the browser packages. Same AMD Radeon 8060S GPU, after warmup:

| Profile | Liquid GPU mean / wall mean | Air GPU mean / wall mean |
| --- | --- | --- |
| Normal | 2.82 / 3.78 ms | 3.80 / 4.81 ms |
| High | 3.84 / 4.85 ms | 5.05 / 6.03 ms |
| Compatibility | 6.61 / 6.78 ms | 10.93 / 11.10 ms |

These are short stationary views, not whole-facility or walkthrough frame-rate promises.
Actual images were inspected for the shorter DLC service-panel/coupling profile and taller
air intake/fan profile. The known Forward+ texture-RID shutdown warning remains documented.
G2's GI comparison and overall visual acceptance remain open; these exterior checks do
not establish Omniverse parity.

## G2b actual GI evaluation and cache

Source: `_workspace/handoff-review/2026-11-14T06-24-56-818Z/`, SHA256
`ef9cdb3709a95c9d9858294f083982e3fbda56ba7d3b5eecdb391432a139af17`.
All comparisons retain its actual 1.7 m aisle camera, 1042×586 output, 696 physical mesh
instances, 2,998,876 triangles and 120 mapped PBR materials. No geometry was removed to
make a GI method pass. Bake proxies preserve exact transforms, visibility and material
overrides; a real-backend nested-scale/MultiMesh test checks this explicitly.

`_workspace/gi-review/2026-11-14T06-42-39-819Z/` contains actual ambient, SDFGI and VoxelGI
renders, normal/Compatibility captures and an interactive `comparison.html`. At review
light gain 2 (an explicit calibration override), measured GPU means were 4.63 ms normal,
5.40 ms high/ambient, 6.07 ms SDFGI and 5.94 ms fresh VoxelGI. These short stationary
measurements do not establish whole-facility or walkthrough performance. Light gain 4
overexposed floor/cable highlights and was rejected. Lighting acceptance remains open.

VoxelGI baked all 696 instances in 8.88 s. The next process reported a verified cache hit
with 47 ms cache preparation. A deliberately corrupted generated resource was rejected
and rebuilt; changing resolved light energy changed the key and baked a separate resource.
Resource checksums, source/camera/material identities and fallback assertions all passed.
Compatibility requested VoxelGI but reported ambient/probe with no claimed bake.
Actual UI-signal tests also switched quality/GI, verified mutual exclusion, moved to another
camera without recreating/rebaking the voxel resource, and checked the disabled GI control
on OpenGL. Six repeated SDFGI↔VoxelGI cycles recorded stable texture memory at
1,005,715,312 bytes in the same settled phase. This short test does not prove long-run
resource stability. Forward+ still reports texture RIDs on shutdown (14 after repeated
switching); the existing cleanup limitation is not treated as solved.

The cache includes source bytes, engine build, resolved lights, bounds, density and bake
settings/revision. Metadata compares the exact serialized descriptor: a first test exposed
JSON numeric/StringName round-trip inequality, which caused unnecessary rebakes; the
native hit/corruption/recovery sequence now verifies the correction. Initial UI preparation
is explicit; measurements start after bake/reflection refresh and warmup.

LightmapGI remains an evaluated alternative for frozen scenes. Official documentation
requires editor baking/UV2 and disallows baking in exported projects; the actual 4.7.2
ClassDB probe confirms no runtime `LightmapGI.bake`, while `VoxelGI.bake` is exposed.
Evidence: `gi-capabilities.log` in the comparison directory. It is not selected for live
editable handoffs. No successful LightmapGI bake or measured quality/speed is claimed.

G2 still needs lighting/reflection tuning and visual acceptance. G3's remaining work, G5b actual
CFD/what-if/app lifecycle integration and later acceptance requirements remain pending.

## G2c directed lighting and area-light evaluation

The previous downward-only rig left rack fronts poorly lit while brightening the floor. Six paired
sources now aim across the clear aisle toward the opposite rack face, with two additional sources
for the end walkways. Fixture geometry faces the same targets and sits behind the light origins to
avoid self-shadowing. A roof-intersection check protects the intended unobstructed path to each
rack face. The rig is `aisle-crosslight/2`; it is a visual reference, not a photometric measurement.

An earlier assumption that this runtime had no rectangle light was incorrect. The actual 4.7.2
ClassDB probe and official documentation confirm `AreaLight3D`. High now uses dimensioned area
sources with soft shadows; normal and Compatibility keep spot approximations. This is capability
checked, with actual counts/fallback shown in the native UI. GLBs without source dimensions keep
spots. The resolved source type, size, direction and energy enter cache identity. An actual native
UI test switches explicit VoxelGI from high/area to normal/spot, verifies a different cache, then
returns to the verified high/area cache. Camera changes alone still do not rebake.

Source: `_workspace/handoff-review/2026-11-14T07-08-29-439Z/`, SHA256
`ed5e6eb1a698fd6cfd8ffcdb10ea1b30b966dbc09ae868612c5c269463404879`.
The source retains the actual 1.7 m camera, 1042×586 output, 710 physical mesh instances,
2,998,964 triangles and 120 mapped PBR materials. Extra fixture meshes account for the small
geometry change from G2b. Server dimensions, cooling profiles and exterior tier layout are unchanged.

At the same source/camera and light gain 1, the high/SDFGI spot render measured 8.49 ms GPU
(`_workspace/spot-light-review/2026-11-14T07-12-06-815Z/`) and area 11.55 ms
(`_workspace/area-light-review/2026-11-14T07-11-30-359Z/`). Area shadows are visibly softer and
the end wall receives more even light. These renderers' light energies are visual calibration,
not equivalent lumens/lux. The initial crosslight-only variant left the end wall too dark and
was not adopted. A later 0.65 gain exposure trial did not sufficiently improve cable highlights;
it remains a review override rather than a new default. Cable highlight and shadow artifacts
remain visible compared with Cycles; G2 visual acceptance and Omniverse parity remain open.

The complete default-gain sequence is at
`_workspace/crosslight-gi-review/2026-11-14T07-13-13-660Z/`, including `comparison.html`:

| Mode | Actual lights | GPU mean | Frame p95 |
| --- | --- | --- | --- |
| Normal / ambient | 8 spot | 6.55 ms | 8.44 ms |
| High / ambient | 8 area | 10.89 ms | 13.06 ms |
| High / SDFGI | 8 area | 11.87 ms | 14.66 ms |
| High / VoxelGI | 8 area | 11.55 ms | 13.45 ms |
| Compatibility | 8 spot | 28.51 ms | 30.86 ms |

These are short stationary measurements on AMD Radeon 8060S, not facility/walkthrough benchmarks.
Compatibility is a capability fallback and was slower here. VoxelGI baked 710 instances in 8.94 s;
the next process prepared a verified hit in 40.8 ms. Corruption/recovery/light-change checks passed.
UI tests passed on Vulkan and OpenGL. Repeated GI switches recorded stable texture memory in
the sampled phase; the known 14-texture-RID shutdown warning remains and is not claimed fixed.

Blender previously replaced the imported rig with fixed review lights. It now validates and reads
the same positions/targets/dimensions, explicit Cycles watts and linearized colour. Camera roll/up
and clipping planes are preserved. The actual 24-sample CPU Cycles render at
`_workspace/blender-review/2026-11-14T07-16-00-272Z/` took 9.18 s, retained all 710 objects /
2,998,964 triangles and passed source/camera/light-transform checks. It is an offline denoised
comparison, not a real-time performance result. Five pure Python contract tests passed; the
browser handoff, 11 affected TypeScript tests, package typecheck and web production build passed.

## G3a native navigation and project envelopes

The detailed renderer now supports inspection orbit/pan/zoom and a UI-selected 1.7 m eye-height
walk. Godot's 0.22 m radius / 1.8 m high character capsule moves at 1.4 m/s (Shift 2.8), stops
at declared equipment/room walls and slides along them. An occupied inspection start searches
for a free nearby spawn. Input is handled after GUI consumption; releases and focus-loss clear
held state. RMB capture/release and Esc return the cursor. Named views/restore leave walk mode
and retain the exported camera pose. Fixed-camera capture mode disables navigation.

Project GLB export now preserves existing nominal picking boxes as metadata-only nodes, with
the same elevated/rotated instance transforms and equipment IDs. Source render geometry/materials
and the stored project are not changed. Godot validates positive finite envelopes before import.
Transformed boxes use conservative global AABBs, so rotated equipment can block extra space.
Navigation is currently a level-floor proxy; containment panels, cables, stairs/ramps and full
facility collision coverage are still pending. It does not reuse or replace CFD solid/thin-face
rules. Old scenes without envelopes explicitly disable walk until re-exported.

Final reference matrix: `_workspace/final-navigation-review/2026-11-14T08-06-50-543Z/`.
Normal/high/Compatibility each passed 22 actual native input/physics/capture checks, including
WASD distance, fixed eye height, faster movement against a rack, wall slide, safe spawn, text-focus
gating, cursor release over UI, Esc, orbit/pan/zoom, panel scrolling and exact camera restore.
The six-rack source hash remains `ed5e6eb1a698fd6cfd8ffcdb10ea1b30b966dbc09ae868612c5c269463404879`.
The capsule stopped at z=0.52983 m before the rack front at z=0.75 m. Focus loss is tested via
the native window signal, not OS Alt-Tab automation. Actual images were inspected.

Actual Chrome project export: `_workspace/navigation-project-export/2026-11-14T07-59-34-750Z/`.
It contains 27 envelope identities matching the visible equipment, no envelope meshes, no browser
errors and an unchanged stored design. Source SHA256
`8d1a1771e7104eeef5c4c5bd04f90d09fa41a16aa3d9d02541c1581b2969b08b`.
Project navigation matrix: `_workspace/project-navigation-review/2026-11-14T08-03-03-287Z/`.
All three render modes passed 11 native checks each, including free eye-height spawn from the
overhead project camera, movement outside equipment, hall bounds and exact restoration.
An initial large-output test exposed resolution-scaled mouse motion; unscaled `screen_relative`
fixed look sensitivity and the actual 2157×1512 project test now passes.

Fixed-camera project import/render matrix:
`_workspace/navigation-project-render/2026-11-14T08-04-16-621Z/`. Source hash, 2157×1512 output,
704 physical mesh instances / 6,429,100 triangles / 189 mapped PBR materials / 27 envelopes agree.
Native batching retained them with 53 batches. Short stationary GPU means were 14.70 / 24.28 /
41.55 ms for normal/high/Compatibility on AMD Radeon 8060S. This project fixture retains its
fallback spot rig; G2c's area lights apply to sources with declared dimensions. These timings are
not walking or full-facility frame-rate promises. The known Forward+ shutdown warning remains.

Four affected TypeScript files / 15 tests, full package typecheck and web production build passed.
The real GI controls/cache/camera test was rerun after the UI/navigation changes and passed;
its repeated sampled texture memory remained stable. G3's sound/optional DOF/remaining surface
work and G5b's native app/CFD/what-if connection remain open.

## G2d actual project fixture lighting

Inspection confirmed that the real reference project already uses `hybrid-gpu/1` for its 6OU DLC
drawers; a different native appearance was not evidence of a separate generic server model.
The material gap was lighting: normal project GLBs lacked a rig and Godot substituted a grid.
`hall-strips/1` now derives the same bounded sample of up to six fixture primitives used by the
browser detailed preview. The recipe preserves primitive IDs, complete fixture count, positions,
strip dimensions and aim. An explicit local up axis preserves the long dimension of Y-oriented
strips. Browser area width now matches the existing 80 mm fixture width. Browser ambient/key/fill
remain preview conventions; shared fixtures do not establish equal photometry across engines.

Native high uses area dimensions and explicit `areaEnergy`, while normal/Compatibility use spot
`energy`. Cycles uses explicit watts. These are visual calibration values, not engineering loads.
Native resolved positions, actual dimensions and basis axes are read from the light objects;
Cycles records actual object orientation rather than echoing its requested direction. Roll joins
the GI key. The geometry, camera, catalog heights and project analysis inputs are unchanged.

Chrome export: `_workspace/hall-lighting-export/2026-11-14T08-29-13-446Z/`, SHA256
`3aa76d5e1c71ee9e2aa190f88fbd156fd571f0bcea0083cccbaec6ec7043898f`.
The project remains unchanged and has no browser errors. Six lights match the authoritative hall
primitives, including four 1.8 m X strips and two 15.402 m Y strips. Source geometry remains 704
physical mesh instances / 6,429,100 triangles, with 27 collision envelopes and 189 mapped materials.
An initial verification rejected decimal tails (`1.8000000000000007` versus `1.8`) in Godot JSON.
Metadata checks now preserve every field/ID and allow only 1e-12 relative serialization noise;
actual float32 dimensions/poses have separate checks. Exact source-byte SHA256 remains mandatory.

Actual native matrix: `_workspace/hall-lighting-render/2026-11-14T08-36-06-810Z/`.
At 2157×1512, measured GPU means were 35.45 ms normal, 87.33 ms high/area/SDFGI and 110.04 ms
Compatibility. A same-period fallback-rig baseline at
`_workspace/hall-lighting-baseline/2026-11-14T08-39-08-678Z/` measured 36.15 / 62.14 / 97.92 ms.
Both sets were substantially slower than earlier-session measurements, so earlier numbers cannot
be used to claim an optimization. In this comparison, area quality has higher GPU cost. The ordinary
spot approximation still leaves dark regions. A normal gain 1.875 review did not resolve this and
was not adopted as a default. Resolution/performance controls and lighting acceptance remain open.

Full actual project GI sequence:
`_workspace/hall-lighting-gi-review/2026-11-14T08-47-16-933Z/`.
VoxelGI baked all 704 instances in 23.93 s; the next process prepared a verified hit in 26.6 ms.
Deliberate corruption was rejected/rebuilt; changed resolved light energy used a separate cache.
Normal/high/Compatibility, source/camera/material/geometry checks and both native UI tests passed.
Project packages have one named camera, so the UI test now exercises real orbit input to verify
camera movement without rebaking. Quality/model switching selects the correct cache. Repeated
sampled texture memory stayed at 1,356,417,904 bytes; the known shutdown RID warning remains.

Actual CPU Cycles, 24 samples, same 2157×1512 source/camera:
`_workspace/hall-lighting-cycles/2026-11-14T08-56-28-156Z/`, 82.13 s. All 704 objects / 6,429,100
triangles / six source axes and dimensions passed the transform audit. It is an offline denoised
comparison, not a real-time benchmark. Ten focused TypeScript tests, six Python tests, package
typecheck and the web production build passed. Omniverse parity, complete interior handoff from
cutaway views, remaining G3 work and native CFD/app integration are not established by this stage.

## G6a native 3D resolution

The native selector and `--render-scale=0.5|0.75|1|1.25` expose a raster tradeoff independently
of the quality profile. The final viewport/PNG dimensions and 2D UI remain unchanged; bilinear
scaling changes only the internal 3D buffer. Default stays 100%. Cameras, engineering dimensions,
render geometry and the numerical grid are not scaled. Lower values visibly reduce fine detail.
The sidecar labels internal pixels as an estimate rather than claiming an unavailable exact API.

The installed engine does not expose the initially considered `viewport_get_render_scene_buffers`
method. Validation instead encodes the actual spatial shader `VIEWPORT_SIZE` into real pixels.
This independently proves the internal resolution changes at 50/75/100/125%, while output remains
320×180. Readback is approximate because of colour encoding. Actual Vulkan and OpenGL probes
and controls passed at `_workspace/scaling-review/2026-11-14T10-24-48-845Z/`.

The same source `3aa76d5e1c71ee9e2aa190f88fbd156fd571f0bcea0083cccbaec6ec7043898f`
was captured at 2157×1512 in both profiles. Camera, materials, all 704 physical instances /
6,429,100 triangles, 53 native batches and source hash agree across scales. Actual images were
inspected: 50% is softer and is not presented as full-resolution fidelity. Same-run GPU means on
AMD Radeon 8060S:

| Internal scale | Normal | High / area / SDFGI |
| --- | --- | --- |
| 50% | 11.20 ms | 17.63 ms |
| 75% | 12.86 ms | 22.84 ms |
| 100% | 15.23 ms | 29.68 ms |

These are short stationary measurements; earlier-session timing fluctuated substantially and
cannot be compared as if conditions were constant. No full-facility or walking FPS is promised.
125% was exercised by the real shader/UI tests, not included in this performance table.
The GI controls test was rerun against the verified project cache and confirms that resolution
changes preserve the same VoxelGI instance/key without a bake. Its sampled texture memory stayed
stable at 1,356,418,160 bytes. The existing 14-texture-RID shutdown warning remains. Project
navigation normal/high/Compatibility again passed 11 checks per mode at
`_workspace/hall-scaling-navigation/2026-11-14T10-29-15-496Z/`.
The full project also passed a 50% Compatibility capture at
`_workspace/scaling-compatibility-render/2026-11-14T10-31-20-329Z/`. Automated captures freeze
quality/GI/resolution/view controls to prevent conditions changing during measurement.

## G5b1 actual project launch bridge and complete interior snapshot

The analysis controls can prepare a detailed native scene without persisting changes to browser
graphics preferences. Hidden shell walls/ceiling/fixtures are restored only in the independent
snapshot. Physical tray and cable detail is included; the native entrance avoids nominal equipment,
declared room holes and conservative containment boundaries. A valid interior inspection camera is
retained. Automatic entrance composition still needs visual acceptance; it is not a reference camera.
Preparation keeps the previous browser image visible and avoids drawing the temporary detailed
geometry there. Ordinary GLB export retains its visible-scene semantics.

Local-only Fastify routes own the configured Godot executable and each process. The client cannot
supply executable paths or arbitrary arguments. Loopback address, Host and browser Origin checks
reject remote sites/LAN requests. Launch is followed by starting/ready/stale/closing/closed/error
states, with a startup deadline, source SHA256 and session identity checks. Godot publishes ready
only after the real desktop renderer has warmed for at least 4 seconds and 120 frames, retaining
its initial PNG. A running PID or headless import is not ready acceptance. Cancelling an exporter or
upload closes any late owned process; project edits mark an existing native view stale.

The first integration exposed a repeated temporary rack-list rebuild, an overly early black-frame
ready signal, and a large binary CDP event exceeding Node's string limit. These were corrected with
a stable list, the render warmup, and ordered 4 MiB binary transfers. The server rejects missing,
duplicate/out-of-order, oversized and corrupt transfers, verifies complete SHA256 before launch,
and removes cancelled/expired transfer files. Native source snapshots remain review artifacts.

Actual full-project UI/GPU run:
`_workspace/native-view-review/2026-11-14T11-23-45-297Z/`.
Normal/Forward+ at 100%, high/Forward+ at 75% and normal/OpenGL Compatibility at 50% all passed
on AMD Radeon 8060S. Each snapshot is approximately 250.85 MB / 7,179,600 triangles, with 27
equipment envelopes. Readiness, exact native/source hashes, detailed mapped materials, restored
walls/ceiling, all equipment IDs, stale/update/close/cancel, unchanged browser preferences and
unchanged project before the explicit colour edit passed with no browser errors. Hashes differ
after that explicit project edit and between independently captured metadata snapshots; the native
frame is checked against its own exact uploaded source. Fifty-three focused TypeScript tests,
typecheck, production web build and a native validation/capture also passed.

This stage validates the local UI-to-Godot bridge. The actual Electron shell and distributable with
bundled runtime still need their own launch/exit test. Native CFD/what-if field playback remains
unimplemented. The automatic entrance and high-mode bloom in these images remain visually weak;
these artifacts do not establish Omniverse parity or a performance benchmark.

## G5b2 desktop shell, shutdown and portable runtime

The user reaffirmed the desktop application target. The existing Electron shell now uses its own
Node runtime, loads repository TypeScript through tsx in development, and uses the compiled server
in a packaged build. Its private Node IPC channel requests graceful server shutdown on Windows;
closing/crashing the desktop parent releases the owned Godot renderer. A bounded process kill is
the fallback for a renderer that cannot respond. No OS security policy was changed.

Actual development desktop test:
`_workspace/desktop-native-review/2026-11-14T13-01-36-267Z/`.
Electron 44.5.1 opened the real application window, generated the full project snapshot, launched
native high/Forward+ at 75% on AMD Radeon 8060S and verified its image/hash. Closing the app
published the native closed state, removed the owned Godot PID and stopped the local server.
The test used isolated data/user-data folders and reported no renderer errors.

Windows release inputs were the verified official Electron 44.5.1 runtime and Godot 4.7.2 binary.
`AIDC_GODOT_BUNDLE_WIN` / `AIDC_GODOT_BUNDLE_LINUX` explicitly select a native binary for each
desktop target. The builder requires/copies official engine LICENSE.txt and COPYRIGHT.txt, records
binary SHA256, and excludes development .godot/Python caches. Runtime discovery prefers that
packaged binary. The desktop-only release exposed a missing output-directory initialization; the
builder now creates it for every target selection.

Created `dist-release/aidc-studio-0.1.2-desktop-win64-portable.zip`, 259.4 MB, SHA256
`7b949cb66815d4d146422a000630837a467bf68f0c4c123e5b1ce8e8b0685f04`.
Extraction into `_workspace/desktop-package-extracted/` verified 2,405 entries, absence of .godot
caches and the copied Godot binary SHA256
`ab1824f85bfd8e0e4128182c000c4003a3e042245b2967848d089b2a04b22424`.
The archive is a build artifact from this stage; later source changes require rebuilding it.

Packaged executable launch was attempted, but Windows reported:
`was blocked by your organization's Device Guard policy` and `Contact your support person for more info.`
The observed stderr is retained by the tool run at 2026-11-14 13:08:12 UTC; the attempted extracted
application was under `_workspace/desktop-package-extracted/AIDC Studio/`. No policy bypass or
replacement executable was attempted. An approved signing/allowlisting process is required to
verify that packaged executable on this PC. The development desktop test is not substituted for
packaged runtime acceptance. Inno Setup is absent, so no setup installer was produced.

Twenty-four focused native-runtime/lifecycle/release-target tests and typecheck passed. Native
CFD/what-if playback, remaining interior/asset/lighting acceptance, full facility budgets, macOS
execution and Omniverse parity remain open. This stage does not complete G5b or the overall goal.

## G5b3 numerical field transport and native reference playback

The `.aidf` packet preserves the actual Float32 temperature/velocity and Uint8 solid/MAC arrays,
with bounded grid/container sizes, project/hall/solver identity, captured canonical inputs, convergence
metrics and source-scene/input/packet SHA256. Portable TypeScript and independent Godot readers
validate structure; activation also verifies hashes. No synthetic airflow is substituted. The first
format attempt assumed binary face flags; the real solver exposed prescribed-flow flag 2, which
must remain passable. Both readers now retain it and only flag 1 blocks a tracer.

`fidelity_field.gd` ports cell-centred fluid-weight-renormalized trilinear sampling, midpoint RK2,
quarter-cell CFL, conservative voxel/corner and thin-MAC-face traversal, finite work budgets and
zero-velocity behavior. Godot float32 vectors use a conservative 1e-7 crossing tie tolerance; numerical
comparisons use a 0.2 mm acceptance limit rather than claiming bit-identical trajectories.

Actual project run:
`_workspace/native-field-review/2026-11-14T13-48-34-858Z/`.
The existing full project was solved at 0.5 m: 24×47×17 = 19,176 cells, converged at 285 steps,
residual approximately 0.00161937. All six array digests match exactly after TypeScript and Godot
decoding. The 128 actual-field queries differ by at most 4.7777e-7 m from the existing web integrator.
Nine additional manufactured cases cover uniform/reverse/linear flow, bounded work, solid/corner
blocking, thin walls, prescribed-flow faces and stationary fields (155 queries total). These
manufactured tests are not presented as solved CFD. Wrong packet/scene hashes and corruption
are rejected. A stationary field produces zero tracers. A final scene+field headless validation passed
and explicitly reports `rendered: false`.

Source GLB SHA256: `85176c557bfb9864bc341baee0e383a74b1d8e74d40fcaa73125d6653716b55d`.
Field packet SHA256: `645804393c0d2b808240145550ae087686aeed4b342e370c71674170ad7f3d9d`.
Input SHA256: `0e93ed447c85c1d4001f0364ee3f96e83f92b5dc38d8c4eef637b7c08afef724`.

Actual native GPU artifacts: `_workspace/native-field-capture/`.
`controls-normal.json`, `controls-high.json` and `controls-compatibility.json` passed movement,
pause, speed/time, density 1k/4k/10k/20k, unchanged source geometry/field, head/tail endpoint transforms
and stale-hide checks on AMD Radeon 8060S. With frozen camera/particles, hiding only the tracer
meshes changed 3,307 / 3,167 / 3,601 pixels respectively above the comparison threshold. PNG pairs
are retained. Physical geometry remains 6,206 instances / 7,179,600 triangles / 189 mapped materials.
Tail length is applied in its local Z basis so rotated paths retain correct endpoints.

The first normal 4k capture measured approximately 117.3 ms for its last CPU tracer update,
120.7 ms whole-frame mean and 11.66 ms GPU mean. It used the existing stationary capture warmup
and 120 samples. This proves a CPU integration bottleneck; density-control timings are functional
tests, not comparable performance benchmarks. The current implementation is a CPU numerical
reference plus two MultiMeshes, not a finished high-performance implementation. The existing
7-texture-RID shutdown warning remains. Twenty-five focused TypeScript tests and typecheck passed.
A final 1k capture after reader/UI hardening is `final-normal-1000.png`: all identities were retained,
with 38.07 ms whole-frame mean, 8.44 ms GPU mean and a 38.36 ms last tracer CPU update. It is a
different density and run, so it is not claimed as a code speedup. The web production build passed.

Remaining G5b work: a GPU integration path verified against this reference, app field transport and
acknowledgement, exact selected-case binding in the exported scene, capture of the exact normal-run
worker inputs, stale/cancel/late-field rejection, and native playback of all five actual what-if cases.
The CLI accepts an explicit source-bound field; this is not substituted for app/what-if acceptance.
Existing source/viewport quality gaps, packaging policy block and other overall requirements remain.

The next GPU path can use [particle shaders](https://docs.godotengine.org/en/stable/tutorials/shaders/shader_reference/particle_shader.html)
or [RenderingDevice compute](https://docs.godotengine.org/en/stable/tutorials/shaders/compute_shaders.html);
the latter requires Forward+ or Mobile. Actual capability and numerical/performance tests must select
the path; the CPU reference remains available for comparison and compatibility.

## G5b4 verified GPU-resident solved-field tracers

The desktop Forward+/Mobile path now uses the global RenderingDevice on the render thread for
the same trilinear/RK2/CFL/solid/MAC traversal as the CPU reference. All six original arrays remain
lossless storage buffers; particle state and two RGBA32F images remain on the GPU. Texture2DRD
feeds one static MultiMesh of head discs and depth-tested trail ribbons. No production playback
calls the diagnostic readback helpers. A 0.08 simulation-second anchor keeps trails legible at high
frame rates; a separate solid/face chord check suppresses unsafe straight segments. The CPU draw
reference now checks that chord too. Compatibility automatically uses CPU; forced GPU fails explicitly.
GPU initialization failure can fall back to the CPU reference with a visible reason.

Actual sequential review: `_workspace/gpu-flow-review/2026-11-14T14-56-23-475Z/`.
Same source `85176c55…716b55d`, field `64580439…70ad7f3d9d`, input `0e93ed44…afef724`,
6,206 physical instances, 7,179,600 triangles, 189 mapped materials and 1438×819 camera/output.
Compute shader SHA256: `ea52262774e19a1b63b7354675029b5a812f490206606f25a071f967960f51ec`.
All 155 GPU numerical queries passed, maximum position difference 9.5368e-7 m; the six GPU source
array hashes match the originals exactly. Runtime tests passed pause/speed, all four densities,
position/temperature texture agreement, safe chords, projection at four independently predicted
screen locations, opaque depth occlusion, quality switching without field reset, actual visible
pixels, stale freeze/hide, stationary zero-count diagnostics and release during pending initialization.
The initial diagnostic-signal test exposed deleting the viewer during its own signal callback;
diagnostics now resume consumers on a later SceneTree frame. The final retained logs have no ERROR.
The existing GI-related 7/14 texture-RID shutdown warning still occurs; explicit release counts for
our eight buffers/two images are not presented as proof that the whole renderer is leak-free.

Whole-frame mean / p95 milliseconds on AMD Radeon 8060S:

| Pipeline and mode | Mean | p95 |
| --- | ---: | ---: |
| CPU reference, normal, 4k | 130.42 | 146.39 |
| GPU, normal, 4k | 9.07 | 9.84 |
| GPU, normal, 20k | 13.05 | 14.25 |
| GPU, high, 20k, 100% | 47.43 | 48.28 |
| GPU, high, 20k, 75% | 29.40 | 30.93 |

Runs were sequential with unchanged physical geometry. CPU spheres/boxes and GPU billboards
are different glyphs, so this measures the complete tracer pipeline, not isolated compute speed.
All GPU capture runs report zero diagnostic readbacks. CPU enqueue time is labelled separately;
viewport GPU timing may omit external compute work. High mode does not reach 60 fps on this PC.
The screenshots were inspected: camera/glass composition and overbright lighting still fall short
of the target. This stage does not establish Omniverse parity or finish app/what-if field binding.

Reproduce with `node tools/quality/gpu-flow-review.mjs --engine ... --scene ... --field ... --spec ...`.
Remaining G5b: attach exact captured normal-worker and selected experiment inputs to the native
scene, transport/acknowledge those fields through the app, reject stale/cancelled transfers and
verify all actual what-if cases from the desktop application. Other open visual, navigation,
packaging-policy and platform requirements remain as recorded above.

## G5b5 actual desktop CFD and selected what-if connection

Normal CFD now freezes the exact experiment/project/options/effective catalog before starting its
worker and posts those captured inputs. A completed result retains that snapshot alongside the exact
result object; changed or restored unrelated results cannot borrow its provenance. The native scene
stores `aidc.native-analysis/1` before hashing, including input SHA256, solver/case/project/hall and
containment mode. The packet then binds to the resulting scene SHA256. Independent server and Godot
readers reject a mismatched pair. Native readiness checks the actual field acknowledgement as well
as the rendered desktop frame. Graphics settings do not quantize the field or change equipment sizes.

The scene transfer optionally owns an ordered `.aidf` transfer. Both files must be complete and
verified before launch; partial/cancelled or late uploads cannot be activated separately on a current
session. Update replaces the owned renderer with a complete new pair. This deliberately retains the
existing snapshot lifecycle rather than adding a competing live-field IPC path. App shutdown also
prevents a late launch during preparation. Catalog changes invalidate native views, including when
the analysis dialog is closed. Native stale commands acknowledge paused/hidden fields.

The app offers an optional CFD tracer checkbox. Actual selected-case engineering analysis is retained
for port hardware/cable exports instead of passing `analysis: null`. Native preparation restores
physical containment independently of a hidden preview overlay, except for the selected no-containment
case. Disabling tracers preserves that scenario geometry too (covered by the export-request test).

Actual development desktop acceptance on Electron 44.5.1 / Godot 4.7.2 / AMD Radeon 8060S:
`_workspace/desktop-field-review/2026-11-14T16-38-37-116Z/desktop-field-review.json`.
The normal worker and all five actual what-if worker cases converged. All six fields opened in native
Forward+ with 4,000 GPU-resident tracers, zero diagnostic playback readbacks, exact selected-input
digests and exact hashes for all six temperature/velocity/solid/MAC arrays. The normal capture predates
the saved thermal snapshot as intended; the test proves it was not reconstructed from the later project.
Source geometry retained 6,206 physical instances / 189 mapped materials; removing containment removed
its actual five meshes (6,201 remaining). PNGs and each complete source/field pair are retained.
Changing cases paused/hid the old native field before replacing the renderer. Every preceding process
closed, and closing the Electron app closed its final renderer and local server. No page errors occurred.

The first review stopped after solving the five cases because Playwright's browser download event
did not acknowledge Electron's native save dialog. The tool now observes the actual Electron
DownloadItem and writes into its isolated review directory; the complete rerun passed. This is
development-runtime acceptance, not packaged-EXE or macOS acceptance. Sixty-two focused tests,
typecheck and the production build passed. Existing GI shutdown warnings and visual gaps remain.

New user steering (15 November): audit floor-to-floor height, structural/floor/ceiling void depths,
usable room height, rack/equipment elevations and overhead service/maintenance clearances together.
The reference project currently uses 6 m clear height plus 2.38 m ceiling plenum; this is a sample,
not a fixed data-centre requirement. Low-ceiling cases and shared 3D/CFD vertical coordinates require
explicit verification next. Temperature slices, remaining visual/navigation/sound work, performance
and reference comparison, policy-blocked packaged execution and other G7 requirements remain open.

## G3b height budget, FFL consistency and low-ceiling review

The user observed buildings around 3–4 m but explicitly supplied no fixed target or standard. The
reference project's 6 m clear room + 2.38 m return plenum is retained as sample data; project heights
are not silently replaced. Site now provides a vertical section and optional structural floor-to-floor
constraint, explicitly measured lower-slab-top to upper-slab-top. Its budget is raised-floor build-up
+ clear room + return plenum + upper slab. An explicit button derives clear height from that budget.
Upper slab defaults to the lower slab thickness with an estimate label; no adjacent-floor finish
assumption is hidden behind a generic floor-to-floor label. Rack/equipment and actual modeled
service/fixture tops, ceiling gap and requested service access space are shown. Height-envelope
warnings are distinguished from a spatial clash check. This does not auto-repack services or scale racks.

The audit found contradictory legacy raised-floor primitives: equipment and CFD used FFL z=0 while
the raised-floor plane was positive. Architectural primitives/datums now put the finished surface at
0 and the structural slab below the raised-floor void; section bounds include the lower slab. Existing
native room floor/equipment already used z=0. Fixture heights no longer force a 2.6 m minimum above
a lower ceiling. Duct extensions reach the declared ceiling without inventing a minimum 0.3 m rise.
Exploded systems drawings no longer inflate the room ceiling or invent a minimum 0.8 m plenum.
Default fixture/access-space source labels are estimates, not unverified standards-compliance claims.

CFD retains its current above-FFL domain. Geometry/domain notes now survive solver snapshots and
workers and appear in the CFD panel: raised-floor flow is excluded, coarse vertical-grid height is
an approximation, and overheight equipment may be cropped by rasterization. This is disclosed, not
presented as exact cut-cell meshing or valid physical clearance. Native playback shows the actual
grid z range and the underfloor exclusion. Numerical array values/integration algorithms are unchanged.

Final actual desktop review: `_workspace/height-review/2026-11-14T17-08-41-984Z/height-review.json`.
Only isolated review inputs were edited. With 0.30 m raised-floor build-up, 0.40 m return plenum
and 0.30 m upper slab, entered structural heights of 3/4 m derived clear heights of 2/3 m.
The 2 m room correctly reports equipment/overhead conflicts. Both preserve the existing equipment.
The 3 m room's actual 0.5 m worker CFD converged at 105 steps, residual about 0.00984864. Declared
top = 3.4 m; uniform-grid top = 3.5 m, explicitly recorded in its notes. Actual Electron + native Godot
Forward+ opened this source-bound field on AMD Radeon 8060S with 4,000 resident GPU tracers, zero
diagnostic readbacks and the same 6,206 physical instances. Native source/field bounds and captured
input heights agree. Raising clear height to 4 m invalidated the solved result and paused/hid the old
native field; app shutdown closed the owned renderer. No page errors occurred. PNGs were inspected.
Ninety-five focused geometry/drawing/CFD/lifecycle/i18n/field tests, typecheck and production build passed.

This is a height-budget and datum milestone. Independent beam/finish-panel thickness, detailed
underfloor construction/air supply, service blockage/porosity and structural/BIM validation remain
open; numerical uniform-grid boundary approximation remains. Current camera/glass composition,
lighting/reference comparison, native temperature slices, sound, remaining navigation/performance,
packaging-policy and platform requirements are not closed by this review.

## G3c physical inspection viewpoints

The native export now identifies actual GPU cabinet envelopes, front directions and adjacent
containment corridors in world coordinates. Short closed-door aisles no longer fail an unrelated
3 m empty-runway rule. Named views expose the GPU aisle, service row, focused rack front and
rear. An automatic hot-aisle export starts at a collision-free service face when available, so the
upper GPU tray, middle RDMA tier and lower host connectors can be inspected immediately. A valid
existing interior camera is preserved. No-containment comparisons retain aisle hints without
creating phantom panels. Equipment dimensions, placement and solved-field arrays do not change.

Both readers validate named poses, orientation, FOV and clipping before the native selector uses
them. The native CLI also accepts an explicit named view. Actual Electron + Godot review:
`_workspace/viewpoint-review/2026-11-14T17-47-36-064Z/viewpoint-review.json`.
Six GPU racks in an isolated 3.6 m clear review room opened at central cabinet `eq-du01-a-02`.
All five view controls exited walking and restored exact exported positions/directions/FOVs,
with free capsule spawn points and unchanged 7,672 physical instances / 8,379,228 triangles /
189 mapped materials. Seven sequential normal/high/Compatibility captures retained the source
hash and physical geometry. The deterministic pose suite now consumes unrelated desktop input;
the existing native input/physics suite remains separate. Twenty-one focused tests, typecheck
and the production build passed. Electron and its owned native process closed normally.

Captured service-row normal/high mean luminance was 0.140/0.491; the hot aisle was 0.043/0.333.
Inspection found a substantial lighting-model mismatch, excessive bright glass/metal in high mode,
continuous containment blanking veiling the rear faces, and disconnected front DLC sockets.
These captures establish accessible inspection views, not reference visual equivalence. Lighting,
physical blanking gaps, exterior coolant detail and the previously listed open requirements remain.

## G2e enclosed-aisle illumination and gap blanking

Inspection found two actual scene defects: continuous translucent containment side boxes covered
the rack faces, and the shared fixture generator explicitly excluded the enclosed aisles without
providing an interior source. Increasing ambient light alone would not fix either model defect.
Core shell geometry now subtracts intersecting equipment envelopes from boundary blanking in both
plan and height, retaining real gaps (including gaps below elevated cabinets). The viewer uses
opaque powder-like gap panels. Roof/chimney/door geometry and equipment sizes remain independent.
Coverage tests check empty/cabinet cells, rotation, elevations, unrelated halls and complete rows;
this uses planning envelopes, not vendor air-sealing CAD or an updated porous CFD boundary model.

Containment headrails now carry estimated task-strip primitives below their declared top/room
ceiling. Their actual IDs, positions, axes and dimensions feed the same browser/native lighting
recipe. Enclosed and open strips share a bounded nine-source sample. These are visual estimates,
not verified site luminaires, measured lux or electrical-load additions. Broad-hall source selection,
local reflection probes, light culling and moving-camera facility performance still need work.

Held-source area/spot evaluation is retained under `_workspace/lighting-review/area-before/`
and `area-lower/`. Area lighting in normal mode increased service-row whole-frame mean from about
18.6 to 23.5 ms, so normal retains spots. Area gain 0.35 reduced the excessive service-front
brightness; the new `hall-strips/2` recipe applies that calibration (7 per area rather than 20).
Both profiles still use the same fixture geometry and bounded selected sources.

Final actual Electron / Godot 4.7.2 / AMD Radeon 8060S review:
`_workspace/viewpoint-review/2026-11-14T18-02-41-555Z/viewpoint-review.json`.
Source SHA256 `cb9cff5f3e039e6611b330a979eff946b06f73dc7189dbbc7bd498cc052ed5e3`.
All five controls/free spawns and seven sequential 2158×944 captures passed, preserving 7,675 physical
instances / 8,379,216 triangles / 189 mapped materials across quality modes. The three additional
instances are task-strip fixtures. PNGs were inspected. Stationary whole-frame means:

| View | Normal Forward+ | High Forward+ | Compatibility |
| --- | ---: | ---: | ---: |
| GPU hot aisle | 9.17 ms | 21.27 ms | 24.81 ms |
| Service row | 18.53 ms | 32.20 ms | — |

The coarse image mean luminance changed from 0.043/0.333 to 0.220/0.420 for the hot aisle
(normal/high), from 0.140/0.491 to 0.212/0.307 for the service row, and from 0.006 to 0.076 for
Compatibility's hot aisle. This is a simple diagnostic, not a perceptual parity metric. The rear
connectors are now readable in normal mode; Compatibility remains visibly darker and simpler.
These short stationary measurements are not a full-facility 60 FPS claim. Known texture-RID exit
warnings remain. Full reference equivalence and disconnected DLC exterior hoses remain open.

Low-ceiling desktop regression:
`_workspace/height-review/2026-11-14T18-06-02-024Z/height-review.json`.
The 3/4 m structural examples again derived 2/3 m clear rooms. The 3 m scene retained every
equipment placement and each catalog-sized collision envelope, while importing all 6,210 current
physical instances. The actual CFD still converged at step 105 / residual 0.00984864 and opened
with 4,000 resident GPU tracers, zero diagnostic readbacks, exact scene/field binding and successful
stale-hide/app shutdown. The 3 m example still reports 0.64 m service-plus-access deficit; it is
not presented as a fully fitting design. Underfloor flow and uniform-grid notes remain visible.
The QA now verifies dimensions and source instance counts instead of treating an old hard-coded
mesh count as proof of unchanged equipment. 103 focused geometry/drawing/handoff tests, typecheck
and production build passed; no page errors occurred.

## G2f liquid-only exterior service hardware

The shared chassis contract now supplies the same two GPU-tier coolant-coupling anchors to the
metal relief and mating hoses. Supported liquid GPU drawers receive black protective hoses,
front-facing metal couplers/strain-relief boots, supply/return identification bands and two clamped
vertical manifold exteriors. Air modules (including rear-door heat capture) do not receive DLC hoses.
The first short side-facing route was replaced with a smooth U-shaped service loop after checking
its tight curvature. Tests cover exact axial endpoints, all four rotations/elevation, manager clearance,
GPU-tier bounds, uppermost drawers, finite geometry, portable provenance and a tube-curvature guard.
That guard is not manufacturer bend-radius compliance. Cabinet/node heights, logical network
addresses and engineering inputs are unchanged. No internal GPU/CPU boards or cutaways were added.

The corrugation normal/roughness texture is original deterministic data with metric UV pitch and
ordinary portable PBR materials. Real coupler/collar/boot/bracket geometry survives export. The
`aidc.coolant-exterior/1` metadata explicitly labels the original unrated exterior and capped
manifolds' `upstream: unbound`. This is not yet connected to the derived facility branches, an
installed hydraulic bill of materials or a new CFD solid/flow model. Header binding and appropriate
mechanical/flow sizing remain required; see `server-hybrid-chassis.md` for the detailed boundary.

Actual Electron/Godot six-rack review:
`_workspace/viewpoint-review/2026-11-14T18-32-11-127Z/viewpoint-review.json`.
Source SHA256 `dc024081a7f2e28199fc90bf16456f4550ab7910cfc5c56a8e5cb2d681543a85`.
Each of six actual project GPU racks contains ten service hoses (60 total), preserving the existing
five-node / 6OU / 288 mm device population. All five camera controls/free spawns and seven sequential
normal/high/Compatibility captures passed. The 7,711 physical instances, 8,611,200 source triangles,
195 mapped materials, source hashes and actual poses agree across profiles. PNGs were inspected.

Independent actual asset-lab switching/export and Godot high captures:
`_workspace/coolant-source-review/2026-11-14T18-45-16-950Z/coolant-source-review.json`.
The 4U / 177.8 mm / eight-node liquid preset carries sixteen hoses per rack; the 10U / 444.5 mm /
four-node air preset carries none. Both retain eight GPUs per node and their own camera heights.
The source/variant checks were added to the repeatable handoff tool. Twenty-six focused tests,
full typecheck and production build passed. No page/import errors occurred; the known seven-texture
RID shutdown warning remains. Reference-video playback and Omniverse equivalence are still unproven.

Performance remains open. The first short-route source measured about 32.6 ms in its service-row
high capture, but later captures of both retained and current sources became much slower. Current
single-source high replays under `_workspace/coolant-performance/` measured 91.6 ms for that earlier
source and 97.7 ms for the corrected U-loop source with unchanged camera/output/lighting/features.
Do not attribute the whole slowdown to the new geometry or reuse the earlier timing as a current
performance promise. Source triangles increased by 2.8% from G2e; that is not a frame-cost estimate.

Diagnostic `passes.json` retained 16.62 million rendered primitives / 816 draws with shadows and
8.66 million / 432 draws without them; disabling the one-shot probe added no benefit. A uniform
shadow-atlas experiment (`atlas.json`) also reduced the extra draws, but whole-frame time only
changed from about 97.7 to 92.3 ms. Its shadow pixels were not independently validated, and no atlas
change ships from this experiment. The cause of the broader runtime change is unresolved. G6 next
needs actual render-pass/culling investigation, spatial treatment of broad world-space cable meshes,
moving-camera measurements and quality controls that retain the detailed geometry. Local probes,
upstream coolant binding, the previously listed remaining requirements and packaged-runtime policy
block remain open; this is a verified exterior-detail milestone, not full delivery.

## G6b adaptive geometry detail with a full-detail override

Runtime GLB import now generates additional meshoptimizer LOD index buffers for large static
triangle meshes before scene generation. Small meshes, blend shapes and skinned vertex formats are
excluded. All original base attributes, indices and material objects remain unchanged. Native
**Geometry detail · adaptive/full** is independent of lighting quality and internal 3D resolution;
adaptive uses 2 px projected error in normal mode and 1 px in high mode. Full uses threshold zero,
disabling automatic LOD. Switching quality preserves an explicit full selection. Preparation of the
current six-rack source takes about 2.4–2.7 seconds; no cache or full-facility memory budget is claimed.

The source test fingerprints all 339 original surfaces, including base indices and material identities:
`_workspace/coolant-performance/lod-source.json`. Every fingerprint agrees after preparation;
103 surfaces receive 800 additional LOD levels. The original source SHA256 remains
`dc024081a7f2e28199fc90bf16456f4550ab7910cfc5c56a8e5cb2d681543a85`.
The 7,711 physical instances, 8,611,200 base triangles and 195 mapped materials are unchanged.
The numerical mesh test also verifies valid decreasing LOD index counts and the full/normal/high
thresholds. No cabinet dimensions, engineering inputs, cable conventions or CFD arrays are edited.

Real desktop controls captured full/adaptive/full for service row, rack front/rear and GPU aisle in
both profiles: `_workspace/lod-review/controls/lod-controls.json`. Near-front and service PNGs were
inspected: connectors, tier dividers, perforations and corrugated coolant hoses remain legible.
Image metrics record temporal full-repeat noise separately, rather than equating every changed pixel
with LOD error. The high near-front luma RMS delta was 0.226 (0–255 scale), versus 0.147 for repeated
full detail. This is a local inspection result, not reference-video parity or a moving-camera guarantee.

The matching low-ceiling scene/field controls at `_workspace/lod-review/field-controls-final/` also preserve
the paused field SHA/input SHA, density, elapsed state and resident tracer object across all switches,
with zero diagnostic readbacks. This source is the earlier 6,210-instance height-review scene; it is
not substituted for the current coolant-source visual/performance measurements.

Sequential actual Godot 4.7.2 / AMD Radeon 8060S / 2158×944 service-row captures:

| Condition | Whole-frame mean | GPU mean |
| --- | ---: | ---: |
| High, full detail | 96.49 ms | 94.16 ms |
| High, adaptive | 64.17 ms | 61.69 ms |
| High, full repeat | 97.56 ms | 95.14 ms |
| Normal, adaptive (final matrix) | 23.62 ms | 21.47 ms |
| High, adaptive (final matrix) | 65.60 ms | 63.23 ms |
| Compatibility, adaptive | 63.03 ms | 62.73 ms |

Evidence: `_workspace/lod-review/full/2026-11-14T19-09-44-780Z/`,
`adaptive/2026-11-14T19-12-04-384Z/`, `full-repeat/2026-11-14T19-21-07-294Z/`, and
`matrix/2026-11-14T19-22-05-602Z/`. Source/camera/output/profile checks pass in every capture.
The first pair reduces rendered primitives from 16,615,290 to 4,251,514 while retaining 816 draws,
and reduces whole-frame time by about one third. These short stationary measurements still fall
short of 60 FPS on this PC. Compatibility is a capability fallback, not a speed guarantee.
Spatial culling, moving-camera budgets, full-facility load, local reflections, upstream coolant binding,
native temperature slices and the previously listed delivery requirements remain open. The known
seven-texture RID exit warning is unchanged. This milestone is progress, not completion.

## Conservative source-occlusion experiment

After G6b, a separate prototype used only closed opaque source meshes, exact shared-position edge
checks, retained source triangles inset by 1 mm, a 0.015 m² minimum triangle area and a camera-inside
guard. It never used rack/collision envelopes as occluders or filled perforations with nominal boxes.
The current source supplied 3,250 occluder triangles from 142 instances, prepared in about 0.74 s.
Evidence: `_workspace/occlusion-review/probe-normal/`, `probe-high/` and their adjacent logs;
the isolated implementation remains under `_workspace/occlusion_source_subset.gd`.

Normal off/on/off images were pixel-identical in all four poses. Service-row draws changed from
624 to 494, but whole-frame means were 22.16 / 22.68 / 22.82 ms. The aisle showed a small benefit,
18.47 / 17.23 / 17.79 ms, with no consistent gain across the other poses. High service row measured
65.91 / 64.28 / 65.72 ms; high toggles also changed pixels beyond repeated-full temporal noise
(near-front luma RMS 1.40 versus 0.051). Those changes were not visually accepted as equivalent.
No source-occlusion switch or default is shipped from this experiment. Further spatial treatment of
broad merged cable/tray bounds and moving-camera validation is needed before accepting this path.

## G5b6 solved temperature sections

The native viewer now offers an optional horizontal XY or vertical XZ/YZ temperature section from
the exact validated scene/field pair. Default is hidden. Position, opacity, requested coordinate,
containing cell centre and actual grid spacing are visible. Each nearest-filtered RGF texel stores
the original float32 Celsius value and solid mask. It uses the tracer palette (20°C blue / 32.5°C
green / 45°C red), independent of cable conventions. Solids are discarded; ordinary opaque depth
testing and two-sided viewing remain active. These are cell values, not a new CFD solution or
invented subcell interpolation. A partial top/edge grid cell is cropped using matching metric UVs,
so the rounded numerical domain does not stretch the section past the captured physical domain.

The numerical test verifies each orientation with a nonzero origin, exact temperature/mask values,
coordinate conversion, partial-height UVs, bounded positions, opacity, same-cell texture reuse,
stale rejection and unchanged source arrays. Actual GPU shader probes passed on Forward+ and
OpenGL Compatibility, including known Celsius hues, solid holes, an opaque foreground obstacle,
alpha blending and reverse-face viewing in all three orientations:
`_workspace/temperature-review/render-forward/` and `render-compatibility/`.

Actual low-ceiling source/field UI reviews in `_workspace/temperature-review/forward-final/` and
`compatibility/` passed both normal/high selections and all section orientations. PNGs were inspected.
The field SHA256 remains `6350f5a214018750b85afbd714ca3050bf2181576497f943bbe868bc7c1c0b2f`;
all six field-array hashes, the 4,000 paused tracers, elapsed state, field object and physical geometry
remain unchanged. Forward+ retains GPU-resident playback and zero diagnostic readbacks; Compatibility
explicitly retains its CPU reference fallback. The represented 12 × 23.4 × 3.4 m domain is cropped
from a 12 × 23.5 × 3.5 m numerical grid at 0.5 m spacing. The selected 1.70 m horizontal plane reports
its 1.75 m cell centre. A real stale command hides both tracers and the section, including attempts
to reselect the section, and disables analysis controls. The known Forward+ seven-texture exit
warning remains unchanged; no new warning appeared in the isolated temperature shader probes.

Fresh actual development Electron regression:
`_workspace/temperature-review/desktop-height/2026-11-14T19-50-36-585Z/height-review.json`.
The app solved its current 3 m clear / 0.4 m return-plenum case and opened all 6,222 current physical
instances / 7,256,352 base triangles with GPU-resident tracers and the initially hidden section.
Scene SHA256 `ae6e962db0666bb90cf1dd4f88d42c021acce5faf1c9069f78431ade7f662b24` and field SHA256
`8326e62c5b347de7e6b83d2401925373be356805ad41363cab7b696d142dba0d` match the actual exported pair.
The section acknowledgement matches the field/input hashes. Structural 3/4 m examples, original
equipment dimensions, normal-worker solve, height-edit stale hiding, app-owned renderer shutdown
and zero page errors all passed. These example heights are not applied to the user's projects.

This is an analysis-overlay milestone. Physical CFD validation, underfloor supply/service porosity,
reference equivalence, remaining rendering/navigation/sound work and packaged delivery remain open.

## G5b7 analysis illumination isolation and a shared palette

CPU tracer heads/trails, GPU tracer glyphs and the temperature section now use reserved visual
layer 20, with GI and shadow contribution disabled. Physical ReflectionProbe capture excludes that
layer while the ordinary inspection camera retains it. This prevents an analysis overlay from
becoming part of a static cubemap during a quality/GI refresh. It does not disable physical equipment
reflections or alter the light rig, scene assets, dimensions, engineering inputs or field arrays.
The two GPU draw shaders share one colour include, matching the existing CPU tracer HSV recipe;
this also corrects the initially lighter section palette to agree with the tracers.

Actual root-viewport metallic-sphere positive controls passed on Forward+ and Compatibility:
`_workspace/analysis-isolation/forward-final/` and `compatibility-final/`.
The reflected sample is red when the analysis layer is deliberately included, white when only the
physical white panel is captured, unchanged white when the excluded overlay turns blue, and green
when the actual physical panel turns green. The panels are behind the camera, so this checks cubemap
reflections rather than direct visibility. The refresh sequence matches the viewer's current probe
refresh. The probe's own metallic test target is excluded from capture to avoid self-reflection.
These checks establish layer isolation, not complete local-probe coverage or colourimetric parity.

The shared-palette three-axis GPU probes passed on both renderers at
`_workspace/analysis-isolation/temperature-render-forward/` and `temperature-render-compatibility/`,
retaining known Celsius hues, solid discard, opaque depth, two-sided viewing and alpha blending.
The actual low-ceiling UI reviews at `temperature-controls-forward/` and
`temperature-controls-compatibility/` also passed normal/high sections, CPU/GPU layer and GI flags,
all six unchanged array hashes, particle/geometry invariants and stale hiding. Their PNGs were
inspected. Production Forward+ playback retains zero diagnostic readbacks. The numerical section
tests still pass. The actual GPU flow control regression at
`_workspace/analysis-isolation/gpu-flow.json` passed lossless upload of all six arrays, movement,
pause/speed, 1k/4k/10k/20k density, projection, opaque occlusion, field preservation across quality,
stale hiding, stationary fields and resource cleanup (8 buffers / 2 images), including pending init.
Its 30 diagnostic readbacks are explicit QA probes; ordinary playback still performs none. The compute
kernel and its numerical algorithm were not edited, so the unchanged 155-query suite was not rerun.

Known seven-texture probe shutdown warnings and the existing fourteen-texture warning in the extended
GPU-control fixture remain. The isolated section shader probes add no warning. Local aisle probes,
sound/optional DOF, broader spatial/performance work, upstream liquid binding, reference equivalence
and packaged/platform delivery remain required; this is not completion of the overall goal.

## Detailed-scene transfer budget

Physical cable jackets exposed the existing 256 MiB scene-upload ceiling: the first real app launch
was refused before the renderer started. The first successful review source is 281,016,592 bytes (268 MiB),
slightly above that old ceiling. The browser/server scene budget is now a shared 1 GiB constant;
Godot checks the matching limit before reading scene bytes. Ordered 4 MiB parts, complete-file
SHA256 checks, source/field identity checks and cancellation/expiry remain in place. Numerical fields
retain their separate 256 MiB limit. No field or geometry precision was reduced to fit the transfer.

Boundary tests accept an announced scene above 256 MiB and at 1 GiB, reject one byte over the scene
limit and a field over its unchanged limit, and verify cancellation without allocating giant payloads.
Existing native lifecycle, corruption, source/field binding and shutdown tests passed. Actual development
Electron transfer/import/readiness/owned shutdown passed for the 268 MiB scene at
`_workspace/physical-patch-review/2026-11-14T20-52-55-256Z/`; physical-cable visual validation is
recorded separately below when complete. This budget does not establish full-site memory/performance
capacity or resolve the previously recorded packaged-EXE policy block.

## G2g physical patch leads in actual project snapshots

Native preparation previously kept the browser overview's thin screen-space patch lines when no rack
was selected. Those lines became one-pixel portable polylines in Godot, weakening the close hardware
view even though the installed plugs were detailed. Native snapshots now draw each addressed physical
port lead with a round cross-section at the termination's actual radius, following the same axial exit
and service-loop curve. Shared manager risers become representative round-jacket bundles sized from
summed jacket area at an explicitly estimated 0.72 packing factor. Local connections retain individual
round tails. This is visual dressing, not a manufactured harness, bend-radius/clearance certification,
new CFD solid or hydraulic/network BOM. Existing plug geometry, addresses, routes, project data,
equipment dimensions and cable-colour meanings are unchanged. The ordinary browser overview keeps
its economical lines; selected-rack detail retains its existing complete paths.

Physical cable meshes are partitioned by rack and role, rather than one broad hall-wide patch mesh,
and share role materials. `aidc.patch-cable-geometry/1` records original rack/role identity, lead/riser
counts and the bundle estimate. Native PVC jackets have no emission. Tests verify all eight GPU NIC
lead rings at the same socket exit, exact metric radius/axis/centre, finite positions/normals/UVs,
source immutability, identical addressed groups and no omitted ports. Existing cable-colour and port
hardware tests pass, as do full typecheck and production build.

Final actual Electron / Godot 4.7.2 / AMD Radeon 8060S review:
`_workspace/physical-patch-final/2026-11-14T21-05-27-263Z/viewpoint-review.json`.
Scene SHA256 `a8d2edf0fb4917929be5ab569ef5ef79a72bb62ef0ae3e7a6b688c7bfe95ee7c`.
All 2,197 physical port leads across 22 racks agree with the original connection data; the six GPU
racks retain 65 addressed leads each and ten exterior coolant hoses each. The same 7,771 instances,
9,442,048 base triangles, 195 mapped materials, source poses and dimensions survive all five controls
and seven sequential normal/high/Compatibility captures. The non-emissive material assertion passes
against actual GLB primitives. Near-front/service PNGs were inspected: the former hairline fans now
have visible jacket thickness and lit curved surfaces. Source size is 281,016,324 bytes (268 MiB).
The additional physical cable data is about 21.8 MB / 830,848 base triangles in the numerical audit.

At the recorded 2158×944 stationary poses, normal/high whole-frame means are 17.23 / 62.58 ms
in the GPU aisle and 23.01 / 67.09 ms in the service row. The high near-front/rear means are
77.98 / 61.51 ms; Compatibility's aisle is 47.12 ms. These short measurements document cost on
this PC, not a full-facility or moving-camera 60 FPS guarantee.

The actual source LOD fingerprint test (`_workspace/physical-patch-final/lod-source.json`) checks all
399 surfaces; base arrays, indices and material identities remain byte-identical after generating
1,132 optional LOD levels. Full detail remains available. These images and checks reduce a visible
asset gap; they do not establish reference-video or Omniverse equivalence.

Fresh normal-worker / native CFD / height-edit lifecycle regression:
`_workspace/physical-patch-final/height/2026-11-14T21-11-09-399Z/height-review.json`.
The 3 m clear / 0.4 m return-plenum example again converges, opens with the exact scene/field pair,
4,000 resident GPU tracers and zero diagnostic readbacks, then hides stale analysis on a height edit
and closes the owned renderer with the app. Original equipment envelopes and underfloor/grid notes
remain intact; no page errors occurred. These example heights do not replace user project values.

Local-reflection work remains open. An isolated same-source hall/local/hall experiment at
`_workspace/local-reflections/high-experiment/` used three bounds from the actual GPU aisle and its
service faces. It changed reflection/parallax pixels without changing physical geometry or steady
draw counts. Service-row whole-frame means were 65.32 / 66.30 / 67.00 ms; aisle means were
60.99 / 59.23 / 59.55 ms. PNGs were inspected, but these manually placed experimental probes are not
the product implementation. Layout-derived placement, bounded runtime selection/refresh, controls,
field invariants and final profile measurements remain to be implemented and verified. The known
seven-texture shutdown warning, previously listed performance/delivery gaps and overall goal remain open.

## G2h layout-derived native reflection regions

Actual project handoffs now include optional `aidc.reflection-volumes/1` metadata in world metres,
with oriented bounds, capture origins and source rack/containment identities. A shared world-envelope
collector supplies both existing inspection views and reflection placement. Enclosed aisles retain
their real roof height; external service regions use the current hall clear height. Rows are split
into sections at most 4 m long, with a small surface overlap. Capture origins avoid equipment,
containment walls/doors, physical column/shaft keepouts, room outlines and holes. This is approximate
visual parallax placement, not a new engineering envelope, CFD solid or reflection ray tracer.
The reference aisle derives its regions from the selected rack depth. No project height was replaced.

Core and native intake validate axes/units, hall identity, finite oriented dimensions, unique IDs,
bounded candidate counts and capture origins strictly inside their own regions. Older snapshots without
the optional metadata retain hall reflection. The native **Reflections · local aisles / hall only**
control and `--reflections=local|hall` expose the comparison. The whole-hall probe remains; Normal
selects at most two local probes, High four, and Compatibility one. Selection retains existing fixed
captures across small movements and queues new one-shot cubemaps sequentially, with a twelve-frame
settling interval. It does not move probes or continuously recapture them while walking. Status/readiness
records active/candidate/budget/pending counts. GI/quality/detail changes refresh local captures;
full mesh detail now also sets the hall and local capture LOD thresholds to zero. All probes exclude
the reserved CFD analysis layer.

Focused placement, rotation, blocked-origin, long-row/elevated-base, source immutability, metadata and
native lifecycle tests pass (27 tests across four affected files); full typecheck and production build
pass. Actual Forward+ and Compatibility cubemap controls passed at
`_workspace/local-reflections/product-positive-forward-final/` and
`product-positive-compatibility-final/`: white physical panels reflect white, changed green panels
reflect green, disabling local captures removes that contribution, and the red analysis panel is
excluded. Quality budgets, full LOD, changed camera selection, small-motion/static cache retention and
malformed contracts also pass. The existing seven-texture Forward+ shutdown warning remains.

Actual development Electron / Godot 4.7.2 / AMD Radeon 8060S six-rack review:
`_workspace/local-reflections/product-review/2026-11-14T21-31-04-965Z/viewpoint-review.json`.
Scene SHA256 `ea1d5abe7d63169eb450408fd141558f14320c99b8b27a74933b6daa05b0609d`,
281,018,736 bytes. The real layout supplies eight candidate regions. All five saved camera controls
and seven sequential Normal/High/Compatibility captures pass, preserving 7,771 physical instances,
9,442,048 base triangles, all 2,197 addressed patch leads and ten exterior coolant hoses per GPU rack.
An independent comparison with the prior physical-patch source checks all 1,339 geometry buffer views,
node transforms/mesh assignments, accessors, mesh/material descriptors and all 97 encoded image payloads:
they remain identical (`_workspace/local-reflections/source-preservation.json`). The GLB container and
source hash change because it now carries the regions; image buffer placement can also differ.

The actual native UI hall/local/hall ablation report is `reflections/reflection-controls.json` in that
review. Normal service-row means are 23.39 / 25.02 / 23.06 ms; High service means are
69.80 / 67.97 / 70.79 ms. High aisle means are 62.03 / 65.75 / 63.99 ms. This is short stationary
sampling, with temporal/thermal variation, not evidence that local reflection improves frame rate.
The local-vs-hall luminance RMS is 5.13 versus 0.95 for the High service-row repeat, and 4.18 versus
0.42 in the High aisle. Both pairs of PNGs were inspected: localized reflection removes an unrelated
bright floor streak and changes dark frame/metal response while retaining visible ports and jackets.
Ceiling luminaires remain overbright; this stage does not establish photorealistic or reference parity.

Preparation is recorded separately from steady frames. Selecting two new Normal captures takes
about 0.51–0.61 s in these views; four High captures take 3.27–3.64 s, with observed frame spikes up
to 145 ms. One-shot caching and bounded selection contain this cost; moving-camera smoothness over a
whole facility remains unproven. The full warmed 2158×944 matrix records aisle Normal/High means of
18.28 / 63.23 ms, service Normal/High 22.83 / 71.19 ms, front High 79.20 ms, rear High 62.33 ms and
Compatibility aisle 49.77 ms. These are measurements on this PC, not a 60 FPS promise.

Fresh normal-worker / 3 m clear / 0.4 m return-plenum / native stale-and-close regression passed:
`_workspace/local-reflections/height/2026-11-14T21-40-00-976Z/height-review.json`.
Source SHA256 `744481c555f25b51fdd8ceccdc687c6f4fef0adcae2ee8fd9b7e154cfc9403af`,
field SHA256 `c70f349ff62624682ea7c54abbdf363e90298de1b9bf728468eb8f554bbbea4f`.
The hall produces ten roof-aware/service candidates. Actual field UI controls at
`_workspace/local-reflections/field-forward/reflection-controls.json` and `field-compatibility/`
both pass Normal/High hall/local toggles, saved view changes, geometry/detail invariants, unchanged
six field-array hashes, preserved field object/count/paused time and matching field/input identity.
Forward+ retains zero diagnostic readbacks. Their images were inspected. Compatibility retains darker
room surfaces and faceted CPU glyphs; its fallback does not provide Forward+ image equivalence.

This closes product integration of local reflection, not G2/G3/G6/G7 overall. Exposure/fixture/surface
tuning, optional DOF and generated ambience, wider navigation and moving/full-site performance,
upstream coolant binding, video comparison and packaged/platform acceptance remain open. Full video
playback and Omniverse equivalence are still unverified.

## G2i highlight rolloff and native display controls

The previous fidelity viewer used ACES with white 1, glow intensity 0.35 and whole-frame bloom 0.02.
The actual six-rack ceiling strips therefore became broad undifferentiated white shapes. Same-source
experiments compared that state, ACES white 6, AgX and lower fixture emission. Lowering emission alone
crushed aisle shadows, so the product does not globally dim its fixtures. Automatic display now uses
AgX on Forward+, white 16.29 / contrast 1.25, restrained glow 0.2 and whole-frame bloom 0. ACES remains
selectable with white 6 on Forward+. Compatibility retains ACES / white 1. A direct raw-AgX experiment
there also clipped radiances 3.2 and 6 to the same white; the chosen LDR route does not claim HDR parity.
Explicit AgX requests on that route report effective ACES/fallback rather than pretending to match.

Native **Tone · automatic / AgX / ACES** and **Exposure · EV** (-2 to +2, quarter stops) are available;
CLI and the quality runner accept `--tone-map` / `--exposure-ev`. +1 EV doubles the radiance multiplier.
Display settings persist across Normal/High and do not change lights, rebuild GI or recapture probes.
Status/readiness/capture records report the requested/effective transform, exposure, white points and
fallback. These controls affect displayed 3D colour/brightness, including analysis overlays, while
source cable colour values/meanings and solved quantities remain unchanged. They are not lumens/lux
calibration. Unknown tone maps, malformed exposure and out-of-range exposure are rejected before import.

Actual Forward+ HDR-ramp test: `_workspace/highlight-review/pixels-forward/display-render.json`.
Four unshaded shader radiances 0.18 / 1 / 3.2 / 6 previously produce luminances
0.584 / 1 / 1 / 1; automatic AgX gives 0.463 / 0.796 / 0.922 / 0.961. The +1 EV pixel test and shadow
retention checks pass. Compatibility's preserved fallback / EV checks pass at
`pixels-compatibility-final/`; direct raw AgX evidence is `compat-agx-experiment/`. Its clipping remains
a measured limitation, not a reason to claim that the AgX API itself is unavailable. The fixtures are
still generic luminous boxes at this stage; separate housing/diffuser geometry is the next asset step.

Real native UI comparison of all six variants at both profiles and the actual GPU/service views:
`_workspace/highlight-review/display-controls/display-controls.json` (81 checks pass).
It retains the exact prior Electron handoff SHA256
`ea1d5abe7d63169eb450408fd141558f14320c99b8b27a74933b6daa05b0609d`, all 7,771 instances /
9,442,048 base triangles, camera records, resolved physical lights, GI state, probe capture counts,
and source cable colour/material data. A two-pixel sampling grid in the High aisle records near-white
(luma > 0.98) fraction 0.00928 → 0 and near-black (< 0.025) fraction 0.02077 → 0.00215; Normal shows
0.00814 → 0 and 0.10731 → 0.00953. These are image samples, not a calibrated perceptual-quality score.
High aisle, service (+0.5 EV) and field PNGs were inspected: the ceiling no longer has the same broad
white halo, dark frame faces remain separable, and the port/jacket detail remains visible.

The retained actual 3 m clear / 0.4 m return-plenum scene/field pair from G2h also passes actual UI
controls in `_workspace/highlight-review/field-forward/` and `field-compatibility/`. All six field-array
hashes, field object/count/paused time, source/input identities and cable conventions survive tone,
exposure and profile changes; Forward+ retains zero diagnostic readbacks. This is a retained solved
pair, not a claim of another new worker solve. Compatibility remains substantially darker than Forward+.

Full warmed same-source 2158×944 matrix:
`_workspace/highlight-review/matrix/2026-11-14T22-05-18-407Z/`.
Service-row Normal / High / Compatibility whole-frame means are 25.37 / 67.76 / 65.26 ms; actual
batching, source identity, dimensions, textures/materials, geometry/detail, colour meanings and exact
camera checks pass. This does not establish a frame-rate gain or a moving/full-facility budget. The
existing seven-texture Forward+ shutdown warning remains. Native script parsing and the quality
runner's syntax/actual execution pass; no TypeScript/product geometry changed in this milestone.

Physical fixture/surface work, optional DOF/ambience, remaining spatial/performance and coolant
binding, video equivalence and packaged/platform acceptance remain open. Overall completion is unproven.

## G2j physical linear-luminaire assets

Project ceiling/task strips now use a shared original folded housing, a single downward diffuser,
end caps and small fasteners instead of an all-sided emissive box. Their existing centres and nominal
length / 0.08 m width / 0.05 m height remain unchanged. The rig's directed light positions, widths,
targets, colour and energy remain unchanged. Geometry is generated at the actual strip length, then
instanced without length scaling, preserving cap/screw dimensions and surface UV scale. Non-emissive
metal/plastic parts frame the emitter; only the lower diffuser emits, at the previous strength 3.2,
with original deterministic normal/roughness/emission maps at a generic 4 mm prism-cell pitch.
Maps are portable PBR images, not custom-renderer-only shaders. Geometry/material ownership and
shared-map lifetime follow the existing asset pipeline. The economical browser version omits tiny
fasteners/maps; both native profiles retain the same detailed snapshot. `aidc.luminaire/1` records
unrated generic exterior identity, nominal size and component; portable instances retain the actual
source fixture ID. No photometric/IES/manufacturer qualification or new CFD solid is asserted.

The reference aisle shares this model, aligning its downward face with each tilted directed source.
Its reference asset revision is 8. Reference housings now use the shared profile dimensions rather
than the former oversized box surround, with the body centre 0.04 m behind the unchanged light origin.
This changes reference fixture dressing only; the room, server/cooling variants and source rig remain.

Twelve focused tests pass across luminaire assets, source lighting and native interior files.
They cover short/long strips in both axes and detail levels, exact composite bounds, physical UV pitch,
finite/bounded geometry, one-sided emission/raycast, non-emitting housing, unobstructed downward source,
map colour spaces, reference-axis alignment, portable fixture IDs and source immutability. Typecheck
and production build pass (the existing large PostFX chunk warning remains).

Actual Electron / Godot 4.7.2 / AMD Radeon 8060S project review:
`_workspace/fixture-review/project/2026-11-14T22-21-52-493Z/viewpoint-review.json`.
Source SHA256 `b6b98e4a06f35c3ae28e89bfb9adcae85859515385378bbf7db1e103d106e627`,
281,466,172 bytes: 447,436 bytes more than the prior detailed source. All nine fixtures carry all four
components (9 old luminous instances → 36 component instances), correct source positions/envelopes,
downward normals and mapped emitter material. Total is 7,798 instances / 9,457,706 base triangles,
342 materials and 101 images: 15,658 more base triangles. Native close-up Normal/High PNGs in
`fixtures/` were inspected: the metal lip, dark cap and fine diffuser pattern remain distinguishable.
The five saved-view controls and seven sequential profile captures also pass, retaining all addressed
patch leads and the actual HPR rack/node/coolant geometry.

An independent prior/current GLB comparison (`_workspace/fixture-review/source-preservation.json`)
checks the 7,762 non-fixture instance signatures: exact accessor/index bytes, PBR descriptors resolved
through actual image/sampler payloads, and world transforms at 1 nm rounding. There are zero unmatched
old/new signatures; collision envelopes and all old encoded image payloads remain identical. Thus
this asset stage changes the luminaires, not hidden server/NIC/GPU/host positions or cable dimensions.

At the recorded 2158×944 stationary poses, aisle Normal/High means are 18.54 / 63.94 ms and service
Normal/High 23.75 / 70.71 ms. High front/rear are 78.92 / 61.53 ms; Compatibility aisle is 45.04 ms.
These short same-source measurements do not prove a performance gain, 60 FPS, full-site scale or
moving-camera smoothness. The known seven-texture Forward+ shutdown warning remains.

Fresh actual worker / low-ceiling native regression passed:
`_workspace/fixture-review/height/2026-11-14T22-28-08-577Z/height-review.json`.
Scene SHA256 `05e74eb0f4d866295774a1040ccaebf1696924df6694be3815aa9daf8617b5bd`,
field SHA256 `4aa19c2f9336cfc28e4aee8fbba9adc4c76089f22d723c13b6d5fa94345a4af3`.
The isolated 3 m clear / 0.4 m return-plenum case converges, opens with its matching scene/field,
4,000 resident GPU tracers and zero diagnostic readbacks, acknowledges the hidden section, hides stale
analysis after a height edit and exits with the app. Original equipment and height-budget constraints
remain intact; these examples do not replace project heights. No page errors occurred.

Current reference cooling variants also pass fresh asset-lab handoff and actual native High rendering:
`_workspace/coolant-source-review/2026-11-14T22-31-22-773Z/coolant-source-review.json`.
Liquid SHA256 `ff6a0e7f2a67049aa44a86591723f21cb0d882386329025b3af40b4bf9f0132d`
retains 4U / 177.8 mm nodes, eight nodes per rack; air SHA256
`9162608fd194c1165b99a390b45b880edae3e09678eabb5165c0d20b83591708`
retains 10U / 444.5 mm nodes, four nodes per rack. Independent reference comparisons at
`_workspace/fixture-review/reference-liquid-preservation.json` and `reference-air-preservation.json`
preserve all 730 / 622 non-fixture instances, collision envelopes and old texture payloads exactly;
only the eight fixtures change from two old parts to four. These are planning presets, not an assertion
that every liquid/air product uses those heights. The actual project keeps its original 6OU HPR model.

Display rolloff and physical fixture assets now reduce the broad white-strip gap, but they do not
establish Omniverse equivalence. Surface/exposure tuning, optional DOF/ambience, broader spatial and
performance work, upstream coolant binding, video comparison and packaged/platform acceptance remain.

## G3d optional depth of field without losing inspection clarity

Native **Camera effects** expands optional **off / view target / manual** depth-of-field controls.
Default remains off, with no attributes bound to the camera. Target mode uses the actual inspection
target's forward depth; walkthrough uses an explicitly defined 2.5 m look-ahead, not a claim of surface
autofocus. Manual focus ranges 0.2–50 m, strength 0.01–0.06 (default 0.025). Only far blur is enabled,
beginning 0.8 m beyond focus with a gradual transition. CameraAttributesPractical keeps pose, FOV and
clipping intact, with neutral exposure and no auto-exposure. Off unbinds it completely. Quality changes
retain the user's focus settings and do not recapture physical probes or change lighting/field inputs.
The verified Forward+ route supports the effect; Compatibility reports effective off/fallback and
retains sharp pixels. CLI exposes `--dof=off|target|manual` and `--focus-m`; malformed/unknown/out-of-range
arguments are rejected before source import. Focus defaults and effective state are recorded in native
readiness/capture reports. Fallback reporting also remains correct after changing display settings.

Actual GPU known-depth checker test passed:
`_workspace/focus-review/pixels-forward/focus-render.json` and `pixels-compatibility/`.
At the 2 m focus plane the sampled patch has exactly zero image difference; the 8 m patch's horizontal
edge energy falls from 0.430 to 0.015 with blur. Disabling the effect restores the baseline pixels.
Camera/FOV/clipping, manual-first-use focus, target updates, 2.5 m walkthrough look-ahead and neutral
exposure checks pass. Compatibility's requested blur preserves both patches exactly and binds no
camera attributes. These checks establish depth behavior, not a physical lens calibration.

Actual current six-rack source UI review:
`_workspace/focus-review/controls-final/focus-controls.json` (57 checks pass), retaining scene SHA256
`b6b98e4a06f35c3ae28e89bfb9adcae85859515385378bbf7db1e103d106e627`, 7,798 instances /
9,457,706 base triangles. Service-row background pixels change above repeat noise; the close rack
inspection stays within repeat noise, as intended when its visible surfaces are in the sharp band.
Their High PNGs were inspected: distant plant/wall edges soften while connectors/jackets remain clear.
All camera records, physical light/GI/probe capture state and source cable material values remain intact.

Short stationary off/on/off samples in the service view record Normal means 25.55 / 25.53 / 22.44 ms
and High 68.39 / 69.48 / 65.79 ms. These use at least 90 frames and 2 s of sampling after settling;
variation prevents a fixed-cost or frame-rate-gain claim. Blur is optional and adds GPU work. Default
off remains the inspection/performance route. Full-site and moving-camera budgets remain unproven.

The retained actual 3 m clear-height scene/solved field also passes native controls on both renderers:
`_workspace/focus-review/field-forward/focus-controls.json` (35 checks) and `field-compatibility/`
(34 checks). All six field-array hashes, object/count/paused time, source/input identity, geometry,
source cable material values and exact poses survive focus/profile changes; Forward+ retains zero
diagnostic readbacks. This is a retained solved pair, not another new worker solve. Native script
parsing and actual controls pass; the known seven-texture Forward+ shutdown warning remains.

Ambience is tracked in G3e below. Remaining material/spatial/performance work, upstream coolant
binding, reference-video comparison and packaged/platform acceptance remain open.

## G3e optional original room ambience

The native **Room ambience** panel adds off / server fans / cooling plant and 0–100 volume. Both
renderer routes start off, with no PCM allocated. These are original deterministic procedural stereo
loops, not external samples, recordings, measured equipment acoustics, positional sources or CFD/RPM
telemetry. Preset/volume changes use short fades; volume zero pauses the stream, raising it resumes,
and native window-focus signals pause/resume it. Normal/High retains the player/stream/preset/volume.
Viewer exit cancels fades and releases the player/streams/cache. CLI preset and finite 0–100 volume
are validated before scene import; four invalid inputs were rejected with exit 2.

Two four-second 22,050 Hz PCM16 stereo loops are generated only when first selected and then reused.
Their combined cache is bounded to 705,600 PCM bytes. Peak source gain is 0.25; this is a modest visual
ambience choice, not calibrated sound pressure. Tail/prefix crossfading and explicit sample loop bounds
avoid a discontinuous repeat. PCM digests are
fans `8096e1ba94ce225dfb3abb297a42dbd79ad1a3ed45f671a87e21a2ea202900c9` and
cooling `feb6d599752adf1ca0e879c0c7d80d37dd2391e9c90bcebc1fa3cbee328c9651`.

`_workspace/ambience-review/mixer-final/ambience.json` passes 18 checks using the actual Godot mixer,
an isolated test bus and Dummy output. It checks silent default, actual nonzero output, volume gain,
zero-volume silence and subsequent resume, focus pause/resume, distinct deterministic presets,
bounded PCM, exact seam/endpoints, actual repeated playback, rapid switching, off and close during
a fade. The native test caught an additional issue: a paused stream did not satisfy the old
`player.playing` condition, so moving volume above zero could leave it paused. The helper now checks
the bound stream and resumes it correctly. Default/off/muted/unfocused output measures exactly zero.
This is functional mixer validation, not a microphone, speaker recording or listening evaluation.

Actual native UI controls also pass on the retained solved 3 m clear-height project/field pair:
`_workspace/ambience-review/field-forward-final/ambience-controls.json` (24 checks) and
`_workspace/ambience-review/field-compatibility/ambience-controls.json` (23 checks). Preset/volume,
mute/unmute, actual Window focus signals, Normal/High changes and close during a fade are exercised.
Before quality changes, sound options preserve physical geometry, pose, lighting/GI/probe captures,
source cable colours and default-off camera attributes. All six numerical-array hashes, field object,
paused time/count and source/input identities remain intact; Forward+ retains zero diagnostic readbacks.
Source scene SHA256 is `05e74eb0f4d866295774a1040ccaebf1696924df6694be3815aa9daf8617b5bd`;
field SHA256 is `4aa19c2f9336cfc28e4aee8fbba9adc4c76089f22d723c13b6d5fa94345a4af3`.
The Forward+ native-options PNG was inspected. The pre-existing seven-texture shutdown warning remains.

Fresh full Electron → actual worker solve → native renderer acceptance also passes at
`_workspace/ambience-review/height/2026-11-14T23-24-31-887Z/height-review.json`. It tests the structural
3/4 m examples (2/3 m clear with the explicitly entered 0.3 m floor, 0.4 m plenum and 0.3 m upper slab),
retains all original equipment, solves the 3 m clear case, checks the exact scene/field pair and zero GPU
readbacks, hides stale overlays after a height edit and verifies owned shutdown with no page errors.
Readiness now additionally proves DOF off, sound off and zero cached PCM; its PNG was inspected.
New scene SHA256 `d2d86da83e7d4b5a0cd879b797ccca24e45be9a87fde86e4727c88148c173516`, field SHA256
`fe33e5986c114f3031016b136897ec4c923e727b4ef745883f304ea343a4cc8c`. These remain isolated examples,
not asserted building specifications or changes to the user's project/default dimensions.

This closes the optional room-sound submilestone. It does not establish measured acoustics, whole-site
rendering performance, Omniverse visual parity or complete G3/G7 delivery.

## G6c native walking traces and finer instance groups

Native repeated hardware now groups by 2 m world-position cells instead of 8 m, retaining the
256-instance cap. Mesh extents may exceed a cell; this changes grouping/frustum granularity, not
engineering dimensions or the original geometry/detail thresholds. The review-only cell override is
set before scene initialization. Mesh/material objects stay shared; source path/equipment identities
are retained per instance.

The actual current six-GPU-rack hall source remains SHA256
`b6b98e4a06f35c3ae28e89bfb9adcae85859515385378bbf7db1e103d106e627`, 7,798 physical instances /
9,457,706 base triangles, at 2158×944 on AMD Radeon 8060S / Godot 4.7.2. The complete source audit
passes on Vulkan/Forward+ and OpenGL/Compatibility in `_workspace/walk-performance/source-forward/`
and `source-compatibility/`: every original instance keeps the exact Mesh and active Material objects,
source path/equipment identity, layer, shadow/GI mode and world transform. Maximum transform error is
zero for both cell sizes. Groups change 201 → 337, with merged instances 6,962 → 6,848; this deliberately
accepts more render nodes to make visibility/LOD decisions more local. The existing nested rotated /
nonuniform-scale batching test passes on both actual backends with the new 2 m default, including
identity and transparent-material preservation. This does not rely on dummy MultiMesh matrices.

`walk-performance-review.mjs` runs sequential actual native processes. The script uses the production
walking capsule at 1.7 m eye height / 1.4 m/s, with test-injected held keys. It derives and checks free
paths at 80 mm intervals: four 2.6 m legs in the GPU aisle and two 16 m legs in the side corridor.
Each route warms for at least 4 s / 120 drawn frames and completes initial reflection work. All moving
wall intervals are retained, including probe work; positions, viewport GPU time, visible/shadow
draws/primitives and capture state accompany each sample. Screenshot readback/encoding occurs only
after timing. Checkpoint images are untimed metric-pose replays, not a motion video or proof that
temporal aliasing/ghosting is accepted. Trace overhead is included; viewport GPU time is not total
process GPU time. DOF/audio start off. Source/detail/palette and all route-arrival/eye-height gates pass.

Controlled 8 / 2 / 8 m jobs retain the same source, output, exact checkpoint poses, base instance/
triangle/material counts, and existing Normal 2 px / High 1 px projected-error thresholds:

| Renderer / profile | Route | 8 m first mean | 2 m mean | 8 m repeat mean | 2 m p95 |
| --- | --- | ---: | ---: | ---: | ---: |
| Forward+ Normal | GPU aisle | 17.63 ms | 15.82 ms | 18.27 ms | 20.50 ms |
| Forward+ Normal | Side corridor | 12.84 ms | 12.86 ms | 13.00 ms | 18.97 ms |
| Forward+ High | GPU aisle | 60.98 ms | 62.88 ms | 62.99 ms | 74.01 ms |
| Forward+ High | Side corridor | 45.93 ms | 45.53 ms | 46.18 ms | 64.01 ms |
| Compatibility | GPU aisle | 48.73 ms | 35.95 ms | 49.20 ms | 52.93 ms |
| Compatibility | Side corridor | 18.08 ms | 17.23 ms | 18.17 ms | 51.65 ms |

Evidence roots under `_workspace/walk-performance/` are
`controlled-normal/2026-11-14T23-42-15-233Z/`,
`controlled-high/2026-11-14T23-47-14-760Z/` and
`controlled-compatibility/2026-11-14T23-55-42-467Z/`.
Their `review.json` / `review.html` summarize p95/p99/max; each case's `walk-performance.json` retains
every raw trace sample, not only selected means.
The initial prototype runs are separate; the controlled runs avoid PNG writes between measured legs.
Normal aisle time improves about 12% relative to the two controls; corridor mean changes little.
High has no reliable mean-time gain within run variation. Compatibility's aisle improves about 27%.
No universal frame-rate gain or 60 FPS is inferred. Reflections still prepare while moving: corridor
capture counts are 10 Normal, 8 High and 12 Compatibility. This grouping change does not eliminate
reflection transitions or accept broader facility scale.

With 2 m groups / High / 75% internal 3D resolution, the same source and output camera measure
36.98 ms aisle / 28.95 ms corridor means, p95 45.91 / 41.19 ms. Evidence:
`_workspace/walk-performance/high75/2026-11-15T00-02-05-516Z/`. This is an explicit resolution/quality
tradeoff; original base geometry and solver dimensions remain unchanged.

Each 8/2/8 run also compares six actual rendered checkpoint PNGs. The offline image tool calibrates
its native metric with a one-code grayscale increment, then reports luma RMS in 8-bit code units.
Candidate RMS ranges are 0–0.269 Normal, 0.072–0.717 High and 0–0.222 Compatibility. All are within
the predeclared `max(0.5, repeat RMS × 1.5 + 0.25)` review envelope. Exit 0 verifies matching source /
pose / size and a completed comparison; it is explicitly not a photorealism or visual-parity gate.
The High aisle and Normal corridor baseline/candidate PNGs were inspected without visible loss of
hardware/context detail. Near front/rear 8/2/8 captures in
`_workspace/walk-performance/detail-views/2026-11-14T23-52-32-308Z/` also preserve exact poses:
Normal front is pixel-identical; Normal rear RMS is 0.429 codes, High front 0.00121 and High rear
0.130. Their actual front/rear PNGs were inspected; ports, hoses and jackets remain visible.

### Actual six-rack CFD and live walking

The existing desktop-field harness now accepts an isolated copy of a provided project and an explicit
`--baseline-only` review. It still defaults to the normal worker plus all five what-if cases; a
baseline-only report sets `selectedCasesBound: false` and does not claim those cases were rerun.
The larger fixture first exposed the old 30 s locator wait, despite a generated native first frame;
it now uses one bounded 180 s readiness check, preserving explicit errors and native/array gates.
This is a harness correction, not acceptance of large-snapshot export/startup responsiveness.

The harness also initially mistook material-group wrappers for individual planned aisles. The shared
renderer merges all containments into one wrapper. Verification now rebuilds every captured aisle's
physical primitives and compares every emitted world-position vertex group at 10 µm quantization.
The actual three-aisle scene has one wrapper, five material groups and 5,040 vertices. An offline
positive audit of the retained run passes; controls removing one expected aisle or moving the exported
wrapper by 10 mm both fail as intended. Evidence:
`_workspace/walk-performance/six-rack-field-final/2026-11-15T00-09-59-117Z/containment-source-audit.json`
and `containment-negative-controls.json`. Earlier failed harness runs remain separate from acceptance.

Fresh full Electron → actual six-GPU-rack worker solve → native rendering → stale hide → owned app/
server shutdown passes at
`_workspace/walk-performance/six-rack-field-verified/2026-11-15T00-18-15-324Z/desktop-field-review.json`.
It retains all 7,798 physical instances, checks all three containment shapes despite a hidden preview
overlay, exact scene/canonical input binding and all six original worker-array hashes, converged
playback, the actual 2 m batching default and zero diagnostic readbacks. No page errors occur and the
provided source-project file remains unchanged. The 3.6 m example clear height is preserved; no
building/default value is assigned from the user's approximate 3–4 m observation.
Scene SHA256 `5782e16b3d33e2c235398ad2865ded588b3f089b2c179685566965b4561d32d2`,
field SHA256 `bc84215db5075bf5c51928dfd26e98489e9df137b8b45222e30a6405c9d173c9`,
input SHA256 `81084c4249275d863f4172be9011624ada27dba318add520d50751cf6862d00a`.

The verified pair then passes both complete walking routes with 4,000 actual GPU tracers playing:
`_workspace/walk-performance/live-field/2026-11-15T00-22-11-968Z/`. All 20 checks pass; original six
array hashes, field object/count/source/input identity, geometry and palette remain intact, with zero
diagnostic readbacks. Playback advances from 0.10 to 43.41 s and is not stationary. Normal / 100%
at the same 2158×944 output measures aisle mean 16.12 ms / p95 20.94 ms and corridor mean 12.71 ms /
p95 19.46 ms, including moving reflection work. This includes the live pipeline; it does not isolate
GPU-compute time or rerun the unchanged kernel's prior numerical-query suite. The five what-if cases
remain covered by their earlier actual-app evidence, not reclassified as new six-rack runs here.

Temporal motion-video quality, larger facility loads, broader navigation obstacles, upstream coolant
binding, reference-video comparison and packaged/platform acceptance remain open. The known
seven-texture Forward+ shutdown warning remains. This submilestone does not complete G6/G7.

## G2k internal rack cable management

User review identified the external cable curtains as a visual problem. Vertical management had
been placed 160–300 mm beyond the connector faces; all same-rack patches also chose the same side.
Patch leads now retain the original sockets/plugs, leave axially for 35 mm beyond the jacket start,
pass through the gap between chassis and corner post, and return into an internal side gutter.
Local pairs share a nearer side channel; opposite-face pairs still meet above the chassis. Tray
routes and their existing anchors are unchanged. Reference-aisle dressing uses the same guided lead.

Corner posts move outward and narrow within the existing rack envelope. Managers move inside on
both faces, and the roof gains side cable entries aligned with the gutters. Overhead jacket bundles
split by estimated cross-sectional area and pack along the side depth, with a derived `managerFits`
flag. Local patches use a shared staging channel. This is generic visual routing, not a certified
cable-capacity, bend-radius or installation model; arbitrary overfilled cabinets are not accepted by
the representative fixture result. Native/browser rendering shares these routes. Shared vertical
bundle sections are rendered once per channel, separately from their roof exits; bundled-cord
metadata counts unique physical port leads rather than counting every rendered section twice.

Six affected test files pass all 40 cases, including rotated/elevated racks, exact socket/plug/tray
endpoints, local front/rear patches, guided curve tangents and chassis clearance in the reference
scene. Full workspace typecheck and the production web build pass. An initial typecheck caught an
untyped rotation array in the added test; its literal types were corrected before final validation.

Fresh Electron → actual Godot source transfer and seven native captures pass at
`_workspace/internal-cables-review/2026-11-15T01-22-17-932Z/`. Normal/High Forward+ and OpenGL
Compatibility use the same source SHA256
`3ee91cbd657498685de434d00238d1dff7a91ecfe32dcb3170042fca7fb1b94e`.
The source retains all 2,197 unique physical port leads / 7,798 physical instances, with 9,611,978
base triangles. The front/rear High and initial service-row PNGs were visually inspected against the
previous same-camera front image: outside vertical curtains are removed, while connector service
leads and coolant hoses remain visible. Viewpoint/collision controls, luminaire source audit,
liquid-only exterior dressing, palette intake and owned process shutdown pass without page errors.

`source-preservation.json` compares exact accessor bytes, resolved PBR/image identity and world
transforms with the previous source. All node transforms and collision envelopes match; all original
image payloads remain. There are 7,642 identical non-fixture instances plus the unchanged 36 fixture
instances. The 120 changed instances are 68 patch-cable meshes and two material groups in each of
26 rack frames/managers; chassis, connector hardware and coolant geometry stay identical.
`cable-envelope-audit.json` measures actual exported jacket POSITION vertices, not just guide points.
Between floor +0.12 m and roof −0.12 m, maximum front/rear envelope excess drops from 282.2 mm to
67.2 mm, including the necessary exposed port/service leads. No jacket vertices exceed the side
envelope. This measurement does not certify bend radii or internal packing.

Fresh actual six-GPU-rack worker → native CFD → stale hide → app/server shutdown also passes at
`_workspace/internal-cables-review/field/2026-11-15T01-28-03-506Z/desktop-field-review.json`.
All six worker arrays are retained losslessly, three planned containment shapes are verified despite
one merged wrapper, 4,000 GPU tracers play with zero diagnostic readbacks, and the source project
file remains unchanged. Scene SHA256
`bfad57a5966a4b95b36570ea55091795c1d486ce751df6adc9f374d600d0a5ef`, field SHA256
`788313231f47efc8d6d148335f3fb31e3986a9d3cab92f51dae91d2bc1d0895b`, input SHA256
`b051482d50c5b6960c0a5173a831d4a5e4eafc7b8816bdbfa2baf4d75450e6f2`.
This baseline-only regression does not claim new runs of all five what-if cases. The isolated 3.6 m
clear-height example and all engineering dimensions are preserved.

This closes the internal-routing correction. Temporal video review and the remaining G2/G6/G7
acceptance criteria stay open; no new performance or Omniverse-parity claim is made.

## G6d native motion clips and capture throughput

The native quality harness now records a controlled service-row camera sweep on the actual desktop
renderer. It checks the free capsule path at 81 positions, then disables user navigation and hides
the review UI. The scripted camera stays at 1.7 m, travels four 2.8 m legs at 1.4 m/s, and records
241 consecutive drawn frames at fixed 30 FPS / 8.033 s. This is not WASD footage or a real-time FPS
benchmark. Source snapshots/config are isolated in ignored output directories. Production rendering,
engineering dimensions, field solvers and graphics defaults are unchanged by this review tooling.

Actual Normal and High captures pass at
`_workspace/motion-review/internal-cables/2026-11-15T01-36-48-110Z/` with the corrected cable source
SHA256 `3ee91cbd657498685de434d00238d1dff7a91ecfe32dcb3170042fca7fb1b94e`, 7,798 physical
instances / 9,611,978 base triangles / 342 materials. All 241 camera poses match between modes.
Every original frame retains its engine frame number, delta, pose and byte hash. The 11 selected
witnesses and matching settled views provide a temporal reference. No automatic visual-quality pass
is derived from image differences. The actual High moving and settled images were inspected:
moving cable/perforation edges appear softer. Normal middle moving/settled pixels are identical;
High luma RMS is 4.040 codes against the settled pose, versus 1.042 codes between settled repeats.
This includes temporal AA, lighting and reflection history; it does not isolate TAA causally.
MSAA/FSR2 alternatives and larger/cut/disocclusion routes remain to evaluate before changing defaults.

Blender 4.5.3 VSE encodes these already tone-mapped frames with sRGB / Standard / no look, exposure 0
and gamma 1, then H.264 MP4. An actual Chrome decoder verifies all 11 exact witness timestamps and
compares decoded pixels to native PNGs. Every correct frame is closer than its adjacent-frame
negative control. Normal luma codec RMS is 1.298–1.891 codes; High is 1.053–1.628 codes. The explicit
codec gates are luma RMS <4 and RGB RMS <6 codes; these are not renderer-fidelity scores. Both
8.033 s clips complete uninterrupted playback with 240 observed callbacks and zero additional
reported video-decoder drops. Callback count and decoder drops describe video playback, not Godot
frame-rate performance. Exact seek/encode evidence is retained in each `decoded/playback.json`.

### GPU usage and lossless capture optimization

User observation correctly identified very low GPU utilization during capture. The renderer is
Vulkan/Forward+ on AMD Radeon 8060S; a valid live Windows counter observation during per-frame PNG
capture reported only 0.84–0.94% on that process's 3D engine. The capture loop serialized CPU PNG
compression between GPU frames. A CPU-only 2158×944 probe measured PNG compression at 490 ms
versus 0.97 ms for an uncompressed container. The tested DDS variant was not readable by Blender,
so the implemented path stores native RGBA8 directly, then uses vectorized BGRA conversion into
standard top-down uncompressed BMP for encoding. The independent Blender BMP/PNG loader check
has exactly equal pixels; custom RGBA-mask BMP interpretation was rejected during investigation.

The default capture now retains raw top-down RGBA8, with PNG references only for witnesses and
their adjacent controls. The encoder verifies every raw-frame hash, and neutral encode/decode checks
stay active. Fresh complete Normal capture → encode → decode → playback passes at
`_workspace/motion-review/fast-raw/2026-11-15T01-56-46-825Z/`. Same source and all poses are preserved.
The first-to-last-frame file-write span drops 177.791 → 24.055 s (about 7.4×); total recorded capture
is 24.968 s. An independent original-PNG versus new raw-RGBA comparison verifies exact equality of
all channels in all 11 selected witnesses. PNG file hashes differ because channel/container encoding
changes; pixel identity is the claim. Capture-stage averages retain readback, packing, file/hash and
reference-PNG costs; this is not an app rendering speedup. Raw plus staging uses more disk space.

A later GPU counter attempt outlived its owned process and produced expired samples / a negative
CPU delta. `_workspace/motion-review/fast-raw-gpu-samples.json` explicitly marks it invalid; it is
excluded from utilization claims. A separate actual native render at 2158×944 retains Vulkan device
identity and measured GPU mean 10.266 ms / render CPU mean 2.068 ms at
`_workspace/motion-review/steady-gpu.render.json`. Its wall p95 is 36.228 ms and maximum 1021.829 ms,
including preparation work. It proves active GPU rendering, not a guaranteed real-time frame rate.

### Actual live-field movie

The complete optimized command with an actual solved six-rack field also passes at
`_workspace/motion-review/fast-live-field/2026-11-15T02-01-15-419Z/`. All 15 checks pass; 4,000
resident GPU tracers advance from 0.0583 to 8.0917 s, the original six field hashes and field object
remain unchanged, and field diagnostic readbacks remain zero. This intentionally captures framebuffer
pixels; zero field diagnostic readbacks does not mean no screenshot readback. Recorded capture takes
17.361 s in this run, with the same fixed simulation interval and preserved geometry/palette. The
source is the verified actual-app scene SHA256
`bfad57a5966a4b95b36570ea55091795c1d486ce751df6adc9f374d600d0a5ef` and field SHA256
`788313231f47efc8d6d148335f3fb31e3986a9d3cab92f51dae91d2bc1d0895b`.
Encoded video SHA256 `83c94beee7e1ae52b2ac8b64a9e3e80885bc37e0c34bc3a692fcb43830161906`.
All 11 exact decoded witness checks, adjacent controls and observed full playback pass. The live PNG
was inspected. No field kernel or what-if solver change is included; the five what-if cases are not
reclassified as newly rendered movies.

The earlier Movie Maker attempt timed out and remains separate from these successful direct
post-draw captures. Source snapshots and logs are retained. JS/encoder syntax checks pass; actual
runtime jobs test the new tools without repeating unrelated app tests. High temporal clarity, actual
full playback/comparison of both user YouTube references, broader facility/navigation loads, upstream
coolant binding and packaged/platform acceptance remain open. Web fetches of the two original
YouTube pages remain unsuccessful in this turn. Related official frames are not relabeled as proof
of original playback or Omniverse equivalence.

## G6e native antialiasing and High motion clarity

The native window now offers automatic/off/MSAA 2×/MSAA 4×/TAA/FSR2 and validates the launch option
`--anti-aliasing`. Automatic retains Normal/Compatibility MSAA 2× and changes High/Forward+ from
TAA to MSAA 4×. The reviewed hardware edges remain clearer while moving. TAA and FSR2 remain user
choices; this does not claim that MSAA is universally better for reflective photorealistic scenes.
Specular aliasing and broader camera paths remain to evaluate. All engineering/solver inputs stay
unchanged. This supersedes G6d's pending High-default decision, not the full G6/G7 acceptance criteria.

The separate raster-policy module applies the effective mode and reports requested/effective choices,
sampling, upscaler and capability fallback. Unsupported retained/CLI temporal modes use MSAA 2× on
Compatibility. FSR2 is native temporal AA at 100%, an upscaler below it, and explicitly falls back
to MSAA 4×/bilinear above 100%, retaining the scale. Manual choices persist across profile/scale
changes in the current native window. UI, capture/readiness metadata and status show the result.
AA changes do not invalidate GI or recapture reflection regions. Transient TAA+FSR2/downsampling
warnings found in the initial controls run were corrected by ordering raster changes before final
validation. The existing seven-texture Forward+ shutdown warning remains separate.

### Same-source comparison

All captures use SHA256 `3ee91cbd657498685de434d00238d1dff7a91ecfe32dcb3170042fca7fb1b94e`,
7,798 instances / 9,611,978 base triangles / 342 materials, the same 241 camera poses at 2158×944,
the same 1.7 m / 1.4 m/s service-row path, lighting and High effects. Actual applied viewport modes
are recorded, rather than inferred from labels. Native capture, H.264 encoding, exact decoded-frame
pixel/adjacent controls and observed complete playback pass for:

- TAA: `_workspace/aa-review/taa/2026-11-15T02-10-10-804Z/`.
- FSR2 at native 100%: `_workspace/aa-review/fsr2/2026-11-15T02-11-19-433Z/`.
- MSAA 4×: `_workspace/aa-review/msaa4/2026-11-15T02-12-39-346Z/`.

The original PNGs and videos are retained. `_workspace/aa-review/contact.png` compares original
pixels in a fixed 248×196 port/cable crop, enlarged 2× with nearest-neighbor filtering: columns
TAA/FSR2/MSAA4, upper moving/lower settled. Source/geometry/output and all poses match, as recorded
in `comparison.json`. The crop was inspected: TAA softens moving port/cable edges, FSR2 has stronger
edge enhancement, and MSAA 4× keeps clearer edges with much less moving/settled difference. Its
calibrated crop luma RMS is 0.170 codes, versus TAA 6.015 and FSR2 8.318; settled repeats are 0,
1.744 and 3.456 respectively. Calibration is explicit (one gray-code native RMS = 0.5). These
differences include AA/lighting/reflection history and are not standalone image-quality scores.

The fixed-delta capture's GPU timestamps were identical across every frame and are excluded from
performance decisions. New reports flag `gpu_timing.valid: false` for this condition. Independent
uncaptured native capsule traces, including moving reflection work and all wall intervals, pass
sequential TAA / FSR2 / MSAA4 / TAA cases under `_workspace/aa-review/realtime-*/`:

| Requested AA | GPU aisle mean / p95 | Side corridor mean / p95 |
| --- | ---: | ---: |
| TAA first | 28.337 / 34.856 ms | 24.898 / 34.155 ms |
| FSR2 | 24.842 / 29.767 ms | 22.139 / 29.490 ms |
| MSAA4 | 26.951 / 32.641 ms | 22.282 / 30.515 ms |
| TAA repeat | 24.361 / 28.202 ms | 19.868 / 26.845 ms |

Each retains exact metric checkpoint poses, physical counts and output dimensions. The requested
review override uses the same setters as the separately verified movie cases; these timed reports
predate the additional applied-AA metadata field. Real-time GPU samples vary and remain in the raw
traces; they are not the frozen offline timestamps. Differences overlap repeat-run variation, so no
reliable speed advantage or universal 60 FPS result is claimed. This is the current six-rack example,
not a broad facility benchmark. Image readback/PNG encoding occurs outside measured route intervals.

### Production/default and actual controls

Fresh production **automatic High**, without a review AA override, passes native capture → encode →
decode → playback at `_workspace/aa-review/default-high/2026-11-15T02-32-36-668Z/`.
It records `requested:auto`, `effective:msaa4`, TAA off and bilinear 100%, with all source geometry,
poses and palette preserved. Same-pose full-frame luma difference is 0.177 codes versus settled
repeat 0; the prior TAA example is 4.039 / 1.042. The actual moving image was inspected. Video SHA256
`f074d244a7810e7403b68826d48c21b60f226c0a19221e6e511ba26f6284f26e`.

Actual widget/profile/scale tests pass 84 checks on Vulkan/Forward+ and 83 on OpenGL/Compatibility
at `_workspace/aa-review/controls-forward-final/` and `controls-compatibility/`. They exercise all
six mode requests, both profiles, all four scales, unsupported retained/CLI requests, manual-choice
retention and unchanged pose/geometry counts/palette/lights/GI/probe state. The actual solved field
object and all six original arrays remain unchanged and paused. Forward+ field diagnostic readbacks
remain zero; Compatibility uses its explicit CPU integration fallback. Native control PNGs were
inspected, including the visible new menu. These framebuffer captures do not imply absence of
screenshot readback.

Actual shader-buffer probes pass at `_workspace/aa-review/scaling-fsr2/scaling.json` and
`scaling-compatibility/scaling.json`. The probe reads 3D `VIEWPORT_SIZE` from rendered pixels at a
fixed 320×180 output, rather than accepting only the requested property. Forward+ observes roughly
161×90 / 239×135 / 319×181 / 400×225 at 50/75/100/125%, with FSR2 in the first three cases and explicit
MSAA4/bilinear fallback in the last. Compatibility retains its reported MSAA2 fallback and real
scale changes. The 8-bit probe has an explicit ±12 pixel decoding tolerance; it does not claim exact
buffer dimensions from approximate colour encoding. Project pose and all 7,798 source instances
remain unchanged in the subsequent actual viewer UI checks.

Fresh automatic High with the actual solved field also passes capture → encode → exact witness
decode/negative controls → full playback at
`_workspace/aa-review/default-high-live/2026-11-15T02-45-44-102Z/`. All 15 checks pass, 4,000 resident
GPU tracers advance 0.0583 → 8.0917 s, and the original six arrays, field object, geometry and palette
remain unchanged with zero field diagnostic readbacks. Auto applies MSAA4 at 100%; video SHA256
`0909a9748db0e0b858f63659b22f4dd3497ad402746e77310915c86efad0fed4`. Observed video playback has
240 callbacks and zero additional reported decoder drops. These remain offline quality clips,
separate from uncaptured wall-time performance measurements.

Fresh Electron development desktop → actual High / 75% native frame → owned shutdown passes at
`_workspace/aa-review/desktop/2026-11-15T02-30-04-600Z/desktop-native-review.json`, with explicit
readiness checks for automatic MSAA4, no TAA and retained 75% scale, no page errors and server/renderer
exit. This is the existing two-GPU-rack lifecycle fixture, distinct from the six-rack motion/field
tests. The release builder recursively copies engine scripts, so the new module is included by its
existing staging rule; packaged executable execution is still not accepted.

Broader specular-aliasing/material tuning, reference-video comparison, larger facility/navigation
loads, upstream coolant binding and packaged/platform acceptance remain open. No source CAD,
engineering height, cable convention or CFD solver change is included in this stage.

## G2l cable-bend correction

The user's follow-up identified unnatural cable bends as another exterior-quality requirement.
The G2k lead was tangent-continuous but had a near reversal between a guide only 9.5 mm beside
the manager and a point 45 mm below it. Tangent continuity alone did not prevent a pinched tube.
The original six-rack example has 3,482 addressed endpoint groups: 1,724 lead curves had a sampled
curvature radius smaller than their own jacket radius; 2,132 were below three jacket radii. The
worst sampled curve radius was 0.125 mm. Original evidence is retained at
`_workspace/cable-bend-review/before.json`.

Guided leads now use circular fillets and a level approach to a broad quarter-circle into the
vertical manager. Long lateral sections have at most 20 mm of geometric service slack with zero
endpoint slope. The old short guide reversal is removed. Connector sockets, plugs, axial departure
direction, manager destinations and tray anchors remain unchanged. Shared vertical bundles end
below the roof bend, and each roof branch starts vertically at that same point. Physical tube
rings follow curve boundaries and local turning angle, including representative bundle strands;
long straight runs no longer consume the small fixed ring budget intended for a bend. Reference
asset dressing uses the same lead/sampling functions.

The final current-example audit covers complete paths, including local patches and roof tails.
All 3,482 paths have sampled curvature radius at least 27.765 mm / 6.170 jacket radii, with minimum
adjacent primitive tangent dot product 0.9999999967. This is a geometric quality check, not a cable
manufacturer's installation rating, cable/cable collision certificate or tension simulation.
`apps/server/test/cable-bends.test.ts` checks the full example, exact start/end/axial directions,
both vertical directions, original project preservation, actual post/floor clearance and actual
tube rings around a 30 mm bend beside a five-metre straight segment. All 38 affected cases in
seven files, workspace typecheck and the production web build pass.

The first actual native review passes all seven Normal/High/Compatibility captures and five native
viewpoint/free-spawn controls at
`_workspace/cable-bend-review/native/2026-11-15T03-19-27-092Z/`. Source SHA256
`389853d2f10ffb33da061e8e081e05a758212d808db0877ed1026377159acf0e` retains all 7,798 physical
instances / 2,197 unique physical port leads, with 10,827,946 base triangles. Actual front/service
PNGs were inspected. They exposed overly taut long lateral runs; the bounded service slack was
added afterward, so this first review is intermediate evidence, not the final source acceptance.
Its exact source audit confirms all 7,727 non-cable instances, resolved PBR/images/world transforms
and collision envelopes unchanged, excluding only 71 jacket-role meshes (68 rack groups and three
tray groups). Original image payloads remain identical.

Final relaxed-source review passes the same desktop lifecycle, seven native captures and all eleven
viewpoint/free-spawn checks at
`_workspace/cable-bend-review/relaxed-native/2026-11-15T03-28-10-329Z/`. Source SHA256
`5741aee38aa7a92eb5c31fc7908e8e60f6d007d9ddd178e512df8c7c18688f9a` has 11,056,026 base triangles,
with the same 7,798 instances, 342 materials, 101 images and 2,197 physical port leads. Final front
and rear High images were inspected. `source-preservation-final.json` independently repeats exact
identity of all 7,727 non-cable instances, image payloads and collision envelopes against G2k.

Fresh six-GPU-rack desktop worker → native field → stale hide → owned app/server shutdown also
passes at `_workspace/cable-bend-review/field/2026-11-15T03-35-24-263Z/desktop-field-review.json`.
All six current worker arrays are retained losslessly, the three planned containment shapes are
verified inside one wrapper, and 4,000 GPU-resident tracers advance with zero field diagnostic
readbacks. There are no page errors and the supplied source project file is unchanged. Scene SHA256
`fe4eb306b926caf0abd00615c93ef6c8ac10aa39bb98959f7394c21dfebeb21e`, field SHA256
`c0277f4a8a3a3c4da6ac85c9610659d5b733a77918443785f290c8546002d01e`, input SHA256
`89fe262a149c1858354b15693b4b5e47cb6032f3cc9c3c8a90133a04986db311`. This is a fresh normal
worker baseline, not a new run of all five what-if cases or a claim that its identity equals an older
fixture. No solver/field shader changes are included.

The denser physical mesh adds render cost. The intermediate High service capture measures GPU
104.44 ms versus render-thread CPU 3.63 ms at 2158×943; Normal measures 28.14 / 2.17 ms. These are
specific stationary captures, not a performance improvement or 60 FPS result. Prior High capture
also used a different AA default, so cross-stage timing is not a controlled geometry-only comparison.
The existing resolution/AA/profile controls remain available; larger facility and performance work
remain open.

The final High service capture records GPU 99.35 ms / render-thread CPU 3.09 ms; it remains GPU
heavy. The larger source mesh is an explicit cost of the curved exterior, not a throughput win.

An independent actual Vulkan import audit also found all 101 imported asset ImageTextures lack
mipmaps (`_workspace/pbr-review/import-audit/audit.json`); normal scales and ORM channels match the
export. This is an open texture-filtering/material issue, not a fix included in this cable stage.
Broader materials, original reference-video comparison, G2/G6/G7 and packaged/platform acceptance
remain pending.

## G6f asset texture sampling

The actual Vulkan audit found all 101 physical ImageTextures missing mip chains despite their
materials requesting mipmapped filtering. Normal scales and ORM channels were already correct.
The initial data-map-only baseline → mipmaps → anisotropy → baseline experiment and images are
retained at `_workspace/pbr-review/data-comparison/`; it isolated six normal and seven data maps.

`fidelity_textures.gd` now prepares physical GLTF materials before scene creation. Original level
zero stays byte-identical. Data maps filter linearly, normals renormalize, and colour/emission maps
filter in float linear light with premultiplied alpha before smaller levels return to straight
sRGB. Authored chains remain intact; conflicting colour/data roles get separate variants.
Numerical-field ShaderMaterials/textures are excluded. Normal/Compatibility use 4× anisotropy,
High/Forward+ 8×, and profile switches reuse the existing pyramids.

`_workspace/pbr-review/full-import-audit/` verifies zero missing chains and all 101 original image
hashes retained. There are 301 textured materials, 88 sRGB / 7 linear / 6 normal maps and 6–10
smaller levels per image. Payload bytes grow from 87,588,864 to 116,786,548: 27.85 MiB extra logical
texture data, not a total GPU-memory measurement. One-time preparation takes about 5.5 s in the
standalone desktop renderer / 8.0 s in the app / 3.1 s in headless image validation; there is no
per-frame generation. The actual-pyramid
signature is `975508391cce372c943619e236cb4a0e1078dc4a0388e4b97c1022bd8fbeb5da`.

All 14 image-arithmetic checks pass, including linear-light means, alpha edges, normal length,
original bytes, RGB format, odd sizes and authored chains. Native controls pass 129 Vulkan and
128 OpenGL checks at `_workspace/pbr-review/controls-forward/` and `controls-compatibility/`.
Actual GPU mip-one values are sRGB 188 versus data 128; the unprepared negative control is 128.
Profile switches preserve pyramids, PBR scalars, geometry, camera, palette and all six actual paused
field arrays. Vulkan retains 4,000 resident GPU tracers with zero field diagnostic readbacks;
Compatibility retains explicit CPU integration. Synthetic numerical shader textures are unchanged.
Explicit cleanup fixes the control test's extra temporary textures on Compatibility; the existing
seven-texture Forward+ shutdown warning remains in ordinary captures. It is not claimed fixed.

The GI source/cache test passes on the actual Vulkan renderer. Its failed dummy/headless run is
not source-transform acceptance. Real subdivision-64 VoxelGI baking and restart/cache-hit pass at
`_workspace/pbr-review/voxel-first.render.json` and `voxel-repeat.render.json`. Cache metadata binds
the pyramid signature to key `3f7295ab76b6d314bdc5c2b537729b3a2117c099cf5ac14eb0108c065566dee5`.

### Same-source timing

`_workspace/pbr-review/full-comparison/summary.json` records uncaptured 120-frame intervals, with
PNG/readback outside each interval. Each case has 117–120 distinct GPU timestamps. All use source
SHA256 `5741aee38aa7a92eb5c31fc7908e8e60f6d007d9ddd178e512df8c7c18688f9a`, 2158×943 output,
the same pose and 7,798 physical instances / 11,056,026 base triangles. Normal stays MSAA2 and High
MSAA4. The test explicitly uploads bare/prepared chains: actual texture audits confirm 0 / 101 / 0
mipmapped textures. Original images are restored afterward. Baseline repeat drift is visible.

| Profile | Bare baseline 1 GPU mean ms | Prepared GPU mean ms | Bare baseline 2 GPU mean ms |
| --- | ---: | ---: | ---: |
| Normal | 34.179 | 21.151 | 30.228 |
| High | 88.343 | 76.889 | 87.436 |

Actual before/after images were inspected. This is one stationary six-rack example, not a facility
benchmark or a 60 FPS result. High remains GPU heavy; larger loads and further surface/specular
tuning remain open. Source shape, original image detail and cable conventions are preserved.

### Moving solved field and original dimensions

Production High / MSAA4 / 8× sampling passes all 15 native motion/field checks at
`_workspace/pbr-review/motion/2026-11-15T04-10-28-750Z/`. The G2l solved scene/field pair retains
all six arrays, field object and 4,000 GPU tracers, advancing 0.0583 → 8.0917 s with zero field
diagnostic readbacks. All 241 consecutive 2158×943 frames use fixed simulation 30 FPS; fixed-delta
GPU timestamps are not real-time performance proof.

The odd height exposed the bundled H.264 encoder restriction. Commit `4282a7e` adds VP9/WebM for
odd sizes without padding/cropping/resampling, MIME-aware playback and capture resumption. Resume
checks every raw SHA, source/field identity, quality, AA, format and FPS and verifies an existing
encoded file. It retains capture/runtime snapshots and failed-stage logs. WebM's actual Segment
TimestampScale is parsed, so exact seek validation uses container PTS with the same 0.2 ms tolerance
and adjacent-frame negative controls. The original codec and nominal-time seek failures remain
recorded; no native recapture was needed.

The WebM passes all eleven decoded-frame pixel/negative controls and observed playback. Video SHA256
`33355ef1a9393d1f3cd706886d1d91b31bd0130f4a80017b05bbf20809db1dcd`; maximum luma/RGB RMS
differences 1.902 / 4.070 codes stay inside the existing 4 / 6 codec gates. Playback has 227 callbacks
and 13 additional reported decoder drops, so flawless 30 FPS playback is not asserted. These are
codec/display checks, not photorealism scores. The prior even-sized MP4 also passes eleven frames
and full playback at `_workspace/pbr-review/mp4-decoder-regression/` without overwriting its older
evidence. The actual moving native witness frame was inspected.

Fresh Electron → High / 75% native readiness → owned app/server/renderer shutdown passes at
`_workspace/pbr-review/desktop/2026-11-15T04-37-16-083Z/desktop-native-review.json`. It explicitly
verifies the mipmap policy, 101 generated textures, no preparation failures, unchanged original
pixels, 8× filtering and automatic MSAA4 at the requested scale, with no page errors. This is the
existing two-GPU-rack lifecycle fixture, distinct from the six-rack quality/field tests. The release
builder recursively copies engine scripts, and the export template tree includes the new helper.
Packaged executable execution remains unaccepted under the recorded Device Guard block.

Full reference-video comparison, G2/G6/G7, upstream coolant binding, facility/navigation loads and
packaged/platform acceptance remain open. Technical APIs: [Image mipmaps](https://docs.godotengine.org/en/stable/classes/class_image.html),
[material filters](https://docs.godotengine.org/en/stable/classes/class_basematerial3d.html),
[Matroska timestamp units](https://www.matroska.org/technical/elements.html).

## Primary technical references

- [Godot MIT license](https://godotengine.org/license/)
- [Renderer/capability comparison](https://docs.godotengine.org/en/stable/tutorials/rendering/renderers.html)
- [Tone mapping and display exposure](https://docs.godotengine.org/en/stable/tutorials/3d/environment_and_post_processing.html)
- [Practical camera attributes and DOF support](https://docs.godotengine.org/en/stable/classes/class_cameraattributespractical.html)
- [PCM format and sample loop bounds](https://docs.godotengine.org/en/stable/classes/class_audiostreamwav.html)
- [Isolated audio-bus PCM capture](https://docs.godotengine.org/en/stable/classes/class_audioeffectcapture.html)
- [Environment tone/white-point properties](https://docs.godotengine.org/en/stable/classes/class_environment.html)
- [GI comparison](https://docs.godotengine.org/en/stable/tutorials/3d/global_illumination/introduction_to_global_illumination.html)
- [ReflectionProbe limits and properties](https://docs.godotengine.org/en/stable/classes/class_reflectionprobe.html)
- [Static reflection capture, placement and parallax](https://docs.godotengine.org/en/stable/tutorials/3d/global_illumination/reflection_probes.html)
- [SDFGI limitations](https://docs.godotengine.org/en/stable/tutorials/3d/global_illumination/using_sdfgi.html)
- [VoxelGI](https://docs.godotengine.org/en/stable/tutorials/3d/global_illumination/using_voxel_gi.html)
- [AreaLight3D and renderer/performance limits](https://docs.godotengine.org/en/stable/classes/class_arealight3d.html)
- [Blender colour API](https://docs.blender.org/api/current/mathutils.html)
- [LightmapGI](https://docs.godotengine.org/en/stable/tutorials/3d/global_illumination/using_lightmap_gi.html)
- [GLTFDocument runtime import](https://docs.godotengine.org/en/stable/classes/class_gltfdocument.html)
- [CharacterBody3D collision movement](https://docs.godotengine.org/en/stable/classes/class_characterbody3d.html)
- [Unscaled mouse motion](https://docs.godotengine.org/en/stable/classes/class_inputeventmousemotion.html)
- [Viewport 3D scaling](https://docs.godotengine.org/en/stable/classes/class_viewport.html)
- [ImporterMesh LOD generation](https://docs.godotengine.org/en/stable/classes/class_importermesh.html)
- [MultiMesh visibility granularity](https://docs.godotengine.org/en/stable/tutorials/performance/using_multimesh.html)
- [Viewport pass statistics and timings](https://docs.godotengine.org/en/stable/classes/class_renderingserver.html)
- [Offline rendering and fixed simulation FPS](https://docs.godotengine.org/en/stable/tutorials/animation/creating_movies.html)
- [3D antialiasing tradeoffs](https://docs.godotengine.org/en/stable/tutorials/3d/3d_antialiasing.html)
- [Uncompressed top-down BMP headers](https://learn.microsoft.com/en-us/windows/win32/api/wingdi/ns-wingdi-bitmapv4header)

## G6g native viewing and duplicate preview work

The editor's R3F canvas previously stayed on `frameloop='always'` after launching Godot. Its GPU
postprocessing and CPU web tracers continued even when another window had focus. The new pause
follows an active native session and actual document focus. The focused editor continues to render;
stale/error/closed native sessions release the native pause. Hidden documents pause directly.
Native detailed-scene preparation overrides the pause. Two loaded frames restore the ordinary
preview/shadows before a visible unfocused canvas freezes its drawing buffer. Unmounting cancels
the one-shot after-render gate. The same camera and source images remain available.

The existing 2D gesture pause still applies, with native preparation taking precedence. The adaptive
resolution monitor is unmounted during a pause/preparation so its performance.now-based history
cannot include idle/export time on resume. Graphics runtime status reports the paused preview rather
than a misleading FPS. Native rendering, AA, resolution, materials and field integration are unchanged.

`desktop-field-review.mjs --preview-handoff=observe|verify --project <fixed-project> --baseline-only`
opts into actual desktop controls with adaptive browser resolution off. It uses a separate owned blank
Electron focus target while the real Godot process stays alive. It does not automate OS Alt-Tab or
claim that the surrogate is the native window. The existing worker/transport checks still bind the
actual solved field, compare all six arrays, exercise stale hiding and verify app-owned shutdown.

The pre-change baseline at `_workspace/preview-handoff/before-window/2026-11-15T05-19-33-804Z/`
renders 100 background web frames and advances web tracers 1.8476 s over a 1.9177 s observation.
The first verified change at `_workspace/preview-handoff/after/2026-11-15T05-24-11-027Z/` records
focused/background/focused frame increments 99 / 0 / 92. Background web tracer time stays unchanged,
the preserved PNG-data hash and camera match, and focused rendering resumes with bounded time steps.
All six normal-worker arrays match and Godot remains alive. These counts describe duplicate work
stopped; they are not measurements of native FPS improvement or total CPU/GPU utilization.

`_workspace/preview-handoff/source-preservation-final.json` compares the baseline and final scene using
exact accessor bytes, resolved PBR/image/sampler descriptors and world transforms at 1e-9 m precision.
All 7,798 physical instances, including fixtures, match with zero unmatched records; all original
image payloads and collision envelopes match. No native geometry or texture quality was reduced.

Two extended-review attempts initially expected minimization to produce document visibility `hidden`.
The RAF-poll and timer-poll failures remain recorded under `after-controls/` and `final/`. A separate
owned-window probe at `_workspace/preview-handoff/window-probe/states.json` observes actual minimize
(`isMinimized=true`, `isVisible=false`) and hide, but the automation runtime keeps document visibility
`visible`. The final check therefore asserts real window minimization and actual stopped frames
separately. The hidden-document branch is not claimed observed in this Electron environment.

The subsequent `final-controls/` run passes the preview/minimize/export controls but exposes another
observer error: `state.json` is a lifecycle acknowledgement, so rereading ready cannot measure later
field progress. The failed report is retained. The final review requests the actual stale command
at the end; its new acknowledgement contains the renderer's later field summary and pauses/hides
the native tracers. It also verifies that this stale session resumes the still-unfocused web preview.

All 18 extended checks pass at
`_workspace/preview-handoff/acknowledged/2026-11-15T05-43-25-379Z/`. Focused/background/focused web
increments are 101 / 0 / 96, with no background web tracer advance. The actual minimized window is
not visible, with unchanged frame/image/flow/camera. An unfocused native export renders temporarily,
retains detailed quality and 406 meshes / 342 materials / 101 images, then returns to a loaded paused
preview. The repeated export's entire byte hash differs; this export check asserts counts/quality
and camera restoration, not exact repeated-GLB identity. The separate final physical-source audit
above verifies exact logical geometry/material/image identity against the pre-change native scene.

Native ready → stale acknowledgements advance field time 7.2098 → 34.2801 s and GPU dispatch submissions
147 → 1,125, with zero field diagnostic readbacks. This is lifecycle-to-lifecycle progress, not
continuous telemetry or per-interval GPU performance. All six actual solved arrays match. Stale
visibility, source-project preservation and app-owned process/server shutdown pass with no page
errors. The five what-if cases were not rerun in this baseline-only review.

Typecheck and the production web build pass. The existing native-view, 2D/key-scope and cable-bend
suites pass 48 tests. Native source/camera/field invariants are additionally checked by the desktop
review, not inferred from those unit tests. Broader G2/G6/G7, facility loads, original reference-video
comparison and packaged/platform acceptance remain open.

Implementation references: [R3F Canvas frameloop](https://r3f.docs.pmnd.rs/api/canvas),
[frame hooks and render priority](https://r3f.docs.pmnd.rs/api/hooks). Installed R3F resets its clock
on a frameloop switch; installed Drei's adaptive monitor samples performance.now intervals.

## G6h Compatibility probe ambient lighting

The GPU-server rear review exposed an actual dark Compatibility image, rejected by the existing
blank-image gate at `_workspace/rear-service-review/air-compatibility/2026-11-15T06-31-28-644Z/`.
The failed source was the first rear-service candidate. This was not accepted as a working fallback.

A separate actual OpenGL ablation loads the later fixed physical scene
`7b44fa0056869ba7621d3056b0c662b6df5a23ad6804403db31b09c26eed67e7` once, retains its camera
and changes only probe/ambient settings. `_workspace/rear-service-review/ambient-probe/probe.json`
records local/hall automatic ambient mean 0.000128, no-probe 0.04691 and an explicit hall colour
source 0.08115. Changing `interior` alone does not recover the image. These are output RGB-derived
means, not light-meter values. The unshaded diagnostic is a negative control, not a product mode.

The native viewer now supplies the existing WorldEnvironment colour and energy explicitly to hall
and local ReflectionProbes on Compatibility when the environment source is COLOR. It retains
environment mode on Forward+ and for other source types. New local probes inherit the current
environment resource after quality changes. Capture masks, probe budgets, geometry, materials,
lighting-source records, tone mapping, source fields and physics are unchanged. Native records expose
the effective probe ambient mode and energy; no extra lights or per-frame readbacks are introduced.

`fidelity_reflection_ambient_test.gd` passes 15 checks on actual OpenGL and 11 on actual Vulkan at
`_workspace/rear-service-review/ambient-controls-compatibility/` and `ambient-controls-forward/`.
The Compatibility automatic-probe negative control is 0.000764 versus corrected 0.13875; changing
the declared energy to 0.1 yields 0.07100. It checks hall/local setup, actual pixels, unchanged source
values and unchanged camera/material/geometry. Forward+ pre/post pixels are identical at 0.093287.
Forward+'s automatic irradiance energy response is not asserted by this workaround test: an initial
broader assertion did not pass even with recapture. The final test keeps that sample visible and
limits its energy-response gate to the explicit Compatibility path. The existing seven-texture
Forward+ shutdown warning remains; no general engine/resource-cleanup fix is claimed.

The full later scene passes the unchanged native renderer/blank-image/import/metadata gates at
`_workspace/rear-service-review/air-compatibility-fixed/2026-11-15T06-50-09-286Z/`, AMD 8060S,
2085×1650, source SHA above, 732 physical instances and 6,262,916 base triangles. Output mean is
0.08206, both hall and selected local probes use colour ambient 0.28, and the actual PNG was inspected.
The fallback is visibly flatter than Forward+ and remains expensive at this presentation resolution;
this is a visibility correction, not a photorealism or frame-rate acceptance claim. The physical
server-exterior milestone is recorded separately once its final integrated review completes.

API reference: [ReflectionProbe ambient modes and colour energy](https://docs.godotengine.org/en/stable/classes/class_reflectionprobe.html).

## G2m GPU-server rear service detail

The previous rear had broad flat covers, four USB-like mouths and no matching through-openings in
the base metal for its fixed USB/VGA service details. The new shared `rearIoOpenings` cuts those
openings in both chassis and I/O shield. Two single USB-A shells contain recessed tongues/contacts;
the HD15-shaped VGA has a D-shell, flange, fifteen real contact bores and hex screw locks. Dimensional
reference, provenance and the limits of this original generic design are in
[`server-hybrid-chassis.md`](server-hybrid-chassis.md#rear-service-hardware). No manufacturer CAD,
logos or third-party binaries enter the repository.

Rear host/GPU panels have folded hems, seams, captive screws and curved pulls. Air's larger GPU
cooling volume uses six large fan modules in two rows; liquid retains its two small assist fans and
two rear service covers. These are exterior templates, not fan/PSU capacity declarations. Perforated
guards, circular ducts, curved blade profiles and recessed dark depth cards hide the omitted server
internals. The cards are visual occlusion, not new CFD boundaries. There is no GPU/CPU cutaway.

The first seven-view gallery under `_workspace/rear-service-review/project/2026-11-15T06-14-22-837Z/`
is an intermediate candidate, before the final fan-depth and single-sided connector-backing checks.
Inspection prompted those changes. The Compatibility image failure and its separate lighting fix
are retained and covered by G6h (`673b8e4`); the blank-image gate was not weakened.

### Final model and source preservation

The five focused TypeScript suites pass 34 tests, including actual assembled rear sheet-metal rays,
all network-mouth corner/centre clearances, finite/metric bounds, single-sided backing visibility,
fifteen contact bores, fan duct apertures/depth and air/DLC separation. Original server I/O, cooling
and cable-bend checks still pass. Full typecheck, then the final web typecheck and web build pass.
`_workspace/rear-service-review/model-preservation.json` compares actual geometry-buffer/material
hashes: all 246 liquid and 196 air front relief pieces, logical port panels, catalog values and device
envelopes match the pre-change models. No front GPU/NIC/host coordinates were moved.

`_workspace/rear-service-review/source-preservation-final.json` includes every physical instance,
fixture and cable in the actual project. Exact accessor bytes and resolved PBR/image/sampler identity,
with world transform components rounded to 1e-9, retain 7,720 old records exactly. The 78 old / 156 new
changed records belong only to `ubb8-oam-dlc-hpr-5x` rack geometry. All 101 image payloads, collision
envelopes, cable palette, five view poses and 2158×943 output dimensions match. The actual six GPU
racks keep their original 6OU / five-node population. Physical instances change 7,798 → 7,876 and
base triangles 11,056,026 → 11,289,666 (+2.11%); no whole-facility performance claim follows from this.

### Final native and field review

`_workspace/rear-service-review/final/review.json` binds the final scene to SHA256
`290bf0e01ac5d469e768f76d2d633b9e40f102ba6260fd47d1083faa32a5ec1e`. It passes the actual five-view
normal controls, high rear and Compatibility rear captures, with the same camera/pixels and all
physical instances retained. The actual final project and both detailed variant PNGs were inspected.

The actual Electron worker/native review at
`final/field/2026-11-15T06-57-10-538Z/desktop-field-review.json` passes all eighteen focus/minimize/
export/stale controls, exact scene/field acknowledgement, six lossless solved arrays and app-owned
shutdown, with no page errors. The original project file is preserved. Worker input digest remains
`89fe262a149c1858354b15693b4b5e47cb6032f3cc9c3c8a90133a04986db311`; all six arrays match the
pre-change actual worker run. The packet digest changes to
`44bbc86b6871ae786cefe7a1c3ce02abd7f64e07a2b3fd73d1c02af33d21c732` because it binds this new
scene. Native GPU field time advances 7.2980 → 37.9235 s before the final stale acknowledgement,
with zero field diagnostic readbacks. The five what-if cases were not rerun for this exterior change.

`server-service-review.mjs --channel chrome` exports the two local asset-lab handoffs without opening
reference videos. It rejects external requests and verifies no reference iframe is present. Final
inputs under `final-variants/2026-11-15T06-35-01-036Z/` retain liquid 4U / eight nodes and air 10U /
four nodes, each eight GPUs per node. Actual High renders and native import/metadata/image gates
pass for both at `final/air-high/2026-11-15T07-00-39-126Z/` and
`final/liquid-high/2026-11-15T07-01-19-323Z/`, 2085×1650. Air's same final source also passes
Compatibility at the G6h path. These presentation captures remain GPU heavy; 60 FPS is not asserted.

This completes rear-service detail and the associated fallback visibility correction. Rear power
hardware remains simplified and has no invented PSU inventory. Broader asset/material fidelity,
original reference-video comparison, G2/G6/G7 and packaged/platform acceptance remain open.

## G2n open vertical drops and cable close inspection

The bend follow-up now samples the complete 3,482 addressed paths against conservative device-body
envelopes, including the manager and roof sections. The six-rack diagnostic records zero sampled
body intersections and approximately 3.7 mm minimum jacket-to-body clearance at the rear lead above
the neighbouring lower server (`_workspace/cable-clearance-review/before.json`). The regression uses
4 mm nominal sample spacing, also rotates/elevates the 4U liquid and 10U air presets, and checks
actual seven-strand mesh rings through short/compound bends. G2l's curvature/tangent/post/floor guards
still pass. Sampling is not a continuous collision proof or manufacturer bend-radius certification.

The first close native study at `native/2026-11-15T07-43-35-287Z/` uses the G2m source `290bf0e0…`.
Its four views pass the unchanged blank-image/camera/physical-count gates on all three render profiles,
but visual inspection exposes opaque metal columns hiding the roof cable risers. `trayParts` rendered
every vertical drop's complete planning AABB as solid metal. These pixels were not accepted as a
finished physical support merely because the automated image gates passed.

Vertical bar drops now use original open side channels and sparse rear rungs in both geometry modes.
The channels follow the associated row-tray axis while retaining every original prim envelope; no
tray/room/rack dimensions, cable path, socket or analysis input changes. Tests verify real ray openings,
positive rung/rail hits, metric bounds and X/Y row orientation. The existing 2D/3D consistency sweep
also passes. Seven focused suites pass 63 tests; full typecheck and the production web build pass.
The final asset suite was rerun after test-resource cleanup (8 checks). The initial typecheck found
an overly wide rotation-array type in the new test; adding the literal tuple type resolves it.

### Final physical source and actual desktop field

The new scene is SHA256 `a2aeed92019996f30ba823c7e90609cfdc654fe1ed85a8800ce72813b5e7e73f`.
`source-preservation.json` compares exact geometry accessors, resolved PBR/image/sampler identity and
world transforms rounded to 1e-9. Of 7,876 physical instances, 7,875 match exactly; the sole old/new
changed record is `infrastructure-tray`. All server/cable/fixture instances, 101 image payloads,
collision envelopes, cable conventions, five exported viewpoints and 2158×943 output match.
Base triangles change 11,289,666 → 11,325,114 (+0.31%); this is not a frame-rate acceptance result.

The actual Electron worker/native review passes at
`desktop/2026-11-15T07-52-05-793Z/desktop-field-review.json`. All eighteen focus/minimize/re-export/
stale controls pass, source files are preserved, owned processes shut down and no page errors occur.
`worker-preservation.json` verifies the same input digest `89fe262a…` and all six pre-change solved
arrays exactly. Field SHA256 `b2c56e617a559e8450bf8fa239f12475697e4fabe1b09cf7814efb3f1db58897`
binds the new scene. Ready → actual stale acknowledgements advance GPU field time 7.30 → 34.39 s,
with zero field diagnostic readbacks. The five what-if cases were not rerun for this support change.

### Same-pose GPU inspection and occlusion control

`tools/quality/cable-inspection-review.mjs` derives a separate SHA-bound pose recipe from the supplied
project's focused GPU rack. It preserves the original GLB/camera recipe and runs profiles sequentially.
`final/2026-11-15T07-54-53-433Z/` passes the same four close views on Normal/High/Compatibility on
AMD 8060S (Vulkan/OpenGL), with identical physical counts and output pixels. Actual final High roof/
manager images and the Compatibility NIC image were inspected. The fallback is flatter and remains
a visibility/compatibility path, not photorealism parity.

Some neighbouring branches remain hidden by a side channel at the oblique roof angle. The full-detail
High control at `full-detail/2026-11-15T07-58-39-486Z/` retains that occlusion: disabling mesh LOD does
not remove it. Exact-source CPU triangle rays at the affected pixels identify the opaque tray-side
channel at x=7.44 m (`occluder-rays.json`); the source contains both the patch endpoint and continuing
trunk. This is not accepted as evidence of missing cable geometry or a reason to remove structural
rails. A fifth, direct connection-face pose is added and passes the actual High/full study at
`connection-face/2026-11-15T08-04-47-832Z/`; its PNG was also inspected. Earlier four-view evidence
is retained with its original poses rather than relabelled as this later five-view run.

All evidence paths in this section are under ignored `_workspace/cable-clearance-review/`.
These supports and seven-strand trunks are generic visual templates. The visible transition from
individual jackets to representative bundles remains a fidelity limit; this milestone does not
certify full per-cord continuity, support/packing capacity, all cable-to-cable clearances, hydraulic
connection, manufacturer hardware or Omniverse equivalence. Broader dressing, power hardware,
facility-scale acceptance, original-video comparison and platform/release gates remain open.

## G2o constant-radius individual rack jackets

G2n's direct roof view exposes the remaining change of strand diameter between the small port leads
and seven enlarged representative manager strands. Physical rack inspection now sweeps one continuous
tube at the termination's radius, from its existing plug through the manager to the route anchor.
The lightweight browser overview retains its line representation. Detailed selection uses the same
full-rack lane placement as the native snapshot, rather than repacking only the selected connection.

The actual six-rack project has 3,482 addressed paths and 2,197 distinct visible cage positions; 1,019
cages have multiple logical addresses. Each such cage keeps one lead and its address list. This does
not infer a manufacturer breakout map. The existing plugs, sockets, logical counts, catalog, cable
conventions and project JSON remain unchanged. Long tray trunks are still representative, and six
visible cage leads have no resolved upstream route. No new upstream connection is invented for them.

Metric shelf lanes separate jackets in the internal side gutter; hex-grid lanes separate jackets
at common route anchors. An initial 29 mm lane width passed the body guard but failed the new post
guard (-3 mm). The accepted 16 mm corridor stays inward of the corner posts. The unchanged guards
then pass, including X/Y/180-degree rotation and elevation of HPR, 4U liquid and 10U air presets.
The source and detailed/native selection scopes retain the same jacket paths.

`_workspace/individual-jackets-review/geometry-audit.json` records 930,746 samples at nominal 4 mm
spacing: minimum body clearance 2.9 mm, post clearance 0.616 mm and floor clearance 180.225 mm.
Minimum curvature/jacket-radius ratio is 5.58721 and minimum join tangent dot is 0.9999999967.
Overlapping vertical manager runs keep a minimum 0.5 mm jacket gap, with zero manager overflows.
These are sampled/conservative-envelope checks and lane separation, not continuous collision proof,
manufacturer minimum bend certification, all-cord/support clearance or packing/capacity acceptance.

`aidc.patch-cable-geometry/2` records the constant-radius representation, actual jacket/shared-cage
counts, overflow count, packing methods and the remaining representative upstream layer. The existing
`riserCount` counts planned routing sections (also exposed as `routeSectionCount`), not seven-strand
meshes. The native source audit and quality tools check the new schema explicitly.

The first native images passed renderer/image gates but exposed coloured roof spans intersecting in
one plane. An exact straight-section diagnostic counted 23,350 coplanar centreline crossings in that
candidate. It was rejected as finished dressing. Minimum-length assignment now maps jackets to
physical slots at the same logical route endpoint. Separate collector levels avoid crossings between
different route groups, and final vertical slots reserve clearance across neighbouring collectors.
The handoff can extend up the original vertical riser, with a bend-length allowance and an explicit
tray-height limit; insufficient space is recorded rather than shrinking or dropping jackets.

The final regression finds zero coplanar crossings among 2,181 horizontal straight sections and
checks separated overlapping final collector risers. Curved spans, support intersections and all
possible layouts remain outside this specific crossing check. A small exhaustive assignment witness
checks the solver independently, and a deliberately overfilled fixture verifies overflow reporting.

Six focused suites pass 39 tests, including actual full-tube rings, immutable source data, shared cage
deduplication, manager separation, smooth/post/body/floor clearance and selection/rotation invariants.
Full typecheck and the production web build pass. The roof-fix qualification passes five native
viewpoint controls and all seven Normal/High/Compatibility captures under
`qualified/2026-11-15T09-16-16-162Z/`. The same physical source is
`5960c5c393022aa1074b245f2fe2267e3d6390e0838d0fd5cc55061c2c17d77b`.
Five High close views pass at `qualified-close/2026-11-15T09-24-09-013Z/`; actual front and both roof
PNGs were inspected. Source/geometry remain unchanged between these camera views.

The integrated refresh passes at `accepted-desktop/2026-11-15T09-27-18-940Z/desktop-field-review.json`.
Earlier `final-desktop/` and `native-final/` directories contain the pre-roof candidate, even though
their original directory names say final. They are not relabelled as accepted roof geometry.

The accepted normal scene is SHA256
`8cdea29bb388a18016e3951938f0e91bd0a5f44dea445a0e557c71930a06accb`.
`source-preservation-accepted.json` compares it to G2n: all 7,876 physical instances remain, with
7,808 exactly matching records and only 68 rack/role patch meshes replaced. All 101 image payloads,
PBR/sampler descriptors, fixtures, installed connectors, cabinet geometry, collision envelopes,
cable conventions, exported viewpoints and 2158×943 pixels match. Base triangles change
11,325,114 → 11,602,762 (+2.45%). This is not a measured whole-facility FPS result.

`qualified-source-identity.json` independently compares the earlier visual-qualification GLB to
this actual solved-field scene. Every physical geometry/material/world-transform record matches,
as do all images, envelopes, palette, viewpoints and output. The distinct scene hashes retain
their own project/analysis identities; the qualification images are not relabelled as field captures.

### Accepted current scene and five actual what-if cases

The actual Electron worker/native run opens current, baseline, load, supply, containment and
cooling-loss snapshots. Every scene/field/input identity matches the selected worker result, with
six zero-loss arrays for each case. All six sessions pass their eighteen focus/minimize/re-export/
stale controls (108 total). Owned-process/server shutdown and original source-file preservation
pass, with no page errors. The containment case removes the five actual panel/roof records
(7,871 instances); the other cases retain 7,876. All cases advance the resident GPU field with
zero diagnostic readbacks. `field-summary-accepted.json` records the case/source/field/input hashes
and ready → stale acknowledgement times, not continuous timing or FPS measurements.

`worker-preservation-accepted.json` also compares the current solve to G2n: input SHA256 remains
`89fe262a149c1858354b15693b4b5e47cb6032f3cc9c3c8a90133a04986db311` and all six arrays match exactly.
Field SHA256 `c7c55030d044dacce34d2c053ee6cdc98089f37cb3777f4b73aa51ceefafb711` binds the accepted
current scene. What-if hashes refer to their actual new captures; they are not claimed identical to
earlier experiments with different snapshot identities.

The first multi-case review failed on the second session because the observer selected the first
BrowserWindow after creating its own blank focus target. Its failure remains under
`desktop/2026-11-15T08-35-13-570Z/`. Commit `999530d` binds focus and the experiment-download session
to the actual Playwright page's BrowserWindow. The accepted reports record app window 1 for all six
cases. The observer still distinguishes real minimization from this automation runtime's unchanged
document visibility; no OS Alt-Tab claim is added. A separate close-capture attempt rejected the
tool's incorrect `auto` mesh-detail argument. Its default is corrected to the engine's `adaptive`;
no renderer gate was bypassed or fallback silently substituted.

All artifact paths in this section are under ignored `_workspace/individual-jackets-review/`.
This accepts individual rack jackets and the specified straight/vertical routing guards. Long tray
trunks remain representative, shared-cage breakout maps and six upstream cage routes are unverified,
and curved-span/support clearance is not exhaustive. Manufacturer data, full harness continuity,
larger facilities, original-video comparison and platform/release acceptance remain open.

## G2p: curved-jacket fault localization (routing acceptance fails)

The user's concern about unnatural bends requires checking thickness through curved spans as well
as smooth tangents. G2o's straight/vertical guards did not test this. The new read-only
`tools/quality/cable-clearance-review.mjs` audits the current physical jacket planner, hashes its
project and three direct geometry sources, and writes diagnostic positions. It does not reconstruct
curves from a GLB or claim complete manufacturing/collision validation.

`tools/quality/cable-clearance.ts` uses per-rack spatial bins and bounded segment distances after
an AABB broad phase. Curve centreline samples use nominal 2 mm spacing and straight samples 20 mm;
circular capsule envelopes retain each jacket's actual radius. A pair is counted once when its
sampled gap is below -0.2 mm. These are sampled envelope contacts, not exact rendered-mesh
intersection counts. A gap above the tolerance is not continuous-curve clearance proof. Supports,
self-intersections, different racks and parent tray trunks are outside this audit.

Curvature diagnostics separately report centreline radius, inside radius (centreline minus jacket
radius), inside-radius/diameter ratio and tangent joins. Generic cable types do not supply verified
manufacturer bend limits. Analytic quadratic/cubic derivatives and numerical derivatives for other
curves prevent a centreline/jacket-radius number from being mistaken for an inside-radius/diameter
requirement. Empty/non-finite paths and invalid settings are rejected.

The actual preserved six-rack project is
`_workspace/individual-jackets-review/qualified/2026-11-15T09-16-16-162Z/data/projects/viewpoint-review.json`,
SHA256 `01598ee744f586df0f506de0270908a27ef3bbf8b8d2cf1dea489209a3ca7855`.
`_workspace/jacket-curve-review/accepted-source-clearance.json` and `final-clearance.json` are byte
identical, SHA256 `33ef29d5dd866ef04aa5b8a5574de0d58de768e4ca8b6e685fdece5e4386b073`.
They report 2,197 jackets, 65,637 penetrating jacket pairs (61,854 service/manager and 3,783 roof),
minimum sampled gap -6 mm. This counts pairs, not 65,637 separate cables. Tangent continuity passes
(minimum dot 0.9999999967, maximum join angle 0.004663 degrees), but separation fails. The minimum
sampled inside-radius/diameter ratio is 2.29463 for the generic RJ45 geometry. It is a diagnostic,
not a manufacturer compliance result. `--require-clear` actually returns exit code 2 after writing
this failed report. None of these failures is converted into a completed dressing milestone.

Two routing experiments were rejected. Staggered service exit lengths alone left 64,033 contacts
in the reference fixture. A larger circular-cubic roof fillet made its 90-degree radius more uniform
but increased the actual preserved fixture's contacts to 65,828 (4,002 roof contacts). Neither
experiment changes the accepted planner. Candidate code/reports remain under ignored
`_workspace/jacket-curve-review/`. The three product geometry source files are unchanged from G2o.
The next correction must change the shared service/manager routing and reserve space for whole
jacket thickness, rather than accepting larger arcs or moving an arbitrary common guide.

`cable-inspection-review.mjs --clearance-report` rejects a different project or geometry-source hash
before launching the renderer. Both negative cases were exercised; results are in
`report-guard-results.json`. It adds separate focused-rack and network-rack witness views while
retaining the original five inspection poses and immutable GLB. Diagnostics explicitly remain
planner targets; a matching report does not assert that an arbitrary supplied GLB was reconstructed.

Actual Godot High/Forward+ rendering passes all seven camera/image/source checks at
`_workspace/jacket-curve-review/native/2026-11-15T10-13-56-228Z/`, on AMD Radeon 8060S / Vulkan 1.4.315.
The unchanged visual-qualification GLB is still SHA256
`5960c5c393022aa1074b245f2fe2267e3d6390e0838d0fd5cc55061c2c17d77b`, at 2158x943 pixels.
Both witness PNGs were inspected: a GPU-side cable crosses an existing management riser, and the
network fan converges through shared service space. A successful render report retains
`routingClearance.sampledSeparationPass: false`; it is not physical routing acceptance.
The existing seven-texture RID shutdown warning remains. No new CFD solve, geometry change,
normal/Compatibility refresh, FPS or original-video-equivalence claim is made for this diagnostic
milestone. G2o's separate solved-field evidence remains identified by its original hashes.

Seven focused suites pass 53 tests, including finite/skew/parallel/degenerate segment cases, a curved
crossing missed by straight-only checks, pair deduplication, actual radius retention, inside-radius
conversion, tangent reversal, invalid inputs and the existing jacket/body/post/selection guards.
Server typecheck, web typecheck and production build pass. Full routing correction, support contacts,
manufacturer/breakout data and room/engine/reference/release acceptance remain open.

## G2q: reserved service volumes and separate incoming passages

The 35 mm generic front inset put even a QSFP boot outside the cabinet. The shared
`rackDeviceLayout` now reserves front/rear service space; the same placement moves the device
body, exterior sockets, cables, elevation and selection corners together. Rack height, OU/U pitch,
equipment footprint/positions, power and logical connections remain project data.

For ORv3 IT gear the advisory reference uses an 805 mm body and a 190.94 mm front inset, derived
from the base frame's 208.94 mm Datum A and the guide's 18 mm face-to-latch offset
(805.5 - 787.5 mm). This is a reference envelope, not manufacturer CAD or a mandatory chassis size.
Sources: [ORv3 base Rev 1.1](https://www.opencompute.org/documents/open-rack-base-specification-version-3-rev1-1-030524-pdf/)
and [IT Gear Design Guide Rev 02](https://www.opencompute.org/documents/ocp-orv3-it-gear-design-guide-rev-02-june032024-pdf).
Generic EIA geometry reserves 190 mm front / 110 mm rear; the 130 mm power-shelf front inset is a
separate estimate, since the IT-gear guide excludes power shelves. Only generic body depth adapts
to that space. Known catalog-bounded depths retain their previous bounded value; insufficient
service space is exposed by `servicePlacement.fits`, with an independent deep-component test.

`rackServicePassages.ts` reserves an inner return passage and an outer vertical manager, with
14.5 mm shelves, ordered metric feed heights, separate nearby port-row departure planes, 45 mm
turns and an 80 mm rising transition into the manager. Front/rear feeds pack from opposite ends.
Unfitted space is reported without removing a jacket or reducing its diameter. Legacy lightweight
guides also start farther inside the cabinet. Tests sample all sub-roof cords against the cabinet
envelope and retain the existing body/post/floor/curvature/rotation/selection guards.

The revised body placement also requires the liquid exterior to move together. Manifolds sit in
the service volume ahead of the manager hooks, with side-facing branch couplings. Ordinary meshes,
exact mating axes, metric corrugation and unbound hydraulic provenance remain. Both hoses and
vertical manifolds pass internal-manager and cabinet-envelope checks. An array-spread assertion
was replaced with an iterative UV maximum so larger valid meshes do not exceed JS argument limits.

This remains an interim routing change. On the same preserved project, sampled contacts change
65,637 -> 8,762 pairs: service/manager 61,854 -> 2,581 (95.8% reduction), roof 3,783 -> 6,181
(a regression requiring correction). There are still 2,197 jackets, six unresolved upstream leads,
shared-cage uncertainty and representative parent trunks. Curved separation fails and
`--require-clear` returns 2. Zero service/manager/roof overflows and smooth tangent joins do not
override that failure. Manufacturer bend limits and exhaustive support/curve clearance remain open.

The `separate-service-passages/1` model marker, service overflow count and packing parameters enter
the existing physical-cable extras. Diagnostic fingerprints now include the passage planner and
core placement/port sources. Native close inspection targets the current physical paths. Passing a
new report with an older GLB is rejected before GPU launch (`model-guard.json`), preserving the
separate failed separation status in successful image/camera reports.

Actual Electron transfer and five native viewpoint controls pass at
`_workspace/service-passage-review/qualified/2026-11-15T11-10-44-964Z/`; all seven Normal/High/
Compatibility captures pass on the real AMD Radeon 8060S. Source SHA256 is
`473b19d9b16c09513ee2d2bcb0bb23e2a5f7b04f4180c71ae6f832216a43780d`, 2158x943 pixels,
7,876 instances, 355 materials, 101 images and 11,758,778 base triangles. Seven additional High
close views pass at `close/2026-11-15T11-25-51-001Z/`; actual front, NIC and internal-entry PNGs
were inspected. `asset-preservation.json` proves original image bytes, resolved PBR/samplers,
lighting, palette, five viewpoints and output match G2o. It does not claim unchanged rack geometry.

The actual current worker/native field refresh passes at
`desktop/2026-11-15T11-18-27-106Z/desktop-field-review.json`, including eighteen focus/minimize/
re-export/stale checks, lossless six-array intake, zero diagnostic readbacks and verified shutdown.
Its scene SHA256 is `93c51e5ce76fb5a7407fd185a94af1c287cb59aa85f12facdc3a1664d99cb46b`;
field SHA256 is `28912edd2f2ffe37597257d6fbde8df6ac182801c22ff91efe54784d1dae7954`.
`physical-identity.json` proves every qualified/field physical geometry/PBR/image-sampler record,
world transform (rounded to 1e-9), envelope, palette, viewpoint and output agrees. Distinct source
hashes retain their own project/analysis identities.

`numeric-preservation.json` proves all six arrays match G2o exactly. Input SHA256 is now
`654fbaf367c77021213feed833f8c64e390c088d7772bcaf222ff0f2172431e6`; the only input differences
are the fresh project's `createdAt` and `updatedAt`. These timestamps were removed only for that
comparison, not from actual exported inputs or field identity. The five what-if scenes were not
refreshed in this current-only run and retain their G2o evidence.

Eleven focused suites pass 94 tests; the strengthened coolant suite also passes its additional
manifold-envelope assertions. Full typecheck and production build pass. The first typecheck caught
a typed-array union `reduce` call in the test; an iterative maximum fixed it before the final build.
The seven-texture RID shutdown warning remains. No FPS, complete harness packing, manufacturer fit,
original-video equivalence, new air-reference runtime matrix, Mac or release acceptance is claimed.
Full routing correction and the remaining required outcomes stay open.

## G2r: reserved roof bends and service-face collectors

`rackRoofRouting.ts` replaces coplanar roof fans with metric circular intake/outlet bends and planar
S transitions. Source bands share a 6.75 mm grid in the reviewed 6 mm maximum-diameter layout.
The bounded planner tries deterministic orders, reserves sampled finite capsules and reports
headroom/capacity failures without deleting a jacket, shrinking a radius or raising the tray/ceiling.
Nominal 3 mm curve sampling adds 0.15 mm to each reservation radius; independent diagnostics use
1.5 mm curve sampling, the original jacket radii and zero penetration tolerance for the roof bends.
This is sampled geometric separation, not continuous-curve or manufacturer certification.

Collectors rotate with the cabinet and follow the front/rear service face. Logical tray anchors stay
immutable in the original group and route metadata. The new `reserved-roof-bends/1` marker explicitly
describes `per-cage-jackets-to-cabinet-collectors` and an `unbound-representative-route` handoff.
These independent collectors do **not** establish a connected, capacity-rated upstream harness.
Process-local plans use a bounded 48-rack cache keyed by dimensions, poses, tray budget, metric
source/anchor data and fixed local/unrouted paths. Cached storage/retrieval clones plain geometry
records; consumer mutation and changed tray-height tests prevent stale or shared-mutable reuse.

An independent frame check found the old 35 mm solid central roof slab intersecting uppermost CPU
connector exits. The generic centre skin is now 2 mm thick, with the same top datum and the existing
35 mm perimeter folds. Raycasts through the generated mesh verify both skin faces. The path guard
samples central/perimeter roof boxes in addition to bodies, posts, floor and cabinet containment.
Three liquid/air/ORv3 variants at four rotations and 300 mm elevation retain the same local lanes.
This thin skin is generic exterior geometry, not a manufacturer specification.

On the preserved reference project the whole-jacket audit changes 8,762 -> 2,763 contact pairs.
Its height-based roof zone changes 6,181 -> 0; service/manager changes 2,581 -> 2,763, so that remaining
increase is not hidden. All 2,181 overhead jackets receive a reserved roof route, within the unchanged
2.9 m tray budget; service/manager/roof overflow counts are zero. All 2,197 jackets and their metric
radii remain. The separate roof-bend audit also has zero contacts against roof bends/collector legs
and unchanged local/unrouted cords. It deliberately excludes the preceding unchanged vertical stems:
their service-level contacts remain in the failing whole-jacket audit. `--require-clear` returns 2.
The report now includes this narrower roof result alongside the overall failure and fingerprints
the roof/frame/distance sources. An older G2q GLB is rejected before renderer launch.

Actual Electron transfer, five native viewpoint controls and seven Normal/High/Compatibility images
pass at `_workspace/roof-passage-review/qualified/2026-11-15T18-43-34-079Z/` on AMD Radeon 8060S.
Source SHA256 is `c1d012b1d0ed887fdcb144c61cf874d8e5915513e30a3c700f98e7846a26e7d0`,
354,391,044 bytes, 7,876 instances, 12,150,218 base triangles, 355 materials, 101 images, 2158x943 pixels.
Seven High close/witness captures pass at `close/2026-11-15T18-49-18-608Z/`. Actual service, roof-entry
and collector PNGs were inspected. `asset-preservation.json` verifies original image bytes, resolved
PBR/samplers, lighting, palette, viewpoints and output against G2q; the roof skin/cables intentionally
change. Successful captures establish rendering/source/camera checks, not harness acceptance.

The enlarged images show disconnected transitions from cabinet collectors to representative tray
trunks, especially the rear-side leads, and regular undressed service fans. These visible gaps remain
required work with full service/stem separation and support clearance. No complete-harness,
photorealism, original-video equivalence, FPS, manufacturer-fit, Mac or release acceptance is claimed.

Eleven affected suites pass 87 tests, including the stronger full frame/curvature/body/rotation guards;
the generated-roof raycast addition also passes in the three-test rack-detail suite. Full typecheck
and production build pass; server typecheck passes after the raycast addition. The existing seven-
texture RID shutdown warning remains.

The actual full worker/native refresh passes at
`_workspace/roof-passage-review/desktop/2026-11-15T18-50-30-224Z/desktop-field-review.json` for current,
baseline, load, supply, containment removal and cooling loss. Each case passes all eighteen duplicate-
preview/focus/minimize/re-export checks, lossless six-array intake and stale hiding; shutdown is
verified and diagnostic GPU readbacks remain zero. The current scene SHA256 is
`e15e8b4532babaf3d22ad337fbedcb07910d2ef45895e4120cc67642f2435a4e`, field SHA256
`114b2ffb102c22ec00c9957e1c9a837c9dda68a5b45f3d574944b0f5b48e86f2`, input SHA256
`5e22eff153fe87bcb6655932879de355b5ae5a15c8630a203a272bb945ff659d`.
`numeric-preservation.json` verifies all six arrays match the original G2o arrays in **all six cases**.
Current worker inputs differ only at project creation/update timestamps; those are omitted only for
the comparison. Actual case/input/field/scene identities are not normalized or relabelled. All review
jobs reach terminal results before the next asset milestone starts.

## G2s: physical blanking and air-server rear revision

The user retained the current EoR/rail-optimized example and requested covers for empty rack units
and a rear exterior matching the front's detail level. Logical network placement and port addresses
remain unchanged. The catalog composer's `free` entries previously resolved to `other`, so the viewer
drew invented passive chassis in genuinely empty slots. `2d57676` corrects them to blank units;
three core regressions verify 5 OU / 8 U / 16 U of empty space without moving any existing node.

`rackBlankingLayout` now derives individual front plates from blank/reserved slots at the actual U/OU
pitch. Folded returns, captive screws and dark joint seals are ordinary opaque geometry. Populated
server/switch/power slots stay exposed. The existing rack installation flag splits instance groups;
captured analysis overrides select the same state in the analysis preview and native export without
editing project data. An unchecked numerical-overlay path retains the explicit blanking selection in
its exporter call. This latter path has a focused UI-bridge unit check, separately from the actual
field-bearing runtime checks below.

`aidc.rack-blanking/1` extras identify installation state and eligible units. The source auditor reads
actual exported triangle buffers and casts three rays per empty unit, matching every rack against
captured CFD project/override data. The jacket/body guard now also uses actual placed switch maps
and independently checks a conservative envelope of the panel/fold/fastener assembly; it passes
with more than 0.5 mm jacket clearance. Existing curvature/frame/rotation/socket guards remain.

The air rear adds six dark removable fan carriers, circular guard seats, captive hardware, neutral
fan numbers and blue releases. Four folded, vented riser-service covers fill the middle tier, using
shared body apertures and dark recessed backing. Tier dividers retain the bottom approximately-1U
host/BMC/USB/VGA deck. These covers add neither network ports nor PSUs/power capacity. Tests raycast
the new cover slits and shared body apertures while keeping existing service mouths clear. A tall
rear camera pulls back according to chassis height after the first native image clipped the host
tray. Actual final images show the complete rear. `chassis-preservation.json` compares exact buffers
and colour/metalness descriptors against `398a532`: both front reliefs and the complete liquid chassis
relief match in ordinary and detailed modes. Empty rack units intentionally change to panels.

Actual local asset exports pass at
`_workspace/blanking-rear-review/final-asset/2026-11-15T19-20-09-354Z/` with no page errors or external
requests. Liquid SHA256 is `2ae6943a3410eac78d04fce9f0f5bff73f2dba6ae7112f45625d111b3e7f20a2`
(4U / eight-node reference); air SHA256 is `acbe63798db89766947d35603684765ebced4b34ae74e935d1226f3471e9698e`
(10U / four-node reference). All six actual Normal/High/Compatibility captures pass on AMD Radeon
8060S at `native/2026-11-15T19-21-02-373Z/`, 2085x1650 pixels. The final air High PNG was inspected.
These are profile/source/renderer checks, not a whole-facility frame-rate or visual-equivalence claim.

The actual app/worker/native refresh passes all six current/baseline/load/supply/containment/cooling-
loss cases at `desktop/2026-11-15T19-23-26-675Z/desktop-field-review.json`. Each case verifies 587
physical panels across 26 racks and all eighteen focus/minimize/re-export checks, lossless six-array
intake, zero diagnostic readbacks, stale hiding and shutdown. `numeric-preservation.json` verifies
exact normal-worker inputs and all six numerical arrays in all six cases against G2r, without input
or timestamp normalization. Each new packet retains its own scene/input/case identity.

The current source SHA256 is `53f23ae19893f4599fcc7bcd09957afba22c5a13d99a90e2c6903c435b901b25`,
7,994 mesh instances; current field SHA256 is
`64ab58a99ca19ae692b19228eb948d0bddc7eca750e5d497dfa3fe26bfda18ca`, input SHA256 remains
`5e22eff153fe87bcb6655932879de355b5ae5a15c8630a203a272bb945ff659d`.
`project-front-high.png` is an additional clean High capture of this exact source and its actual
`rack-front` pose, at 2158x943 pixels. Physical top blanks and the network-rack blanks were inspected.

An actual UI-selected removed-panel worker/native case passes at
`removed/2026-11-15T19-35-37-467Z/desktop-field-review.json`: zero physical panels and zero installed
racks, all eighteen preview/lifecycle checks, exact captured inputs/field arrays and verified shutdown.
Source SHA256 is `ccd4df9a008a27e10701fb299f475d0881ea7c0532d516ce17c53ac3710b78d1`,
field SHA256 `1d609f0a9e492bb7dbc6beb7e8a31c1da73bc124e3bcf29143a3ffc6c197e8a0`, input SHA256
`d694b3f315a8e0a4505219c490780125e945fdb9b5802b3f1886d75840c9378f`.
`removed-panels.json` verifies that only `options.overrides.blanking` differs. Spatial arrays are
unchanged: the existing solver applies missing-panel recirculation as a rack inlet-metric correction,
with a maximum average-inlet correction of about 1.181 C in this case. It does not resolve airflow
through individual panel gaps. The new exterior must not be presented as a new spatial leak simulation.

Twelve affected suites pass 94 tests, plus three core free-unit regressions (97 tests across thirteen
suites). The strengthened actual-switch/panel jacket guard also passes its focused rerun. Full
typecheck and production build pass after the preview/normal-case override wiring. The existing seven-
Texture RID shutdown warning remains. Full service/stem separation, upstream harness/support fit,
manufacturer CAD, full video comparison, broader performance, Mac and release acceptance stay open.

## G2t: isolated GPU service leads

GPU racks now allocate one service shelf per physical cage. These are path reservations, not added
metal trays. The previous shared shelves mixed NIC and host port heights and compressed long fans
into crossing curves. Bounded isotonic heights adjust only the necessary shelves instead of raising
every lead because one bottom host row approaches the cabinet base. The service floor is 65 mm above
the finished rack datum, clear of the existing 57.5 mm base slab. Insufficient space keeps the full
visible jacket and failure flags.

Each GPU service arch leaves its existing plug axially, remains outside the device face, then returns
through the inner passage before the existing quarter turn and outer vertical manager. Equal outward
handles are limited by actual cabinet depth with a 2 mm reserve; metric radii and source sockets are
unchanged. Front loops stay close to their NIC/host tier, avoiding the next drawer's quick disconnects.
Rear management leads use a separate drop. These are generic visual routes, not rated cable designs.

An earlier jacket-only candidate was rejected after the close native image exposed host leads through
coolant fittings. The added regression inspects the actual rendered triangles of hoses, mates, boots,
manifold caps and support brackets for HPR and ordinary liquid racks, rotated and elevated. Sampling
the full jackets at 1.5 mm keeps more than 0.2 mm clearance in both tested layouts. This is a sampled
fixture check; it does not certify arbitrary layouts, manufacturer fits or all cabinet/tray supports.

`isolated-gpu-service-shelves/1` identifies the new geometry. Exported rack/role records count the
actual service arches; fixed-roof cache signatures include their handle parameter. The clearance
report adds an explicit GPU-rack scope while retaining the complete-scene gate. In the reviewed
26-rack project, all 390 GPU jackets pass 1.5 mm curved-chord sampling with zero penetration tolerance;
the minimum sampled candidate gap is about 0.285 mm. All 2,181 planned roof routes still pass the
separate roof-bend guard. Service, manager and roof overflows are zero.

The whole-jacket gate still fails with 2,403 contact pairs, all outside the GPU racks. Its real
`--require-clear` exit remains 2. This is a reduction from 2,763, not complete harness acceptance.
`_workspace/service-dressing-review/geometry-preservation.json` verifies all 1,807 non-GPU jacket
records are unchanged, as are all source groups, 3,482 logical addresses, socket positions and jacket
radii. The final reference project SHA256 is
`b959c62ae2ddf4c7dba07d6f5a0fe50d9b3ef9a3a69d6f7b65accfe6c2f369cf`.

Seven affected suites pass 53 tests, including strict whole-jacket separation, body/base/cabinet and
curvature guards for all three GPU rack variants at four rotations and a 0.3 m elevation. Full
typecheck and production build pass.

The final real Electron/Godot handoff passes at
`_workspace/service-dressing-review/final-qualified/2026-11-15T21-07-28-252Z/viewpoint-review.json`.
All seven Normal/High/Compatibility captures and the five-view control checks pass on AMD Radeon
8060S. Source SHA256 is `026400366a30d8267a162892f10cf91ed89736042ada37ed1f6de8a0be28ef38`,
369,398,528 bytes, 7,994 mesh instances, 12,487,926 reported triangles, 398 source materials and
100 images, at 2158x943 pixels. The final front and aisle PNGs were inspected.

Six same-source High close/witness captures pass at
`_workspace/service-dressing-review/final-close/2026-11-15T21-15-36-896Z/`. The final NIC/service image
was inspected: the front leads stay above the next drawer's exposed water connections. The remaining
non-GPU contact witness is retained. Successful capture/source/camera checks do not pass the failing
whole-jacket separation gate or establish video equivalence. Earlier `qualified/` and `close/` images
in this stage are rejected prototypes; they are not the final evidence above.

The actual app/worker/native refresh passes all six current, baseline, load, supply, containment
removal and cooling-loss cases at
`_workspace/service-dressing-review/desktop/2026-11-15T21-17-10-216Z/desktop-field-review.json`.
Every case passes all eighteen preview/focus/minimize/re-export checks, lossless six-array intake,
stale hiding and verified shutdown, with zero diagnostic GPU readbacks. Inspection of every actual
case's GLB JSON also verifies the new geometry model, 390 service arches and 2,197 jackets. All six
cases retain the physically audited 587 blanking panels across 26 racks.

`_workspace/service-dressing-review/numeric-preservation.json` verifies exact equality of all six
numerical arrays in all six cases against G2s. Normal worker inputs differ only at project creation
and update timestamps (`18:43:34.083Z` versus `21:07:28.257Z` on 2026-11-15); only those two fields are
omitted from the comparison. Actual captured inputs, field/case identities and scene hashes are
neither normalized nor relabelled. The current source SHA256 is
`6fde3c7076dd55e402f5b315f96f430f80e67316d159a54c191837fd3740670c`, field SHA256
`d775f108f124767ec0e504cae1d95c9ef05dfd14d132afc607195ffcf911f808`, input SHA256
`440880084366af4bdd7890e04bf77a5f0d1ed12f08ee0b1011146e54a94466e5`.
All review jobs reach terminal results before the next asset change.

Network/service rack dressing, continuous local patches, upstream collectors/trunks and broader
support/hose fit remain required work with G2/G6/G7. The remaining sampled jacket contacts comprise
1,899 in network racks, 264 in CPU racks and 240 in storage racks; the complete-scene gate stays
failed. Manufacturer limits, original-video equivalence, whole-facility frame rate, Mac and release
acceptance remain unverified. The existing seven-Texture RID shutdown warning remains.

## G2u: continuous addressed local patch cords

Same-rack patches with two resolved cages now use one continuous, constant-radius cubic cord,
identified by the actual logical connection key. Previously, two separately drawn leads met in a
side manager. Both addressed port records remain; their half-curves meet with opposite tangents,
while the native/detail renderer and clearance audit use the complete cord once. Selecting either
connection end retains the same complete path and both source sockets. Missing identities, unequal
jackets, unsupported opposite service faces and insufficient space retain visible fallback geometry
and an explicit failure instead of guessing a peer or hiding a cable.

The reservation check bounds Bezier deviation by its control hull and the quartic slack curve by
its second derivative, using at most 50 micrometre centreline deviation and 25 mm chords with an
additional capsule margin. Independent dense audit sampling and render tessellation are unchanged.
Local loops retain an axial departure at both plugs, a 2 mm cabinet depth reserve and sampled generic
curvature guards. These are visual routes, not manufacturer-rated bend or support designs.

`joined-local-service-cords/1` and `aidc.patch-cable-geometry/3` distinguish source cage leads from
rendered physical cords. The reference has 2,197 cage leads and 3,482 logical addresses, with five
resolved local cords joining ten cages: 2,192 rendered cords in total. Eight other same-rack logical
connections still lack a resolved peer model. Their visible endpoints include shared cages, so
counting only the representative physical record undercounts them. The exported logical count and
clearance report now retain all eight connection identities. The complete-harness gate also rejects
unresolved local connections.

`_workspace/local-cord-review/preservation.json` compares every producer record with G2t at source
SHA256 `b959c62ae2ddf4c7dba07d6f5a0fe50d9b3ef9a3a69d6f7b65accfe6c2f369cf`. All 2,197 records match
after omitting only the newly added local identity/cord fields. All sockets, metric radii, logical
addresses, existing guide/roof records and nonlocal rendered paths are preserved. The full planning
observation there is about 12 seconds under concurrent checks, not a G6 frame-rate acceptance.

Nine affected suites pass 61 tests in total, including the added full-cord tube ends, actual connection
selection, four rotations plus elevation, unresolved shared-cage identities and bounded reservation
sampling. The nine-suite run passed 59 tests before the two final selection/count regressions; the
three affected suites then passed all eleven tests. Full typecheck and production build pass after
the final logical-count correction.

The preflight whole-jacket audit drops from 2,403 contact pairs to 2,240, retaining a failing
`--require-clear` exit of 2. Five intended joined pairs now have one physical owner, so this difference
must not be described as 163 independent geometric repairs. The remaining contacts comprise 1,736
in network racks, 264 in CPU racks and 240 in storage racks. GPU racks retain all 390 strict complete-
jacket passes, and all 2,181 planned roof routes pass their separate 1.5 mm/zero-tolerance guard.
Service, manager and roof overflows remain zero. Local-to-local separation does not certify clearance
against the other still-failing service leads.

A multi-column service/fan search prototype was rejected: it reduced some service-only contacts but
exceeded the existing 120-second overview test limit and still left dense-rack contacts. Its files
and diagnostics remain privately under `_workspace/rack-harness-review/`; its planner and altered
nonlocal passage geometry are excluded from production. The first native review in
`_workspace/local-cord-review/qualified/` was also rejected when its assertion exposed the shared-cage
logical-count issue. Neither prototype is final acceptance. Network/service dressing, the eight
unresolved logical peers, upstream collector/trunk connectivity and support fit remain required
work under G2/G6/G7, alongside original-video comparison, broader performance, Mac and release checks.

The final real app/Godot handoff passes at
`_workspace/local-cord-review/final-qualified/2026-11-15T23-28-01-931Z/viewpoint-review.json`.
All seven Normal/High/Compatibility captures and five-view control checks pass on Radeon 8060S;
Forward+ uses Vulkan 1.4.315 and Compatibility uses OpenGL 3.3. Source SHA256 is
`b45cbfc8f3ed14cbfe0d2881ba53abf9cadc87dab35c9a2ba87ded7d706de87e`, 369,300,220 bytes,
7,994 mesh instances, 12,484,166 reported triangles, 398 source materials and 100 images at 2158x943.
The final high aisle, service and front PNGs were inspected. The front blanks remain visible; the
dense network fan crossings remain visible too. These images do not establish video equivalence.

Eight same-source High close captures pass at
`_workspace/local-cord-review/close/2026-11-15T23-36-14-137Z/review.json`, including one actual local
cord in each of the two affected network racks. Camera/source/geometry checks pass while the report
explicitly retains `sampledSeparationPass:false`. `final-clearance.json` binds the exact final project
SHA256 `bb3214053817178b7a4076f0c58417c054ade8526014c83843f0e55ca6ff9c74` and all fourteen geometry
source fingerprints, including the renderer's cord/count logic. Its local-to-local test covers five
cords only; the complete 2,240-contact gate and eight unresolved logical connections stay failed.

The preserved G2t source was also rendered at the two new local-patch poses. Both actual camera
records match exactly in `_workspace/local-cord-review/before/high/cable-inspection.json` and the
final close report above. `pose-comparison.json` retains each scene's actual hash; the old source
remains `026400366a30d8267a162892f10cf91ed89736042ada37ed1f6de8a0be28ef38`. The first image pair and
the second current close image were inspected. Continuous local connections improve their topology;
the surrounding dense network crossings still require work.

The first six-case field refresh at `desktop/2026-11-15T23-39-49-423Z/` is not final acceptance. Its
current case passed, but baseline minimization captured one last queued preview frame after React's
suspended flag was set: frames 7,416 to 7,417 and a changed drawing buffer, with the loop already
reporting `never`. The installed R3F loop also drains existing `internal.frames` in that mode. The
QA hook now exposes that queue, and the review waits for zero queued frames before its strict
minimized and restored-export intervals. The unchanged frame/time/pixel requirements remain; the
checks additionally require an empty queue. This changes diagnostic readiness, not the render
policy or simulated fields. The six related native-view UI tests, full typecheck and build pass.

The final app/worker/native field refresh passes all six current, baseline, load, supply, containment
removal and cooling-loss cases at
`_workspace/local-cord-review/final-desktop/2026-11-15T23-53-28-489Z/desktop-field-review.json`.
Each case passes all eighteen preview/lifecycle checks, lossless six-array intake, stale hiding and
verified shutdown, with zero diagnostic GPU readbacks. The minimized before/after and restored-export
queues are zero in every case. All six lifecycle files reach `closed`, and no review processes remain.

`_workspace/local-cord-review/numeric-preservation.json` verifies exact equality of all six numerical
arrays in all six cases against G2t. Normal worker inputs differ only in the two project creation and
update timestamps (`21:07:28.257Z` versus `23:28:01.936Z` on 2026-11-15); only those fields are omitted
from the comparison. Actual inputs and packet/case/scene identities are not normalized or relabelled.
The current scene SHA256 is `55734a6bdf56bfda944c91cab166bd17c5ccd081cb20e3e4f95eae5664f22d2e`, field
SHA256 `266dfd85907a767ddfa9a6d9b29217e03ae938e0277a8fdb2e082f962bd6a754`, input SHA256
`459b6c718678abd75b7733349504430912488ae42b127cf234f07bf5d970ce48`.
Inspection of every actual case GLB verifies schema 3, the new model, 390 GPU arches, 2,197 cage leads,
2,192 physical cords, five joined local cords and eight unresolved logical connections. Each case
retains 587 physically audited blanking panels. Containment removal has 7,989 mesh instances and zero
containment geometry; the other cases have 7,994 instances. Geometry source fingerprints still match
the final clearance report after all checks and commits. The existing seven-Texture RID shutdown
warning, full harness contacts and parent G2/G6/G7 acceptance remain open.

The eight unresolved logical peers are traced in `unresolved-analysis.json`: six `mgmt0` addresses
and two `UP1`/`UP2` addresses refer to `switch-oob-1g-48`. Its generic panel currently enumerates only
`P1` through `P48`, with management omitted for OOB slots. Source connections have been preserved.
A future correction must reconcile the intended switch profile and logical addresses with actual
port geometry; an alias or extra physical cage must not be invented solely to make the count pass.

A private CPU/storage-only follow-up candidate is recorded in
`_workspace/local-cord-review/compute-candidate/review.json`. All 520 full jackets across twelve racks
retain sampled body/blanking/base/post clearance and bend continuity; four contacts remain, one in
each CPU rack. Storage racks have no sampled contacts in that candidate. It took about 23 seconds
under concurrent desktop review and has no native acceptance or production changes. Restricting the
search to tractable rack types and resolving its remaining contacts is a possible next milestone;
the rejected dense-network planner is not reinstated by this experiment.

## G2v: reserved CPU/storage service fans

CPU and storage cabinets now reserve service fans against real circular jacket capsules. Their
source port rows remain separate; one or two metric columns are chosen against the combined front/
rear depth budget. A 65 mm service floor clears the existing base slab. Ordered heights, separate
incoming passages and outer risers retain the original socket, jacket radius and logical addresses.
Failed capacity or fan searches retain visible full jackets and explicit failure flags.

The bounded search tries axial exits and filleted fan shapes against source stubs, local cords,
quarter turns and manager stems. Paired repair and deterministic weighted moves escape conflicting
assignments, retaining the best actual contact score. The optional oblique phase from the rejected
prototype is excluded. Search runs in cabinet coordinates on a one-nanometre planning grid; actual
source points and sockets are never rounded or replaced. Geometry-only cache records are isolated
from consumers and shared across equivalent cabinet geometry, independently of external roof anchors.
The generic sampled curvature guard remains distinct from unverified manufacturer bend limits.

The 0.3 m elevation regression initially failed because the CPU cabinet was raised under an unchanged
2.9 m tray, leaving insufficient roof headroom. It was not a numerical failure of the service fans.
The suite now separately proves strict complete-path separation at four rotations with matching
overhead allowance and preserves the headroom warning when the tray is not raised. No clearance
tolerance or failed-path visibility requirement was relaxed. An additional dense synthetic fixture
proves separated quarter-turn/S-bend/vertical manager passages with two columns; it does not claim
complete incoming-fan clearance for that synthetic source grid.

`reserved-compute-service-cords/1` identifies the new geometry. Schema 3 adds actual planned-fan,
reservation-failure and maximum-column counts. Reference CPU/storage buckets have 520 planned fans
and zero failures. GPU/network buckets retain their existing service method. Eleven affected suites
passed 73 tests, followed by all nine compute regressions after three added selection/two-column
checks: 76 tests in total. Full typecheck and production build pass; the final added tests also pass
the server typecheck. These include metric body/blanking/base/post clearance, source immutability,
cache isolation, capacity failures and unchanged paths on individual connection selection.

`_workspace/compute-service-review/integrated.json` compares the production result with G2u commit
`9e75e40`. All 1,677 non-compute producer records match, omitting only JavaScript undefined properties
that are absent in serialized data. All 2,197 source groups/cage records retain sockets, radii and
logical addresses; 520 compute routes intentionally change. Its approximately 7.6-second plan follows
the baseline in the same process with shared roof caches; this is not a cold-start or G6 FPS result.

The full audit now has 1,736 contact pairs, down from 2,240. All remaining pairs are in the four network
racks: 475 in A-leaf, 137 in B-leaf, 581 in FEN and 543 in spine. All 520 complete CPU/storage jackets
pass 1.5 mm curved-chord sampling with zero penetration tolerance, with a minimum sampled candidate
gap of about 0.289 mm. All 390 GPU jackets and all 2,181 planned roof routes retain their strict passes.
Service, manager, roof and fan overflow counts are zero. The eight unresolved logical OOB peers stay
unresolved and the real complete-harness `--require-clear` exit remains 2.

The real app/Godot handoff passes at
`_workspace/compute-service-review/qualified/2026-11-16T02-19-39-060Z/viewpoint-review.json`.
All seven Normal/High/Compatibility captures and five-view checks pass on Radeon 8060S. Source SHA256
is `661497979e89f25a54db079deeded621e6253832976db786a1736c212a6d79df`, 369,281,304 bytes, 7,994 mesh
instances, 12,483,222 reported triangles, 398 source materials and 100 images at 2158x944 pixels.
`non-compute-mesh-preservation.json` verifies exact attribute/index bytes and composed world matrices
for all 36 non-compute rack/role cable meshes against the actual G2u GLB.

Ten same-source High close captures pass at
`_workspace/compute-service-review/close/2026-11-16T02-27-17-453Z/review.json`. Both compute close
images were inspected. `final-clearance.json` binds the exact project SHA256
`9a133c2a55da643c13095fe095431ef394c62e3a9c0c330c9fb18228695e5a39` and sixteen geometry-source
fingerprints. The close report retains the failing whole-harness status alongside the passing
compute scope; its capture checks are not a complete physical routing certificate.

`controlled/review.json` records two matched before/after poses at 1920x1080, High, full mesh detail.
The original G2u output was 2158x943 and this source is 2158x944. Separate inspection copies change
only `review.output`; every binary chunk and every other JSON value is verified unchanged. Original
scenes and packets remain untouched, and each pose recipe carries its actual derived-scene hash.
The two actual camera records and output sizes match. The CPU image pair was inspected. This is a
controlled routing comparison, not evidence of original-video equivalence or manufacturer CAD fit.

Network dressing, eight unresolved peers, collector-to-trunk connectivity and support fit remain
required work under G2/G6/G7. CPU/storage port layouts and hardware surfaces still use generic planning
profiles and need further asset detail. The read-only `oob-panel-audit.json` confirms all seven current
OOB panels already have 48 distinct cages; their missing management/uplink models must not be confused
with a cage-count issue. The existing seven-Texture RID shutdown warning and broader performance,
Mac, release and original-video acceptance remain open.

The exact G2v app/worker/native field refresh passes all six current, baseline, load, supply,
containment removal and cooling-loss cases at
`_workspace/compute-service-review/desktop/2026-11-16T02-55-43-373Z/desktop-field-review.json`.
Each case passes all eighteen preview/lifecycle checks, lossless six-array intake and stale hiding,
with zero diagnostic GPU readbacks. Minimized before/after and restored-export queues are zero in
every case. All six actual lifecycle files reach `closed`; process inspection finds no remaining
review-owned Electron, Node or Godot jobs.

`_workspace/compute-service-review/numeric-preservation.json` proves exact equality of all six
numerical arrays in all six cases against G2u. Normal worker inputs differ only in the two project
creation/update timestamps (`2026-11-15T23:28:01.936Z` versus `2026-11-16T02:19:39.067Z`); only those
two fields are omitted from the input comparison. Actual inputs, packet identities, scene identities
and array contents remain unmodified. The current scene SHA256 is
`3d54553a573c978c2122f43cbef5c71868172a87a987e6626f47319946ee107d`, input SHA256
`c5c0458c8ce2ba08ed8eb0f0bc3848fbb9b0951baea2ca707cfb0484b06318e3`, field SHA256
`e4ec56ab0af73b260214bca92cf9d97a4739be0af023c747a1010d6bdde89116`.

Inspection of every actual case GLB verifies schema 3, `reserved-compute-service-cords/1`, 520 planned
compute fans with zero reservation failures, 390 GPU arches, 2,197 cage leads, 2,192 physical cords,
five joined local cords and eight unresolved logical connections. All six cases retain 587 physically
audited blanking panels. Containment removal has 7,989 mesh instances and zero containment geometry;
the other cases have 7,994 instances. `completed-verification.json` independently verifies the six
actual GLB hashes, closed lifecycle identities, all eighteen checks, zero queues and readbacks, the
source project hash and all sixteen unchanged geometry-source fingerprints after commit `305f193`.
It also asserts that the complete-harness gate remains failed with 1,736 contacts and eight unresolved
logical peers. G2v's field refresh is accepted; parent G2/G6/G7 and asset/video equivalence are not.

## G2w: compact host exteriors and node allocation

Inspection of the actual compute close images exposed a data problem beneath the simple surfaces.
`cpu-rack-2s-20` described twenty 2U servers but placed twenty 1U bodies. The all-flash archetype
described eight nodes but estimated twelve from raw TB. Neither declared `nodesPerRack`, so the
network and port-panel fallback treated the entire rack as one node: every CPU body received forty
frontend and twenty-two OOB openings, and every storage body received thirty-four openings. Some
openings extended beyond their own chassis height. This was not a missing post-processing effect.

The two builtin archetypes now declare twenty/eight nodes and 2U node heights. U placement respects
those declarations; explicit composer maps retain precedence and an explicit 1U configuration remains
supported. CPU nodes have two frontend ports and one BMC; storage nodes have one frontend, two storage
ports and one BMC. Automatic addresses now distribute over all nodes. Aggregate fabric port totals
remain unchanged. The two additional rack-level OOB addresses per rack are retained as unlocated
`MGMT1`/`MGMT2`, rather than attaching them to an invented connector. A saved legacy manual address
such as `N01:fe37` remains stored, with `baseline-missing`/`port-missing` conflicts, and is not rewritten.

`compact-host/1` shares rear socket positions among hardware, sheet-metal openings and cable routes.
Generic EIA host bodies without explicit component dimensions use an estimated 445 mm body width.
CPU fronts have eight carrier-blank faces; the all-flash fronts have twenty-four vertical carrier
faces. Folded lips, latches, recessed seats, fasteners, grips and control strips provide real relief.
Rear adapter shields have actual addressed holes; USB/VGA hardware, exhaust perforations, riser covers
and closed power-service covers distinguish the rear. These are original exterior templates, not a
drive/PSU BOM, capacity change or manufacturer CAD. Mounting ears/rails and their fit still need work.

The rear service organization is informed by the
[Dell R660 rear-view manual](https://www.dell.com/support/manuals/en-au/poweredge-r660/r660_ism_pub/rear-view-of-the-system?guid=guid-d4f2f353-3fcb-46e0-a1b1-0427862dd1c0)
and [Supermicro SSG-621E exterior/I/O specifications](https://www.supermicro.com/en/products/system/storage/2u/ssg-621e-acr16l).
Their distinct chassis, bay counts and capacities are not copied onto the planning archetypes.
Shared GPU USB/VGA code was extracted without changing its geometry: `gpu-service-preservation.json`
checks exact attributes, indices and piece properties for liquid/air and both detail levels against
`45f4c2e` (90 liquid or 181 air pieces). GPU internals are not added.

Twenty affected suites pass 138 tests, including the eleven new host regressions. These cover actual
assembled mouth clearance in both detail levels, binary-ready front openings, node/port conservation,
all-node address distribution, explicit unlocated auxiliaries, retained legacy manual conflicts,
1U spacing, strict compute routing and existing GPU/network behavior. Full typecheck and production
build pass; the final legacy regression and server typecheck pass after its optional-field typing fix.
The raised-without-tray headroom fixture now uses 0.8 m elevation: the corrected rear sockets no longer
fail the old 0.3 m configuration. This is an explicit fixture geometry change, not a relaxed tolerance.

`_workspace/compact-host-review/final-clearance.json` binds project SHA256
`72c606cec9782a9845b9efe9b4f00c4a2b10676a613cf0c1a3448dcce8b50b85` and twenty-six geometry/source
fingerprints, including node classification, catalog and logical allocation dependencies. All 496
complete compute cords pass 1.5 mm curved chords at zero penetration tolerance, with a minimum sampled
candidate gap of about 0.326 mm. GPU cords and all planned roof bends retain their strict passes.
There are 2,173 known cage leads and 2,168 physical cords, including the five existing local joins.
The 24 removed first-node assignments are reported among 66 active endpoints without resolved sockets;
they have not been deleted from the logical plan. `aidc.cable-coverage/1` exports that exact list with
zero display-limit omissions. The complete-harness gate remains failed with 1,736 network contacts,
eight unresolved local connections and the unlocated endpoints; `require-clear-exit.json` records
actual exit 2. A successful compute scope is not full-harness acceptance.

The real app/Godot handoff passes seven captures across Normal, High and Compatibility and the five
view controls at `qualified/2026-11-16T03-33-28-510Z/viewpoint-review.json`. Scene SHA256 is
`ada18bc3a644cce6b3246146f14b124542f373a8ccff4c2d7042f4d5a9cfd4a0`, 373,948,864 bytes, 8,330 mesh
instances, 12,817,798 reported triangles, 485 source materials and 96 images, at 2158x944 pixels on
Radeon 8060S. This is a rendering check, not a performance guarantee. `source-audit.json` binds that
scene/project and the same twenty-six fingerprints. It checks fourteen rack bindings / 168 exterior
devices and binary body openings on three unique meshes: 312 network-mouth, 120 USB/VGA and 400 carrier
samples, plus opaque metal between openings. Unit rays separately check assembled hardware clearance.
`non-compute-mesh-preservation.json` proves exact attribute/index bytes and composed world matrices for
all 36 non-compute rack/role cable meshes against the actual G2v source `661497979e89f25a54db079deeded621e6253832976db786a1736c212a6d79df`.

Fourteen High/full-detail close captures pass at `close/2026-11-16T03-43-48-373Z/review.json`, including
new CPU/storage front/rear poses. All four new images were inspected. `controlled/review.json` compares
four exact actual camera pairs at 1920x1080, High/full detail. Separate source copies change only
`review.output`; all binary chunks and all other JSON values are verified unchanged, and originals
remain untouched. Before/after derived hashes are `5caf7b67aacd9c12bad51b3cd66ad1aa84c8db4dfa2ddf75c9bfbe94c0222176`
and `8ca47aec1f067a8ce7c9e6aa4d7396bf498b450a62250473f688f199078288ce`. Godot's recipe JSON echo
rounds decimal numbers (maximum measured delta about 1.78e-15); the actual before/after camera records
compare exactly. The storage-front and CPU-rear pairs were inspected. The CPU pair includes the
intentional population change from 1U to 2U, not a pure material comparison at an unchanged device.

The exact six-case app/worker/native field refresh is accepted below for this source.
Network routing, unlocated auxiliary/I/O models, mounting fit, full-facility performance, Mac/release,
original-video access/comparison and parent G2/G6/G7 acceptance remain open. The seven-Texture RID
shutdown warning persists. These exteriors do not establish Omniverse or manufacturer equivalence.

The final field refresh passes at
`_workspace/compact-host-review/desktop/2026-11-16T03-58-30-030Z/desktop-field-review.json`.
All six current, baseline, load, supply, containment-removal and cooling-loss cases pass all eighteen
preview/lifecycle checks, lossless six-array intake, stale hiding and verified shutdown. All minimized
before/after and restored-export queues are zero; diagnostic GPU readbacks remain zero at ready and
stale acknowledgement. All six actual lifecycle files reach `closed`. Each case passes the new
exported-body/coverage audit for fourteen rack bindings / 168 devices and all physical blanking audits:
571 panels, reduced from 587 by the corrected node heights/populations. Containment removal has 8,325
source mesh instances and zero containment geometry; the other cases have 8,330 instances.

`numeric-preservation.json` proves exact equality of all six raw numerical arrays in all six cases
against G2v. The full normal-input diff contains exactly six changes: the two project timestamps
(`2026-11-16T02:19:39.067Z` to `2026-11-16T03:33:28.515Z`) and four added catalog fields: CPU
`compute.nodesPerRack=20` / `formFactor.nodeHeightUnits=2`, storage `compute.nodesPerRack=8` /
`formFactor.nodeHeightUnits=2`. The complete catalog is present in the captured library. No input
field is omitted, normalized or relabelled. Actual input/field/case/scene hashes remain distinct.
Unchanged arrays concern the existing rack-envelope solver; they do not prove resolved per-server
ventilation or individual blanking-gap physics. The current scene SHA256 is
`b76e057c0df9445f5078000437f046948dde2de36a0707191d4b8c450f5b622b`, input SHA256
`997a69b104f54aede6fc5cef39d1134fbcd8535cc155e810fe1d811f4e9663f1`, field SHA256
`1c855176f69084d3506aa0a7e11cc05b8da41b2555278a9cc9ce0002e27581ee`.

`completed-verification.json` independently checks the six actual GLB byte hashes, closed session
identities, all eighteen checks, zero queues/readbacks and all twenty-six unchanged source fingerprints
after implementation commit `64a6292`. Every actual case GLB has schema 3, `compact-host-service-cords/1`,
496 planned compute fans with zero failures, 390 GPU arches, 2,173 cage leads, 2,168 physical cords,
five joined local cords and eight unresolved local connections. The full audit remains failed with
1,736 contacts and 66 unlocated active endpoints. No review-owned app/runtime jobs remain.

A read-only follow-up at `mount-interface-audit.json` measures the remaining mounting gap. Current
CPU/storage ears reach only 220 mm from centre, about 12.6 mm short of the bolt centres in the
[RackSolutions Model 119 reference drawing, page 2](https://content.racksolutions.com/data_sheets/Open-Frame-Wall-Mount-Rack_data_sheet_rev3.pdf).
Current 510 mm blanks are 27.4 mm wider than a 19-inch panel, and their fastener locations differ by
about 11.4 mm per side from that reference. These measurements are against a prospective reference,
not an installed-fit certificate. The drawing's opening and hole spacing are rounded inch dimensions.
The [Dell rack installation guide, page 9 / PDF page 11](https://dl.dell.com/manuals/all-products/esuprt_ser_stor_net/esuprt_poweredge/poweredge-1955_setup%20guide2_en-us.pdf)
also documents the repeating three-hole U pattern. Existing generic GPU sidewalls can use the full
510 mm planning envelope too; directly adding narrower rails would intersect those walls. Separate
body, front-panel and mounting dimensions before adding the missing rail/ear/blanking interfaces,
while preserving declared catalog envelopes and validating socket/path effects. This audit changes
no production geometry, saved project or QA input. Parent G2/G6/G7 remain open.

## G2x: nominal 19-inch mounting interfaces

The follow-up now distinguishes declared planning/port envelopes from generic rendering bodies and
mounting assemblies. Explicit `eia-310-19` racks receive four punched uprights, three square holes per
44.45 mm U, unit marks, fitted cage nuts, front ears, bolts and original side ledges/rear shoes. The
nominal opening is 450 mm, assembly span 482.6 mm and hole spacing 465.1 mm. These are original
rendering interfaces informed by the RackSolutions/Dell drawings cited above, not an OEM rail kit,
load rating or installation certificate. ORv3 does not inherit this 19-inch interface.

Generic eligible bodies use an estimated width up to 445 mm while catalog envelopes, socket positions
and cable routes retain their original values. Known component dimensions and unverified network
port-bank envelopes are retained. Width, datum or compressed-pitch failures are explicit; incompatible
bodies retain their declared geometry rather than disappearing or being clipped. The common builder
replaces old floating ears and the U1-intersecting base slab. Blanking panels now span 482.6 mm with
real mounting slots, bolt locations and narrower seals/returns. GPU pulls clear the fitted rails;
coolant hoses and manifolds remain unchanged. No server internals or new equipment inventory is added.

One cached unit-label atlas per rack height avoids one texture per label. Repeated metallic parts are
merged by component. These details still increase source cost: the reviewed scene has 8,650 mesh
instances, 13,878,886 reported triangles, 613 source materials and 98 images, versus 8,330 instances,
12,817,798 triangles, 485 materials and 96 images in G2w. This is not a performance acceptance.

Eighteen affected suites pass 130 distinct tests. They cover real rail holes/webs, ear slots and nut
bores, ledge/body-floor alignment, U1 clearance, incompatible widths/datums, preserved non-EIA
geometry, full-radius curved cable capsules and existing liquid hardware. Full typecheck and
production build pass; the final two coolant/rigid-transform regressions and server typecheck also
pass after the last quality-only changes. No production source changes occur after the qualified build.

Evidence is under `_workspace/rack-mounting-review/`. The real app/Godot handoff passes seven captures
across Normal, High and Compatibility plus five view controls at
`qualified/2026-11-16T04-56-33-684Z/viewpoint-review.json`. Project SHA256 is
`e4cd5512d9540228081be5276f553c7528b6a79356af68655e26aca6504d0b06`; actual GLB SHA256 is
`ba608f064099f12c2ed6eb2a3429606dbdb3efe1ac9a7b0b382b21de682b2018` (413,840,244 bytes).
The source audit binds these bytes; separate clearance reports bind 31 geometry-source fingerprints.
All twenty EIA rack bindings
and 201 occupied device mounting states fit this nominal interface. Eight unique actual rail meshes
pass 4,176 opening and 4,176 solid-web probes, including instance transforms. The physical blanking
audit passes 571 panels across 26 racks, checking actual widths, opaque centres and mounting slots.
These are rendered-source checks, not a mechanical certification of every assembled join.

`final-mounted-clearance.json` reconstructs mounting/frame/blanking triangles from that actual GLB.
All 1,778 complete cords in the twenty mounted racks pass with their full radii, zero penetration
tolerance and a conservative 25 micrometre flattening allowance. The audit checks segment crossings
through triangle interiors as well as edge/end distances; BVH reordering retains part ownership.
It binds the same 31 geometry fingerprints and four audit/library dependencies. This surface-distance
check is not solid containment, a manufacturer bend-radius certificate or whole-harness acceptance.
The report retains all 2,168 scene cords and 66 unlocated endpoints explicitly.
`cable-mesh-preservation.json` proves exact attributes, indices and composed world matrices for all 68
rack/role cable meshes against G2w. The full regular gate still exits 2 with 1,736 network contacts,
eight unresolved local peers and the same unlocated endpoints. No failure gate or cable radius is
relaxed to accept mounting hardware.

Fourteen High/full-detail close captures pass at `close/2026-11-16T05-20-32-882Z/review.json`; the four
CPU/storage front/rear images were inspected. `controlled/review.json` verifies four exact actual
camera pairs at 1920x1080 High/full detail. Its before frames explicitly reuse G2w's accepted captures;
they are not relabelled as new renders. The new derived source changes only `review.output`, preserves
every binary chunk and all other JSON values, and keeps original scenes untouched. Derived before
and after hashes are `8ca47aec1f067a8ce7c9e6aa4d7396bf498b450a62250473f688f199078288ce` and
`b02bef88b89c67be6d37b37fcbb243f4f2c37fb04989fb4759f9d75a14e6daeb`.
Maximum recipe JSON echo rounding delta is about 1.78e-15; actual camera records compare exactly.

Separate liquid/air native matrices pass all three modes at
`server-native/2026-11-16T05-13-13-758Z/server-cooling-review.json`. The liquid High and air Normal
images were inspected. The AMD Radeon 8060S uses Vulkan Forward+ or OpenGL Compatibility. At
2085x1650 the 120-sample diagnostic captures report liquid Normal/High GPU means of 25.57/110.33 ms,
and air Normal/High of 38.79/139.80 ms. Compatibility GPU means are 54.66/122.83 ms respectively.
These are static scene diagnostics after the recorded warmup, not a controlled hardware benchmark
or a before/after speed comparison. High SDFGI is currently too costly on this device; G6 stays open.
Repetitive metal microdetail, dark inspection areas and the seven-Texture RID shutdown warning also
remain visible limitations. No Omniverse, original-video or manufacturer equivalence is established.

The exact six-case app/worker/native field refresh is accepted below for this source. Parent
G2/G6/G7, network routing, unlocated auxiliary/I/O models, non-EIA mounting,
full-facility performance, Mac/release and original-video access/comparison remain open.

The completed refresh passes at
`_workspace/rack-mounting-review/desktop/2026-11-16T05-27-22-906Z/desktop-field-review.json`.
All six current, baseline, load, supply, containment-removal and cooling-loss cases pass all eighteen
preview/lifecycle checks, lossless six-array intake, stale hiding and verified shutdown. Minimized
before/after and restored-export queues are zero; ready/stale diagnostic GPU readbacks are zero.
All six actual lifecycle files reach `closed`. Every case passes the actual mounting audit for
twenty EIA racks / 201 devices with zero declared failures, the host audit for fourteen racks / 168
devices, and the physical blanking audit for 571 panels. Containment removal has 8,645 mesh instances
and zero containment geometry; the other cases have 8,650 instances.

`numeric-preservation.json` proves exact equality of all six raw numerical arrays in all six cases
against G2w. The full normal-input diff contains only the two project timestamps, from
`2026-11-16T03:33:28.515Z` to `2026-11-16T04:56:33.687Z`. No input field is omitted, normalized or
relabelled. The actual source/input/field/case identities remain distinct. Unchanged arrays concern
the existing rack-envelope solver; they do not establish resolved server ventilation or individual
blanking-gap physics. Current scene SHA256 is
`4e1b3ead1b5261d156249a7f19850f71be90ce47e5e40d74d5fa1c2335f78937`, input SHA256
`0cf271ccc47a6454dfb9bd89a56ea7c9a873647ae9c5e383e66c60f5ece95b35`, and field SHA256
`22db911d811b1b13c9a9360dab07af123e01a439cff6998ea9ae2f101edb2a86`.

`completed-verification.json` independently checks all six actual GLB byte hashes, closed session
identities, eighteen checks per case, zero queues/readbacks and all 31 geometry plus four mounting
audit/library fingerprints after implementation commit `9de36d1`. Actual case GLBs retain schema 3,
`compact-host-service-cords/1`, 496 planned compute fans with zero failures, 390 GPU arches, 2,173 cage
leads, 2,168 physical cords, five local joins and eight unresolved local peers. The full harness gate
still fails with 1,736 contacts and 66 unlocated active endpoints. The final process inventory finds
zero review-owned app/runtime jobs. This closes the reviewed G2x implementation/field substage only;
the broader fidelity, performance, mounting and wiring requirements above remain open.

## G6i: bounded decoded service-fan candidates

Dense service-fan searches retained complete vector/cell objects for every candidate. The planner
now keeps small searches in their original representation and compacts searches exceeding 131,072
sampled segments into Float64 coordinate arrays. It reconstructs at most 256 recent unpinned
candidates, while active reservations and retained trial spaces pin their exact segment objects.
Forks, removals and disposed trials release their pins explicitly. Radius, conservative capsule
bounds, candidate ordering, repair policy and source sockets retain their existing values. This is
a decoded-working-set bound, not a constant total-memory or whole-facility capacity guarantee.

CPU/storage passage/fan implementations are extracted into shared modules with the existing wrappers
and default policy preserved. Network racks still use their existing production routing. The shared
fan helper accepts an internal sample-storage policy so opposite memory budgets can be checked
against identical geometry. The provenance list now binds 34 geometry/source files, including both
shared modules and the storage implementation. The geometry model remains
`compact-host-service-cords/1`; no cable representation or engineering dimensions are changed.

Five affected suites pass 42 tests, including nine candidate-storage tests. These check exact Float64
reconstruction, full inflated radii and bounds, cache eviction, active/forked/retained-trial identity,
removal without stale reservations, adaptive threshold transitions and malformed inputs. A complete
60-cord CPU plan compares exactly with compaction forced on or off at a one-candidate decoded budget.
Existing compute, selection, rotation/elevation, physical-jacket, local-cord and overview regressions
pass. Full typecheck and production build pass. No production source changes occur after this build.

Evidence is under `_workspace/candidate-memory-review/`. `memory-verification.json` binds the final
instrumented diagnostic sources and raw records. Its cold processes compare candidate construction
plus one greedy ordering; repair and weighted-search loops are deliberately disabled in both copies.
The large network category substitution is an experimental workload, not enabled production routing.
Against the `dccf38e` implementation, its 384-cord sampled RSS peak falls from 1,492,504,576 to
869,711,872 bytes (41.7%). Elapsed time increases from 4.448 to 5.133 seconds. Its plan signature is
exactly `97481c4853504334831a4b69082bd3ae22616b40851381d5db60527281dd113c`; all 258 failed candidate
reservations remain failed in both versions. The 496-cord compute diagnostic retains signature
`54dab412d90d4a1857ce7078ec24c92add82e6ce3d304b303108cea23faa311c` and zero failures. Its sampled RSS
is about 229 MB in both versions and time is 217 versus 269 ms. This does not demonstrate a small-scene
memory benefit or a speed improvement. RSS, heap and external peaks are separate maxima; they are not
added together. These diagnostics establish neither app/GPU/FPS performance nor complete-harness fit.

The actual app handoff and five native controls run at
`qualified/2026-11-16T10-18-59-108Z/`. Actual GLB SHA256 is
`bbabc75600c2a044d1414553006443a7e138e38bb218897ebfa3ba1bfaac8972` (413,840,244 bytes), with
8,650 mesh instances, 613 source materials and 98 images. The initial aggregate review stops during
High with its watchdog/exit assertion; its failure and logs are preserved. The log timestamps are
about 541 seconds apart despite the 180-second watchdog. The exact delay cause is unproven.
`recovery-review.json` retains the completed Normal/control evidence and verifies the six remaining
captures individually against the same immutable source with a 420-second bound. High retry completes
in 24.3 seconds and all seven captures pass across Normal, High and Compatibility on Radeon 8060S.
High actually enables SDFGI/SSAO/SSIL/SSR; Compatibility uses OpenGL and its recorded fallbacks. The
original aggregate run remains failed; it is not relabelled as a successful original execution.

`semantic-source-comparison.json` compares the actual before/after exports. All 2,175 accessor/binary
geometry views, 677 mesh records, 613 material records and node/transformation values are exact, apart
from the project revision. All 98 textures resolve to identical encoded image payloads and samplers;
the complete image multiset matches, and every binary view is accounted for. Raw binary chunks differ
because asynchronous image packing changes their order. Actual whole-file hashes and revisions stay
distinct; original artifacts are untouched. The recovered front image was inspected. This storage
change preserves the existing view; it does not add new visual-detail or Omniverse-equivalence evidence.

Network fan prototypes remain unaccepted. Private service/manager experiments find zero sampled
contacts in 117- and 384-cage layouts, but denser mixed racks retain contacts. A skewed 404-cage trial
still has 27 contacts after about 491 seconds; bounded forward checking exhausts five million checks
without a solution. An arch alternative fails the independent inside-radius diagnostic. Incremental
SAT/SMT trials also fail to establish a complete solution within practical resource budgets. Their
solvers, candidate shapes and incomplete layouts are not enabled in the app, and no new runtime
dependency is added. These are evidence of remaining routing work, not proof that physical routing is
impossible. Background preparation and a suitable service-volume/routing design still need evaluation.

The full production cable gate retains 1,736 network contacts, eight unresolved local peers and 66
unlocated active endpoints; the strict compute and roof scopes still pass. The exact six-case native
field refresh is accepted below. Parent G2/G6/G7, full-facility performance,
the initial capture delay, network routing, original-video comparison, non-EIA fit and Mac/release
requirements remain open. The known seven-Texture RID shutdown warning persists.

The completed field refresh passes at
`_workspace/candidate-memory-review/desktop/2026-11-16T10-48-10-677Z/desktop-field-review.json`.
All six current, baseline, load, supply, containment-removal and cooling-loss cases pass all eighteen
preview/lifecycle checks, lossless six-array intake, stale hiding and verified shutdown. Every actual
lifecycle file reaches `closed`. Minimized before/after and restored-export queues are zero; ready
and stale diagnostic GPU readbacks are zero. Every case passes the twenty-rack / 201-device mounting
audit, fourteen-rack / 168-device host audit and 571-panel blanking audit. Containment removal has
8,645 mesh instances and zero containment geometry; the other cases have 8,650 instances.

`numeric-preservation.json` verifies matching raw numerical-array hashes for all six arrays in all
six cases against G2x. The complete normal-input diff contains only the two project timestamps, from
`2026-11-16T04:56:33.687Z` to `2026-11-16T10:18:59.112Z`. No input field or actual identity is omitted,
normalized or relabelled. The current-case scene SHA256 is
`e760a9c13e2852ee8e338a980bd0a32fb69728f1ddb8cb0af5165dee81f4b8e5`, input SHA256
`58d9b771df4f2898db254f1786bd7f148fd56fa06b745457d8ce63b298c73eb0`, and field SHA256
`9f431d6a9f2b3f0d4f7b22910524ff80852a250f0adc5bf50914737e24dd121a`.
Equality concerns the existing rack-envelope CFD solver; per-server ventilation and blanking-gap
physics are not established by these results.

`completed-verification.json` independently checks all six actual GLB byte hashes, closed identities,
eighteen checks per case, zero queues/readbacks, all 34 current source fingerprints, unchanged asset
bindings, the seven recovered captures and diagnostic memory records after implementation commit
`912a213`. The actual whole-harness gate still exits 2, verified via a direct child-process status in
`require-clear-exit.json`. The final process inventory finds zero review-owned app/runtime jobs.
G6i's candidate-storage and field substage is accepted; broader rendering, routing and reference
acceptance remain open.

## G2y: irregular portable brushed-metal finish

The rear close views exposed coherent horizontal lines across metal panels. The old brushed normal
map used full-width sine waves at seven- and nineteen-pixel periods, with a different physical pitch
at each resolution. Brushed maps now use three deterministic, periodic, directionally elongated value
fields. Their original generic height terms use metre units over the existing 120 mm metric UV tile;
central differences account for texel spacing. The brushed normal scale is consequently one. Roughness
uses the same irregular fields around the previous .75 base. Base colour, metallic factors and base
roughness factors retain their values. These are original procedural surfaces, not measured OEM
finishes. Other surface kinds, including the ribbed coolant-hose corrugations, are preserved.

Three new tests check low coherent-row energy, directional variation, repeat boundaries, portable ORM
channels/non-colour data and normal-strength stability at 512/1024 pixels. The existing industrial
asset suite also passes: eleven tests across the two suites. The blanking, rear-service and mounting
suites pass another twenty-five tests. Full typecheck and production build pass. Runtime validation
uses that unchanged build; no production source changes follow it.

Evidence is under `_workspace/brushed-finish-review/`. Actual local-app cooling handoffs are in
`server-handoff/2026-11-16T11-18-30-626Z/`. Liquid SHA256 is
`d745bdb63ddfaa71929ee00e9b348ccd78e97e8a15f753dab7b95155e1100471`; air SHA256 is
`4c04cd87cf7200a06085fcb7cabef2a46a54b1edc29c16ef985ce7357a243040`.
`source-comparison.json` verifies exact meshes/accessors, every geometry payload, node transforms,
camera/output/lighting and all other material properties against the G2x handoffs. Only the brushed
normal/roughness image payloads and normal scales change. All twenty-nine other texture bindings and
encoded payloads in each handoff remain exact. All binary views are accounted for.

Both cooling variants pass native Normal, High and OpenGL Compatibility matrices in
`server-native/2026-11-16T11-19-17-612Z/`. `native-comparison.json` binds six before/after pairs with
identical 2085 x 1650 output, camera, engine, lights, quality, geometry statistics, LOD policy and cable
colours. The earlier G2x baseline renders are explicitly reused, unedited. Both before/after High
images for liquid and air were inspected: panel-wide repetitive lines are reduced and fan/port/rail
geometry remains visible. High actually uses Forward+, SDFGI, SSAO, SSIL and SSR on Radeon 8060S;
Compatibility records its OpenGL fallbacks. All native texture intake reports preserve mip zero and
report no preparation failures. Diagnostic GPU means for liquid/air are 23.8/42.4 ms in Normal,
105.0/131.9 ms in High and 58.4/141.4 ms in Compatibility. These measurements do not establish a
performance improvement, smooth motion or whole-facility FPS acceptance.

The actual desktop app handoff, five native viewpoint controls and seven Normal/High/Compatibility
captures pass in `qualified/2026-11-16T11-22-52-041Z/`. Its 410,739,676-byte GLB SHA256 is
`d05011b11e5ac1248ba095dfce551b1d26049f6e0aae349f5ada008c6e6cfaad`, with 8,650 mesh instances,
677 meshes, 613 source materials and 98 images. Against G6i, all 2,175 geometry payloads and all mesh,
accessor, node and transform records are exact except the explicitly recorded project revision:
`2026-11-16T10:18:59.112Z` versus `2026-11-16T11:22:52.045Z`. Exactly two texture payloads change;
the other ninety-six resolved texture bindings/payloads are exact. The original files and actual
hashes remain distinct. The aisle and front High images were inspected; the front retains installed
blanking panels without covering occupied server faces or cable sockets. The actual app native session
reaches `closed`. The field/CFD six-case refresh from G6i is not rerun or relabelled in this material
stage. Exact geometry conservation establishes asset preservation, not finer ventilation physics.
`completed-verification.json` independently verifies all six before/after source byte hashes, all
thirteen current captures, texture intake, the closed session and the final source-file fingerprints.
The final process inventory finds zero review-owned native/app jobs; the user's preview remains open.

This finish substage is accepted. G2/G6/G7, dark/detail balance, manufacturer-level exterior precision,
original-video comparison, non-EIA fit, Mac/release and full-facility performance remain open. The
previous full-harness gate still records 1,736 network contacts, eight unresolved local peers and 66
unlocated active endpoints; this stage makes no new wiring-clearance claim. The known Texture RID
shutdown warning remains. No Omniverse-equivalence claim follows from these controlled material views.

## G6j: measured rendering costs and independent lighting choice

The actual G2y project source (`d05011b11e5ac1248ba095dfce551b1d26049f6e0aae349f5ada008c6e6cfaad`)
is held fixed at the rack-front camera / 2158 x 944 pixels for the cost experiments under
`_workspace/render-cost-review/`. The private stationary harness warms for at least four seconds /
120 frames and records at least 120 samples / three seconds per variant. Reflections are refreshed
after effect changes and settled before measurement. Image readback/PNG writing follows timing.
The raw per-frame traces remain in each `ablation.json`; none of these are walking/FPS acceptance.

`front-ablation/` completes two full-quality controls and six individual/combined ablations. The
controls measure 112.3 and 111.2 ms viewport GPU means. SDFGI off measures 106.7 ms, SSIL off 108.6,
SSR off 106.2 and SSAO off 104.7. Shadows off measures 76.7 ms and the four indirect/screen-space
effects off together measure 89.4. These comparisons identify costs in this view, not additive or
universal per-effect budgets. Disabling shadows is not adopted as a quality-neutral optimization.

An exact-position depth/shadow-mesh prototype is also rejected for the default path. It fuses
11,271,887 source vertices into 3,348,439 depth vertices over 665 meshes / 2,348 LOD levels, but adds
8.3 seconds of preparation. In `exact-depth-ablation-v2/`, original / optimized / original GPU means
are 104.37 / 104.79 / 106.10 ms: no useful gain is established. The first private attempt had an
incorrect `grow_enabled` property name; its assertion stopped the coroutine, the two verified owned
processes were stopped, and it produces no accepted benchmark. The corrected runtime property is
`grow`. Neither the experimental mesh implementation nor its runtime/preparation cost enters the app.
Godot documents the exact-position requirement for
[ArrayMesh.shadow_mesh](https://docs.godotengine.org/en/stable/classes/class_arraymesh.html#class-arraymesh-property-shadow-mesh).

`lighting-ablation/` compares area / spot / area lighting in the same process. GPU means are
105.78 / 51.75 / 101.00 ms. Geometry, output, camera, cable colours, shadows and High SDFGI/SSAO/SSIL/SSR
stay enabled. Source-sized highlights and shading change; this is an explicit quality/performance
choice, not an equivalent-image speedup. The spot and returned-area images were inspected. This PC
and stationary view do not establish full-facility or motion performance. The
[AreaLight3D documentation](https://docs.godotengine.org/en/stable/classes/class_arealight3d.html)
also describes its higher GPU cost; the actual measurements determine this implementation decision.

The native panel now exposes the already supported `auto`, `spot` and `area` lighting choices.
Automatic retains the existing Normal spot / High area defaults. A manual choice survives profile
changes and leaves geometry, camera, GI request, reflection/detail/resolution/AA choices and numerical
data intact. The tooltip explains the tradeoff. The area entry is unavailable outside Forward+;
an explicit unsupported CLI request remains selected and reports its actual spot fallback. Existing
resolved-light counts and fallback status expose the effective result. The selector locks during
preparation and capture; invalid/busy/capture requests cannot alter the lighting state. This is a
current-window override, not a new persisted project or global preference.

`lighting-controls-review.mjs` runs the real widget signals and verifies the source byte hash,
physical count, mode/profile matrix, palette/camera conservation, output dimensions and all check results.
In `controls/2026-11-16T11-57-26-811Z/`, Forward+ passes 79 checks and OpenGL Compatibility passes 75
against the unchanged G2y liquid handoff. The Forward+ review actually bakes distinct spot/area
VoxelGI caches and returning to spots hits the same checksum-verified resource. Unsupported area CLI
intake, manual profile retention, capture locking and invalid/busy guards pass. The optional field
path checks all six raw arrays plus particle identity/count; it is not exercised by this asset-only
run. Fresh app/CFD/what-if and field-attached widget validation remain pending at this checkpoint.

The integrated refresh is subsequently verified after implementation commit `a5dab84`. All six current,
baseline, load, supply, containment-removal and cooling-loss cases pass in
`desktop/2026-11-16T12-02-07-940Z/`. Each passes eighteen preview/lifecycle checks, zero minimized/
restored-export queues, zero ready/stale diagnostic GPU readbacks and actual closed-session identity.
Each retains 571 physical blanking panels, twenty mounted racks / 201 devices, and fourteen host racks /
168 devices. Containment removal has 8,645 mesh instances and zero containment geometry; the others
have 8,650. The current source SHA256 is
`ff634c98ad36fc61aaeb321a050587ad5db9881034a9a93b7c3b0e87191b596c`, input SHA256
`39b4f21e440d25a4cb02f7ee4cd5d51141719815f10f4ea7b22c370b044c5f3c`, and field SHA256
`9e1fb79e73f28c36cb749b58695a42345d236116feea432740a174af9bb7d701`.

`numeric-preservation.json` independently verifies actual source/field bytes, decodes both old/new
fields and matches all thirty-six raw numerical-array hashes across the six cases against G6i. The
entire normal-input diff contains only the two project timestamps, from `2026-11-16T10:18:59.112Z` to
`2026-11-16T11:22:52.045Z`. No input value or actual identity is omitted, normalized or relabelled.
This preserves the existing rack-envelope CFD model; per-server ventilation physics remain unproven.

The fresh current scene/field pair then passes the same widget matrix in
`field-controls/2026-11-16T12-19-01-502Z/`: seventy-four Forward+ and seventy-five Compatibility checks.
All six CPU field arrays and particle object/count survive the actual lighting/profile switches on
both backends. Voxel caching is not rebaked in this field run; its two actual reference-asset cache
resources are separately checksum-verified. `completed-verification.json` checks all six closed
identities/queues/actual GLBs, thirty-four unchanged planner fingerprints, current implementation
fingerprints, four widget reports and the two actual VoxelGI resources. It preserves the previous
failed 1,736-contact routing gate as previous evidence, not a new clearance claim.

The local `comparison.html` presents unedited area / spot / returned-area render images and recorded
GPU means. Its three switches, 2158 x 944 decoded image dimensions and lack of errors/external
requests pass in actual Chrome at `comparison-review.json`; the final page and fresh native field
screen were inspected. The process inventory finds zero review-owned app/native jobs and retains the
user's preview. G6j's control and field substage is accepted; full rendering/performance acceptance is
still open.

The renderer-cost investigation and native control implementation are verified. Full G2/G6/G7,
photorealistic exterior precision, original-video comparison, network dressing, non-EIA/Mac/release
and facility/motion performance remain open. The existing Texture RID shutdown warning persists.

## G2z — managed switch exterior and reusable validation (2026-11-16)

The user asked whether replacing servers would require repeating the current extensive review.
Validation is now explicitly scoped in `docs/guides/GRAPHICS-VALIDATION.ko.md`, linked from README.
Catalog/population changes use device/port checks and actual-project handoff; new chassis require an
initial exterior review; common geometry/routing/solver changes require their respective regression
cases. A visual asset change does not trigger the full six-case CFD suite by itself.

The managed-copper front profile has independent access, dedicated uplink and management cages.
The generic 48 x 1G + 4 x 10G class has 48 RJ45, four SFP and one separate management interface;
the SN2201 planning entry has four QSFP28 uplinks at 100G. The optional dedicated-uplink speed is
declared separately from access speed. Unknown speeds retain an unspecified pluggable form;
undeclared uplinks are not invented. Positions remain original generic geometry, not OEM CAD.
The front-panel sources are the [NVIDIA SN2000 hardware manual](https://docs.nvidia.com/nvidia-spectrum-sn2000-1u-switch-systems-hardware-user-manual.pdf)
and [SN2201 port attributes](https://docs.nvidia.com/networking-ethernet-software/cumulus-linux-516/Layer-1-and-Switch-Ports/Interface-Configuration-and-Management/Switch-Port-Attributes/), not a
verified manufacturer connector-position drawing. Exterior provenance accompanies the exported
mesh, and panel labels distinguish uplink and management banks.

Physical aggregation retains all local connection identities at a shared cage. Eleven simple
same-rack reference connections can be joined; two remaining connections use separate logical
lanes of a shared parent cage and explicitly report `shared-cage-breakout`. They are not duplicate
address allocations and are not turned into false one-to-one cords. The original thirteen source
rows and twenty-six endpoint addresses are preserved. Unknown endpoints decrease from 66 to 45;
the remaining unresolved interfaces have not been fabricated. An overview bookkeeping defect
where an earlier local fan suppressed the shared overhead fan count is also corrected.

Reference-local and viewpoint checks now derive connection/cage/fan expectations from actual
schedule edges and cage ownership instead of the old totals of five local cords, eight unresolved
links and 496 compute fans. The dedicated SKU tests still verify declared port counts and physical
front-panel clearances. Strict service/roof/fan/clearance gates retain their requirements.
Thirty-two tests pass across OOB panel, server I/O, local cords, overview depth and port hardware;
full typecheck/build pass. The headless native port-issue contract passes eleven checks, including
legacy input, deduplication and invalid numeric/identity/entry rejection.

The new `quality:project-handoff` command opens a supplied project copy in the actual Electron app,
exports its real scene, starts Godot on the GPU, checks hash/mesh/PBR/output/diagnostic identity,
retains images and verifies closed-session state. No fixed SKU or population count is required.
It solves no CFD and explicitly records `routingAcceptance: not-established`. This separates
transport verification from image quality and physical-routing acceptance.

Routing acceptance remains open: the earlier private full-network diagnostic at
`_workspace/managed-switch-review/routing-baseline.json` has 1,974 sampled cable contacts and five
roof headroom failures after the newly visible uplink endpoints. Reordering and widening prototypes
were rejected; they are not production code. The network schedule still requests 100G at fourteen
declared 10G uplinks. Actual per-port conflicts are carried into the scene and displayed by Godot;
the catalog is not silently upgraded to hide the mismatch. No new numerical CFD, full what-if,
whole-network clearance or Omniverse-equivalence acceptance is claimed by this milestone.

The final actual app handoff passes at
`_workspace/managed-switch-review/qualified-handoff/2026-11-16T13-25-46-534Z/` with source SHA256
`7d20aa2720e60ee8f504ef0495c0ff92986a807f28aeaf86e928c594b947773f`, 8,719 imported instances,
three exported managed-switch prototype nodes, fourteen preserved speed conflicts and verified
closed state. The same unchanged GLB passes one High/Forward+ close inspection on AMD Radeon
8060S at 2158 x 944 in `close-high/`; source identity, actual pose, geometry preservation and
nonempty image checks pass. Camera poses are separate from the source GLB. The normal app image
and High close image were inspected. Dense network cable crossing/occlusion remains visible and
has not been accepted as final visual fidelity. `completed-verification.json` records actual-byte
hashes, native source and thirty-six planner-source fingerprints, preserving the earlier failed
network diagnostic under its earlier-source scope. The existing Texture RID shutdown warning
persists. This managed-port/handoff substage is verified; full G2/G6/G7 remain open.

## G2aa — component-level routing diagnosis (2026-11-16)

The current f1e8fa2 scene still has a failed physical-routing gate. The new diagnostic labels actual
constructed curve components as service fan, side return, manager transition, vertical manager,
roof collector, local patch or legacy tail. No height heuristic supplies these roles. The straight
side-return leg and upward bend are distinguished from the preceding fan; that fan still includes
its entry transition. Unlabelled inputs remain explicitly unclassified. Each physical pair is counted
once at its deepest sampled penetration; role totals do not claim to enumerate every contact of
that pair. Geometry, radii, chord sampling and penetration tolerance are unchanged.

`quality:cables --rack <id>` provides a selected-rack diagnostic. Repeated IDs are deduplicated;
unrecognised IDs are rejected. The report records its selection and separate audit-source hashes.
The full-project command remains available and uses the same strict failure conditions. A subset
report never establishes whole-project routing acceptance. Seventeen tests across clearance and
section attribution pass, as does server typecheck. Tests cover actual builder-curve classification,
reversed pair order, unchanged geometric metrics, legacy/local scope and invalid role maps.

`_workspace/network-dressing-review/current-classified.json` records 1,974 penetrating pairs in the
unchanged project: 1,779 service-fan pairs, 59 fan/side-return pairs, 57 local/fan pairs and other
transition/legacy-tail contacts. Its height-based zone totals are 1,940 service/manager and 34 roof;
the earlier private baseline omitted roof thresholds and therefore did not establish this zone
classification. Five roof headroom failures remain. Both the full and selected-B-rack strict commands
return exit code 2 after writing their failed reports. The B rack has 146 contacts in 117 physical
cords; duplicate selection yields one rack ID. No failure is converted into a passed routing gate.

Private network experiments under `_workspace/network-dressing-review/` are not production code.
Independent fan reservations, extra columns, greater side depth, lower slack and skew repairs did
not establish a complete practical solution. A new source-row surface/grid and complementary
concentric roof prototype reduces the four network racks to 85 sampled contacts at about 2.6 s,
with no service-fan pairs, no roof failures, and continuous tangents. Remaining contacts include local
patches and the two unsupported shared-cage branches. Its body/post/roof-opening and real native
appearance have not yet been qualified. Obstacle-aware local-patch variants currently fail some
connections and are also unaccepted. These records determine the next geometry work, not final
asset fidelity or whole-harness acceptance. No CFD, native-frame or video-equivalence refresh is
implied by this diagnostic change.

## G2ab — ordered network side grids and complementary roof bends (2026-11-17 KST)

The source-row prototype is now typed production geometry for supported nominal EIA network racks.
Exact device centre/height comes from the resolved U envelope, not an inferred rack-unit pitch.
Source sockets, physical jacket diameter, logical addresses and unsupported shared-cage identities
remain intact. Missing envelopes, non-EIA interfaces and cabinets without sufficient nominal side
space retain the legacy route. No manufacturer cabinet, cable-support or bend certification is implied.

The service band clears the actual rail returns and tabs: 250–285 mm from the centre of a 600 mm
cabinet, rather than the rejected prototype's 244.3 mm inner edge. Sources preserve their ordering
within device rows, use an axial height transition, a constant-height elliptic fan, nested side returns
and upward turns. Exact constructed components carry semantic roles for clearance diagnostics.
Complementary concentric roof bends translate each grid towards the cabinet collector. Supported
network cabinets now have an actual 470 mm centre roof sheet and open side entries; existing
perimeter folds remain. Both the exported geometry and metadata describe these generic entries.
Collectors remain explicitly `unbound-representative-route`; upstream trunk continuity is unfinished.

`_workspace/network-dressing-review/final-clearance.json` records 2,183 physical cords and 85
penetrating pairs, down from 1,974. The full strict command still exits 2. Its remaining deepest-pair
roles are 40 local-patch/service-fan, 28 manager-transition/vertical-manager, 16 legacy-tail/manager-
transition and one manager-transition/service-fan. These are not accepted as a clear whole harness.
The new grid subset contains 1,284 cords with zero sampled contacts at 1.5 mm curved-chord spacing
and zero penetration tolerance. Minimum sampled inside bend radius/diameter is about 2.278, not a
manufacturer limit. Roof overflow is zero and tangent continuity passes.

`product-metal.json` independently checks those same 1,284 grid cords against actual body, rail,
blanking, shell and roof-entry triangles, with true radii plus a conservative 25 micrometre curve
bound. All four reviewed network racks have zero contacts. This excludes unsupported local/fallback
cords and does not certify solid containment, tray supports or a complete installed harness.
`non-network-preservation.json` verifies exact equality of 886 non-network geometry/radius/control
records against the previous orchestration. GPU, CPU/storage and the local-cord builder are unchanged.

Forty-seven scoped tests pass across network grids, physical jackets, compute/local cords, mounting,
overview depth and curve-section attribution. Checks cover source endpoints/tangents, full thickness,
strict separation, actual metal, four rotations/elevation, low-tray failure preservation and legacy
fallbacks. Full typecheck/build pass. No numerical CFD rerun was needed for this visual geometry
change; earlier field evidence retains its own source/input hashes.

The actual Electron project handoff passes in
`handoff/2026-11-16T15-21-31-104Z/project-handoff-review.json`. Its real GLB SHA256 is
`b95f3cd75d94741434ef8bc3b8783be8adc500e3c44fa93c7623e4fd58ee1c6b`, with 8,719 imported
instances. Hashes, PBR data, output, diagnostics and closed session state pass. The same unchanged
source passes six High/Forward+ captures and one Normal/OpenGL Compatibility capture on AMD Radeon
8060S at 2158 x 944. Compatibility correctly uses ambient GI and nine spot lights without the
unsupported SDFGI/SSAO/SSIL/SSR/glow features. Native images were inspected. The initial high-angle
roof shot was obstructed; refined close shots expose open entries and the unfinished upstream ends.

`comparison.html` displays untouched before/after native PNGs at the exact preserved B-rack camera,
same High renderer, resolution, lighting and texture settings. Texture preparation times are retained
as measurements, not settings or FPS. The static comparison page was checked for image loading and
layout; the 3D images themselves come from Godot. `completed-verification.json` records actual file,
planner/native source and image hashes, metal results and the retained failed whole-harness scope.

Fourteen 100G-on-declared-10G speed conflicts, 45 unlocated ends and two unsupported shared-cage
connections remain explicit. Cable supports, local crossings, continuous upstream collection and
the overly uniform cable appearance require further work. The existing Texture RID shutdown warning
persists. This grid substage is verified; full G2/G6/G7, original-video comparison, photorealistic
asset precision, motion performance, Mac and release acceptance remain open.

## G2ac — reserved composite local patch cords (2026-11-17 KST)

Known joined same-face local pairs in supported network grids now reserve their complete paths
against neighbouring jackets. Separate axial escapes, a smooth intermediate join and compact
two-part elbows supply alternatives to the former single arch. A bounded constraint search chooses
mutually compatible candidates, rather than letting a greedy earlier cord block the next pair.
Source endpoints, physical radii, original connection identities and the shared-cage failures are
preserved. This does not add missing port locations, invent breakout maps or join opposite faces.

`rackNetworkLocalCords.ts` plans in cabinet coordinates with a one-nanometre planning grid and a
bounded exact-input cache. Original source endpoints are restored exactly. Full cords and their
addressed halves use the same piecewise curves and tangent-continuous join. Existing detail packing
already supplies the whole rack context, so selecting a connection retains its overview path.
If a complete compatible assignment cannot be found, full-size connected legacy curves remain
visible with `clearanceFits: false`. Exported `reservedLocalCordCount` and `localRouteFailures`
separate those route failures from missing/shared-cage connectivity. The strict CLI retains failures.

Thirty-two scoped tests pass across local cords, physical jackets, overview depth and section roles,
including six dedicated network-local tests. They verify independent schedule/cage ownership, zero
local contacts against all other cords at 1.5 mm/zero tolerance, actual populated cabinet triangles,
source/half/end tangent identity, thickness, four rotations/elevation, selection consistency and
cache invalidation with a genuinely blocked source. Full typecheck/build pass; after the compact
search optimization, the six dedicated tests, server typecheck and build pass again. No new CFD
solve or complete graphics-option matrix was needed for this geometry change.

`_workspace/local-patch-review/product-review.json` qualifies eleven local cords with zero contacts
against the complete project jackets and zero actual cabinet-metal contacts. Their minimum sampled
inside radius/diameter exceeds 2.15; this is generic planning evidence, not a cable-maker rating.
All 1,286 existing non-local network jacket records remain exactly equal to G2ab. The final compact
family ordering also matches all 2,194 physical jacket records from the frozen pre-optimization
planner. One current construction observation is about 5.8 s cold and 0.44 s repeated; it is not a
controlled comparative benchmark or motion FPS acceptance.

The full CLI at `final-clearance.json` retains exit code 2: 2,183 physical cords and 45 remaining
penetrating pairs, down from 85 under the same 2 mm curved sampling/0.2 mm tolerance. A separate
1.5 mm/zero-tolerance whole-project audit has 49 remaining pairs. Neither result establishes whole
routing acceptance. All remaining default pairs involve manager transitions/vertical managers or
legacy tails; joined local cords have no contacts. Roof overflow is zero and bend continuity passes.

The actual Electron/Normal Godot handoff passes and closes at
`handoff/2026-11-16T16-32-42-090Z/`, with source SHA256
`d26738406d70ffe08050979e245ceb664371cde497d56277d42e85dda58b5ad2`, 8,719 imported instances,
eleven reserved local cords and zero local-route failures. Two High/Forward+ views on Radeon 8060S
at 2158 x 944 pass source/camera/geometry/image checks. An unchanged prior GLB is also captured at
the identical service-rack camera, and the B-rack comparison reuses the earlier identical camera.
Normal and all High images were inspected. Captures preceded the final search-order optimization;
the exact complete-jacket conservation check above establishes unchanged captured geometry.
Native sources, lighting, materials, display and texture settings are unchanged. Texture preparation
timings are retained separately. `comparison.html` displays untouched PNGs; page loading/layout was
checked. `completed-verification.json` records source/native/planner/image hashes and these scopes.

Two shared-cage connections, 45 unlocated ends, fourteen requested-100G/declared-10G conflicts and
continuous upstream collection remain open. Dense parallel dressing still looks overly uniform and
needs practical support/asset/material work. The existing seven Texture RID shutdown warnings
persist. Full G2/G6/G7, original-video equivalence, performance, Mac and release acceptance remain
open; the active Godot objective has not been marked complete.

## G2ad — separate collectors for unresolved local branches (2026-11-17 KST)

The remaining contacts came from two unresolved local UP leads meeting at the same provisional
manager point. Their common peer cage was already represented by an overhead lead; changing its
representative was not the solution. Pair classification is now available before geometry packing.
Supported network grids route those two source leads to separate, explicitly unbound cabinet
collectors. The shared-cage connection failures and original logical endpoints remain unresolved.
No physical breakout map or completed peer connection is invented.

Both source leads keep their original 9 mm jacket diameter and exact source sockets. Their reviewed
lengths increase from about 0.451/0.434 m to 0.829/0.787 m; removing or shortening a failed wire did
not produce the clearance pass. Thicker jackets reserve additional fan depth, while thinner ones
retain the former spacing to clear front frame members. Roof reservation uses the complete allocated
side grid, so external-route availability no longer changes an unbound collector when a rack rotates.
The first roof point exactly reuses the adjoining service endpoint.

`_workspace/shared-cage-review/product-review.json` verifies all 2,183 located cabinet cords at
1.5 mm curved sampling and zero penetration tolerance: zero sampled contacts and continuous bends.
The 1,297 located cords in four populated network racks also clear actual body/rail/blanking/shell/
roof-entry triangles with the conservative curve bound. Empty/unlocated interfaces are outside this
metal qualification. All 2,194 source-cage inventory records retain addresses, sockets and radii;
886 non-network jacket geometry records are exactly unchanged.

The default 2 mm/0.2 mm CLI also reports zero sampled contacts, down from 45, with zero roof/service/
manager overflow. `--require-clear` still exits 2: two logical shared-cage connections and 45 unlocated
ends are unfinished. Fourteen requested-100G/declared-10G conflicts also remain explicit. Geometric
clearance does not qualify continuous upstream trunks, supports, connector compatibility, cable-maker
limits or a complete installed harness.

Twenty-one scoped tests pass across network grids, joined local cords, the existing local builder
and four new unresolved-collector cases. Coverage includes strict whole-cabinet-cord separation,
actual metal, inventory/identity/thickness, distinct unbound endpoints, rotations/elevation and visible
low-headroom failures. Full typecheck/build pass; the final roof-reservation correction is covered by
the final sixteen-test grid/local/collector run, server typecheck and build. No numerical CFD or full
graphics-option matrix was rerun for this visual-routing change.

Exports include unresolved collector records with source port, connection keys, reason and unbound
handoff. Godot validates identity, count, status and unique connection keys before import, preserves
older files without these additive records and displays the pending-end warning. Twenty new native
contract checks and eleven existing speed-issue checks pass. A claimed verified handoff or malformed
record is rejected rather than hiding the warning.

The actual Electron/Normal Godot handoff passes and closes at
`handoff/2026-11-16T17-24-16-660Z/`, with source SHA256
`ffccd324603523e08088c910e9eb7b7ce738fbc1158fd987d0802c683fd7c7fb`, 8,719 imported instances,
1,286 network grid routes, eleven reserved joined local cords and two unresolved collectors.
Metadata and ready-state records agree. The actual Normal image visibly shows two unverified cable
ends alongside the fourteen speed conflicts. The same source passes two High/Forward+ captures on
Radeon 8060S at 2158 x 944. The prior GLB is also rendered by the current native code at the identical
upper-spine camera. All images were inspected; the close roof view still exposes unbound upstream
ends. The existing Texture RID shutdown warning remains.

One OpenGL Compatibility capture on the same current GLB also passes output/source/geometry and
pending-end checks. It correctly uses ambient GI without SDFGI/SSAO/SSIL/SSR/glow. The image was
inspected: shading is materially flatter and some jackets are more saturated than High. This is
functional fallback evidence, not equivalent-fidelity acceptance or a complete options matrix.

`comparison.html` uses untouched native PNGs. The source/hash/strict-failure evidence is retained in
`completed-verification.json`. Practical supports, continuous upstream collection, missing interfaces,
realistic asset/material precision and less uniform cable dressing still need work. Original-video
equivalence, motion performance, Mac/release and full G2/G6/G7 remain open; the goal stays active.

## G2ae — reusable pluggable exteriors and lit materials (2026-11-17 KST)

The shared original connector generator now bevels exposed shells and polymer housings, uses a
chamfered open pull bail, and gives strain relief a smooth taper with three recessed moulding grooves.
Boots retain the nominal taper envelope, jacket radius and axial exit. Existing socket coordinates,
insertion depth, logical addresses and installed cage counts are unchanged. Eight RJ45 contacts have
a separate metal finish. Unknown attachments remain empty instead of receiving inferred optics.
`generic-pluggable/2` metadata identifies these generic assets in the exported hardware batches.

The project, selected-lead renderer and reference aisle share opaque, lit PBR connector materials.
Dark handles no longer use an unlit material; polymer and metal reuse existing physical-scale normal
and roughness maps. Cable role colours remain configurable through the existing hall palette. These
are original generic exteriors, not certified mechanical models or exact Dell/Supermicro parts.
The [OSFP MSA specification](https://osfpmsa.org/assets/pdf/OSFP_Module_Specification_Rev5_1.pdf)
and [NVIDIA's connector overview](https://docs.nvidia.com/networking/display/400g100gpam4ovdev/Transceivers-and-Fiber-Details-100G-PAM4)
inform the distinction between external module/connector variants. They do not establish a fitted
module SKU, finned/flat-top choice or breakout assembly for the current project.

Twenty-seven scoped tests pass: twenty-two exterior/hardware/panel checks and five reference-aisle
checks. They cover mating dimensions, boot exit/radius and finite data for six attachment/form
variants; an actual ray passes through the bail opening and hits its edge; unknowns stay empty;
PBR maps are shared; four rotations and one thousand ports retain template sharing. Air/DLC reference
dressing still uses its actual catalog sockets. Full typecheck/build pass. No numerical CFD or full
render-options matrix was repeated for this exterior-only change.

The actual Electron/Normal Godot handoff passes and closes at
`_workspace/pluggable-exterior-review/handoff/2026-11-16T18-09-49-076Z/`, source SHA256
`cf95f4d1b9f312ffa4df90e9bb1d2f38694745cd8d7dd5f57522ed09ab651e7a`.
`asset-audit.json` compares the prior and current real GLBs: all 2,137 non-connector meshes retain
their exact geometry bytes, transforms and mesh metadata, including 68 physical-cable buckets,
2,194 source jackets and 2,183 cabinet cords. Coverage and unresolved diagnostics are retained.
The existing strict cable/metal evidence is reused for these unchanged jackets; this is not a new
whole-harness clearance or CFD run. All 22 previously recorded native source hashes are unchanged.

Six controlled High/Forward+ captures on Radeon 8060S compare the same before/after cameras at
2158 x 944: an installed QSFP integrated lead, a rear host RJ45 and the wider service-spine view.
The actual project contains no detachable optical modules; OSFP and detachable SFP/LC/MPO variants
have unit coverage here, not installed-project image acceptance. The Normal output and close pairs
were inspected: rounded housings/boots and the lit bail improve close detail. The wider view remains
limited by generic assets, very uniform pipe-like cable dressing and unfinished upstream collection.
This milestone does not establish photorealism or equivalence to the original videos.

Source instances remain 8,719. Opaque polymer permits more native batching: rendered mesh nodes
change from 1,986 to 1,559, with 490 to 501 MultiMesh batches. Weighted source triangles increase
from 13,459,558 to 15,198,486 (about 13%); this is a geometry cost, not measured frame-time evidence.
Source images/materials remain 100/625 and GLB size increases by 448,332 bytes. Existing texture
shutdown warnings persist. Missing interfaces, two unverified branches, fourteen speed conflicts,
upstream continuity/supports, original-video comparison, motion FPS, Mac/release and full G2/G6/G7
remain open. The Godot goal remains active. Validation scoping is recorded in
`docs/guides/GRAPHICS-VALIDATION.ko.md`; server changes do not require repeating every prior test.

## G2af — network sidewall retention and manager interference (2026-11-17 KST)

Inspecting support geometry exposed a gap in the previous mounting audit: its supplied surfaces did
not include the old `manager` component. A fresh check of that component in the actual populated
service-spine cabinet finds 177 penetrating cords. That is one inspected cabinet, not a project-wide
total. The old corner bars and repeated fingers occupied the reserved EIA network side grid.

Supported EIA network cabinets now use generic sidewall retention around the actual occupied
straight manager stems. Fixed corner manager geometry is removed for those cabinets. The existing
sidewall remains, with two anchor plates/fasteners per band. Other cabinet profiles retain their
management geometry and are outside this correction. Retention bands are original visual assets;
the role of cable containment is informed by the [Panduit retainer documentation](https://www.panduit.com/en/products/cabinets-thermal-management-racks-enclosures/cable-managers/cable-manager-accessories/p205000.html).
Their dimensions, material and attachment do not claim OEM equivalence or a rated hardware assembly.

The common generator derives the band envelope from the actual straight stems. It rejects any
proposed band, anchor or fastener box intersecting conservative full-cord hull bounds. Cubics and
quadratics use de Casteljau subdivisions; relaxed leads retain their sag bound. Malformed geometry
stays unsupported. No source point, jacket, cable radius or route is changed to accommodate a band.
Current accepted geometry is eight upper bands in four populated network racks. Eighteen nominal
intermediate planes remain rejected and explicit in `aidc.cable-supports/1`. A private 64-piece versus
8-piece Bezier-hull probe gives the same plan; this does not prove every rejected plane impossible.
The arrangement is partial retention, without support spacing/load or complete harness acceptance.

Seven focused support tests pass: immutable inputs and attached finite geometry, actual full-cord
capsules versus support triangles, four orientations/elevation, obstructed and malformed inputs,
unrelated cabinet preservation, and stable cabinet context when selecting one connection. Six
existing port-hardware tests also pass. Full typecheck/build pass; final web typecheck/build pass
after the malformed-input guard. No numerical CFD or jacket-to-jacket/options matrix was repeated.

`_workspace/cable-support-review/product-review.json` checks all 1,297 located cords in four
populated network cabinets against actual frame/shell/body/mounting/blanking and new retention
triangles, including conservative 25 micrometre curve/radius bounds: zero penetrating cords. Empty
or unlocated interfaces are outside that qualification. Original jacket-to-jacket evidence is reused
for unchanged paths. The former GPU cabinet managers and connector-to-connector fit are not covered.

The actual Electron/Normal Godot handoff passes and closes at
`handoff/2026-11-16T18-38-34-158Z/`, source SHA256
`a3f3ae0ea2d228080fd298f918bf01ba1e669e5b76ae549720d38e5eea745095`.
`export-review.json` compares actual before/after GLBs. All 8,713 other source meshes preserve
geometry, world transforms and instance metadata. Exactly six removed meshes match the former
network manager recipe, and twelve new support meshes are added. All 68 cable buckets, their
2,194 jackets/2,183 cords and routing diagnostics match exactly. No numerical field was re-solved.

Four controlled High/Forward+ captures on Radeon 8060S at 2158 x 944 compare the old and new
sources at the same wider service-spine and close sidewall camera. The Normal output, close pair
and current wider view were inspected: a band now encloses the actual bundle with a visible sidewall
fastener instead of an oversized unrelated corner protrusion. The wider view retains very uniform
pipe-like dressing and unfinished upstream collection; this does not establish photoreal equivalence.
Source instances change from 8,719 to 8,725, weighted source triangles from 15,198,486 to 15,169,622,
and GLB size decreases by 2,225,400 bytes. These counts are not frame-time measurements. The
existing Texture RID shutdown warning remains.

Intermediate support placement needs actual candidate review and/or routing space reserved for
hardware. Full continuous upstream collection, missing interfaces, two unverified shared branches,
fourteen speed conflicts, broader assets, original-video comparison, motion FPS, Mac/release and
full G2/G6/G7 remain open. The active Godot objective is not complete.

## G2ag — continuous retention-height intervals and flush feet (2026-11-17 KST)

The previous support planner started at `points[3]`, a bookkeeping endpoint 25 mm into the actual
straight vertical service segment. This omitted valid initial stem portions. It also tested only seven
height offsets. A private 1 mm scan of the old stem definition still gives eight bands and eighteen
rejections; correcting the stem definition gives fourteen with the old offsets and twenty-three with
the fine scan. The physical cable curves are unchanged throughout these experiments.

`sidewall-retention-bands/2` now reads the contiguous terminal vertical service chain, including
equivalent split segments. It partitions the height window at stem-entry/exit events, subtracts
conservative blocked intervals for band/foot/head footprints, and chooses the nearest free height.
A 50 micrometre extra reserve covers conversion to float mesh positions. This is a local placement
policy with a minimum spacing; it is not a global support optimization or manufacturer spacing rule.
The exported record adds `nominalHeightM`, `terminal-vertical-chain` and `free-plane-intervals/1`.

The generic anchor foot now has a real circular through opening and a flush conical fastener head.
Its former protruding head occupied outer cable-column space. The revised original exterior fills
the opening without projecting beyond the foot face into that column. No ISO/DIN, OEM fit, shank
inventory, material-strength or rated mounting stack is claimed.

The actual project now fits twenty-five bands instead of eight. Seventeen formerly rejected nominal
positions are recovered; one remains explicit at eq-du01-b-net1, left/front, nominal height 1.86 m.
That rejection is under the current window/spacing/hull policy, not proof that every other assembly
is impossible. No jacket, source socket, radius, cable route or logical address is moved or hidden.

Ten unique support cases pass across the focused runs. The new cases verify a narrow free interval
missed by coarse sampling, invariance when a straight service segment is split, an actual ray through
the foot opening and a flush visible head. The head assertion uses a 1 micrometre mesh tolerance,
below the 50 micrometre layout reserve, to account for Float32 world positions. Existing cases retain
actual cord/triangle checks, rotations/elevation, immutable data, blocked/malformed inputs and selected
connection context. Web typecheck/build pass. Numerical CFD, the full render-options matrix and
unchanged jacket-to-jacket checks were not repeated.

`_workspace/support-planes-review/product-review.json` verifies all 1,297 located network cabinet
cords against actual frame/shell/body/mounting/blanking and revised support triangles: zero contacts,
with the conservative 25 micrometre cable-curve bound. The actual Electron/Normal Godot handoff
passes and closes at `handoff/2026-11-16T19-06-04-707Z/`, source SHA256
`9afa87a9c88f8ad6f7aa30a334932b463864bb7dda46612d134a23402ceb214d`.
`export-review.json` compares actual prior/current GLBs: all 8,713 other source mesh instances retain
their geometry, world transforms and instance metadata; all 68 cable buckets and diagnostics match.
Only the twelve grouped support meshes and support metadata change. Source instances, native mesh
nodes and MultiMesh batches remain 8,725 / 1,565 / 501. Weighted triangles increase from 15,169,622
to 15,183,290 and GLB size increases by 1,312,824 bytes. These are not motion-FPS measurements.

Four High/Forward+ captures on Radeon 8060S at 2158 x 944 compare the same old/new wider camera
and a middle-foot macro inspection camera. The Normal image, close pair and current wider view
were inspected. The new middle band/sidewall attachment is visible where the old source had none.
The macro also exposes the still overly smooth, uniform jacket appearance; wider assets and
upstream collection remain below the intended reference fidelity. No source geometry is hidden for
these inspection captures. The existing seven Texture RID shutdown warnings remain.

The remaining nominal support plane, former GPU manager clearance, continuous upstream harness,
missing interfaces, two unresolved branches, fourteen speed conflicts, jacket/other asset realism,
original-video comparison, motion performance, Mac/release and full G2/G6/G7 remain open. The full
Godot objective stays active; twenty-five generic supports do not complete it.

## G2ah — metric jacket UVs and shared polymer finish (2026-11-17 KST)

Physical jackets previously used a plain constant-roughness material and normalized tube UVs, so a
texture would stretch over a whole cable regardless of length. `generic-jacket-micrograin/1` adds an
original shallow polymer finish with periodic roughness and normal maps. An 8 mm nominal tile uses
short irregular marks rather than coherent decorative stripe bands. It is a generic generated finish,
not a manufacturer surface scan, material specification or displaced geometry.

Tube UVs now follow measured centreline chords axially and whole texture periods circumferentially.
The seam therefore repeats consistently; circumference scale is quantized to the nearest whole wrap.
Moulded boots use local metric planar UVs. Project jackets, boots, representative tray bundles and
the reference aisle share the two cached maps. Hall role colours remain the material base colours;
physical output is opaque and non-emissive. Existing selection emphasis remains separate. Light-line
output keeps its existing representation. The reference-aisle asset revision is 11.

Nineteen focused cases pass across the new surface, existing brushed finish, pluggable exteriors and
air/liquid reference tests. The optimized seven surface cases also pass separately. Coverage includes
exact position/normal/index conservation, physical axial scale, whole seam wraps, curved sampling,
rigid transforms, local boot UVs, shared role-independent maps, packed ORM/shallow normal conventions,
repeat seams and strength at both 512/1024 resolutions. Web typecheck/build pass. No numerical CFD,
whole-harness clearance or full rendering-options matrix was repeated for this surface-only change.

The actual Electron/Normal Godot handoff passes and closes at
`_workspace/jacket-surface-review/handoff/2026-11-16T19-39-52-885Z/`, source SHA256
`0b34d36c76bc9d68e27ea9dd57163843ee8ea123673629cf1a173ec2d8c69ae7`.
`export-review.json` proves that all 8,725 source mesh instances retain exact position/normal/index
payloads, world transforms, per-instance metadata and base colours. UV changes occur only in 2,265
jacket/boot instances with the new surface metadata. Seventeen materials use the shared finish;
every unrelated material binding resolves identically. All 100 existing image payloads remain exact
and two shared images are added. All 68 physical-cable records and routing diagnostics match.
The prior physical clearance evidence is reused for these unchanged shapes, not silently refreshed.

Native instances/nodes/MultiMesh batches/weighted triangles remain 8,725 / 1,565 / 501 / 15,183,290.
Normal/roughness-mapped materials increase from 489 to 496. GLB size increases by 5,210,720 bytes.
These counts do not establish frame time or VRAM acceptance. Same-source prior High pixels are
reused without editing after confirming unchanged native source hashes. Two current High/Forward+
captures on Radeon 8060S at 2158 x 944 use the identical macro and wider cameras. Camera/display,
AA, LOD, tone, lighting/GI requests and effects settings match. The Normal output and paired views
were inspected. Under the existing light, visible surface changes are subtle; the still eight-sided
cross sections and uniform cable arrangement remain visible limitations.

Current presentation exports also pass for both air and liquid six-rack reference aisles. Two native
High views per profile, at 2010 x 930, show the aisle and server exterior and were inspected. These
are current reference-output checks, not isolated before/after reference comparisons or exact OEM
asset acceptance. The representative reference dressing still uses its own simpler routing and
needs improvement. The existing Texture RID shutdown warnings persist.

The source geometry contains 2,273,392 physical-jacket triangles at the current radial sampling.
Improving silhouettes and matching a higher detail budget to native LOD/quality settings remains
separate work. One nominal support plane, GPU manager clearance, upstream continuity, missing
interfaces, two unresolved branches, fourteen speed conflicts, broader assets/lighting, original-video
comparison, motion performance, Mac/release and full G2/G6/G7 remain open. The full Godot objective
is still active; physically scaled textures alone do not establish photoreal or Omniverse equivalence.

## G2ai — refined jacket cross sections and native detail budgets (2026-11-17 KST)

The shared jacket generator now uses nested 8/16-sided cross sections for ordinary/detailed
geometry. Existing centreline samples, nominal radii and old ring vertices/normals/UVs remain.
The additional angular samples reduce circumferential chord sagitta to about one quarter at the
same radius. This is geometric approximation error, not a measured improvement in image realism.
Project jackets, representative tray strands and reference dressing use the common detail policy;
the reference asset revision is 12. Godot snapshots retain the detailed source. Existing production
Normal/High LOD thresholds of 2/1 pixels and the full-detail override work on that source without
re-exporting. Ordinary web geometry retains its eight-sided budget.

Twenty focused cases pass: detail2, surface7, rack-port-hardware6 and reference-aisle5. They cover
nested attributes, unchanged circular bounds/path/supports, curved and transformed geometry,
reduced silhouette chord error, integration and current reference construction. Web typecheck/build
pass. No numerical CFD, full options matrix or whole-harness clearance solve was repeated. The
prior clearance evidence uses the nominal centreline/radius, not the old eight-sided polygon, and
those physical inputs remain unchanged. No new mechanical or full-harness acceptance is implied.

Actual Electron/Normal Godot handoff passes/closes at `_workspace/cable-detail-review/handoff/
2026-11-16T20-15-10-290Z/`, source SHA256
`a03d989ed0a0cf1d6b6c7244db76c6d8cc9af473c6eb5bc895c6cf33c15d9359`.
`export-review.json` proves all 8,725 source instances retain world transforms and routing metadata.
Only 71 jacket/tray instances refine; 8,654 other geometries remain exact. Every old ring position,
normal and UV is retained in the refined meshes; all material/image payloads remain exact. All 68
physical bucket records and routing diagnostics match. Triangles increase from 15,183,290 to
18,467,482, including representative tray strands; source size grows by 86,011,664 bytes. Nodes and
MultiMesh batches stay 1,565/501. Larger source/loading/buffer memory is a real tradeoff.

`native-review.json` checks unchanged native source hashes, reuses the exact prior High pixels and
captures current High at the same wider/macro cameras on Radeon 8060S, Forward+/Vulkan, 2158x944.
The stationary source camera also checks the existing production quality/detail controls. Three
post-warmup visible-primitive counters agree per mode: Normal adaptive 7,547,158, High adaptive
9,218,680, High full 18,466,048. These are renderer counters, not whole-source triangle counts,
frame time, moving FPS or VRAM acceptance. The profile-transition inspection emits 14 Texture RID
shutdown warnings; earlier single-profile inspections emitted seven. Resource cleanup remains open.

The current Normal output, paired views and quality images were visually inspected. Angular
approximation improves, but the room-wide change is small; uniform dressing, upper collection and
broader asset/lighting fidelity remain stronger visual gaps. Air/liquid reference construction is
covered by the focused cases; no fresh isolated reference-image comparison is claimed this step.
Existing missing interfaces, unresolved branches/speed conflicts, support/GPU-manager questions,
original-video comparison, motion performance, Mac/release and full G2/G6/G7 remain open.
The full Godot objective stays active; finer cross sections do not establish Omniverse equivalence.

## G2aj — shared reference routing and sidewall GPU managers (2026-11-17 KST)

Reference patching no longer assigns depth lanes with port-index modulo rules or draws its own
independent diagonal leads. `rackCableLeadSeed` is extracted from the existing core view builder,
and `referenceRackCablePlan` feeds catalog sockets into the same `physicalRackJackets` service and
roof packing used by project views. Both air/liquid stacks retain their node heights, cage counts,
socket positions, terminations, role colours and sixteen-sided detail. Reference asset revision is 13.
The reference tray and planning ceiling share a 2.70 m datum; cabinet collectors stop below it.
`aidcReferencePatching` explicitly records that every upstream collector remains unbound. The
generic optical/copper population is an illustration, not an installed schedule or breakout map.

The initial shared-route probe exposed interference with the old GPU manager fingers in the air
example. GPU backbones now sit against the inside sidewall, 9.5 mm farther outward, with 12 mm
tabs instead of 25 mm fingers reaching across the inner return. Bars/tabs remain present and their
count is unchanged. This is generic exterior hardware, not an OEM mounting/load specification.
Network and other cabinet manager policies are unchanged; no jacket diameter/tolerance is reduced.

Thirteen focused cases pass across reference construction, patching and port hardware. The two
patching cases also pass after adding coolant surfaces to their future regression scope. Web
typecheck/build pass. Exact pre/post core comparisons retain all 3,479 actual project groups in two
halls. Current surface checks cover 390 located GPU cords in all six populated project GPU racks,
plus 104 liquid and 52 air representative cords. Cabinet/body/mounting/blanking/manager contacts
are zero. A separate coolant-surface check also finds zero electrical-cord contacts in those six
project racks and the liquid reference; the air example has no coolant surfaces. Reference pair
checks at 1.5 mm sampling/zero penetration tolerance and tangent-join checks pass. These scopes
exclude connector mating, solid-volume containment, support loads, manufacturer bend limits and
upstream continuity. Numerical CFD and the full rendering-options matrix were not repeated.

Actual Electron/Normal Godot handoff passes and closes under `_workspace/reference-dressing-review/
handoff/2026-11-16T20-40-34-689Z/`, source SHA256
`670697048d601139ed97820f823de6b1f403bada691c0c7447468bc8872c9b18`.
The actual-source audit changes only six GPU manager meshes; 8,719 other instances, all 68 physical
cable buckets, diagnostics, materials and 102 image payloads remain exact. Source triangles/nodes/
MultiMesh batches stay 18,467,482 / 1,565 / 501; GLB size stays 490,264,956 bytes.

Fresh before/after reference sources both use the current sixteen-sided detail, isolating this step
from G2ai. Each changes six manager and 24 jacket meshes; pluggable hardware, other assets, all 33
image payloads and camera recipes remain exact. Four same-camera High/Forward+/Vulkan pairs on
Radeon 8060S at 2010x930 show air/liquid fronts and rears. They and the current Normal app output
were inspected. Front leads now return in coherent side shelves instead of diagonally fanning
across adjacent tiers. Rear service loops remain generic and somewhat uniform. The larger path
construction raises reference triangles from 5,192,696 to 5,559,608 (liquid) and from 7,472,456 to
7,648,712 (air); this is not a motion-FPS comparison. Single-profile shutdown still reports seven
Texture RIDs; the prior profile-transition/resource-cleanup question remains open.

GPU surface clearance is established for the six current project racks and these examples, not
every future catalog configuration. Unbound upper harnesses, support coverage, missing interfaces,
unresolved branches/speed conflicts, finer asset/lighting realism, original-video comparison, moving
performance, Mac/release and full G2/G6/G7 remain open. The full Godot objective remains active.

## G2ak — registered tray backbones and sampled jackets (2026-11-17 KST)

Representative overhead runs now follow the registered hall-local tray graph instead of choosing
row/main elevations independently. `TrayRouteNetwork` splits 3D T/cross/collinear joints with a
1 micrometre centreline tolerance, respects width and service carries, and joins different tiers
only through explicit drops. Intakes use horizontal trays above the endpoint within a default
1.25 m plan reach. Continuous lane normals and bounded mitres avoid a large offset at a nearly
straight oblique joint. These are routing corridors, not certified fittings or installed capacity.

The old seven enlarged surrogate strands are replaced by up to 32 detailed/eight ordinary web
jackets with shared generic optical/copper diameters. Layout uses the detailed envelope in both
quality modes; changing quality changes the samples/tessellation, not the route. Existing PBR and
metric UVs are reused. The `aidc.tray-routing/1` source record and Godot state distinguish samples
from installed count and explicitly retain unbound cabinet collectors and remote breakouts.
For the current hall, 51 of 56 representative paths find registered corridors. Two disconnected
routes and three missing start intakes retain their schematic geometry; the native HUD warns
about all five. No invented tray or breakout removes those failures.

The scope is deliberately narrower than a complete upper physical harness. An exploratory binding
inventory finds 190 one-to-one logical rows and 1,514 same-hall inter-rack rows touching a shared
cage; it does not bind those rows to end-to-end physical cords. Existing 45 unlocated endpoints,
two local shared-cage collectors, 14 speed conflicts and the inconsistent core OOB speed constant
remain. Tray fitting/metal clearance, mutual packing, support coverage and physical continuity
are still open. Visible cut ends and generic service loops remain visual limitations.

Thirty-three unique focused cases pass across tray-routing8, tray-cable-view3,
pluggable-exterior4, rack-port-hardware6 and native-view12; eighteen Godot contract checks pass.
Web typecheck/build pass. No numerical CFD, whole-harness clearance or full options matrix is
repeated. Exact core comparisons retain all 3,479 actual project groups. The actual GLB audit
changes only three representative overhead role meshes: 8,722 other instances, all 68 physical
cabinet cable buckets, world transforms, diagnostics, materials and 102 image payloads are exact.
This justifies reusing their prior evidence without claiming a new overhead clearance pass.

The first actual app handoff generated/rendered a valid scene but the inspection connection
failed when duplicated binary request bodies exceeded its pending-data limit. That run is
preserved as failed under `_workspace/upper-harness-review/handoff/2026-11-16T21-32-40-926Z/`.
Native scene/field uploads now send the existing 4 MiB chunks as binary Blobs. A loopback probe
receives identical lengths/hashes while the inspector omits the Blob payload; no upload limits,
bytes, quality or server protocol are reduced. The final actual Electron/Normal Godot handoff
passes and closes at `handoff/2026-11-16T21-50-16-213Z/`, source SHA256
`a53aa5e6ae35614f246be3a0728afa469d62b8ef4fe950cf380271ca073c762f`.

Four unedited same-camera before/after PNGs show two upper-tray views in High/Forward+/Vulkan
on Radeon 8060S at 2158x944. Camera/effect/display/AA/LOD settings match. Twenty native source
files remain unchanged; the viewer and contract add the routing summary/warnings. The scene's
instances/nodes/MultiMesh batches stay 8,725 / 1,565 / 501. Triangles grow from 18,467,482 to
20,579,258 and GLB size from 490,264,956 to 551,824,444 bytes. Smaller individual jackets and
registered backbone positioning are visible; most cables now sit below the side rail in these
views. This does not establish overhead collision freedom or a room-wide photorealism gain.
The larger source/load/buffer cost remains a tradeoff; stationary images do not measure FPS/VRAM.
The existing seven Texture RID shutdown warnings remain. Original-video comparison, broader
asset/lighting fidelity, moving performance, Mac/release and full G2/G6/G7 remain open. The full
Godot objective remains active; Omniverse equivalence is not established.

## G2al — tray intakes, riser facing and landing openings (2026-11-17 KST)

The one-to-one upper-binding investigation identified 190 logical pairs with registered graph
routes, but a direct candidate hit tray/drop metal on 189 of them. This is evidence against treating
a graph path as an installed cable. The multi-cable binding prototype remains private and unshipped.
No breakout is invented. Current representative trunks retain their explicit unbound scope.

External intakes now rise above a side rail before entering; interior intakes retain tangent-
continuous cubics. Short/shared attachments avoid a descend/reverse hairpin. The ceiling check
includes the Bezier control hull and sample envelope, not just the graph centreline. A registered
vertical ladder faces its signed lowest horizontal approach instead of a global-axis assumption.
At registered riser landings, rungs within 0.16 m either side are omitted while side channels and
planning envelopes remain. These are generic openings, not an engineered fitting/load approval.

Nine focused cases pass, including four signed directions with actual surface/bounds checks.
Web typecheck/build pass. Actual project delivery passes and closes under
`_workspace/upper-continuity-review/handoff/2026-11-16T22-30-29-635Z/`, source SHA256
`341109b9abc071d24f91dac781bc9a1c9cfaee7b8e33d209cf6a09f7fa40e15f`.
Five High Forward+/Vulkan images at 2158x944 were inspected: two prior matched upper-tray poses
and the actual 1.7 m GPU aisle, rack front and rear. All 22 native source hashes and prior rendering
controls match. The larger visible entry loops are still generic/unretained; no room-wide realism
or moving-performance acceptance is claimed.

Actual-source conservation changes four meshes: infrastructure-tray and three representative role
meshes. The other 8,721 instances, all 68 physical cabinet buckets, supports, body/ports, world
transforms, materials/images and existing diagnostics are exact. Source triangles are 19,953,866;
instances/nodes/MultiMesh batches remain 8,725 / 1,565 / 501. No numerical CFD or whole-harness
clearance rerun is implied. A conservative bundle-envelope audit still reports contact on 43 of
51 registered representative paths, versus 49 before; five schematic fallbacks remain. Tight local
curvature, full continuity/packing/supports and fitting accuracy remain limitations rather than
passing installation evidence. This milestone completes the bounded intake/landing change, not
the complete physical harness. Review-build delivery now follows `GODOT-DELIVERY.ko.md`; the full
objective and unverified original-video comparison remain active.

## G7a — current review materials and blocked Windows portable launch (2026-11-17 KST)

The bounded review build uses application commit `b4934e5`. Its Windows portable archive is
259,609,183 bytes, SHA256 `3e616977104b549ae7babe226e7e0f8eff5156b1b2fddd48e38196668f9a8fc6`.
All 74 packaged web files and 22 native source files match the checked implementation. The bundled
Godot binary and notices match the recorded engine manifest. These are build-provenance checks,
not packaged execution acceptance. This PC's Windows Application Control rejects the branded
executable before startup; Code Integrity event3077 records the denial. No policy settings were
changed and no renamed/unbranded packaged payload was used to evade the block. The signing or
approved deployment path was requested from the user; portable execution remains unverified.

The existing repository development workflow does run. A fresh current baseline is solved by the
actual app worker, delivered to Godot, rendered with GPU compute particles and closed correctly:
`_workspace/delivery-review/development-baseline/2026-11-16T22-47-59-188Z/`.
The field-bearing source SHA256 is
`2f960aba56030180109115aff34a82fdcf9de9dc178025235bfea62218146905`.
Its six numerical array hashes match the earlier baseline exactly. The input digest changes from
`39b4f21e...` to `d8643b3f...` because two captured catalog uplinkPortGbps properties were added;
the change is preserved in the identity rather than hidden. All five current what-if prepared
grids/masks/boundaries/heat sources/coolers/options equal the recorded cases, and thermal/worker/
experiment code is unchanged since `a5dab84`. No five-case solve is repeated. Their historical
numeric evidence is reused; current selection/transfer of every alternative is not claimed anew.

Current Normal and High walks use that same scene/field, 4,000 live GPU particles, 1.7m capsule
navigation and two routes on Radeon8060S at 2158x944. Mean/p95 wall frame intervals are
18.22/25.30ms and 30.61/34.29ms in Normal, 73.59/92.05ms and 77.43/104.92ms in High.
These include trace overhead; PNG checkpoint writes are excluded. Normal is the practical start
on this PC. This evidence does not imply arbitrary-facility or other-GPU 60fps acceptance.

An actual Normal Godot movie retains 241 lossless source frames, an 8.033s encoded MP4, fixed30fps
simulation, camera/collision/field invariants and decoded-frame checks. The movie SHA256 is
`62b3f204dfe1ceeb293c04b176b794dda909f1e394e7a49166c188a335ffcb24`.
This offline output cadence is distinct from measured real-time performance. The decoded middle
frame and the complete review-page preview were visually inspected.

`_workspace/delivery-review/review.html` is a standalone review page with embedded media, eight
view choices, current front/rear/aisle/upper views, reused air-reference views, Normal/High frames,
the current movie, source attribution and explicit limits. Thirteen source PNGs are hash-recorded.
All view choices/media load, video metadata, desktop/narrow overflow and page errors are checked.
The project companion changes only root id/name to protect existing projects. The quick guide is
`docs/guides/GODOT-REVIEW.ko.md`. The related NVIDIA clip supports a qualitative comparison only:
different hardware/viewpoints/render settings and unverified original YouTube playback prevent an
equivalence claim. Generic asset/material repetition, upper harness continuity/supports, declared
routing/speed diagnostics, shutdown warnings and Mac execution remain limitations. This is review
material delivery; full G2/G6/G7 and the original goal are not marked complete.

## G2am — formed rear cassettes and cooling-family separation (2026-11-17 KST)

The user selected one additional large visual improvement and asked whether air/DLC
features were mixed. The bounded item is the server rear exterior. DLC gets two sealed,
recessed GPU covers with formed returns and a localized auxiliary vent strip around its
existing two small fans. Air gets six individual fan cassettes with open circular mouths
and physical wire guards, plus four recessed vented riser covers. No server interior,
new port/PSU inventory, moved GPU/NIC/host tier, or changed cooling capacity is inferred.
Matching body apertures make the recess/vents real; nested fan holes are excluded.
Reference asset revision is 14. Reference 4U DLC / 10U air heights are catalog examples,
not universal rules. The actual six GPU racks retain 30 DLC nodes at 6OU / 0.288 m,
with two existing coolant hoses each. Air GPU templates have no coolant QDs/hoses;
a rear-door liquid recovery ratio cannot override explicit air accelerator cooling.

Four focused files / 33 tests PASS, selected UV/manager tests 3 PASS (14 not selected),
full typecheck and web build PASS. The UV helper now preserves its concrete geometry
type; one optional test fixture field has an explicit presence guard. No runtime cable
geometry is changed by those type fixes. Actual current app Normal handoff PASS with
source `01a2556b33809ddb03540754b91fa68dcf823682be300ba4d64cff69bd11f0f7`;
no CFD solve. Two matched before/after reference High rear renders and one matched
current-project High rear render PASS on Radeon 8060S / Forward+ / Vulkan. All 22
native renderer source hashes and matched camera/effect controls are retained.

`_workspace/rear-panel-review/export-audit.json` verifies 8,683 exact existing instances;
30 changed / 54 added / 12 removed are confined to GPU rear parts/body apertures.
Front ports/relief, body away from rear, all 68 physical cable buckets, support/tray
geometry, room/lights, 102 source images and routing diagnostics are unchanged.
Triangles 19,953,866 → 20,063,066 (+0.55%); GLB 533,520,792 → 535,285,600 bytes.
Current reference source hashes: DLC `bd4632234b79d4745ea9e4d803c737d2a92253f6210392509709b78d00012af0`,
air `cfad65ea542bc5a7089e11c493b29f6487446e1cce9d6097a03eafeb070d6840`.
The new standalone comparison and Korean scope guide are linked in
`docs/guides/GODOT-REAR-REVIEW.ko.md`. Older delivery gallery/video/ZIP remain frozen;
they do not contain this follow-up. This completes the one requested visual item,
not Omniverse equivalence, a new FPS/CFD result, installation clearance, signed Windows
package execution, original two-video playback comparison, or Mac validation.

Separately, the pre-follow-up scene `341109b9...` passed an actual OpenGL Compatibility
snapshot with requested High reported as a fallback, unchanged geometry and reduced
ambient/SSAO-off/SSIL-off/SSR-off effects. This is fallback availability evidence, not
Forward+ quality equivalence. See `_workspace/acceptance-review/compatibility/review.json`.

## G2an — retain overhead planning information in the native view (2026-11-17 KST)

User accepts the reference lighting/floor differences, requests an information audit of
upper piping/trays, and requests optional room appearance settings with existing defaults.
Both original YouTube pages now opened/played/searched through normal Edge UI without
MP4 download. Representative scenes were inspected, not continuous frame-accurate full
playback; immediate post-seek screenshots can lag the displayed time. No parity claim.
The earlier blanket original-video access limitation is no longer applicable to this route.

Audit found the source already contains 17 tray polylines, 26 TCS pipe runs with supply/return,
CDU/loop IDs and estimated DN/design flow, 24 fittings, and 12 A/B busways. Merged GLB meshes
lost those individual planning records. Add optional aidc.infrastructure-review/1 plus
strict native validation and a read-only Infrastructure details picker. Geometry and
planning inputs are unchanged; this is not installed connectivity. Current 12 rack-manifold
upstream ends and 5 schematic cable paths remain unverified. See GODOT-INFRASTRUCTURE.ko.md.

Two focused TS tests, 9 headless contract checks, full typecheck/build PASS. Actual repository
Electron -> Normal Godot handoff PASS, source 7c5f977fbea90f0ef1a8d73a699e16ff4f239acaf372a6482e2538bd85ea3173,
_workspace/infrastructure-review/handoff/2026-11-17T00-43-20-626Z/. Export audit PASS:
all 8767 instances, 630 materials, 102 images, world transforms, mesh buffers and routing diagnostics
are exact vs G2am. Only 77464 bytes of read-only planning metadata added (535363064 bytes).
No CFD solve, mechanical redesign or room-style change. Appearance controls remain next.

## G2ao — optional room style with unchanged source defaults (2026-11-17 KST)

Add Room appearance: light gain 0.25–8 (default 1), original/warm/neutral/cool light
colour, original/matte/satin/glossy floor and optional floor tint. Apply is explicit;
Reset restores source defaults. Per-project/hall local settings are validated and
atomically saved; invalid settings fall back without parse errors. CLI capture
ignores personal saved style, while explicit light-gain still takes precedence.
Floor surface overrides clone only floor materials, retain texture maps, preserve
source materials and restore original overrides exactly. Tagged floor nodes keep
their identity through batching. Light settings rebuild resolved lights, update GI
keys; a custom floor signature prevents stale VoxelGI reuse. Probes refresh through
the existing quality path. Scene defaults and engineering/CFD inputs are unchanged.
Information labels now include units and design-estimate status. Further audit:
the current stored tray cableCount is row memberIds.length, not installed cable
count; no fillRatio is defined. Do not present it as actual cable population/fill.

Actual current app Normal handoff PASS, source c81a298ae2f83a9db98904a8bc337e10117db8dde5ac56ed7c183c2827fae184,
_workspace/room-options-review/handoff/2026-11-17T00-56-27-512Z/. Export audit PASS:
only one semantic floor name/tag (+56 bytes); all 8767 mesh buffers, 630 materials,
102 images, world transforms, infrastructure metadata and routing diagnostics exact.
Native default summary has lightGain 1/original colours+finish and floor_override false.
Full typecheck/build PASS. Appearance unit 18 checks PASS; batching identity/world
transforms PASS on actual Vulkan (dummy renderer not accepted). Actual current
project controls 20 checks PASS each Forward+ and OpenGL Compatibility, then final
Forward+ 20 checks PASS after human-readable information labels. Apply, persistence,
profile retention, reset, isolated material changes, geometry/camera/palette and
information picker verified. No CFD field attached/solved and no new FPS claim.
Images are real Godot snapshots, not image edits. Source dimensions/cameras remain.
Guide GODOT-ROOM-OPTIONS.ko.md and standalone room-options-review/review.html link
results. Original two YouTube pages are accessible through approved normal browser
UI and representative scenes inspected; full frame-accurate playback and equivalence
are not claimed. Windows Application Control signing block and Mac verification
remain unresolved; older ZIP/gallery/video are preserved, not relabeled as new code.

The standalone gallery embeds six unchanged native PNGs. Three view selectors,
image zoom, both guide links and desktop/narrow layouts passed a local static check.
Current stored tray tier/carries are absent; displayed planning defaults do not
establish the site's installed tray separation policy.

## G2ap — audit design connections and retain distinct routing identities (2026-11-17 KST)

User requests verification of connection/cable information and explicitly chooses the
current design project rather than a separate as-built equipment/cable schedule.
Add a reusable read-only connectivity review and CLI (`quality:connectivity`) producing
searchable HTML, full JSON and link/tray/coolant/power CSVs. Reconcile point-to-point
schedule legs against bundle quantities, aggregate type totals and BOM. The frozen
project file SHA remains 3b1eaf777495085d02f04a2e506c595e6cf80e6181d85432518f2c26bddcecb4.

Confirmed 1762 active schedule legs (scale-out 752, front-end 370, storage 380, OOB 260),
all four quantity sources agree by cable type. Registered tray routing covers 1730
legs; rack-local 13; schematic 19 belonging to 5 backbone routes. These are design
connection quantities, not installed jacket or breakout-harness procurement counts.
Per-tray membership counts once per link/tray; do not sum tray counts into a total.
Physical cable count/fill stay unknown. Confirmed 60 generic server hoses and 76 power
paths (12 busway, 12 feeder, 52 tapoff); power paths are not PSU-cord quantities.

Found and fixed an identity defect: geometry aggregated by equipment pair and display
fabric label, collapsing storage into identically named front-end runs. Separate by
service/type/speed/tier/cluster, retain all source run IDs for homogeneous merged
bundles, and join rack leads by those IDs. All 380 storage legs now retain routing
identity. Backbone geometry separates from 56 to 72 paths (67 registered, 5 schematic).
Project topology, cable schedule/BOM quantities, room defaults and CFD inputs unchanged.

Still exposed: 14 links at 100Gbps on declared 10Gbps UP ports; 45 unmapped management
endpoints on 19 equipment instances; 1019 shared generic cage positions affect 1516
links with no verified breakout map. This broader cage count is separate from the
two unbound local collector diagnostics. All 12 coolant manifold ends have one
candidate identified by equipment/fitting/run references, but a 0.752–0.826m geometric
gap remains. Nearest-pipe/name matching does not bind them; no fake connectors,
ratings, diameters, fill percentages or actual-installed claims are added.

Validation: 25 focused + 42 additional geometry/rack-cable regression tests PASS;
full typecheck/build PASS. Current Electron -> Normal Godot handoff PASS/closed,
scene a65676fe0b7ece196a2de198c972f320ca8bb893eee269033fc8dc9eabf36484,
_workspace/connectivity-review/handoff/2026-11-17T02-28-40-415Z/.
Read-only report checks retain all 1762 IDs/endpoints/speeds/lengths vs the baseline;
CSV row counts 1762/17/12/76 and filter counts 14/45/1516/19 PASS. Search, pagination,
links, desktop/narrow layout PASS. No new CFD solve, FPS, physical harness/clearance,
as-built inventory or signed-package execution acceptance. Prior galleries/ZIP stay
frozen older evidence. See GODOT-CONNECTIVITY.ko.md for results and remaining gaps.

## G2aq — preliminary harness and tray capacity calculation (2026-11-17 KST)

User clarifies that harness quantities and tray occupancy must be available early in
design. Add an explicit preliminary calculation rather than leaving all quantities
unknown until as-built data exists. Preserve the installed-verification distinction.
Optional project cablePlanning stores editable assumptions. Shared reference diameter
defaults (optical3mm, DAC9.43mm, Cat6A6.2mm, active copper6.5mm assumption) retain the
existing placement comparator formula. Defaults: internal tray depth50mm, total wall
allowance10mm, target fill50%, growth25%, spare stock10%. These are planning inputs,
not measured sections, universally applicable limits, selected SKUs or renderer radii.

Group proposed fanouts only from explicit schedule /lane addresses and declared
port/link rate ratio (or labelled lane-count assumption). Generic cage overlap does
not group assemblies. Ambiguous/mixed/double-ended cases stay per-leg allowances.
Track used/unused fanout legs and round spares per type/kind/fanout family. Assume
fanout splits inside the rack: overhead carries one branch jacket per routed leg.

Registered routes retain original stored-segment fractional coverage as metadata;
no path coordinates/mesh changes. Merge each leg's overlapping intervals and sweep
segment events for the maximum simultaneous cable area; do not add all visitors to
a whole polyline. Sum pi*d^2/4, divide by usable internal section, apply growth once,
and keep spare stock separate. Report required internal/nominal width, planning width
step, over-target/over100% values, and all-unassigned-legs-on-this-tray stress case.
Exclude local/unassigned legs from assigned tray loads and expose their counts.

Current unchanged project:1762 legs ->1404 point-to-point +90 proposed fanouts =1494
assemblies,151 spares,1645 preliminary order units.1730 routed,13 local,19 unassigned.
Four trays exceed target with default assumptions; services-a maximum current82.412%
and growth-adjusted103.015%, required nominal608mm / proposed planning step750mm.
The DAC fanout has4 planned legs with2 used. Products/breakout fit, inventory, tray
load ratings and code/vendor acceptance remain unverified. Source SHA remains3b1eaf7….

26 focused analytical/routing/audit tests PASS, full typecheck PASS. User controls,
report presentation and saved-setting/app checks are the next milestone. No new
CFD/FPS/GPU rendering matrix is needed for this numerical planning change.

## G2ar — editable planning controls and review deliverables (2026-11-17 KST)

Expose the preliminary estimator in Network -> Cable schedule in the actual desktop
app. Show assembly/fanout/spare/order counts, route coverage, peak tray occupancy,
growth-adjusted occupancy, target and required/planning width. Editable project
defaults: internal depth, total wall allowance, target fill, growth, stock spare
rate and diameter per used cable type. Per-tray inside width/depth override them.
Preview does not modify the project; Save is one undoable update. JSON persistence,
reload and project-default reset work. Invalid entries remain correctable and block
saving; read-only collaboration/preview disables editing. Unknown diameters and
invalid sections remain explicit incomplete results. No nominal geometry change.

Extend quality:connectivity with assumptions-file input and planning-assumptions.json,
harness-families.csv, harness-assemblies.csv, tray-sizing.csv plus human-readable
preliminary tables. Preserve all earlier audit records exactly outside the new
preliminary section. Source/assumption overwrite paths are rejected. Diagrams and
physics are not modified by scenario assumptions. References are primary NVIDIA
planning guidance and a Belden Cat6A example, not a selected vendor part or compliance
certification. See docs/guides/CABLE-SIZING.ko.md.

Final 29 tests across numerical sizing, interval routing, connectivity and UI PASS;
full typecheck/build PASS (logs and exit records under _workspace/cable-sizing-review).
Report/CSV checks PASS: 1494 assemblies, 151 spares, 1645 candidates incl. spares,
4 over-target trays. CLI depth100 scenario halves all fills and keeps quantities;
invalid assumptions rejected. Desktop actual Electron save/reload/reset PASS with
original equipment/trays/network/power/cooling and original source file unchanged.
Default and saved controls visually inspected; headers and responsive field layout
corrected before final verification. No new GPU/CFD/FPS matrix, signed release or
installed-inventory claim. Older ZIP/galleries/audit artifacts remain frozen.
