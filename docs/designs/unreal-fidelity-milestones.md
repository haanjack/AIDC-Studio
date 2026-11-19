# Unreal delivery and reference-video comparison

The user subsequently chose a royalty-free desktop route and explicitly requested Godot. Current
delivery is tracked in [Godot milestones](godot-fidelity-milestones.md). This Unreal-specific engine
choice is superseded; its full fidelity/runtime/comparison goals carry forward to the chosen engine.

Started 2026-11-13 after the user clarified that Unreal implementation is required for completion.
The earlier M0–M7 commits deliver the Three.js/Blender/CFD foundation; they do not complete this
Unreal stage. Never substitute an importer, syntax checks, mocked engine calls or a Blender image
for an executed Unreal application.

## Required outcomes

1. A runnable Unreal project imports the detailed scene while preserving node transforms, dimensions,
   material slots, normal/roughness textures, open trays, cables and lighting/camera intent. Missing
   assets fail acceptance; placeholder boxes cannot pass the fidelity gate.
2. AIDC Studio can connect an Unreal view to the current project and selected solved CFD/what-if
   case. Case identity, input hash, field units, orientation, solid and thin-face boundaries remain
   authoritative. Stale/cancelled results cannot become current in either view.
3. The Unreal view has real-time navigation and graphics presets, visible connection/rendering state,
   and repeatable capture at recorded output resolution, render mode, hardware and frame timing.
   Browser streaming, if delivered, must be exercised end-to-end with a real Unreal process.
4. Both user-supplied reference videos are examined at selected relevant shots. A private reference
   manifest records video/time/source, crop, output pixels and observable features. Compare equivalent
   aisle, server/ports, tray/cable and service-equipment views; distinguish marketing/offline shots
   from interactive performance. Do not invent timestamps or claim to have watched unavailable frames.
5. Iterate on actual rendered differences in geometry, material scale, lighting, reflections, fine-edge
   clarity, aliasing and scene completeness. Report remaining differences. Engine capability alone
   does not establish Omniverse-equivalent quality.
6. Test and commit independently reviewable milestones. Preserve the unrelated `alt-tab-switcher/`.
   Keep paid subscriptions, third-party reference media and licensed engine binaries out of git.

## Milestones

| ID | Deliverable | Acceptance evidence | State |
| --- | --- | --- | --- |
| U0 | Full-scope ledger, runtime and reference audit | Installed-engine inventory, licensing route, reference provenance and explicit visual gates | In progress |
| U1 | Detailed scene handoff and runnable project scaffold | Immutable GLB/camera/quality manifest; dimensions/hierarchy/material checks; real import still required | Pending |
| U2 | Unreal scene, materials, lights and camera | Actual Unreal import and captures; no missing assets or collapsed part transforms | Pending |
| U3 | App connection and selected CFD/what-if transport | Real app/engine handshakes, exact field orientation/hash, cancellation and stale rejection | Pending |
| U4 | Unreal tracer playback and scenario controls | Actual solved-field engine playback, pause/speed/density, collisions and case switching | Pending |
| U5 | Interactive presentation and quality settings | Real navigation, graphics/performance modes, repeatable image/video capture; streaming if included | Pending |
| U6 | Reference-shot comparison and asset iteration | Comparable frames and documented differences; improvements demonstrated in Unreal renders | Pending |
| U7 | Integrated acceptance and delivery | Actual runtime smoke tests, appropriate regression checks, artifacts, instructions and commits | Pending |

## Current evidence and constraints

- Starting commit: `1a3b3ea`. No tracked modifications or deletions at the start; unrelated untracked
  `alt-tab-switcher/` is preserved.
- Unreal is absent from standard Windows installation directories, engine build registry entries,
  PATH and workspace project files. The user confirmed it is **not installed on this PC**.
- Existing `engines/unreal/aidc_import.py` imports per-catalog static meshes and places them from
  `layout.json`; it is not a high-quality view. Spawning each mesh independently can lose GLB node
  transforms. Existing server Unreal exports package allowlisted generic catalog GLBs, not the new
  live detailed browser scene. Both are concrete gaps to address.
- The current disk has approximately 377 GiB free. The previously measured browser GPU is AMD
  Radeon 8060S. Neither establishes Unreal/Lumen/streaming performance; measure the actual engine.
- User context: personal side project, potentially later reported to an employer or provided as a
  customer service. No company adoption or commercial licensing classification is assumed.
- Official licensing checked 2026-11-13: the personal/indie seat exception uses the individual or
  corporate group's last-12-month gross revenue threshold of USD 1M. Non-exempt internal/royalty-free
  commercial development uses seats (listed USD 1,850/year); third-party runtime applications can
  instead use the royalty model. Reassess company use and any SaaS distribution with the current
  terms before release. No paid purchase/subscription has been made.
- Reference videos supplied by the user:
  `https://www.youtube.com/watch?v=TRc0z_qcze0` and
  `https://www.youtube.com/watch?v=Odve87ieiYE`.
  Search linked the latter to NVIDIA's facility design article and its published stills. Full-shot access and
  timestamps have not yet been verified; no visual-equivalence claim is supported yet.

## Engine alternatives under discussion

The user is evaluating alternatives after learning Unreal's commercial licensing conditions. No
alternative has been selected and no engine installation or paid subscription has been initiated.
Keep common scene/camera/field handoffs independent of a renderer while this choice is open.

| Candidate | Verified capabilities / licensing | Practical constraint |
| --- | --- | --- |
| Three.js + Blender | Three.js MIT; WebGPU renderer with WebGL2 fallback; existing app and executed Cycles reference | Requires asset/lighting/reflection work; no automatic fidelity gain from switching APIs |
| Godot | MIT, commercial proprietary output permitted; desktop Forward+ includes GI and SSR | Web export uses Compatibility, without the same advanced desktop features |
| Babylon.js | Apache 2.0; WebGPU/WebGL, PBR, particles, reflections and GI features | Existing Three.js view would need migration; native/browser output still needs measurement |

A renderer change must improve demonstrated image quality or a meaningful runtime/operation
constraint. It must not become a way to quietly lower the requested reference-video target.
Reference media access and same-scene comparison preparation remain useful independent work.

## Reference-shot acceptance record

For each shot, record source URL/time (or an explicit official-still source), crop, camera intent,
output pixels, asset coverage, render mode and hardware. Review the following independently:

| View | Observable criteria |
| --- | --- |
| Aisle | Rack proportions, floor/wall/ceiling context, complete rear/front direction, plausible lighting and contact shadows |
| Server | Distinct connector apertures, handles, ventilation holes, labels and material boundaries at matched inspection distance |
| Tray/cable | Open tray/basket geometry, cable jackets and bends, supports, junctions and plausible entry/drop paths |
| Service equipment | Cabinet construction, grilles/fans, handles, pipe/connection context and surface variation |
| Moving analysis | Solved-field identity, readable overlays, stable navigation, correct boundary behavior and measured playback |

Image similarity metrics cannot prove physical fidelity when equipment or camera differs. Use them
only for controlled same-scene regressions. Human visual inspection and actual-engine evidence are
required; retain unresolved differences rather than lowering the acceptance target.

## Primary references

- [Epic licensing](https://www.unrealengine.com/license)
- [Epic EULA](https://www.unrealengine.com/eula/unreal)
- [Interchange import reference](https://dev.epicgames.com/documentation/en-us/unreal-engine/interchange-import-reference-in-unreal-engine)
- [Unreal Path Tracer](https://dev.epicgames.com/documentation/en-us/unreal-engine/path-tracer-in-unreal-engine)
- [Pixel Streaming](https://dev.epicgames.com/documentation/unreal-engine/pixel-streaming-in-unreal-engine)
- [NVIDIA facility design article reference](../../README.md#third-party-content-and-provenance)
- [Godot license](https://godotengine.org/license/)
- [Godot renderer comparison](https://docs.godotengine.org/en/stable/tutorials/rendering/renderers.html)
- [Babylon.js specifications](https://www.babylonjs.com/specifications/)
- [Babylon.js license](https://github.com/BabylonJS/Babylon.js/blob/master/license.md)
- [Three.js license](https://github.com/mrdoob/three.js/blob/dev/LICENSE)
- [Three.js WebGPU renderer](https://threejs.org/docs/pages/WebGPURenderer.html)
