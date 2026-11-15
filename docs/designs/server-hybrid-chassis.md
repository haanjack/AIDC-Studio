# Original GPU-server chassis

The user's current priority is server/rack/wiring shape, especially connector placement.
`hybrid-gpu/1` is an original, unbranded front-access design. It combines Dell-like front
PCIe riser groups with Supermicro-like removable trays. Liquid and air profiles use
different catalog node heights, cooling hardware and rack populations. It is not either
manufacturer's CAD, a supported configuration or
an exact replica. Existing catalog dimensions, rack units, logical addresses/counts,
compute/storage capacity and electrical/thermal inputs remain authoritative.

## Reference inspection

Official manuals were downloaded and the complete relevant pages rendered locally with
Poppler 26.09.0 on 2026-11-14. Third-party manuals/images remain in ignored `_workspace/`.

- [Dell PowerEdge XE9680 technical guide](https://www.delltechnologies.com/asset/en-us/products/servers/technical-support/poweredge-xe9680-technical-guide.pdf),
  printed pages 10–12: front carrier bank, paired front expansion risers, side controls,
  rear service I/O and separate fan modules. Local PDF SHA256:
  `64142931ccac9e138341859bf0d097dbcecdd7080d4881f109245b29f227e55d`.
- [Supermicro AS-8125GS manual](https://www.supermicro.com/manuals/superserver/8U/MNL-2598.pdf),
  printed pages 10 and 14: removable tray handles, distinct drive/fan regions and rear I/O.
  Local PDF SHA256:
  `9766b05a34dca4bb94c7cb5045a1aed95e121901b75c9d369806fa265535bb76`.
- [Dell PowerEdge XE9680L technical guide](https://www.delltechnologies.com/asset/en-us/products/servers/technical-support/poweredge-xe9680l-technical-guide.pdf),
  printed page 8 rendered for the liquid-server front panel. Local PDF SHA256:
  `94169b4df9e8ed4fcad286a6e1caf5464e428941212e1fa2dfeb5353e977e245`.
- [Supermicro AS-4125GS-TNMR2-LCC](https://www.supermicro.com/en/products/system/gpu/4u/as-4125gs-tnmr2-lcc),
  inspected the official product image with front coolant hoses/couplings and separate
  service sections. Image SHA256:
  `588ea6db5ccdee6704ab3b6149e97a5adf0dae72056cbf65c321c034210f4b48`.

These products have different envelopes and front/rear arrangements. Their layouts are
not interchangeable. The hybrid uses front data adapters and rear BMC; its physical
coordinates are explicitly generic and normalized to the current planning envelope.
Ventilation and connector arrangements vary by SKU, including liquid systems with auxiliary
fans. The profiles follow the requested exterior tiers and remain original planning assets.

## Catalog height and cooling distinction

The reference selector switches existing catalog items; it does not scale one chassis or
change project engineering data. Both examples have eight GPUs per node.

| Planning preset | Node height | Nodes per rack | Exterior |
| --- | --- | --- | --- |
| `amd-mi355x-dlc-8x` | 4U / 177.8 mm | 8 | Compact GPU service covers, coolant quick-disconnects, small auxiliary fans |
| `amd-mi355x-air-4x` | 10U / 444.5 mm | 4 | Taller GPU cooling volume, broad perforated intake, larger rear fan trays |

These are planning presets, not universal manufacturer dimensions or density limits. All
other project racks retain their own catalog/U-map heights (including OCP OU pitch).
Accelerator-module cooling takes precedence over rack heat-capture fraction, so a rear-door
liquid heat exchanger does not turn an air-cooled GPU chassis into a DLC chassis.

## Shared geometry and connection contract

`packages/core/src/layout/serverChassis.ts` applies only to supported tall server drawers
(at least 160 mm high / 400 mm wide, 1–8 scale-out, at most two host/storage/BMC ports each).
Compact and denser custom layouts retain their existing generic layout.

- Upper tier: a separate GPU-tray exterior with flanges, handles and releases. Air uses
  broad perforated intake fields; liquid uses service covers and two coolant couplings.
- Middle tier: independent RoCE/IB adapter brackets in four pairs. The eight scale-out
  sockets belong to NICs, not GPUs. Port counts/names remain logical-model data.
- Bottom tier: approximately 1U (44.45 mm) CPU/host service tray, front host/storage
  adapters and two representative boot carriers. Rear BMC/USB/VGA occupy this same
  host level. No CPU or GPU internals are drawn; carriers do not add storage capacity.
- Rear fan templates differ: six larger air modules in two rows versus two smaller liquid auxiliary
  fans, with impellers behind real perforated grilles. These are representative cooling
  details, not a fan/PSU bill of materials. Rear power hardware remains
  simplified; no extra PSUs or power connections are inferred from the visual design.
- `rackDeviceSocket` supplies actual front/rear depth and outward orientation. The rack
  model cuts the corresponding metal plates and reuses those exact port coordinates.
  Normal-project cable routing and the reference dressing use the same physical sockets.
- Same-rack patches between opposite faces rise above the chassis before joining, rather
  than passing through its body. Reference leads leave axially, sag into a side manager,
  and carry rear BMC leads over the cabinet roof to the existing front tray.
- Pluggable modules reuse the project's real optical/RJ45 hardware geometry. Reference
  patching remains representative; actual project hardware follows the selected medium.

The asset lab provides **Server** and **Server rear** presets. Browser and Godot export
the same physical source geometry. Technical import/performance checks do not establish
Omniverse-equivalent image quality; the aisle's overall visual acceptance remains open.

## Rear service hardware

The rear now has folded cover seams, captive screws and curved tray/fan pulls. Liquid GPU drawers
use two removable rear service covers; air drawers use a shared bulkhead with six large fan apertures
in two rows. Fan count is an original exterior template, not a specified cooling capacity or a BOM.
Perforated guards sit in front of circular ducts and swept blade profiles. A dark recessed depth card
hides the omitted internals; it does not define a new CFD solid or sealed airflow boundary.

The bottom approximately 1U host tray retains the original BMC/network coordinates and orientation.
Two single USB-A receptacles have metal shells, recessed tongues and contacts. The HD15-shaped VGA
receptacle has a separate flange, D-shaped shell, fifteen actual contact bores and two hex screw locks.
Core `rearIoOpenings` supplies the same USB/VGA openings to the main sheet metal and I/O shield.
They do not add network addresses, storage, PSU inventory or electrical/thermal capacity. The hardware
stays inside the chassis width and below 30 mm outward relief, leaving the 35 mm axial cable exits clear.

Public dimensional facts were checked against the complete two-page
[NorComp high-density female drawing](https://content.norcomp.net/rohspdfs/Connectors/18Y/180/180-YYY-20YLYY1.pdf):
30.80 mm flange width, 24.99 mm screw centres, 16.34 mm face width and 2.29 mm horizontal contact pitch
for the 15-position shell. Depth, corner treatment and the remaining hybrid-chassis details are
original representative geometry; this is not the manufacturer's CAD or a fabrication model.
The PDF and page renders remain ignored under `_workspace/rear-service-review/`; PDF SHA256
`87f325f1b075401fece9086379c33334dd083e27bbe4c46b0b7c82f266da18db`.

The front GPU/NIC/host relief, logical port panels, catalog values and device envelopes remain
byte-identical in the 4U liquid and 10U air model comparison. The actual project keeps its own 6OU
five-node HPR population. Native source audits and final GPU/CFD review are recorded in the
[Godot milestone ledger](godot-fidelity-milestones.md).

## Exterior GPU / NIC separation

### Air rear and empty rack units

Air drawers now use individual dark fan carriers with guard seats, captive fasteners, blue release
tabs and neutral fan numbers. Four folded, vented riser-access covers occupy the middle service
tier; shared openings cut through the main rear sheet metal. They add no NIC addresses, extra PSUs
or electrical capacity. The bottom host tray keeps the original BMC/USB/VGA positions and clear
axial exits. Tall rear inspection views pull back according to chassis height so the bottom host
tray remains visible. Liquid rear relief and both front chassis reliefs retain their geometry.

Empty/reserved U and OU positions receive individual thin front blanking plates, with folded returns,
dark joint seals and captive screws. Composer `free` entries now resolve to empty units rather than
invented passive chassis. Physical unit pitch and populated device positions remain shared rack-map
data. The rack's existing `blanking` flag controls the mesh; a captured analysis override applies to
both preview/desktop export without modifying the project or population. Removed panels remain
removed in an exported what-if view even if the numerical overlay is excluded.

`aidc.rack-blanking/1` extras record actual installation state and eligible unit positions. Native
source checks cast against exported opaque panel triangles at three points per empty unit and match
those states to captured CFD inputs. These meshes make the existing thermal blanking assumption
visible; they do not introduce a new mesh-based CFD boundary or a new heat/equipment inventory.
The existing solver represents missing blanking as a correction to rack inlet temperature metrics;
it does not resolve airflow leaking through individual panel gaps. Spatial field arrays must not be
presented as a newly simulated recirculation response to these exterior meshes.

The user specified an upper GPU tier, middle RoCE/IB tier and bottom 1U host tray, and requested exterior
work only. **GPU / NIC tiers** (`asset-lab.html?view=gpu`) is a closer camera on the same
assembled rack. Formed dividers separate the three levels. The eight scale-out sockets are NIC cages,
not GPU sockets; their bracket identifiers use `rdma-*` to preserve that distinction.

No internal module grid, GPU-board orientation, CPU/NVSwitch placement or cutaway scene
is part of this implementation. The exact manufacturer internals remain unspecified.
This original exterior follows the requested tier arrangement, not a claim that every
Dell or Supermicro SKU has this configuration. The engineering project is unchanged.

Browser review records the selected catalog, cooling, node units/height, population and
actual camera. Godot preserves the same source geometry and displays that reference
identity. `tools/quality/server-cooling-review.mjs` runs normal/high/compatibility matrices
for both source packages and checks their distinct height/population metadata.

## Exterior coolant service hardware

`hybridGpuCoolantPorts` now owns the same two front coupling coordinates for the relief
and mating hoses. `rackCoolantExterior` is a pure rack-local service layout; supported
liquid drawers get a supply/return pair, front-facing mating connectors, smooth U-shaped
black protective hoses and two clamped vertical manifold exteriors. Air-cooled modules,
including a rear-door heat-capture override, do not receive this DLC hardware. Physical
node/cabinet dimensions, GPU/NIC/host tiers, logical sockets and engineering inputs are
unchanged. The endpoints and outward axes transform correctly at all four rack rotations
and an elevated rack base. Tests cover manager clearance, GPU-tier bounds, an
uppermost drawer, finite geometry and a curvature guard against kinked tube geometry.
The curvature guard is not a manufacturer's bend-radius compliance test.

The black corrugation normal map is original deterministic data with a metric UV pitch,
exported as an ordinary PBR texture. Metal couplings, strain-relief boots, colour bands,
end closures and mounting brackets remain real mesh geometry. No server internals were added.
`aidc.coolant-exterior/1` metadata identifies the original, unrated exterior. Its capped
manifolds explicitly retain `upstream: unbound`: these local hoses do not claim a connection
to the derived facility pipe network, add BOM/flow/pressure ratings or modify CFD solids.
Binding the rack headers to actual upstream branches remains required work.

Actual desktop six-rack review (60 exterior hoses):
`_workspace/viewpoint-review/2026-11-14T18-32-11-127Z/viewpoint-review.json`.
The same source/physical instances survive all five inspection controls and seven
normal/high/Compatibility captures. Separate asset-lab switching, actual GLB export and
Godot high captures of the 4U liquid / 10U air presets passed at
`_workspace/coolant-source-review/2026-11-14T18-45-16-950Z/coolant-source-review.json`.
Only the liquid source contains the new service hardware. The ordinary project uses its
own 6OU node height / five-node population; it is not resized to the 4U reference preset.
