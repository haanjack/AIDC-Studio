// r4 stream B2 (spec S9, §2.4 "Derived pipes"; r4-model-gap §4.6 / §5.3): derived liquid-cooling (TCS) pipe network of one hall.
// Built at prim-build / sheet-build time and never stored. Pure and deterministic.
//
// Topology per pod (rows grouped by podId and row axis):
//   CDU riser (shared TCS socket → link landing, with local offsets)    kind 'riser'   one per serving CDU and system
//   link      (riser top to the next tee or feed)                        kind 'header'  part 'link'
//   zone trunk (shared by parallel rows in the same cooling zone)         kind 'header'  part 'zone-trunk'
//   cross     (pod distribution header across the rows, at the CDU end)  kind 'header'  part 'cross'
//   row       (along each liquid row; split per RCU loop when racks carry meta.rcu)  kind 'header' part 'row'
//   branch    (row header → rack top, one supply + one return per liquid rack)                     kind 'branch'
//   fittings  EPIV on every supply branch at the rack inlet (AIDC Studio convention) · isolation valve on every branch below the header
// · isolation valve between consecutive RCU loop headers · strainer on every CDU supply riser
//
// Levels: supply network at the resolved 'pipe' tier z (Hall.verticals, default rackH + 0.22 existing); the return cross header,
// links and risers sit 0.25 m higher (estimate) so the two cross headers never meet the other system's row headers; the return row
// header drops back to the supply tier where lateral separation allows it. Narrow lanes and oversized shared CDU risers
// keep the return row header at the upper tier.
//
// Sizing (all `estimate` on sheets): rack liquid kW = kwByRack ?? nameplate kW × liquidFraction (catalog, existing);
// flow = 1.5 LPM/kW (derived, typical TCS design flow); DN = smallest nominal size (ASME B36.10 Sch 40 bore, typical) with v ≤ 2.4 m/s (typical),
// never below DN25 (typical). Flow is conserved: Σ riser = Σ links (per CDU); Σ links (pod) = cross = Σ first row-header segments;
// row segment k − row segment k+1 = Σ branches of loop k.
// Keepout-aware: every horizontal run is clipped to the hall (0.05 m inset) and cut at column / shaft keepouts grown by the pipe
// radius + 0.02 m (rows.ts clipPolyline), so no pipe enters a column (a cut run keeps its flow; parts get a `-k` suffix).
import { findCatalogItem } from '../catalog/catalog.ts';
import { routePipeForest } from './pipeForest.ts';
import { footprintRect, rectsOverlap, round6 } from '../model/geometry.ts';
import type { Containment, EquipmentInstance, Hall, HallVerticals, LayoutReservation, PipeFitting, PipeNetwork, PipeRun, Project, RowGroup, TcsRoutePlan, Vec3 } from '../model/types.ts';
import { resolveVerticals } from '../scene/datums.ts';
import { blockingKeepouts, buildBusways, clipPolyline, RACK_CATEGORIES_FOR_ROWS } from './rows.ts';
import {cduWorldPorts} from './cduPorts.ts';
import {fallbackTrays} from './fallbackTrays.ts';
import {keepoutDoor,shellPrims} from '../scene/shell.ts';
import {bridgeGalleryLeg,clearsGalleryObstacles,flatGalleryHeights,galleryObstacles,singleRiseGalleryPaths} from './galleryElevation.ts';
import {mergeSharedRowHeaders} from './sharedRowHeaders.ts';
import {galleryDoor,galleryPipeOpening} from './galleryEnclosure.ts';
import {bundleGalleryHoses,type GalleryHose} from './galleryHoses.ts';
import { heliosManifoldInlet } from './rackCoolantExterior.ts';

export interface PipeSourcedValue {
  value: number;
  source: 'existing' | 'observed' | 'standard' | 'typical' | 'estimate' | 'derived';
  citation: string;
}

/** Design TCS flow per liquid kW (L/min per kW). */
export const TCS_LPM_PER_KW: PipeSourcedValue = { value: 1.5, source: 'derived', citation: 'Typical warm-water DLC technology-cooling-system design flow: 1.5 LPM per kW of rack liquid load (derived estimate; confirm with the CDU / rack vendor)' };
/**
 * Stream C (P3, proposal CL-01): coolant properties for flow per kW. Q [L/min] = P [kW] · 60 / (ρ [kg/L] · cp [kJ/kg·K] · ΔT [K]).
 * Water ρ ≈ 0.997 kg/L, cp ≈ 4.18 kJ/kg·K (textbook, derived); PG25 ρ ≈ 1.02 kg/L, cp ≈ 3.95 kJ/kg·K (values used in the cooling research
 * notes, derived) — PG25 needs ≈ 3.5 % more flow than water at the same ΔT. Single-phase dielectric values are planner estimates.
 * The 1.5 LPM/kW constant above stays the documented fallback (the row-CDU rating white paper's recommended flow, ≈ ΔT 9.9 K with PG25).
 */
export const TCS_FLUIDS: Readonly<Record<'pg25' | 'treated-water' | 'dielectric-1p', { rhoKgL: number; cpKJkgK: number; maxC?: number; standardId?: string; source: PipeSourcedValue['source']; citation: string }>> = {
  'treated-water': { rhoKgL: 0.997, cpKJkgK: 4.18, source: 'derived', citation: 'water near 30 °C (textbook values)' },
  pg25: { rhoKgL: 1.02, cpKJkgK: 3.95, maxC: 66, standardId: 'pg25-guideline@2022', source: 'derived', citation: '25 % propylene glycol near 30 °C; 66 °C upper limit per the PG25 coolant guideline (2022)' },
  'dielectric-1p': { rhoKgL: 0.85, cpKJkgK: 2.1, source: 'estimate', citation: 'single-phase dielectric fluid (planner estimate; use the fluid datasheet)' },
};

/** TCS flow per kW of liquid heat at temperature rise `deltaTK` (L/min per kW). */
export function tcsLpmPerKW(fluid: keyof typeof TCS_FLUIDS, deltaTK: number): number {
  const f = TCS_FLUIDS[fluid] ?? TCS_FLUIDS['treated-water'];
  return deltaTK > 0 ? 60 / (f.rhoKgL * f.cpKJkgK * deltaTK) : TCS_LPM_PER_KW.value;
}

/** Heat (kW) carried by `lpm` L/min at `deltaTK` (inverse of tcsLpmPerKW). */
export function tcsKWForFlow(fluid: keyof typeof TCS_FLUIDS, lpm: number, deltaTK: number): number {
  const f = TCS_FLUIDS[fluid] ?? TCS_FLUIDS['treated-water'];
  return (lpm * f.rhoKgL * f.cpKJkgK * deltaTK) / 60;
}

/**
 * Stream C (P3, proposal CL-08): TCS pipe capacity bands at ΔT 10 K, PG25, ≈ 2.3 m/s (Modular TCS white paper, registry
 * `modular-tcs-wp@dlm1`): DN25 55–60 kW and DN50 215–220 kW per rack branch; DN100 840 kW and DN150 1872 kW per loop. The lower bound
 * of each band is used; capacity scales linearly with ΔT.
 */
export const TCS_BAND_KW_AT_10K: Readonly<Record<25 | 50 | 100 | 150, number>> = { 25: 55, 50: 215, 100: 840, 150: 1872 };
export function tcsBandCapacityKW(dn: 25 | 50 | 100 | 150, deltaTK: number): number {
  return (TCS_BAND_KW_AT_10K[dn] * Math.max(0, deltaTK)) / 10;
}

/** Maximum velocity used to pick the pipe size (m/s). */
export const TCS_MAX_VELOCITY_MS: PipeSourcedValue = { value: 2.4, source: 'typical', citation: 'common chilled / process water sizing practice' };
/** Smallest nominal size drawn (mm). */
export const TCS_MIN_DN_MM: PipeSourcedValue = { value: 25, source: 'typical', citation: 'rack branch minimum (typical)' };
/** Vertical offset of the return cross header / links / risers above the supply network (m). */
export const TCS_RETURN_RAISE_M: PipeSourcedValue = { value: 0.25, source: 'estimate', citation: 'r4 B2 routing convention' };
/** Offset of the header centre-line from the row centre toward the rear (m) and the S/R half spacing (m) — existing prim formula. */
export const TCS_HEADER_REAR_OFFSET_M = 0.32;
/** clearance of a pipe to the other services of the stack (m), T1b routing rule (estimate) */
export const TCS_PIPE_CLEARANCE_M: PipeSourcedValue = { value: 0.02, source: 'estimate', citation: 'T1b routing rule (backlog-T1b §3)' };
export const TCS_CDU_FLANGE_TIER_ALLOWANCE_M = 2 * TCS_PIPE_CLEARANCE_M.value;
/** pipe outer diameter used by the routing rule and the scene tubes (m): DN + 10 mm (estimate, scene/build.ts pipePrimsFromNetwork) */
export const pipeOdM = (dnMM: number): number => dnMM / 1000 + 0.01;
export const TCS_HEADER_HALF_SPACING_M = 0.1;

/** Nominal size → inside diameter (mm), ASME B36.10 Sch 40 (typical). */
export const DN_BORE_MM: readonly (readonly [number, number])[] = [
  [15, 15.8], [20, 20.9], [25, 26.6], [32, 35.1], [40, 40.9], [50, 52.5], [65, 62.7], [80, 77.9], [100, 102.3], [125, 128.2],
  [150, 154.1], [200, 202.7], [250, 254.5], [300, 303.2], [350, 333.4], [400, 381.0], [450, 428.7], [500, 477.9], [600, 574.7],
];

/** DN → nominal pipe size in inches (for imperial annotations). */
export const DN_INCH: Readonly<Record<number, string>> = { 15: '1/2"', 20: '3/4"', 25: '1"', 32: '1 1/4"', 40: '1 1/2"', 50: '2"', 65: '2 1/2"', 80: '3"', 100: '4"', 125: '5"', 150: '6"', 200: '8"', 250: '10"', 300: '12"', 350: '14"', 400: '16"', 450: '18"', 500: '20"', 600: '24"' };

/** Velocity (m/s) of `flowLpm` in a pipe of nominal size `dn`. */
export function pipeVelocityMs(flowLpm: number, dn: number): number {
  const bore = (DN_BORE_MM.find((d) => d[0] === dn)?.[1] ?? dn) / 1000;
  return flowLpm / 60000 / ((Math.PI * bore * bore) / 4);
}

/** Smallest DN whose velocity at `flowLpm` stays ≤ TCS_MAX_VELOCITY_MS (never below TCS_MIN_DN_MM; the largest size when none fits). */
export function sizePipeDn(flowLpm: number, maxV = TCS_MAX_VELOCITY_MS.value, minDn = TCS_MIN_DN_MM.value): number {
  for (const [dn] of DN_BORE_MM) {
    if (dn < minDn) continue;
    if (pipeVelocityMs(flowLpm, dn) <= maxV + 1e-9) return dn;
  }
  return DN_BORE_MM[DN_BORE_MM.length - 1][0];
}

export interface BuildPipesOptions {
  services?: Pick<Project,'trays'|'busways'|'reservations'>;
  /** equipment of the hall (rack members of `rows` are resolved from it); default: the CDUs only (no racks → empty network) */
  equipment?: readonly EquipmentInstance[];
  /** design liquid kW per rack id (flow sizing); absent = catalog nameplate kW × liquidFraction */
  kwByRack?: ReadonlyMap<string, number>;
  /** containments of the hall: the cross zone stays outside their along extent (T1b routing rule) */
  containments?: readonly Containment[];
  /** stream C (P3, CL-01): design flow per liquid kW (L/min per kW), e.g. `tcsLpmPerKW(fluid, ΔT)` of a confirmed standards profile; default TCS_LPM_PER_KW */
  lpmPerKW?: number;
  maxVelocityMs?: number;
  reserveCdusPerLoop?: number;
}

interface LiquidRack {
  e: EquipmentInstance;
  a0: number;
  a1: number;
  a: number;
  top: number;
  kw: number;
  flow: number;
  loop?: string;
}

const distance3 = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

function roundHoseBends(vertices: Vec3[]): Vec3[] {
  const points = vertices.filter((point, i) => i === 0 || distance3(point, vertices[i - 1]) > 1e-6);
  const mix = (a: Vec3, b: Vec3, t: number): Vec3 => ({
    x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t,
  });
  const curved = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const [a, corner, b] = points.slice(i - 1, i + 2);
    const before = distance3(a, corner), after = distance3(corner, b);
    if (distance3(a, b) >= before + after - 1e-6) continue;
    const trim = Math.min(.20, before * .45, after * .45);
    const start = mix(corner, a, trim / before), end = mix(corner, b, trim / after);
    for (let step = 0; step <= 6; step++) {
      const t = step / 6;
      curved.push(mix(mix(start, corner, t), mix(corner, end, t), t));
    }
  }
  curved.push(points.at(-1)!);
  return curved;
}

/** Find an overhead planning route without returning a line clipped short of either fitting. */
function directHosePath(hall: Hall, source: Vec3, target: Vec3, z: number, radius: number,
  axis: RowGroup['axis'], walls: readonly LayoutReservation[]): Vec3[] | undefined {
  const margin = radius + TCS_PIPE_CLEARANCE_M.value;
  if (z < target.z || Math.max(z, source.z) + margin > hall.clearHeight) return;
  const rect = { x: margin, y: margin, w: hall.width - 2 * margin, d: hall.depth - 2 * margin };
  if (rect.w <= 0 || rect.d <= 0) return;
  const blockers = blockingKeepouts(hall.keepouts, margin);
  const a = { ...source, z }, b = { ...target, z };
  const routed = (bends: Vec3[]): Vec3[] | undefined => {
    const clipped = clipPolyline(roundHoseBends([source, a, ...bends, b, target]), rect, blockers);
    if (clipped.length !== 1 || distance3(source, clipped[0][0]) > 1e-5 || distance3(target, clipped[0].at(-1)!) > 1e-5) return;
    const path = [source, ...clipped[0].slice(1, -1), target];
    return clearsHoseWalls(hall,path,margin,walls) ? path : undefined;
  };
  const cross = axis === 'x' ? 'y' : 'x';
  const run = target[axis] - source[axis];
  const approach = target[axis] - Math.sign(run) * Math.min(.18, Math.abs(run) / 3);
  const individual = routed([V(axis, approach, source[cross], z)]);
  if (individual) return individual;
  const candidates = [[{ x: b.x, y: a.y, z }], [{ x: a.x, y: b.y, z }]];
  for (const obstacle of blockers) {
    for (const x of [obstacle.x - .01, obstacle.x + obstacle.w + .01]) candidates.push([{ ...a, x }, { ...b, x }]);
    for (const y of [obstacle.y - .01, obstacle.y + obstacle.d + .01]) candidates.push([{ ...a, y }, { ...b, y }]);
  }
  let best: Vec3[] | undefined;
  let bestLength = Infinity;
  for (const bends of candidates) {
    const points = [source, a, ...bends, b, target];
    const length = points.slice(1).reduce((sum, p, i) => sum + distance3(p, points[i]), 0);
    if (length >= bestLength) continue;
    const candidate = routed(bends);
    if (!candidate) continue;
    best = candidate;
    bestLength = length;
  }
  return best;
}

function clearsHoseWalls(hall: Hall, path: Vec3[], margin: number, walls: readonly LayoutReservation[]): boolean {
  for (const wall of walls) {
    const { x, y, w, d } = wall.rect;
    const height = Math.min(hall.clearHeight, wall.dividerHeightM ?? hall.clearHeight);
    const bounds = { x: x - margin, y: y - margin, w: w + margin * 2, d: d + margin * 2 };
    const door = wall.galleryBoundary === 'front' ? galleryDoor(hall, wall) : undefined;
    const doorOpening = door ? {
      lo: door.rect[wall.axis], hi: door.rect[wall.axis] + door.rect[wall.axis === 'x' ? 'w' : 'd'],
      bottom: 0, top: keepoutDoor(door).clearHeightM,
    } : undefined;
    const blocked = path.slice(1).some((end, index) => {
      const start = path[index];
      if (Math.min(start.z, end.z) - margin >= height) return false;
      return clipPolyline([start, end], bounds, []).length > 0 && (wall.galleryBoundary !== 'front' ||
        !galleryPipeOpening(wall.axis, wall.rect, height, start, end, margin, doorOpening));
    });
    if (blocked) return false;
  }
  return true;
}

interface RowPlan {
  row: RowGroup;
  racks: LiquidRack[];
  cS: number;
  cR: number;
  /** return header stacked above the supply header (the rear lane is too narrow for both side by side) */
  stacked: boolean;
}

/** rear edge of the busway band incl. tap-off boxes, from the row centre line (m): busways at ±0.1 (+0.02 frontSign), tap-off half-width 0.1 */
export const TCS_BUSWAY_BAND_HALF_M = 0.18;

const V = (axis: 'x' | 'y', a: number, c: number, z: number): Vec3 => (axis === 'x' ? { x: round6(a), y: round6(c), z: round6(z) } : { x: round6(c), y: round6(a), z: round6(z) });
const safe = (s: string) => s.replace(/[^A-Za-z0-9_.:@+~-]+/g, '-');

function footAlong(e: EquipmentInstance, axis: 'x' | 'y'): [number, number] | null {
  const it = findCatalogItem(e.catalogId);
  if (!it) return null;
  const rot = ((Math.round(e.rotationDeg) % 360) + 360) % 360;
  const along = axis === 'x' ? (rot % 180 === 0 ? it.dims.w : it.dims.d) : rot % 180 === 0 ? it.dims.d : it.dims.w;
  const c = axis === 'x' ? e.position.x : e.position.y;
  return [c - along / 2, c + along / 2];
}

/** Derived TCS pipe network of `hall` (see the file header for topology, sizing and sources). */
export function buildPipes(hall: Hall, rows: readonly RowGroup[], cdus: readonly EquipmentInstance[], verticals: HallVerticals | undefined = hall.verticals, opts: BuildPipesOptions = {}): PipeNetwork {
  const runs: PipeRun[] = [];
  const fittings: PipeFitting[] = [];
  const diameter=(flow:number)=>sizePipeDn(flow,opts.maxVelocityMs);
  const reserve=Number.isSafeInteger(opts.reserveCdusPerLoop)?Math.max(0,opts.reserveCdusPerLoop!):0;
  const eqById = new Map((opts.equipment ?? []).map((e) => [e.id, e]));
  const hallRect = { x: 0.05, y: 0.05, w: Math.max(0, hall.width - 0.1), d: Math.max(0, hall.depth - 0.1) };

  // liquid racks per row
  const plans: RowPlan[] = [];
  let rackH = 0;
  for (const row of [...rows].filter((r) => r.hallId === hall.id).sort((p, q) => (p.id < q.id ? -1 : p.id > q.id ? 1 : 0))) {
    const racks: LiquidRack[] = [];
    let rowTop = 0;
    for (const id of row.memberIds) {
      const e = eqById.get(id);
      if (!e) continue;
      const it = findCatalogItem(e.catalogId);
      if (!it || !RACK_CATEGORIES_FOR_ROWS.has(it.category)) continue;
      // Headers also cross air-cooled cabinets sharing a liquid row. A raised
      // cabinet still sets the overhead clearance even if it draws no coolant.
      const top = (e.elevation ?? 0) + it.dims.h;
      rowTop = Math.max(rowTop, top);
      const lf = it.cooling?.liquidFraction ?? 0;
      if (!(lf > 0)) continue;
      const fa = footAlong(e, row.axis);
      if (!fa) continue;
      const kw = opts.kwByRack?.get(e.id) ?? (it.power?.nameplateKW ?? 0) * lf;
      racks.push({ e, a0: fa[0], a1: fa[1], a: (fa[0] + fa[1]) / 2, top, kw, flow: round6(kw * (opts.lpmPerKW ?? TCS_LPM_PER_KW.value)), ...(e.meta?.rcu !== undefined ? { loop: String(e.meta.rcu) } : {}) });
    }
    if (!racks.length) continue;
    rackH = Math.max(rackH, rowTop);
    racks.sort((p, q) => p.a - q.a || (p.e.id < q.e.id ? -1 : 1));
    // T1b routing rule: the headers sit in the rear lane between the busway / tap-off band and the rack rear (hot-aisle containment);
    // the supply nearest the busway, the return beside it, or stacked above it when the lane is too narrow
    const dnRow = diameter(racks.reduce((s, r) => s + r.flow, 0));
    const od = pipeOdM(dnRow);
    const clr = TCS_PIPE_CLEARANCE_M.value;
    const halfDepth = Math.max(...racks.map((r) => (findCatalogItem(r.e.catalogId)?.dims.d ?? 1.2) / 2));
    const edge = TCS_BUSWAY_BAND_HALF_M + clr;
    const stacked = edge + od + clr + od + clr > halfDepth;
    const rear = -row.frontSign;
    const cS = row.center + rear * (edge + od / 2);
    plans.push({ row, racks, cS, cR: stacked ? cS : row.center + rear * (edge + od + clr + od / 2), stacked });
  }
  if (!plans.length) return { hallId: hall.id, runs, fittings };

  const tiers = resolveVerticals(hall, rackH || undefined, verticals).tiers;
  const route=hall.tcsZoneRouting;
  const singleTransition=route?.feedProfile==='single-transition';
  const hasLocalElevation=hall.tcsRouting?.mode!=='direct-hose'
    && !!(singleTransition||route?.elevation||route?.zoneElevations||route?.straightFeed||route?.zones);
  const obstacles=hasLocalElevation?hallGalleryObstacles(hall,rows,[...eqById.values()],
    opts.containments??[],opts.services??{}):[];
  const floorEquipment=hasLocalElevation?[...eqById.values()].flatMap(unit=>{
    const item=findCatalogItem(unit.catalogId);
    return item&&item.category!=='switch'?[{category:item.category,rect:footprintRect(item.dims,unit.position,unit.rotationDeg)}]:[];
  }):[];
  const serviceWidth=hall.layoutPolicy?.corridors?.egressM??1.2;
  const serviceAisles=(axis:'x'|'y')=>{
    const normal=axis==='x'?'y':'x',extent=axis==='x'?'d':'w';
    const bands=floorEquipment.filter(({category})=>RACK_CATEGORIES_FOR_ROWS.has(category))
      .map(({rect})=>[rect[normal],rect[normal]+rect[extent]] as const).sort((a,b)=>a[0]-b[0]);
    const centers:number[]=[];
    let edge=bands[0]?.[1]??0;
    for(const [start,end] of bands.slice(1)){
      if(start-edge>=serviceWidth-1e-6)centers.push(round6((start+edge)/2));
      edge=Math.max(edge,end);
    }
    return centers;
  };
  const aisleClear=(axis:'x'|'y',from:number,to:number,center:number)=>{
    const start=Math.min(from,to),width=Math.abs(to-from),side=center-serviceWidth/2;
    if(width<1e-6)return false;
    const strip=axis==='x'?{x:start,y:side,w:width,d:serviceWidth}:{x:side,y:start,w:serviceWidth,d:width};
    return !floorEquipment.some(({rect})=>rectsOverlap(strip,rect))
      &&!blockingKeepouts(hall.keepouts).some(rect=>rectsOverlap(strip,rect))
      &&!(opts.containments??[]).some(containment=>containment.hallId===hall.id&&rectsOverlap(strip,containment.rect));
  };
  const hallAisles=hasLocalElevation?{x:serviceAisles('x'),y:serviceAisles('y')}:{x:[],y:[]};
  const standardPipeZ = tiers.find((t) => t.kind === 'pipe')?.z ?? rackH + 0.22;
  // Leave a clearance on each side of the roof-level crossover in the automatic tier.
  const vendorFlanges = cdus.some(c => c.hallId === hall.id && findCatalogItem(c.catalogId)?.cdu?.pipeConnections);
  const flangeAllowance = vendorFlanges && !verticals?.tiers?.length ? TCS_CDU_FLANGE_TIER_ALLOWANCE_M : 0;
  const zS = round6(standardPipeZ + flangeAllowance);
  if (hall.tcsRouting?.mode === 'direct-hose') {
    const walls = (opts.services?.reservations ?? []).filter(wall => wall.hallId === hall.id
      && wall.kind === 'room-partition' && wall.galleryBoundary);
    const assigned = new Map(cdus.filter(cdu => cdu.hallId === hall.id).map(cdu => [cdu.id, cdu]));
    const rackCdu = (rack: LiquidRack) => assigned.get(hall.tcsRouting?.rackCdus?.[rack.e.id] ?? '');
    const served = new Map<string, LiquidRack[]>();
    for (const plan of plans) for (const rack of plan.racks) {
      const cdu = rackCdu(rack);
      if (!cdu) continue;
      const group = served.get(cdu.id) ?? [];
      group.push(rack);
      served.set(cdu.id, group);
    }
    const hoseLanes = new Map<string, { index: number; count: number; spacing: number; rackTop: number }>();
    const galleryHoses = new Map<string, GalleryHose>();
    const rackBranches: PipeRun[][] = [];
    for (const [cduId, group] of served) {
      const cdu = assigned.get(cduId)!;
      const position = cdu.position;
      const reach = (rack: LiquidRack) => Math.hypot(rack.e.position.x - position.x, rack.e.position.y - position.y);
      const spacing = Math.max(...group.map(rack => pipeOdM(diameter(rack.flow)))) + .018;
      const rackTop = Math.max(...group.map(rack => rack.top));
      group.sort((a, b) => reach(a) - reach(b) || a.e.id.localeCompare(b.e.id))
        .forEach((rack, index) => hoseLanes.set(rack.e.id, { index, count: group.length, spacing, rackTop }));
    }
    for (const plan of plans) for (const rack of plan.racks) {
      const cdu = rackCdu(rack);
      const model = cdu && findCatalogItem(cdu.catalogId);
      if (!cdu || model?.category !== 'cdu') continue;
      const ports = cduWorldPorts(cdu, model.dims, model.cdu?.pipeConnections);
      const dnMM = diameter(rack.flow);
      const radius = pipeOdM(dnMM) / 2;
      const spacing = 2 * radius + TCS_PIPE_CLEARANCE_M.value;
      const proposed = (['supply', 'return'] as const).flatMap(circuit => {
        const system = `tcs-${circuit}` as const;
        const port = ports.find(candidate => candidate.id === system);
        if (!port) return [];
        const supply = circuit === 'supply';
        const track = hoseLanes.get(rack.e.id)!;
        const axis = plan.row.axis;
        const cross = axis === 'x' ? 'y' : 'x';
        const rear = -plan.row.frontSign;
        const rackDepth = findCatalogItem(rack.e.catalogId)?.dims.d ?? 1.2;
        const angle = rack.e.rotationDeg * Math.PI / 180;
        const rackRight = Math.sign(axis === 'x' ? Math.cos(angle) : Math.sin(angle));
        const end = V(axis, rack.a + rackRight * (supply ? -1 : 1) * (radius + .13),
          rack.e.position[cross] + rear * (rackDepth / 2 - (supply ? .13 : .055)), rack.top + .05);
        const direction = Math.sign(rack.a - cdu.position[axis]) || Math.sign(end[axis] - cdu.position[axis]) || 1;
        const tier = Math.floor(track.index / 2), tiers = Math.ceil(track.count / 2);
        const column = track.count === 1 ? 0 : (track.index % 2 === 0 ? .5 : -.5) * track.spacing;
        const roofZ = Math.min((cdu.elevation ?? 0) + model.dims.h, ...ports.map(candidate => candidate.base.z));
        const roofMargin = radius + TCS_PIPE_CLEARANCE_M.value;
        const [alongMin, alongMax] = footAlong(cdu, axis)!;
        const [crossMin, crossMax] = footAlong(cdu, cross)!;
        const alongHalf = (tiers - 1) * track.spacing / 2;
        const crossHalf = track.count > 1 ? track.spacing / 2 : 0;
        if (2 * (alongHalf + roofMargin) > alongMax - alongMin || 2 * (crossHalf + roofMargin) > crossMax - crossMin) return [];
        const alongCenter = Math.max(alongMin + alongHalf + roofMargin, Math.min(alongMax - alongHalf - roofMargin, port.tip[axis]));
        const spread = rear * (supply ? -1 : 1) * (port.radiusM + track.spacing);
        const crossCenter = Math.max(crossMin + crossHalf + roofMargin, Math.min(crossMax - crossHalf - roofMargin, port.tip[cross] + spread));
        // Leave the cabinet as two compact columns. The shorter routes turn
        // first, so longer hoses can clear the nearer vertical legs.
        const start = V(axis, alongCenter + direction * (alongHalf - tier * track.spacing),
          crossCenter + rear * column, roofZ);
        const level = Math.max(zS, track.rackTop + .12, roofZ + .18);
        const routingHeight = level + (tier + (supply ? .5 : 2.5)) * track.spacing;
        const id = `tcs-${supply ? 'S' : 'R'}:${safe(rack.e.tag || rack.e.id)}:hose:${rack.e.id}`;
        const wall = walls.find(wall => {
          if (wall.galleryBoundary !== 'front') return false;
          const normal = wall.axis === 'x' ? 'y' : 'x';
          const lo = wall.rect[normal], hi = lo + wall.rect[normal === 'x' ? 'w' : 'd'];
          return Math.min(cdu.position[normal], end[normal]) < lo && Math.max(cdu.position[normal], end[normal]) > hi;
        });
        let points: Vec3[] | undefined;
        if (wall) {
          const along = wall.axis, normal = along === 'x' ? 'y' : 'x';
          const facing = Math.sign(end[normal] - cdu.position[normal]);
          const pitch = track.spacing + .006;
          const width = (2 * track.count - 1) * pitch + 2 * roofMargin;
          const [lo, hi] = footAlong(cdu, along)!;
          if (width > hi - lo) return [];
          const index = (supply ? 0 : track.count) + track.index;
          const [normalMin, normalMax] = footAlong(cdu, normal)!;
          const outlet = V(along,cdu.position[along] + (index - track.count + .5) * pitch,
            facing > 0 ? normalMax - roofMargin : normalMin + roofMargin,roofZ);
          galleryHoses.set(id,{ id, wall, start:outlet, end, radius });
          points = [outlet,end];
        } else points = directHosePath(hall, start, end, routingHeight, radius, axis, walls);
        if (!points) return [];
        const run: PipeRun = {
          id, hallId: hall.id, equipmentId: rack.e.id, system, kind: 'branch', medium: 'hose',
          points, dnMM, cduPort: port.tip, cduIds: [cdu.id], rowId: plan.row.id, podId: plan.row.podId, loopId: cdu.id, flowLpm: rack.flow,
        };
        return [run];
      });
      // A rack with only one viable leg cannot circulate coolant.
      if (proposed.length === 2) rackBranches.push(proposed);
      else for (const run of proposed) galleryHoses.delete(run.id);
    }
    const bundled = bundleGalleryHoses(hall, [...galleryHoses.values()], Math.max(zS, rackH + .30), TCS_PIPE_CLEARANCE_M.value,
      roundHoseBends, (hose,path) => {
        const margin = hose.radius + TCS_PIPE_CLEARANCE_M.value;
        const bbox = {x:margin,y:margin,w:hall.width-2*margin,d:hall.depth-2*margin};
        const clipped = clipPolyline(path,bbox,blockingKeepouts(hall.keepouts,margin));
        return clipped.length === 1 && distance3(path[0],clipped[0][0]) < 1e-5 &&
          distance3(path.at(-1)!,clipped[0].at(-1)!) < 1e-5 && clearsHoseWalls(hall,path,margin,walls);
      });
    for (const proposed of rackBranches) {
      if (proposed.some(run=>galleryHoses.has(run.id)&&!bundled.has(run.id))) continue;
      for (const run of proposed) {
        run.points=bundled.get(run.id)??run.points;
        runs.push(run);
        fittings.push({ id: `iv:${run.id}`, kind: 'isolation-valve', at: run.points.at(-1)!, equipmentId: run.equipmentId, runId: run.id });
        fittings.push({ id: `qd:${run.id}`, kind: 'hose-coupling', at: run.points[0], equipmentId: run.cduIds[0], runId: run.id });
      }
    }
    return { hallId: hall.id, runs, fittings };
  }
  // T1b routing rule (backlog-T1b §3): headers, links and risers of both systems run at the pipe tier; only the return cross header
  // jumps above the supply, and only in the cross zone beyond the rows' busways, tap-offs and containment; the jump stays under T1
  const trayTiers = tiers.filter((t) => t.kind === 'tray').sort((p, q) => p.z - q.z);
  const t1Bottom = trayTiers.length ? trayTiers[0].z - trayTiers[0].heightM / 2 : Infinity;
  const returnLevel = (odS: number, odR: number, supply=zS) => {
    const need = (odS + odR) / 2 + TCS_PIPE_CLEARANCE_M.value;
    const room = t1Bottom - TCS_PIPE_CLEARANCE_M.value - odR / 2 - supply;
    return round6(supply + Math.max(need, Math.min(TCS_RETURN_RAISE_M.value, room)));
  };
  const hallAlong = (axis: 'x' | 'y') => (axis === 'x' ? hall.width : hall.depth);
  // QA backlog geometry (qa-backlog-geometry.md §5): the along-row leg of a link from a CDU off the rows ran at the CDU's own cross coordinate.
  // A gallery CDU serving the second pod of a column ran it along the first pod's busway / tap-off band or through its hot-aisle containment
  // (stored reference project: 62 pipe clashes). The leg now takes the nearest lane clear of every rack row band and containment it passes.
  const clearLane = (axis: 'x' | 'y', c: number, from: number, to: number, half: number): number => {
    const lo = Math.min(from, to);
    const hi = Math.max(from, to);
    const clr = TCS_PIPE_CLEARANCE_M.value;
    const blocks: [number, number][] = [];
    for (const p of plans) {
      if (p.row.axis !== axis || p.row.a1 <= lo + 1e-6 || p.row.a0 >= hi - 1e-6) continue;
      const hd = Math.max(...p.racks.map((r) => (findCatalogItem(r.e.catalogId)?.dims.d ?? 1.2) / 2));
      blocks.push([p.row.center - hd - clr, p.row.center + hd + clr]);
    }
    for (const k of opts.containments ?? []) {
      if (k.hallId !== hall.id) continue;
      const [a0, a1, c0, c1] = axis === 'x' ? [k.rect.x, k.rect.x + k.rect.w, k.rect.y, k.rect.y + k.rect.d] : [k.rect.y, k.rect.y + k.rect.d, k.rect.x, k.rect.x + k.rect.w];
      if (a1 <= lo + 1e-6 || a0 >= hi - 1e-6) continue;
      blocks.push([c0 - clr, c1 + clr]);
    }
    const cross = axis === 'x' ? hall.depth : hall.width;
    blocks.sort((p, q) => p[0] - q[0]);
    const gaps: [number, number][] = [];
    let at = 0.05;
    for (const [b0, b1] of blocks) {
      if (b0 > at) gaps.push([at, b0]);
      at = Math.max(at, b1);
    }
    if (cross - 0.05 > at) gaps.push([at, cross - 0.05]);
    let best = c;
    let bestD = Infinity;
    for (const [g0, g1] of gaps) {
      if (g1 - g0 < 2 * half) continue;
      const v = Math.min(Math.max(c, g0 + half), g1 - half);
      if (Math.abs(v - c) < bestD) {
        bestD = Math.abs(v - c);
        best = v;
      }
    }
    return round6(best);
  };

  const push = (run: PipeRun) => {
    const r = run.dnMM / 2000 + 0.02;
    const horizontal = run.points.some((p, i) => i > 0 && (Math.abs(p.x - run.points[i - 1].x) > 1e-9 || Math.abs(p.y - run.points[i - 1].y) > 1e-9));
    if (!horizontal) {
      runs.push(run);
      return;
    }
    const parts = clipPolyline(run.points, hallRect, blockingKeepouts(hall.keepouts, r));
    if (parts.length === 1) runs.push({ ...run, points: parts[0] });
    else parts.forEach((pts, k) => runs.push({ ...run, id: `${run.id}#${k + 1}`, points: pts }));
  };

  // pods (podId + axis)
  const pods = new Map<string, RowPlan[]>();
  const heliosRows = new Set<RowPlan>();
  for (const p of plans) {
    if (p.racks.every(rack => findCatalogItem(rack.e.catalogId)?.asset?.parametricDetail === 'helios-rack')) heliosRows.add(p);
    const key = `${p.row.podId ?? p.row.id}|${p.row.axis}`;
    pods.set(key, [...(pods.get(key) ?? []), p]);
  }
  const hallCdus = cdus.filter((c) => c.hallId === hall.id);
  const riserFlow = new Map<string, number>();
  const riserDesignFlow = new Map<string, number>();
  const largestRack = new Map<string, number>();
  const sharedCduPods = new Map<string, Set<string>>();
  const riserPods = new Map<string, string[]>();
  const cduTargets=new Map<string,{system:'tcs-supply'|'tcs-return';point:Vec3;flow:number}[]>();
  const servesPod = (cdu: EquipmentInstance, podId: string) => cdu.podId === podId || String(cdu.meta?.pods ?? '').split(',').includes(podId);
  for (const podRows of pods.values()) {
    const podId = podRows[0].row.podId ?? podRows[0].row.id;
    const serving = hallCdus.filter(cdu => servesPod(cdu, podId));
    const flow = podRows.reduce((total, row) => total + row.racks.reduce((sum, rack) => sum + rack.flow, 0), 0);
    const share = flow / Math.max(1, serving.length - reserve);
    const peakRack = Math.max(...podRows.flatMap(row => row.racks.map(rack => rack.flow)));
    for (const cdu of serving) {
      riserDesignFlow.set(cdu.id, (riserDesignFlow.get(cdu.id) ?? 0) + share);
      const members = sharedCduPods.get(cdu.id) ?? new Set<string>();
      members.add(podId);
      sharedCduPods.set(cdu.id, members);
      largestRack.set(cdu.id, Math.max(peakRack, largestRack.get(cdu.id) ?? 0));
    }
  }

  // With more pumps than rack branches, a perfectly even split can make
  // the shared feed narrower than a single local takeoff. A nearby CDU
  // must be able to supply at least that branch after a redundant path is cut.
  for (const [id, members] of sharedCduPods) if (members.size > 1) {
    riserDesignFlow.set(id, Math.max(riserDesignFlow.get(id)!, largestRack.get(id)!));
  }

  // A bank of parallel rows with the same in-row pumps needs just one
  // transverse header per circuit. Do not infer a common feed from proximity.
  const central = new Map<string,{id:string; a:number; z:number; flow:number; trunkFlow:number; dn:number; first:string; rows:RowPlan[]; units:EquipmentInstance[]; perimeter:boolean; supplyZ:number; routing?:TcsRoutePlan}>();
  const zoneCdus = new Map<string, EquipmentInstance[]>();
  for (const cdu of hallCdus) {
    const shared=sharedCduPods.get(cdu.id);
    const id=typeof cdu.meta?.coolingZone==='string' ? cdu.meta.coolingZone :
      shared && shared.size>1 ? 'bank-'+JSON.stringify([...shared].sort()) : undefined;
    if(!id)continue;
    zoneCdus.set(id,[...(zoneCdus.get(id)??[]),cdu]);
  }
  for (const [id,units] of zoneCdus) {
    const memberIds=sharedCduPods.get(units[0].id);
    if(!memberIds?.size)continue;
    const memberRows=plans.filter(plan=>plan.row.podId && memberIds.has(plan.row.podId));
    const perimeter=units.every(unit=>unit.meta?.perimeter===true);
    const automatic=!perimeter && units.every(unit=>!unit.meta?.headerRouting && !unit.meta?.perimeter);
    if(automatic && (memberIds.size<2 || route
      || new Set(memberRows.map(p=>p.row.center)).size!==memberRows.length
      || units.some(unit=>!unit.podId || !memberRows.some(p=>p.row.podId===unit.podId && p.row.memberIds.includes(unit.id))
        || sharedCduPods.get(unit.id)?.size!==memberIds.size || [...memberIds].some(pod=>!servesPod(unit,pod))))) continue;
    const rackAxis=memberRows[0]?.row.axis;
    if(!rackAxis || new Set(memberRows.map(plan=>plan.row.axis)).size!==1
      || [...memberIds].some(id=>!memberRows.some(plan=>plan.row.podId===id))
      || (!perimeter && units.some(unit=>!memberRows.some(plan=>plan.row.memberIds.includes(unit.id))))
      || hallCdus.some(unit=>!units.includes(unit)&&[...memberIds].some(pod=>servesPod(unit,pod)))) continue;
    const ordered=[...memberRows].sort((a,b)=>a.racks[0].a-b.racks[0].a);
    const flow=ordered.reduce((total,plan)=>total+plan.racks.reduce((sum,rack)=>sum+rack.flow,0),0);
    // At each cut, the transfer is bounded by the available pumps on one
    // side and demand on the other, in either direction (including reserve).
    let trunkFlow=flow;
    if(automatic){
      let demand=0,capacity=0;
      const totalCapacity=units.reduce((sum,c)=>sum+riserDesignFlow.get(c.id)!,0);
      trunkFlow=0;
      for(const p of [...ordered].sort((a,b)=>a.row.center-b.row.center)){
        demand+=p.racks.reduce((sum,rack)=>sum+rack.flow,0);
        for(const c of units)if(p.row.memberIds.includes(c.id))capacity+=riserDesignFlow.get(c.id)!;
        trunkFlow=Math.max(trunkFlow,Math.min(capacity,flow-demand),Math.min(totalCapacity-capacity,demand));
      }
    }
    const dn=diameter(trunkFlow), od=pipeOdM(dn);
    const routing=route?.zones?.[id]??route;
    const aboveTray=(tray:typeof trayTiers[number])=>tray.z+tray.heightM+od/2+TCS_PIPE_CLEARANCE_M.value+.001;
    const supplyTray=routing?.rackSupplyTier==='above-trays'?trayTiers.at(-1):trayTiers[0];
    const supplyZ=perimeter&&routing?.rackSupplyTier&&supplyTray?round6(Math.max(zS,aboveTray(supplyTray))):zS;
    const normalReturn=returnLevel(od,od,supplyZ);
    const selectedTray=routing?.rackReturnTier==='above-first-tray'?trayTiers[0]:trayTiers.at(-1);
    const z=perimeter&&routing?.rackReturnTier&&selectedTray
      ?round6(Math.max(normalReturn,aboveTray(selectedTray)))
      :normalReturn;
    if(z+od/2>hall.clearHeight)continue;
    const pad=od+2*TCS_PIPE_CLEARANCE_M.value;
    const low=Math.max(...ordered.slice(0,2).map(plan=>plan.row.a1));
    const high=Math.min(...ordered.slice(2).map(plan=>plan.row.a0));
    const hasMiddle=(perimeter||units[0].meta?.headerRouting==='zone-tree')&&ordered.length===4
      &&high-low>=pad&&new Set(ordered.map(plan=>plan.row.center)).size===2;
    if(!hasMiddle&&!perimeter&&!automatic)continue;
    const shells=automatic?(opts.containments??[]).filter(c=>c.hallId===hall.id&&memberIds.has(c.podId??'')):[];
    const start=Math.min(...ordered.map(plan=>plan.row.a0),...shells.map(c=>c.rect[rackAxis]))-pad;
    const end=Math.max(...ordered.map(plan=>plan.row.a1),...shells.map(c=>c.rect[rackAxis]+(rackAxis==='x'?c.rect.w:c.rect.d)))+pad;
    const bankA=units.reduce((sum,unit)=>sum+unit.position[rackAxis],0)/units.length;
    const ends=[start,end].filter(value=>{
      if(value<pad/2 || value>hallAlong(rackAxis)-pad/2)return false;
      if(!automatic)return true;
      const lanes=ordered.flatMap(p=>[p.cS,p.cR]);
      const low=Math.min(...lanes),high=Math.max(...lanes);
      const span=rackAxis==='x'?{x:value-pad/2,y:low,w:pad,d:high-low}:{y:value-pad/2,x:low,d:pad,w:high-low};
      return !blockingKeepouts(hall.keepouts,od/2).some(rect=>rectsOverlap(span,rect));
    });
    if(!hasMiddle&&!ends.length)continue;
    ends.sort((x,y)=>Math.abs(x-bankA)-Math.abs(y-bankA));
    const original=hasMiddle?(low+high)/2:ends[0];
    const gapStart=hasMiddle?low+pad/2:original;
    const gapEnd=hasMiddle?high-pad/2:original;
    const validEnd=(value:number)=>value>=pad/2&&value<=hallAlong(rackAxis)-pad/2?value:original;
    const positions={
      center:original,
      'gap-start':gapStart,
      'gap-end':gapEnd,
      'outer-start':validEnd(start),
      'outer-end':validEnd(end),
      bank:hasMiddle?Math.min(gapEnd,Math.max(gapStart,bankA)):original,
    };
    const a=round6(positions[routing?.trunk??'center']??original);
    if(singleTransition&&perimeter){
      // Two rows on the same side of a trunk can share their first span. Widen the
      // return lane enough for its rack drops to clear that larger supply bore.
      const parallel=new Map<string,RowPlan[]>();
      for(const plan of ordered){
        const lo=plan.racks[0].a,hi=plan.racks.at(-1)!.a;
        if(a>lo&&a<hi)continue;
        const key=JSON.stringify([plan.cS,plan.cR,a>=hi]);
        parallel.set(key,[...(parallel.get(key)??[]),plan]);
      }
      for(const group of parallel.values()){
        if(group.length<2)continue;
        const racks=group.flatMap(plan=>plan.racks);
        const supplyRadius=pipeOdM(diameter(racks.reduce((sum,rack)=>sum+rack.flow,0)))/2;
        const dropRadius=Math.max(...racks.map(rack=>pipeOdM(diameter(rack.flow))/2));
        const gap=supplyRadius+dropRadius+TCS_PIPE_CLEARANCE_M.value;
        for(const plan of group){
          const offset=plan.cR-plan.cS;
          if(Math.abs(offset)>=gap)continue;
          plan.cR=round6(plan.cS+(Math.sign(offset)||-plan.row.frontSign)*gap);
        }
      }
    }
    const first=[...memberIds].sort()[0];
    const zone={id,a,z,flow,trunkFlow,dn,first,rows:memberRows,units,perimeter,routing,supplyZ};
    for(const pod of memberIds)central.set(pod,zone);
  }

  for (const [key, prs] of [...pods.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const podId = prs[0].row.podId ?? prs[0].row.id;
    const axis = prs[0].row.axis;
    const pod = safe(podId);
    const serving = hallCdus.filter(cdu => servesPod(cdu, podId)).sort((a, b) => (a.id < b.id ? -1 : 1));
    const cduIds = serving.map((c) => c.id);
    const A0 = Math.min(...prs.flatMap((p) => p.racks.map((r) => r.a0)));
    const A1 = Math.max(...prs.flatMap((p) => p.racks.map((r) => r.a1)));
    const cduAlong = serving.map((c) => (axis === 'x' ? c.position.x : c.position.y));
    const centralZone=central.get(podId);
    const supplyZ=centralZone?.supplyZ??zS;
    const far = centralZone ? centralZone.a>(A0+A1)/2
      : cduAlong.length > 0 && cduAlong.reduce((s, v) => s + v, 0) / cduAlong.length > (A0 + A1) / 2;
    // cross zone: beyond the pod's rows (busway / tap-off extent, in-row CDUs included) and its containment, else the old liquid-rack end
    const conts = (opts.containments ?? []).filter((c) => c.hallId === hall.id && c.podId === podId);
    const Z0 = Math.min(A0, ...prs.map((p) => p.row.a0), ...conts.map((c) => (axis === 'x' ? c.rect.x : c.rect.y)));
    const Z1 = Math.max(A1, ...prs.map((p) => p.row.a1), ...conts.map((c) => (axis === 'x' ? c.rect.x + c.rect.w : c.rect.y + c.rect.d)));
    const zoneOk = far ? Z1 + 0.45 + 0.15 <= hallAlong(axis) - 0.05 : Z0 - 0.45 - 0.15 >= 0.05;
    const E0 = zoneOk ? Z0 : A0;
    const E1 = zoneOk ? Z1 : A1;
    const aS = centralZone?.a ?? (far ? E1 + 0.45 : E0 - 0.45);
    const aR = centralZone?.a ?? (far ? E1 + 0.25 : E0 - 0.25);
    const loopBase = podId + (pods.size > 1 && [...pods.keys()].filter((k) => k.startsWith(`${podId}|`)).length > 1 ? `/${axis}` : '');
    let podFlow = 0;
    const podFlowPre = prs.reduce((s, p) => s + p.racks.reduce((t, r) => t + r.flow, 0), 0);
    const zR = centralZone?.z ?? returnLevel(pipeOdM(diameter(podFlowPre)), pipeOdM(diameter(podFlowPre)));

    // Defer the inlet span until the exact CDU socket landings are known.
    const inlets = new Map<RowPlan, {row: PipeRun; links: PipeRun[]; face: number; tap: number}[]>();
    // row headers (split per RCU loop) + branches
    for (const p of prs) {
      const { row, racks } = p;
      const rid = safe(row.id);
      // loops in feed order (nearest the cross header first)
      const ordered = far ? [...racks].reverse() : racks;
      const groups: { loop?: string; racks: LiquidRack[] }[] = [];
      for (const r of ordered) {
        const g = groups[groups.length - 1];
        if (g && g.loop === r.loop) g.racks.push(r);
        else groups.push({ loop: r.loop, racks: [r] });
      }
      const rowFlow = racks.reduce((s, r) => s + r.flow, 0);
      // An oversized shared riser can sit under the adjacent return lane even
      // when the two row headers fit side by side. Keep the return header at
      // the upper tier through that row, above the supply riser's handoff.
      const rowOd = pipeOdM(diameter(rowFlow));
      // The cross header and the Helios row return share one elevation. The
      // return only drops after the rack takeoff, at the rack connection.
      const raisedReturn = !!centralZone || heliosRows.has(p) || p.stacked || serving.some(cdu =>
        row.memberIds.includes(cdu.id) && (sharedCduPods.get(cdu.id)?.size ?? 0) > 1
        && (rowOd + pipeOdM(diameter(riserDesignFlow.get(cdu.id)!))) / 2
          + TCS_PIPE_CLEARANCE_M.value > Math.abs(p.cR - p.cS) + 1e-6);
      podFlow += rowFlow;
      let remaining = rowFlow;
      let startS = aS;
      let startR = aR;
      groups.forEach((g, gi) => {
        const loopId = g.loop !== undefined ? `${loopBase}/${safe(g.loop)}` : loopBase;
        const gA0 = Math.min(...g.racks.map((r) => r.a0));
        const gA1 = Math.max(...g.racks.map((r) => r.a1));
        const last = gi === groups.length - 1;
        const next = groups[gi + 1];
        // segment end: the far end of the group, or the midpoint of the break to the next loop
        const terminal = g.racks.at(-1)!;
        const endA = last ? terminal.a : far ? (gA0 + Math.max(...next.racks.map((r) => r.a1))) / 2 : (gA1 + Math.min(...next.racks.map((r) => r.a0))) / 2;
        const flow = round6(remaining);
        const dn = diameter(flow);
        // Stacked return taps shift along the row to clear the supply header.
        const returnTap = (r: LiquidRack) => p.stacked
          ? Math.min(r.a1 - 0.03, r.a + (pipeOdM(dn) + pipeOdM(diameter(r.flow))) / 2 + TCS_PIPE_CLEARANCE_M.value) : r.a;
        const endR = last ? returnTap(terminal) : endA;
        const suffix = groups.length > 1 ? `:L${gi + 1}` : '';
        const base = { hallId: hall.id, cduIds, rowId: row.id, podId, loopId, flowLpm: flow, dnMM: dn, kind: 'header' as const, part: 'row' as const };
        const sPts = [V(axis, startS, p.cS, supplyZ), V(axis, endA, p.cS, supplyZ)];
        const zRow = raisedReturn ? zR : supplyZ;
        const rPts = gi === 0 && !raisedReturn ? [V(axis, startR, p.cR, zR), V(axis, startR, p.cR, supplyZ), V(axis, endR, p.cR, supplyZ)] : [V(axis, startR, p.cR, zRow), V(axis, endR, p.cR, zRow)];
        const headers: PipeRun[] = [
          { ...base, id: `tcs-S:${rid}:row${suffix}`, system: 'tcs-supply', points: sPts },
          { ...base, id: `tcs-R:${rid}:row${suffix}`, system: 'tcs-return', points: rPts },
        ];
        if (gi === 0) inlets.set(p, headers.map(row => ({row, links: [], face: far ? gA1 : gA0,
          tap: row.system === 'tcs-supply' ? g.racks[0].a : returnTap(g.racks[0])})));
        else headers.forEach(push);
        if (!last) {
          fittings.push({ id: `iv:${rid}:L${gi + 1}-${gi + 2}:S`, kind: 'isolation-valve', at: V(axis, endA, p.cS, supplyZ), runId: `tcs-S:${rid}:row${suffix}` });
          fittings.push({ id: `iv:${rid}:L${gi + 1}-${gi + 2}:R`, kind: 'isolation-valve', at: V(axis, endA, p.cR, zRow), runId: `tcs-R:${rid}:row${suffix}` });
        }
        const branchMedium = hall.tcsRouting?.mode === 'header-hose' ? { medium: 'hose' as const } : {};
        for (const r of g.racks) {
          const tag = safe(r.e.tag || r.e.id);
          const bdn = diameter(r.flow);
          const bb = { ...branchMedium, hallId: hall.id, equipmentId:r.e.id, cduIds, rowId: row.id, podId, loopId, flowLpm: r.flow, dnMM: bdn, kind: 'branch' as const };
          const zTop = r.top + 0.05;
          const model = branchMedium.medium ? findCatalogItem(r.e.catalogId) : undefined;
          const branchPoints = (tap: Vec3, circuit: 'supply' | 'return') => {
            if (model?.asset?.parametricDetail !== 'helios-rack') return [tap, { ...tap, z: zTop }];
            const inlet = heliosManifoldInlet(model.dims, circuit);
            const angle = r.e.rotationDeg * Math.PI / 180;
            const target = {
              x: r.e.position.x + Math.cos(angle) * inlet.x - Math.sin(angle) * inlet.y,
              y: r.e.position.y + Math.sin(angle) * inlet.x + Math.cos(angle) * inlet.y,
              z: (r.e.elevation ?? 0) + inlet.z,
            };
            const shoulder = r.top + pipeOdM(bdn) / 2 + TCS_PIPE_CLEARANCE_M.value;
            const turn = V(axis, target[axis], tap[axis === 'x' ? 'y' : 'x'], shoulder);
            return roundHoseBends([tap, { ...tap, z: shoulder }, turn, { ...target, z: shoulder }, target]);
          };
          runs.push({ ...bb, id: `tcs-S:${tag}:branch`, system: 'tcs-supply', points: branchPoints(V(axis, r.a, p.cS, supplyZ), 'supply') });
          // stacked: the return branch drops beside the supply header (along the row), inside the rack footprint
          const aR = returnTap(r);
          runs.push({ ...bb, id: `tcs-R:${tag}:branch`, system: 'tcs-return', points: branchPoints(V(axis, aR, p.cR, zRow), 'return') });
          const zIv = Math.max(zTop + 0.02, supplyZ - 0.15);
          fittings.push({ id: `iv:${tag}:S`, kind: 'isolation-valve', at: V(axis, r.a, p.cS, zIv), equipmentId: r.e.id, runId: `tcs-S:${tag}:branch` });
          fittings.push({ id: `iv:${tag}:R`, kind: 'isolation-valve', at: V(axis, aR, p.cR, zIv), equipmentId: r.e.id, runId: `tcs-R:${tag}:branch` });
          fittings.push({ id: `epiv:${tag}`, kind: 'epiv', at: V(axis, r.a, p.cS, Math.min(zTop + 0.01, zIv)), equipmentId: r.e.id, runId: `tcs-S:${tag}:branch` });
        }
        remaining -= g.racks.reduce((s, r) => s + r.flow, 0);
        startS = endA;
        startR = endA;
      });
    }
    podFlow = round6(podFlow);

    // cross headers (span every row header and every in-pod CDU)
    const inPod = serving.filter((c) => c.podId === podId);
    const cCdu = (c: EquipmentInstance) => (axis === 'x' ? c.position.y : c.position.x);
    const aCdu = (c: EquipmentInstance) => (axis === 'x' ? c.position.x : c.position.y);
    const csS = [...prs.map((p) => p.cS), ...inPod.map(cCdu)];
    const csR = [...prs.map((p) => p.cR), ...inPod.map(cCdu)];
    const podDn = diameter(podFlow);
    const cross = { hallId: hall.id, cduIds, podId, loopId: loopBase, flowLpm: podFlow, dnMM: podDn, kind: 'header' as const, part: 'cross' as const };
    const sMin = Math.min(...csS);
    const sMax = Math.max(...csS);
    const rMin = Math.min(...csR);
    const rMax = Math.max(...csR);
    // the return cross header rises at each row header start; its span is drawn at zR
    const crossTaps = { S: prs.map(p => p.cS), R: prs.map(p => p.cR) };

    // links (one per serving CDU and system; flow shared evenly between the pod's CDUs)
    const share=serving.length?round6((centralZone?.flow??podFlow)/serving.length):0;
    for (const c of (centralZone ? centralZone.perimeter ? [] : inPod : serving)) {
      const t = safe(c.tag || c.id);
      riserFlow.set(c.id, (riserFlow.get(c.id) ?? 0) + share);
      riserPods.set(c.id, [...(riserPods.get(c.id) ?? []), podId]);
      const ca = aCdu(c);
      const cc = cCdu(c);
      // Links to multiple pods can share a physical span. Size it for the CDU's combined failover flow.
      const dn = diameter(riserDesignFlow.get(c.id) ?? share);
      const shared = (sharedCduPods.get(c.id)?.size ?? 0) > 1;
      const lb = { hallId: hall.id, cduIds: [c.id], podId, loopId: loopBase, flowLpm: share, dnMM: dn, kind: 'header' as const, part: 'link' as const };
      const half = (pipeOdM(dn) + TCS_PIPE_CLEARANCE_M.value * 2.5) / 2;
      const item=findCatalogItem(c.catalogId),connections=item?.cdu?.pipeConnections;
      const ports=item?cduWorldPorts(c,item.dims,connections):[];
      const alongOf=(p:Vec3)=>axis==='x'?p.x:p.y;
      const supply=ports.find(port=>port.id==='tcs-supply'),ret=ports.find(port=>port.id==='tcs-return');
      const portGap=supply&&ret?alongOf(ret.tip)-alongOf(supply.tip):0;
      // Put each landing at least one pipe diameter and clearance away from the
      // midpoint between aligned flanges, so the crossover clears the opposite riser.
      const landingGap=connections?2*(Math.max(pipeOdM(dn),connections.diameterMM/1000+.01)+TCS_PIPE_CLEARANCE_M.value):0;
      const landingShift=Math.sign(portGap||1)*Math.max(0,landingGap-Math.abs(portGap))/2;
      // The return crosses the supply lane. At an edge-mounted socket
      // there may be no room for that crossing on the outside of the
      // supply elbow. Land both inboard, with the return beyond the turn.
      let sLanding=supply?alongOf(supply.tip)-landingShift:ca-.15;
      let rLanding=ret?alongOf(ret.tip)+landingShift:ca+.15;
      if(item&&connections&&supply&&ret&&landingShift){
        const rect=footprintRect(item.dims,c.position,c.rotationDeg);
        const edge=rect[axis],length=axis==='x'?rect.w:rect.d;
        const margin=pipeOdM(dn)/2+TCS_PIPE_CLEARANCE_M.value;
        if(Math.min(sLanding,rLanding)<edge+margin||Math.max(sLanding,rLanding)>edge+length-margin){
          const sign=alongOf(supply.tip)<ca?1:-1;
          const inner=sign>0?Math.max(sLanding,rLanding):Math.min(sLanding,rLanding);
          const outer=inner+sign*landingGap;
          if(outer>=edge+margin&&outer<=edge+length-margin){
            sLanding=inner;
            rLanding=outer;
          }
        }
      }
      for (const [sys, zEnd, along, aX, lo, hi, dc] of [['S', zS, sLanding, aS, sMin, sMax, -half], ['R', zR, rLanding, aR, rMin, rMax, half]] as const) {
        const system=sys==='S'?'tcs-supply':'tcs-return';
        const lane = plans.find((q) => q.row.memberIds.includes(c.id));
        const c0 = lane ? (sys === 'S' ? lane.cS : lane.cR) : cc + dc;
        const raisedLink = shared || (lane && (lane.stacked || heliosRows.has(lane)));
        const zLink = raisedLink && sys === 'R' ? zR : supplyZ;
        const cNear = centralZone ? c0 : Math.min(Math.max(c0, lo), hi);
        crossTaps[sys].push(cNear);
        const pts = [V(axis, along, c0, zLink)];
        cduTargets.set(c.id,[...(cduTargets.get(c.id)??[]),{system,point:pts[0],flow:share}]);
        // a CDU off the rows (gallery, perimeter) runs along the row axis to the cross zone first, so it never crosses a busway band — in
        // a lane clear of the row bands and containment it passes (QA backlog geometry)
        if (!lane) {
          const cL = clearLane(axis, c0, along, aX, pipeOdM(dn) / 2);
          if (Math.abs(cL - c0) > 1e-6) pts.push(V(axis, along, cL, zLink));
          if (Math.abs(cNear - cL) > 1e-6) pts.push(V(axis, aX, cL, zLink));
        } else if (Math.abs(cNear - c0) > 1e-6) pts.push(V(axis, along, cNear, zLink));
        pts.push(V(axis, aX, cNear, zLink));
        if (zEnd - zLink > 1e-6) pts.push(V(axis, aX, cNear, zEnd));
        if (pts.some(point=>Math.hypot(point.x-pts[0].x,point.y-pts[0].y,point.z-pts[0].z)>1e-6)) {
          const link: PipeRun = { ...lb, id: `tcs-${sys}:${t}:link:${pod}`, system, points: pts };
          const inlet = lane && inlets.get(lane)?.find(entry => entry.row.system === system);
          const sign = far ? -1 : 1;
          if (inlet && cNear === c0 && inlet.row.points.at(-1)!.z === zLink
            && (along-aX)*sign > 1e-6 && (inlet.tap-along)*sign > 1e-6) inlet.links.push(link);
          else push(link);
        }
      }
    }
    // Split common spans at tees before clipping. A row must never double
    // back over its feed. Without a cross header the first pump is the end.
    for (const entries of inlets.values()) for (const { row, links, face, tap: firstTap } of entries) {
      if (links.length) {
        const standalone = !centralZone && prs.length === 1 && links.length === serving.length;
        const direction = far ? -1 : 1;
        links.sort((a,b) => direction * (a.points[0][axis] - b.points[0][axis]));
        const last = links.at(-1)!.points[0];
        const joint = (face-last[axis])*direction > 1e-6 ? face : (last[axis]+firstTap)/2;
        const start = standalone ? { ...last, [axis]: joint } : last;
        row.points = [start, row.points.at(-1)!];
        links.forEach((link, i) => {
          const tap = link.points[0];
          const next = standalone ? links[i+1]?.points[0] ?? start : links[i-1]?.points[0];
          if (next) link.points = [tap, next];
          // Net flow can reverse at a tee. Keep at least the socket design
          // bore, and allow for the full row demand during a pump transfer.
          const rowDemand = row.flowLpm!;
          const transfer = standalone ? (i+1)*share : Math.abs(rowDemand - (links.length-i)*share);
          link.dnMM = Math.max(link.dnMM, diameter(reserve ? Math.max(rowDemand,transfer) : transfer));
          if (!next || Math.abs(tap[axis] - next[axis]) > 1e-6) push(link);
        });
      }
      push(row);
    }
    // Ends terminate at the outermost real takeoffs, not at unused CDU centerlines.
    for (const [sys, a, z, system] of [['S', aS, supplyZ, 'tcs-supply'], ['R', aR, zR, 'tcs-return']] as const) {
      if(centralZone){
        if(podId===centralZone.first){
          const taps=centralZone.rows.map(plan=>sys==='S'?plan.cS:plan.cR);
          const low=Math.min(...taps), high=Math.max(...taps);
          const addTrunk=(from:number,to:number)=>{
            if(to-from<=1e-6)return;
            push({...cross,id:`tcs-${sys}:${safe(centralZone.id)}:trunk`,podId:undefined,loopId:centralZone.id,system,
              part:'zone-trunk',dnMM:centralZone.dn,flowLpm:round6(centralZone.trunkFlow),
              points:[V(axis,a,from,z),V(axis,a,to,z)]});
          };
          if(!centralZone.perimeter)addTrunk(low,high);
          if(centralZone.perimeter){
            const routing=centralZone.routing;
            const gallery=centralZone.units;
            const normal=axis==='x'?'y':'x';
            const depth=normal==='y'?hall.depth:hall.width;
            const compact=gallery[0].meta?.compactGallery===true;
            const isNorth=gallery[0].position[normal]<depth/2;
            const returnPipe=sys==='R', radius=pipeOdM(centralZone.dn)/2;
            const tierClearance=TCS_PIPE_CLEARANCE_M.value;
            const carried=tiers.reduce((top,tier)=>Math.max(top,tier.z+tier.heightM/2),zR);
            const raisedZ=round6(carried+radius+2*tierClearance+(returnPipe?2*radius+2*tierClearance:0));
            const fromEdge=radius+.11+(returnPipe?0:2*radius+2*tierClearance);
            const bankC=gallery[0].position[normal];
            const bankCenter=gallery.reduce((sum,unit)=>sum+unit.position[axis],0)/gallery.length;
            const offset=radius+2*tierClearance;
            const direction=returnPipe?1:-1;
            const middle=Math.min(high,Math.max(low,(low+high)/2+direction*offset));
            const near=bankC<(low+high)/2;
            const feedsAtLow=routing?.feed==='far'?!near:near;
            const allTaps=centralZone.rows.flatMap(plan=>[plan.cS,plan.cR]);
            const outerTap=feedsAtLow?Math.min(...allTaps):Math.max(...allTaps);
            // Set the descending supply leg beyond the return trunk and its first tee.
            // The short extension between the landing and tee carries flow.
            const landingGap=2*radius+2*tierClearance;
            const side=feedsAtLow?-1:1;
            const endLanding=(routing?.straightFeed==='setback'||routing?.straightFeed==='aisle')?outerTap+side*landingGap*(returnPipe?1:2):
              returnPipe?(feedsAtLow?low:high):outerTap+side*landingGap;
            const meetY=round6(!routing||routing.feed==='center'
              ||endLanding<radius||endLanding>depth-radius?middle:endLanding);
            addTrunk(Math.min(meetY,low),Math.max(meetY,high));
            const feed={...cross,system,dnMM:centralZone.dn,loopId:centralZone.id,
              flowLpm:round6(centralZone.flow),podId:undefined,part:'link' as const};
            const ports=gallery.flatMap(unit=>{
              const item=findCatalogItem(unit.catalogId);
              const port=item&&cduWorldPorts(unit,item.dims,item.cdu?.pipeConnections).find(port=>port.id===system);
              return port?[{unit,tip:port.tip}]:[];
            });
            const alongPorts=ports.map(({tip})=>tip[axis]);
            const takeoff=routing?.alignFeed
              ?Math.min(Math.max(...alongPorts),Math.max(Math.min(...alongPorts),a)):bankCenter;
            const feedX=round6(takeoff+direction*offset);
            const portC=ports.reduce((sum,{tip})=>sum+tip[normal],0)/Math.max(1,ports.length);
            const galleryY=compact?round6(portC+Math.sign(portC-bankC)*(radius+.12)):
              isNorth?fromEdge:depth-fromEdge;
            const useLocalElevation=route?.zoneElevations?.[centralZone.id]??routing?.elevation;
            const local=useLocalElevation==='local'||useLocalElevation===(returnPipe?'return-local':'supply-local');
            const atElevation=(height:number,bypass:boolean,alongFeed=feedX,aisle?:number)=>{
              const start=V(axis,alongFeed,galleryY,height),end=V(axis,alongFeed,meetY,height);
              const feedPoints=aisle===undefined?[
                ...(bypass?bridgeGalleryLeg(start,end,obstacles,radius+tierClearance):[start,end]),
                V(axis,alongFeed,meetY,z),V(axis,a,meetY,z),
              ]:[start,V(axis,alongFeed,aisle,z),V(axis,a,aisle,z),V(axis,a,meetY,z)];
              const tapsX=[alongFeed,...alongPorts];
              const header=[V(axis,Math.min(...tapsX),galleryY,height),V(axis,Math.max(...tapsX),galleryY,height)];
              const risers=ports.map(({unit,tip})=>{
                const dnMM=diameter(riserDesignFlow.get(unit.id)??centralZone.flow/gallery.length);
                return {unit,tip,dnMM,points:[tip,V(axis,tip[axis],tip[normal],height),V(axis,tip[axis],galleryY,height)]};
              });
              return {feedPoints,header,risers,height};
            };
            if(ports.length!==gallery.length||galleryY<radius||galleryY>depth-radius)continue;
            let selected=atElevation(raisedZ,false);
            const feedFits=(points:Vec3[])=>points.every(point=>point.z+radius<=hall.clearHeight)
              &&clearsGalleryObstacles(points,obstacles,radius+tierClearance,true);
            const manifoldFits=(candidate:ReturnType<typeof atElevation>)=>
              clearsGalleryObstacles(candidate.header,obstacles,radius+tierClearance)
              &&candidate.risers.every(riser=>clearsGalleryObstacles(riser.points,obstacles,pipeOdM(riser.dnMM)/2+tierClearance));
            const fits=(candidate:ReturnType<typeof atElevation>)=>feedFits(candidate.feedPoints)&&manifoldFits(candidate);
            const minimum=round6(Math.max(z,...ports.map(({tip})=>tip.z+.035)));
            if(local&&!singleTransition){
              const low=atElevation(minimum,true);
              if(fits(low))selected=low;
            }
            let serviceAisle=false;
            if(routing?.straightFeed==='aisle'&&!singleTransition&&minimum<=z+1e-6){
              const available=hallAisles[axis].filter(aisle=>aisle>Math.min(galleryY,meetY)&&aisle<Math.max(galleryY,meetY));
              // Use the nearest clear working aisle to the trunk. No vertical turn is
              // added in the corridor, and the takeoff stays on the CDU manifold.
              available.sort((a,b)=>Math.abs(a-meetY)-Math.abs(b-meetY));
              for(const aisle of available){
                if(!aisleClear(axis,feedX,a,aisle))continue;
                const horizontal=atElevation(z,false,feedX,aisle);
                if(!fits(horizontal))continue;
                selected=horizontal;
                serviceAisle=true;
                break;
              }
            }
            if(routing?.straightFeed&&!singleTransition&&!serviceAisle){
              // Connect at the rack trunk's along-axis coordinate, eliminating the
              // final lateral jog. The two levels remain subject to pipe clearance.
              const floor=routing.straightFeed==='stacked'&&returnPipe
                ?Math.max(minimum,z+2*radius+tierClearance):minimum;
              for(const height of flatGalleryHeights(floor,Math.min(raisedZ,hall.clearHeight-radius),obstacles,radius+tierClearance)){
                const straight=atElevation(height,false,a);
                if(!fits(straight))continue;
                selected=straight;
                break;
              }
            }
            if(singleTransition){
              const minBankZ=round6(Math.max(...ports.map(({tip})=>tip.z+.1)));
              const requestedAlong=routing?.straightFeed&&routing.straightFeed!=='aisle'?a:feedX;
              const front=obstacles.find(box=>box.front?.axis===axis&&box.min[normal]>Math.min(galleryY,meetY)
                &&box.max[normal]<Math.max(galleryY,meetY));
              const sleeveMargin=radius+tierClearance+.001;
              // Leave the bank through its front wall. The lateral leg meets a trunk outside the bank's span.
              const along=front?round6(Math.min(front.max[axis]-sleeveMargin,Math.max(front.min[axis]+sleeveMargin,requestedAlong))):requestedAlong;
              const plans:{along:number;aisle?:number;path:Vec3[]}[]=[];
              if(routing?.straightFeed==='aisle'){
                const available=hallAisles[axis].filter(aisle=>aisle>Math.min(galleryY,meetY)&&aisle<Math.max(galleryY,meetY));
                available.sort((a,b)=>Math.abs(a-meetY)-Math.abs(b-meetY));
                for(const aisle of available){
                  if(aisleClear(axis,along,a,aisle))plans.push({along,aisle,path:atElevation(z,false,along,aisle).feedPoints});
                }
              }
              plans.push({along,path:atElevation(z,false,along).feedPoints});
              const bankHeights=z>=minBankZ?[z,...flatGalleryHeights(minBankZ,z,obstacles,radius+tierClearance)]:[];
              let found=false;
              for(const height of new Set(bankHeights)){
                for(const plan of plans){
                  const candidate=atElevation(height,false,plan.along,plan.aisle);
                  if(!manifoldFits(candidate))continue;
                  for(const feedPoints of singleRiseGalleryPaths(plan.path,height,z)){
                    if(!feedFits(feedPoints))continue;
                    selected={...candidate,feedPoints};
                    serviceAisle=plan.aisle!==undefined;
                    found=true;
                    break;
                  }
                  if(found)break;
                }
                if(found)break;
              }
              if(!found)continue;
            }
            if(selected.height+radius>hall.clearHeight)continue;
            const {feedPoints,header,risers}=selected;
            push({...feed,id:`tcs-${sys}:${safe(centralZone.id)}:gallery-feed`,points:feedPoints,...(serviceAisle?{serviceAisle:true}:{})});
            push({...feed,id:`tcs-${sys}:${safe(centralZone.id)}:gallery-header`,points:header});
            const riserFlow = round6(centralZone.flow / Math.max(1, risers.length));
            for(const {unit,tip,dnMM,points} of risers){
              const riserId=`tcs-${sys}:${safe(unit.tag||unit.id)}:riser`;
              push({...feed,flowLpm:riserFlow,id:riserId,kind:'riser',part:undefined,equipmentId:unit.id,cduIds:[unit.id],dnMM,points});
              fittings.push({id:`iv:${riserId}`,kind:'isolation-valve',at:V(axis,tip[axis],tip[normal],tip.z+.1),
                equipmentId:unit.id,runId:riserId});
            }
          }
        }
        continue;
      }
      const lo = Math.min(...crossTaps[sys]), hi = Math.max(...crossTaps[sys]);
      // A single takeoff has no cross span. Its pipes meet at the same node.
      if (hi-lo>1e-6) push({ ...cross, id: `tcs-${sys}:${pod}${key.endsWith('|y') && loopBase !== podId ? '-y' : ''}:cross`,
        system,points:[V(axis,a,lo,z),V(axis,a,hi,z)] });

    }
  }

  // Socket-to-header risers; extra landings for a shared CDU use the same socket (kind 'drop').
  for (const c of hallCdus.filter((x) => riserFlow.has(x.id)).sort((a, b) => (a.id < b.id ? -1 : 1))) {
    const it = findCatalogItem(c.catalogId);
    if(!it)continue;
    const t = safe(c.tag || c.id);
    const flow = round6(riserFlow.get(c.id)!);
    const dn = diameter(riserDesignFlow.get(c.id)??flow);
    const axis = plans.find((p) => (riserPods.get(c.id) ?? []).includes(p.row.podId ?? p.row.id))?.row.axis ?? 'x';
    const base = { hallId: hall.id, cduIds: [c.id], flowLpm: flow, dnMM: dn, kind: 'riser' as const, ...(c.podId ? { podId: c.podId } : {}) };
    for(const port of cduWorldPorts(c,it.dims,it.cdu?.pipeConnections).filter(p=>p.circuit==='tcs')){
      const targets=(cduTargets.get(c.id)??[]).filter(target=>target.system===port.id);
      const unique=[...new Map(targets.map(target=>[JSON.stringify(target.point),target])).values()];
      unique.forEach((target,i)=>{
        const sys=port.direction==='supply'?'S':'R',id=`tcs-${sys}:${t}:riser${i?`:tap${i+1}`:''}`;
        // Complete the lateral handoff near the roof, before rising into its own lane.
        // Raising first would cut a supply connector through the return header.
        // A stacked return must rise outside the lower supply tube. The vendor
        // return socket can also be under the busway, so jog rearward at roof level.
        const vendorFlanges = it.cdu?.pipeConnections;
        const clearance=vendorFlanges?pipeOdM(dn)/2+TCS_PIPE_CLEARANCE_M.value:0;
        const rise=Math.max(clearance,port.direction==='supply'?.01:.03);
        const stackedReturn = port.direction==='return' && target.point.z>zS+1e-6;
        const bridgeZ=round6(stackedReturn&&!vendorFlanges?target.point.z:port.tip.z+rise);
        const lift={...port.tip,z:bridgeZ},turn=axis==='x'?{x:target.point.x,y:port.tip.y,z:bridgeZ}:{x:port.tip.x,y:target.point.y,z:bridgeZ};
        let landing = target.point;
        if (vendorFlanges && stackedReturn) {
          const cross = axis === 'x' ? 'y' : 'x';
          const rear = Math.sign(target.point[cross] - c.position[cross]) || 1;
          landing = {...target.point, [cross]:round6(target.point[cross]+rear*(pipeOdM(dn)+TCS_PIPE_CLEARANCE_M.value))};
        }
        const points=[port.tip,lift,turn,{...landing,z:bridgeZ},landing,target.point].filter((p,j,list)=>j===0||Math.hypot(p.x-list[j-1].x,p.y-list[j-1].y,p.z-list[j-1].z)>1e-7);
        push({...base,id,kind:i?'drop':'riser',equipmentId:c.id,system:port.id as 'tcs-supply'|'tcs-return',points,...(i?{flowLpm:target.flow}:{})});
        if(i===0){
          // Keep a small-bore valve off the flange reducer. Use the
          // straight vertical landing and the inlet leg for the strainer.
          const offset=vendorFlanges&&landing.z-bridgeZ>.15&&Math.abs(turn[axis]-lift[axis])>.14;
          const valve=offset?{...landing,z:round6((landing.z+bridgeZ)/2)}:{...port.tip,z:round6((port.tip.z+bridgeZ)/2)};
          const strainer=offset?{...lift,[axis]:round6((lift[axis]+turn[axis])/2)}:valve;
          fittings.push({id:`iv:${t}:riser:${sys}`,kind:'isolation-valve',at:valve,equipmentId:c.id,runId:id});
          if(sys==='S')fittings.push({id:`strainer:${t}`,kind:'strainer',at:strainer,equipmentId:c.id,runId:id});
        }
      });
    }
  }
  if(singleTransition){
    const zones=new Map([...central.values()].filter(zone=>zone.perimeter).flatMap(zone=>zone.units.map(unit=>[unit.id,zone.id] as const)));
    return routePipeForest({hallId:hall.id,runs:mergeSharedRowHeaders(runs,run=>zones.get(run.cduIds[0]),diameter),fittings});
  }
  return routePipeForest({ hallId: hall.id, runs, fittings }, { diameter, pumpFlow: riserDesignFlow });
}

export function hallGalleryObstacles(hall:Hall,rows:readonly RowGroup[],equipment:EquipmentInstance[],
  containments:readonly Containment[],services:Pick<Project,'trays'|'busways'|'reservations'>){
  const storedTrays=services.trays?.filter(tray=>tray.hallId===hall.id&&tray.points.length>=2);
  const storedBars=services.busways?.filter(bar=>bar.hallId===hall.id);
  return galleryObstacles(hall,storedTrays?.length?storedTrays:fallbackTrays(hall,rows),
    storedBars?.length?storedBars:buildBusways(hall,rows,equipment),
    containments,services.reservations??[],shellPrims(hall,{equipment,
      containments:[...containments],reservations:services.reservations}).filter(prim=>prim.emitter==='light'));
}

/** buildPipes for a project hall: rows from rows.ts, CDUs + equipment of the hall. */
export function buildHallPipes(project: { equipment: readonly EquipmentInstance[]; containments?: readonly Containment[]; cooling?:Pick<Project['cooling'],'tcsReserveCdusPerLoop'|'tcsDesignVelocityMs'> } & Pick<Project,'trays'|'busways'|'reservations'>, hall: Hall, rows: readonly RowGroup[]): PipeNetwork {
  const eq = project.equipment.filter((e) => e.hallId === hall.id);
  const cdus = eq.filter((e) => findCatalogItem(e.catalogId)?.category === 'cdu');
  const velocity=project.cooling?.tcsDesignVelocityMs;
  return buildPipes(hall, rows, cdus, hall.verticals, { equipment:eq,containments:project.containments??[],services:project,
    maxVelocityMs:velocity&&Number.isFinite(velocity)&&velocity>0?velocity:undefined,reserveCdusPerLoop:project.cooling?.tcsReserveCdusPerLoop });
}
