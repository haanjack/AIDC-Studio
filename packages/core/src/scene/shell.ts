// r4 stream A0 (spec §2.1 G8–G10): architectural shell prims of one hall. Pure and deterministic.
//   walls        0.30 m slabs outside the hall rectangle (existing viewer / USD convention), height clearHeight + ceilingPlenumHeight,
//                split around room doors (a header box above each door)
//   slab         graphic slab under hall + walls, thickness Hall.verticals.slabThicknessM ?? 0.30 (estimate)
//   ceiling      plane at clearHeight (existing); deck plane at clearHeight + ceilingPlenumHeight when a plenum exists
//   columns      column / shaft keepouts, floor to deck
//   doors        'door' keepouts as openings through the nearest wall; Keepout.door defaults: leaves 2 if opening ≥ 1.2 m else 1,
//                swing 'in', clear height 2.4 m (estimate; 2.4 existing in export/layout.ts)
//   partitions   separate-room partitions to the clear height, closed to both walls (layout/geometry3d.ts partitionWalls, D4)
//   containment  side blanking panels, roof or ducted chimney to the declared ceiling, end doors
//                per Containment.doorType (default 'sliding', existing viewer)
//   lights       preferred strip elevation max(2.6, trayHeight), bounded below the actual ceiling (visual default)
//   floor marks  hall outline, egress / ramp / other keepouts, reserve positions (planes at z = 0)
import { regionCells, regionOutline, regionContainsPoint, regionContainsPolyline } from '../facility/geometry.ts';
import { findCatalogItem } from '../catalog/catalog.ts';
import { footprintRect } from '../model/geometry.ts';
import type { Containment, EquipmentInstance, Hall, Keepout, KeepoutDoor, Project, Vec3 } from '../model/types.ts';
import { partitionWalls } from '../layout/geometry3d.ts';
import {galleryDoor,galleryPipeOpening,galleryWallPanels,type GalleryOpening} from '../layout/galleryEnclosure.ts';
import { blockingKeepouts, rowGroupsFromEquipment } from '../layout/rows.ts';
import type { Prim } from './prims.ts';

/** wall slab thickness (m), existing viewer / USD convention */
export const WALL_THICKNESS_M = 0.3;
/** default graphic slab thickness (m), estimate */
export const DEFAULT_SLAB_THICKNESS_M = 0.3;
/** default room door clear height (m), existing (export/layout.ts) */
export const DEFAULT_DOOR_CLEAR_HEIGHT_M = 2.4;
/** containment frame section (m), existing viewer */
export const CONTAINMENT_FRAME_M = 0.05;

const v = (x: number, y: number, z: number) => ({ x, y, z });
const r6 = (n: number) => Math.round(n * 1e6) / 1e6;

/** Resolved door data of a 'door' keepout (defaults tagged estimate). */
export function keepoutDoor(k: Keepout): KeepoutDoor & { clearHeightM: number; source: 'existing' | 'estimate' } {
  const opening = Math.max(k.rect.w, k.rect.d);
  if (k.door) return { leaves: k.door.leaves, swing: k.door.swing, clearHeightM: k.door.clearHeightM ?? DEFAULT_DOOR_CLEAR_HEIGHT_M, source: 'existing' };
  return { leaves: opening >= 1.2 ? 2 : 1, swing: 'in', clearHeightM: DEFAULT_DOOR_CLEAR_HEIGHT_M, source: 'estimate' };
}

/** Wall a keepout rectangle sits against (nearest wall of the hall rectangle). */
export function keepoutWall(hall: Hall, k: Keepout): 'N' | 'S' | 'E' | 'W' {
  const { x, y, w, d } = k.rect;
  const cand: ['N' | 'S' | 'E' | 'W', number][] = [
    ['W', x],
    ['E', hall.width - (x + w)],
    ['S', y],
    ['N', hall.depth - (y + d)],
  ];
  return cand.reduce((p, q) => (q[1] < p[1] - 1e-9 ? q : p))[0];
}

/** Preferred visual mounting elevation, bounded below the real ceiling; not a code-compliance rule. */
export function fixtureHeight(hall: Hall): number {
  return Math.min(Math.max(2.6, hall.trayHeight), Math.max(0.05, hall.clearHeight - 0.2));
}

const RACK_CATS = new Set(['gpu-rack', 'cpu-rack', 'storage-rack', 'network-rack', 'mgmt-rack']);

/** Dominant row axis from the rack rotations (0/180 → rows along X); falls back to the layout policy, then the long side. */
export function dominantRowAxis(hall: Hall, items: readonly EquipmentInstance[]): 'x' | 'y' {
  let x = 0;
  let y = 0;
  for (const e of items) {
    const it = findCatalogItem(e.catalogId);
    if (!it || !RACK_CATS.has(it.category)) continue;
    if (e.rotationDeg % 180 === 0) x++;
    else y++;
  }
  if (x || y) return x >= y ? 'x' : 'y';
  return hall.layoutPolicy?.orientation ?? (hall.width >= hall.depth ? 'x' : 'y');
}

export interface AisleStrip {
  axis: 'x' | 'y';
  a0: number;
  a1: number;
  c: number;
  kind: 'aisle' | 'perimeter' | 'cross';
}

const INSET_M = 0.3;

/**
 * Continuous fixture strips over the open aisles (V1). Moved from apps/web/src/viewer/Hall.tsx (identical rule) so the viewer and the
 * 2D projections read one list.
 */
export function aisleStrips(hall: Hall, items: readonly EquipmentInstance[], containments: readonly Containment[] = []): AisleStrip[] {
  const axis = dominantRowAxis(hall, items);
  const other: 'x' | 'y' = axis === 'x' ? 'y' : 'x';
  const along = axis === 'x' ? hall.width : hall.depth;
  const across = axis === 'x' ? hall.depth : hall.width;
  const byId = new Map(items.map((e) => [e.id, e]));
  const rows = rowGroupsFromEquipment(hall.id, items).filter((r) => r.axis === axis);
  const out: AisleStrip[] = [];
  if (!rows.length) {
    const la = hall.width >= hall.depth ? 'x' : 'y';
    const L = la === 'x' ? hall.width : hall.depth;
    const M = la === 'x' ? hall.depth : hall.width;
    for (let c = 1.2; c < M - 0.6; c += 2.4) out.push({ axis: la, a0: 0.6, a1: L - 0.6, c, kind: 'aisle' });
    return out;
  }
  const bands = rows
    .map((r) => {
      let c0 = Infinity;
      let c1 = -Infinity;
      for (const id of r.memberIds) {
        const e = byId.get(id);
        const it = e && findCatalogItem(e.catalogId);
        if (!e || !it) continue;
        const f = footprintRect(it.dims, e.position, e.rotationDeg);
        c0 = Math.min(c0, axis === 'x' ? f.y : f.x);
        c1 = Math.max(c1, axis === 'x' ? f.y + f.d : f.x + f.w);
      }
      return { a0: r.a0, a1: r.a1, c0, c1 };
    })
    .filter((b) => Number.isFinite(b.c0))
    .sort((p, q) => p.a0 - q.a0 || p.c0 - q.c0);
  const cols: { a0: number; a1: number; rows: typeof bands }[] = [];
  for (const b of bands) {
    const col = cols.find((c) => b.a0 < c.a1 - INSET_M && b.a1 > c.a0 + INSET_M);
    if (col) {
      col.rows.push(b);
      col.a0 = Math.min(col.a0, b.a0);
      col.a1 = Math.max(col.a1, b.a1);
    } else cols.push({ a0: b.a0, a1: b.a1, rows: [b] });
  }
  const contained = (a: number, c: number) =>
    containments.some((ct) => ct.hallId === hall.id && (axis === 'x' ? a > ct.rect.x && a < ct.rect.x + ct.rect.w && c > ct.rect.y && c < ct.rect.y + ct.rect.d : a > ct.rect.y && a < ct.rect.y + ct.rect.d && c > ct.rect.x && c < ct.rect.x + ct.rect.w));
  for (const col of cols) {
    const rs = [...col.rows].sort((p, q) => p.c0 - q.c0);
    const merged: { c0: number; c1: number }[] = [];
    for (const r of rs) {
      const last = merged[merged.length - 1];
      if (last && r.c0 < last.c1 - 0.05) last.c1 = Math.max(last.c1, r.c1);
      else merged.push({ c0: r.c0, c1: r.c1 });
    }
    const a0 = col.a0 + INSET_M;
    const a1 = col.a1 - INSET_M;
    const mid = (col.a0 + col.a1) / 2;
    if (a1 <= a0) continue;
    for (let i = 0; i + 1 < merged.length; i++) {
      const gap = merged[i + 1].c0 - merged[i].c1;
      const c = (merged[i].c1 + merged[i + 1].c0) / 2;
      if (gap >= 0.9 && !contained(mid, c)) out.push({ axis, a0, a1, c, kind: 'aisle' });
    }
    const first = merged[0];
    const last = merged[merged.length - 1];
    if (first.c0 >= 1.4 && !contained(mid, first.c0 - 0.5)) out.push({ axis, a0, a1, c: first.c0 - Math.min(first.c0 / 2, 0.9), kind: 'perimeter' });
    if (across - last.c1 >= 1.4 && !contained(mid, last.c1 + 0.5)) out.push({ axis, a0, a1, c: last.c1 + Math.min((across - last.c1) / 2, 0.9), kind: 'perimeter' });
  }
  const sorted = [...cols].sort((p, q) => p.a0 - q.a0);
  const cMin = Math.min(...bands.map((b) => b.c0)) + INSET_M;
  const cMax = Math.max(...bands.map((b) => b.c1)) - INSET_M;
  for (let i = 0; i + 1 < sorted.length; i++) {
    const gap = sorted[i + 1].a0 - sorted[i].a1;
    if (gap >= 1.5 && cMax > cMin) out.push({ axis: other, a0: cMin, a1: cMax, c: sorted[i].a1 + Math.max(gap / 2, 0.95), kind: 'cross' });
  }
  const lastCol = sorted[sorted.length - 1];
  if (lastCol && along - lastCol.a1 >= 2.5 && cMax > cMin) out.push({ axis: other, a0: cMin, a1: cMax, c: lastCol.a1 + Math.min((along - lastCol.a1) / 2, 1.5), kind: 'cross' });
  if (sorted[0] && sorted[0].a0 >= 2.5 && cMax > cMin) out.push({ axis: other, a0: cMin, a1: cMax, c: sorted[0].a0 - Math.min(sorted[0].a0 / 2, 1.5), kind: 'cross' });
  const blockers = blockingKeepouts(hall.keepouts, 0.1);
  const cut: AisleStrip[] = [];
  for (const st of out) {
    const hits = blockers
      .filter((b) => (st.axis === 'x' ? b.y < st.c + 0.04 && b.y + b.d > st.c - 0.04 : b.x < st.c + 0.04 && b.x + b.w > st.c - 0.04))
      .map((b) => (st.axis === 'x' ? [b.x, b.x + b.w] : [b.y, b.y + b.d]) as [number, number])
      .sort((p, q) => p[0] - q[0]);
    let a = st.a0;
    for (const [b0, b1] of hits) {
      if (b1 <= a || b0 >= st.a1) continue;
      if (b0 - a > 0.3) cut.push({ ...st, a0: a, a1: b0 });
      a = Math.max(a, b1);
    }
    if (st.a1 - a > 0.3) cut.push({ ...st, a0: a, a1: st.a1 });
  }
  return cut;
}

/** Rectangle complement of equipment coverage, with adjacent vertical strips coalesced. */
function blankingGaps(a0: number, a1: number, height: number, covers: { a0: number; a1: number; z0: number; z1: number }[]) {
  const levels = [...new Set([0, height, ...covers.flatMap(b => [b.z0, b.z1])])].sort((a, b) => a-b);
  const gaps: { a0: number; a1: number; z0: number; z1: number }[] = [];
  for (let i = 0; i+1 < levels.length; i++) {
    const z0 = levels[i], z1 = levels[i+1];
    if (z1-z0 < 1e-6) continue;
    const blocked = covers.filter(b => b.z0 <= z0 && b.z1 >= z1).sort((a, b) => a.a0-b.a0);
    const add = (left: number, right: number) => {
      if (right-left < 1e-6) return;
      const previous = gaps.find(g => Math.abs(g.a0-left) < 1e-6 && Math.abs(g.a1-right) < 1e-6 && Math.abs(g.z1-z0) < 1e-6);
      if (previous) previous.z1 = z1;
      else gaps.push({ a0: left, a1: right, z0, z1 });
    };
    let edge = a0;
    for (const b of blocked) { add(edge, b.a0); edge = Math.max(edge, b.a1); }
    add(edge, a1);
  }
  return gaps;
}

/** Containment prims (G8): gap blanking, roof or chimney + transoms, end doors per doorType. */
export function containmentPrims(c: Containment, hall: Hall, equipment: readonly EquipmentInstance[] = []): Prim[] {
  const out: Prim[] = [];
  const { x, y, w, d } = c.rect;
  const h = c.height;
  const top = c.ductedToPlenum ? Math.max(h, hall.clearHeight) : h;
  const axis: 'x' | 'y' = w >= d ? 'x' : 'y';
  const a0 = axis === 'x' ? x : y;
  const a1 = a0 + (axis === 'x' ? w : d);
  const p0 = axis === 'x' ? y : x;
  const p1 = p0 + (axis === 'x' ? d : w);
  // along a, across p → plan box
  const box = (aa0: number, aa1: number, pp0: number, pp1: number, z0: number, z1: number) =>
    axis === 'x' ? { a: v(r6(aa0), r6(pp0), r6(z0)), b: v(r6(aa1), r6(pp1), r6(z1)) } : { a: v(r6(pp0), r6(aa0), r6(z0)), b: v(r6(pp1), r6(aa1), r6(z1)) };
  const base = { cls: 'IN-floor' as const, halfW: 0, halfH: 0, refId: c.id, system: 'arch' as const, ...(c.podId ? { podId: c.podId } : {}) };
  const meta = { kind: c.kind, axis, ducted: c.ductedToPlenum, height: h, top };
  // The cabinet forms this boundary itself. Blanking fills remaining plan/height gaps;
  // a continuous translucent wall would incorrectly veil every rack service face.
  for (const [side, boundary] of [p0, p1].entries()) {
    const band0 = boundary+(side === 0 ? -.06 : .04), band1 = boundary+(side === 0 ? -.04 : .06);
    const covers = equipment.flatMap(e => {
      const item = e.hallId === hall.id ? findCatalogItem(e.catalogId) : undefined;
      if (!item || item.category === 'switch' || item.category === 'nic') return [];
      const f = footprintRect(item.dims, e.position, e.rotationDeg);
      const lo = axis === 'x' ? f.y : f.x, hi = lo+(axis === 'x' ? f.d : f.w);
      if (lo > band1+1e-6 || hi < band0-1e-6) return [];
      const start = Math.max(a0, axis === 'x' ? f.x : f.y), end = Math.min(a1, axis === 'x' ? f.x+f.w : f.y+f.d);
      const z0 = Math.max(0, e.elevation ?? 0), z1 = Math.min(h, (e.elevation ?? 0)+item.dims.h);
      return end-start > 1e-6 && z1-z0 > 1e-6 ? [{ a0: start, a1: end, z0, z1 }] : [];
    });
    blankingGaps(a0, a1, h, covers).forEach((gap, index) => out.push({
      ...base, id: `containment-panel:${c.id}#side${side}-${index+1}`, emitter: 'containment-panel', shape: 'box',
      ...box(gap.a0, gap.a1, band0, band1, gap.z0, gap.z1),
      layer: 'containment', meta: { ...meta, part: 'gap-blanking', source: 'derived-equipment-envelopes' },
    }));
  }
  if (c.ductedToPlenum && top > h + 1e-6) {
    out.push({ ...base, cls: 'IN-overhead', id: `containment-roof:${c.id}#chimney0`, emitter: 'containment-roof', shape: 'box', ...box(a0, a1, p0 - 0.025, p0 + 0.025, h, top), layer: 'containment-roof', meta: { ...meta, part: 'chimney' } });
    out.push({ ...base, cls: 'IN-overhead', id: `containment-roof:${c.id}#chimney1`, emitter: 'containment-roof', shape: 'box', ...box(a0, a1, p1 - 0.025, p1 + 0.025, h, top), layer: 'containment-roof', meta: { ...meta, part: 'chimney' } });
    if (c.endDoors) {
      out.push({ ...base, cls: 'IN-overhead', id: `containment-roof:${c.id}#transom0`, emitter: 'containment-roof', shape: 'box', ...box(a0 - 0.025, a0 + 0.025, p0, p1, h, top), layer: 'containment-roof', meta: { ...meta, part: 'transom' } });
      out.push({ ...base, cls: 'IN-overhead', id: `containment-roof:${c.id}#transom1`, emitter: 'containment-roof', shape: 'box', ...box(a1 - 0.025, a1 + 0.025, p0, p1, h, top), layer: 'containment-roof', meta: { ...meta, part: 'transom' } });
    }
  } else if (c.roof) {
    out.push({ ...base, cls: 'IN-overhead', id: `containment-roof:${c.id}`, emitter: 'containment-roof', shape: 'box', ...box(a0, a1, p0, p1, h, h + 0.04), layer: 'containment-roof', meta: { ...meta, part: 'roof' } });
  }
  if (c.endDoors) {
    const doorType = c.doorType ?? 'sliding';
    ([[0, a0], [1, a1]] as const).forEach(([end, ae]) => {
      out.push({
        ...base,
        id: `door:${c.id}#end${end}`,
        emitter: 'door',
        shape: 'box',
        ...box(ae - CONTAINMENT_FRAME_M / 2, ae + CONTAINMENT_FRAME_M / 2, p0, p1, 0, h),
        layer: 'containment-doors',
        meta: { doorType, end, leaves: 2, axis, headZ: r6(h - 0.1), source: c.doorType ? 'existing' : 'estimate' },
      });
    });
  }
  return out;
}

/** Shell prims of one hall (walls, slab, ceiling, columns, doors, partitions, containment, lights, floor marks). */
export function shellPrims(hall: Hall, project: Pick<Project,'equipment'|'containments'|'reservations'>,
  pipeSleeves:readonly {a:Vec3;b:Vec3;clearance:number}[]=[]): Prim[] {
  const out: Prim[] = [];
  const W = hall.width;
  const D = hall.depth;
  const T = WALL_THICKNESS_M;
  const Hc = hall.clearHeight;
  const Ht = hall.clearHeight + Math.max(0, hall.ceilingPlenumHeight);
  const slabT = hall.verticals?.slabThicknessM ?? DEFAULT_SLAB_THICKNESS_M;
  const slabTop = -Math.max(0, hall.raisedFloorHeight ?? 0);
  const arch = { system: 'arch' as const, halfW: 0, halfH: 0 };
  const hid = hall.id;
  if (!(W > 0 && D > 0)) return out;

  // floor marks + slab + ceiling
  out.push({ ...arch, id: `room:${hid}#outline`, emitter: 'room', cls: 'EXEMPT', shape: 'plane', a: v(0, 0, 0), b: v(W, D, 0), layer: 'hall-outline', meta: { kind: 'hall' } });
  out.push({ ...arch, id: `slab:${hid}`, emitter: 'slab', cls: 'EXEMPT', shape: 'box', a: v(-T, -T, r6(slabTop-slabT)), b: v(r6(W + T), r6(D + T), slabTop), layer: 'slab', meta: { thicknessM: slabT, source: hall.verticals?.slabThicknessM !== undefined ? 'existing' : 'estimate' } });
  if (hall.raisedFloorHeight > 0) out.push({ ...arch, id: `slab:${hid}#raised-floor`, emitter: 'slab', cls: 'EXEMPT', shape: 'plane', a: v(0, 0, 0), b: v(W, D, 0), layer: 'slab', meta: { kind: 'raised-floor' } });
  out.push({ ...arch, id: `ceiling:${hid}`, emitter: 'ceiling', cls: 'EXEMPT', shape: 'plane', a: v(0, 0, Hc), b: v(W, D, Hc), layer: 'ceiling', meta: { kind: 'ceiling' } });
  if (hall.ceilingPlenumHeight > 0) out.push({ ...arch, id: `ceiling:${hid}#deck`, emitter: 'ceiling', cls: 'EXEMPT', shape: 'plane', a: v(0, 0, Ht), b: v(W, D, Ht), layer: 'ceiling', meta: { kind: 'deck' } });

  // doors (room doors in the wall slab) and walls split around them
  const doorsByWall: Record<'N' | 'S' | 'E' | 'W', { k: Keepout; s0: number; s1: number; zh: number }[]> = { N: [], S: [], E: [], W: [] };
  for (const k of hall.keepouts) {
    if (k.kind !== 'door') continue;
    const interior=k.id.startsWith('cdu-gallery-door:');
    const wall = interior?(k.rect.w>=k.rect.d?'S':'W'):keepoutWall(hall, k);
    const dd = keepoutDoor(k);
    const alongY = wall === 'W' || wall === 'E';
    const s0 = Math.max(0, alongY ? k.rect.y : k.rect.x);
    const s1 = Math.min(alongY ? D : W, alongY ? k.rect.y + k.rect.d : k.rect.x + k.rect.w);
    if (s1 - s0 < 0.05) continue;
    const zh = Math.min(dd.clearHeightM, Ht);
    if(!interior)doorsByWall[wall].push({ k, s0, s1, zh });
    const [x0, x1] = wall === 'W' ? [-T, 0] : wall === 'E' ? [W, W + T] : [s0, s1];
    const [y0, y1] = wall === 'S' ? [-T, 0] : wall === 'N' ? [D, D + T] : [s0, s1];
    out.push({
      ...arch,
      id: `door:${k.id}`,
      emitter: 'door',
      cls: 'PEN',
      shape: 'box',
      a: v(r6(interior?k.rect.x:x0), r6(interior?k.rect.y:y0), 0),
      b: v(r6(interior?k.rect.x+k.rect.w:x1), r6(interior?k.rect.y+k.rect.d:y1), r6(zh)),
      layer: 'doors',
      refId: k.id,
      ...(k.label ? { tag: k.label } : {}),
      meta: { wall, leaves: dd.leaves, swing: dd.swing, clearHeightM: dd.clearHeightM, widthM: r6(s1 - s0), source: dd.source },
    });
  }
  const walls: ['S' | 'N' | 'W' | 'E', number, number][] = [
    ['S', -T, W + T],
    ['N', -T, W + T],
    ['W', 0, D],
    ['E', 0, D],
  ];
  for (const [side, s0, s1] of walls) {
    const openings = doorsByWall[side].sort((p, q) => p.s0 - q.s0);
    const rect = (a0: number, a1: number): [number, number, number, number] =>
      side === 'S' ? [a0, -T, a1, 0] : side === 'N' ? [a0, D, a1, D + T] : side === 'W' ? [-T, a0, 0, a1] : [W, a0, W + T, a1];
    const spans: [number, number][] = [];
    let cur = s0;
    for (const o of openings) {
      if (o.s0 > cur + 1e-6) spans.push([cur, o.s0]);
      cur = Math.max(cur, o.s1);
    }
    if (s1 > cur + 1e-6) spans.push([cur, s1]);
    spans.forEach(([a0, a1], i) => {
      const [x0, y0, x1, y1] = rect(a0, a1);
      out.push({ ...arch, id: spans.length === 1 && !openings.length ? `wall:${hid}#${side}` : `wall:${hid}#${side}${i + 1}`, emitter: 'wall', cls: 'EXEMPT', shape: 'box', a: v(r6(x0), r6(y0), 0), b: v(r6(x1), r6(y1), r6(Ht)), layer: 'walls', tag: side, meta: { wall: side, thicknessM: T } });
    });
    for (const o of openings) {
      if (o.zh >= Ht - 1e-6) continue;
      const [x0, y0, x1, y1] = rect(o.s0, o.s1);
      out.push({ ...arch, id: `wall:${hid}#${side}-head-${o.k.id}`, emitter: 'wall', cls: 'EXEMPT', shape: 'box', a: v(r6(x0), r6(y0), r6(o.zh)), b: v(r6(x1), r6(y1), r6(Ht)), layer: 'walls', tag: side, meta: { wall: side, thicknessM: T, head: o.k.id } });
    }
  }

  // columns / shafts, egress and other floor keepouts
  for (const k of hall.keepouts) {
    const { x, y, w, d } = k.rect;
    if (k.kind === 'column' || k.kind === 'shaft') {
      out.push({ ...arch, id: `column:${k.id}`, emitter: 'column', cls: 'IN-floor', shape: 'box', a: v(r6(x), r6(y), 0), b: v(r6(x + w), r6(y + d), r6(Ht)), layer: 'columns', refId: k.id, ...(k.label ? { tag: k.label } : {}), meta: { kind: k.kind } });
    } else if (k.kind !== 'door') {
      out.push({ ...arch, id: `room:${k.id}`, emitter: 'room', cls: 'EXEMPT', shape: 'plane', a: v(r6(Math.max(0, x)), r6(Math.max(0, y)), 0), b: v(r6(Math.min(W, x + w)), r6(Math.min(D, y + d)), 0), layer: 'egress', refId: k.id, ...(k.label ? { tag: k.label } : {}), meta: { kind: k.kind } });
    }
  }

  const eq = project.equipment.filter((e) => e.hallId === hid);
  const galleryWalls=new Map((project.reservations??[]).filter(r=>r.hallId===hid&&r.galleryBoundary).map(r=>[r.id,r]));
  // separate-room partitions (to the clear height, closed against both walls)
  for (const pw of partitionWalls(hall, project.reservations, eq)) {
    const gallery=galleryWalls.get(pw.reservationId);
    const openings:GalleryOpening[]=[];
    if(gallery?.galleryBoundary==='front'){
      const door=galleryDoor(hall,gallery),along=pw.axis==='x'?'w':'d';
      if(door)openings.push({lo:door.rect[pw.axis],hi:door.rect[pw.axis]+door.rect[along],bottom:0,top:keepoutDoor(door).clearHeightM});
      const normal=pw.axis==='x'?'y':'x',depth=normal==='x'?'w':'d';
      for(const unit of eq){
        const item=findCatalogItem(unit.catalogId);
        if(item?.category!=='fan-wall')continue;
        const body=footprintRect(item.dims,unit.position,unit.rotationDeg);
        if(body[normal]>pw.c0+1e-6||body[normal]+body[depth]<pw.c1-1e-6)continue;
        const bottom=unit.elevation??0;
        openings.push({lo:body[pw.axis],hi:body[pw.axis]+body[along],bottom,top:bottom+item.dims.h});
      }
      for(const sleeve of pipeSleeves){
        const opening=galleryPipeOpening(pw.axis,gallery.rect,pw.height,sleeve.a,sleeve.b,sleeve.clearance,door?openings[0]:undefined);
        if(opening)openings.push(opening);
      }
    }
    const panels=pw.spans.flatMap(([lo,hi])=>galleryWallPanels({lo,hi,bottom:0,top:pw.height},openings));
    panels.forEach(({lo,hi,bottom,top}, i) => {
      const a = pw.axis === 'x' ? v(r6(lo), r6(pw.c0), r6(bottom)) : v(r6(pw.c0), r6(lo), r6(bottom));
      const b = pw.axis === 'x' ? v(r6(hi), r6(pw.c1), r6(top)) : v(r6(pw.c1), r6(hi), r6(top));
      out.push({ ...arch, id: `partition:${pw.id}#${i + 1}`, emitter: 'partition', cls: 'EXEMPT', shape: 'box', a, b, layer: 'partitions', refId: pw.reservationId, meta: { axis: pw.axis, ...(pw.reservationId.startsWith('cdu-gallery-wall:')?{cduDivider:true}:{}) } });
    });
  }
  // reserve positions (floor marks)
  for (const r of project.reservations ?? []) {
    if (r.hallId !== hid || r.kind !== 'reserve') continue;
    out.push({ ...arch, id: `room:${r.id}`, emitter: 'room', cls: 'EXEMPT', shape: 'plane', a: v(r6(r.rect.x), r6(r.rect.y), 0), b: v(r6(r.rect.x + r.rect.w), r6(r.rect.y + r.rect.d), 0), layer: 'reserves', refId: r.id, meta: { kind: 'reserve', positions: r.positions, axis: r.axis } });
  }

  // containment
  const conts = project.containments.filter((c) => c.hallId === hid);
  for (const c of conts) out.push(...containmentPrims(c, hall, eq));

  // light strips
  const zl = fixtureHeight(hall);
  aisleStrips(hall, eq, conts).forEach((s, i) => {
    const a = s.axis === 'x' ? v(r6(s.a0), r6(s.c), r6(zl)) : v(r6(s.c), r6(s.a0), r6(zl));
    const b = s.axis === 'x' ? v(r6(s.a1), r6(s.c), r6(zl)) : v(r6(s.c), r6(s.a1), r6(zl));
    out.push({ ...arch, id: `light:${hid}#${i + 1}`, emitter: 'light', cls: 'IN-overhead', shape: 'bar', a, b, halfW: 0.04, halfH: 0.025, layer: 'lights', meta: { kind: s.kind, source: 'estimate' } });
  });
  // A sealed/ducted aisle also needs light inside its enclosure. These estimated
  // task strips follow the containment headrail rather than an arbitrarily high room ceiling.
  for (const c of conts) {
    const axis = c.rect.w >= c.rect.d ? 'x' : 'y', length = axis === 'x' ? c.rect.w : c.rect.d;
    const z = Math.min(c.height, hall.clearHeight)-.14;
    if (length <= .6 || z <= .05) continue;
    const along = (axis === 'x' ? c.rect.x : c.rect.y), across = axis === 'x' ? c.rect.y+c.rect.d/2 : c.rect.x+c.rect.w/2;
    const a = axis === 'x' ? v(r6(along+.3),r6(across),r6(z)) : v(r6(across),r6(along+.3),r6(z));
    const b = axis === 'x' ? v(r6(along+length-.3),r6(across),r6(z)) : v(r6(across),r6(along+length-.3),r6(z));
    out.push({ ...arch, id: `light:${c.id}#task`, emitter: 'light', cls: 'IN-overhead', shape: 'bar', a, b, halfW: .04, halfH: .025, layer: 'lights', refId: c.id,
      meta: { kind: 'contained-aisle', source: 'estimate', containmentId: c.id, mount: 'containment-headrail' } });
  }
  return hall.outline?.length || hall.holes?.length ? shapedShell(hall, out) : out;
}

/** Decompose floor / ceiling cells and build actual outer + courtyard walls. Rectangular projects keep their existing prims. */
function shapedShell(hall: Hall, original: Prim[]): Prim[] {
  const out: Prim[] = [], cells = regionCells(hall), T = WALL_THICKNESS_M, H = hall.clearHeight + Math.max(0,hall.ceilingPlenumHeight);
  for (const p of original) {
    // interior CDU gallery doors are not perimeter openings: keep them as drawn
    if (p.emitter === 'door' && p.layer === 'doors' && !(p.refId ?? p.id).startsWith('cdu-gallery-door')) continue;
    if (p.emitter === 'wall') continue;
    if ((p.emitter === 'room' && p.layer === 'hall-outline') || p.emitter === 'slab' || p.emitter === 'ceiling') {
      cells.forEach((c,i)=>out.push({...p,id:`${p.id}#cell${i}`,a:v(c.x,c.y,p.a.z),b:v(c.x+c.w,c.y+c.d,p.b.z)}));
    } else if (p.emitter !== 'light' || regionContainsPolyline(hall,[p.a,p.b])) out.push(p);
  }
  const edges = [regionOutline(hall),...hall.holes??[]].flatMap((ring,ri)=>ring.map((a,i)=>({a,b:ring[(i+1)%ring.length],id:`${ri}-${i}`})));
  const doorEdge = new Map<string,string>();
  for (const k of hall.keepouts.filter(k=>k.kind==='door'&&!k.id.startsWith('cdu-gallery-door'))) {
    const x=k.rect.x+k.rect.w/2,y=k.rect.y+k.rect.d/2;
    const edge=edges.map(e=>({e,dist:Math.hypot(x-Math.max(Math.min(e.a.x,e.b.x),Math.min(Math.max(e.a.x,e.b.x),x)),y-Math.max(Math.min(e.a.y,e.b.y),Math.min(Math.max(e.a.y,e.b.y),y)))})).sort((a,b)=>a.dist-b.dist)[0];
    if(edge && edge.dist <= Math.max(k.rect.w,k.rect.d)+T)doorEdge.set(k.id,edge.e.id);
  }
  for (const e of edges) {
    const vertical=Math.abs(e.a.x-e.b.x)<1e-7, fixed=vertical?e.a.x:e.a.y, s0=Math.min(vertical?e.a.y:e.a.x,vertical?e.b.y:e.b.x),s1=Math.max(vertical?e.a.y:e.a.x,vertical?e.b.y:e.b.x);
    const plusInside=regionContainsPoint(hall,vertical?{x:fixed+0.001,y:(s0+s1)/2}:{x:(s0+s1)/2,y:fixed+0.001});
    const side=vertical?(plusInside?'W':'E'):(plusInside?'S':'N');
    const box=(a:number,b:number,z0:number,z1:number):Pick<Prim,'a'|'b'>=>vertical?{a:v(fixed+(plusInside?-T:0),a,z0),b:v(fixed+(plusInside?0:T),b,z1)}:{a:v(a,fixed+(plusInside?-T:0),z0),b:v(b,fixed+(plusInside?0:T),z1)};
    const arch={system:'arch' as const,halfW:0,halfH:0};
    const openings=hall.keepouts.filter(k=>doorEdge.get(k.id)===e.id).map(k=>({k,a:Math.max(s0,vertical?k.rect.y:k.rect.x),b:Math.min(s1,vertical?k.rect.y+k.rect.d:k.rect.x+k.rect.w),dd:keepoutDoor(k)})).filter(o=>o.b-o.a>0.05).sort((a,b)=>a.a-b.a);
    const cuts=[s0,s1,...openings.flatMap(o=>[o.a,o.b])].sort((a,b)=>a-b);
    for(let i=1;i<cuts.length;i++) {
      const a=cuts[i-1],b=cuts[i];if(b-a<1e-7)continue;
      const covering=openings.filter(o=>o.a<=(a+b)/2 && o.b>=(a+b)/2),z0=covering.length?Math.min(H,Math.max(...covering.map(o=>o.dd.clearHeightM))):0;
      if(z0<H)out.push({...arch,id:`wall:${hall.id}#edge${e.id}-${i}`,emitter:'wall',cls:'EXEMPT',shape:'box',...box(a,b,z0,H),layer:'walls',tag:side,meta:{wall:side,thicknessM:T}});
    }
    for(const o of openings)out.push({...arch,id:`door:${o.k.id}`,emitter:'door',cls:'PEN',shape:'box',...box(o.a,o.b,0,Math.min(H,o.dd.clearHeightM)),layer:'doors',refId:o.k.id,tag:o.k.label,meta:{wall:side,...o.dd,widthM:o.b-o.a}});
  }
  return out;
}
