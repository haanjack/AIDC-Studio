import { regionArea, regionCells } from '../facility/geometry.ts';
import { clearanceRect, frontVector, instanceRect, rectArea, rectsOverlap } from '../model/geometry.ts';
import type { Hall, Rect, SpaceAnalysis } from '../model/types.ts';
import { type Ctx, IT_LOAD_CATEGORIES, type Placed, RACK_CATEGORIES } from './context.ts';

/** Floor-standing equipment (switches live inside racks). */
export function floorItems(items: readonly Placed[]): Placed[] {
  return items.filter((p) => p.item.category !== 'switch' &&
    !(p.e.meta?.mechanicalGalleryAir === true && (p.e.elevation ?? 0) > 0));
}

/** Service clearance zones (front / rear / sides) as separate rects, excluding the footprint. */
export function clearanceZones(p: Placed): { zone: 'front' | 'rear' | 'side'; rect: Rect }[] {
  const r = instanceRect(p.e, p.item);
  const f = frontVector(p.e.rotationDeg);
  const { front, rear, sides } = p.item.clearance;
  const zones: { zone: 'front' | 'rear' | 'side'; rect: Rect }[] = [];
  if (Math.abs(f.y) > 0.5) {
    const plusY = f.y > 0 ? front : rear;
    const minusY = f.y > 0 ? rear : front;
    if (plusY > 0) zones.push({ zone: f.y > 0 ? 'front' : 'rear', rect: { x: r.x, y: r.y + r.d, w: r.w, d: plusY } });
    if (minusY > 0) zones.push({ zone: f.y > 0 ? 'rear' : 'front', rect: { x: r.x, y: r.y - minusY, w: r.w, d: minusY } });
    if (sides > 0) {
      zones.push({ zone: 'side', rect: { x: r.x - sides, y: r.y, w: sides, d: r.d } });
      zones.push({ zone: 'side', rect: { x: r.x + r.w, y: r.y, w: sides, d: r.d } });
    }
  } else {
    const plusX = f.x > 0 ? front : rear;
    const minusX = f.x > 0 ? rear : front;
    if (plusX > 0) zones.push({ zone: f.x > 0 ? 'front' : 'rear', rect: { x: r.x + r.w, y: r.y, w: plusX, d: r.d } });
    if (minusX > 0) zones.push({ zone: f.x > 0 ? 'rear' : 'front', rect: { x: r.x - minusX, y: r.y, w: minusX, d: r.d } });
    if (sides > 0) {
      zones.push({ zone: 'side', rect: { x: r.x, y: r.y - sides, w: r.w, d: sides } });
      zones.push({ zone: 'side', rect: { x: r.x, y: r.y + r.d, w: r.w, d: sides } });
    }
  }
  return zones;
}

const BUCKET = 2.0;

/** Spatial hash of footprints for O(n) neighbour queries. */
export class FootprintIndex {
  private cells = new Map<string, number[]>();
  readonly rects: Rect[];
  constructor(readonly items: readonly Placed[]) {
    this.rects = items.map((p) => instanceRect(p.e, p.item));
    this.rects.forEach((r, i) => {
      for (const key of this.keys(r)) {
        const c = this.cells.get(key);
        if (c) c.push(i);
        else this.cells.set(key, [i]);
      }
    });
  }
  private *keys(r: Rect) {
    const x0 = Math.floor(r.x / BUCKET);
    const x1 = Math.floor((r.x + r.w) / BUCKET);
    const y0 = Math.floor(r.y / BUCKET);
    const y1 = Math.floor((r.y + r.d) / BUCKET);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) yield `${x},${y}`;
  }
  /** indices of footprints overlapping r */
  query(r: Rect, eps = 1e-3): number[] {
    const seen = new Set<number>();
    const out: number[] = [];
    for (const key of this.keys(r)) {
      for (const i of this.cells.get(key) ?? []) {
        if (seen.has(i)) continue;
        seen.add(i);
        if (rectsOverlap(r, this.rects[i], eps)) out.push(i);
      }
    }
    return out;
  }
}

export interface ClearanceIntrusion {
  id: string;
  otherId: string;
  zone: 'front' | 'rear' | 'side';
}

/** Clearance zones intruded by other equipment footprints (zones may overlap each other). */
export function findClearanceIntrusions(items: readonly Placed[], index = new FootprintIndex(items)): ClearanceIntrusion[] {
  const out: ClearanceIntrusion[] = [];
  items.forEach((p, i) => {
    for (const z of clearanceZones(p)) {
      for (const j of index.query(z.rect, 0.01)) {
        if (j === i) continue;
        out.push({ id: p.e.id, otherId: items[j].e.id, zone: z.zone });
      }
    }
  });
  return out;
}

/** Exact area of the hall covered by footprints + clearance zones (sweep-line rectangle union clipped to hall cells). */
function coveredArea(hall: Hall, items: readonly Placed[]): number {
  const area = regionArea(hall);
  if (area <= 0 || items.length === 0) return 0;
  const cells = regionCells(hall);
  if (cells.length === 0) return 0;
  const rects: { x0: number; y0: number; x1: number; y1: number }[] = [];
  for (const p of items) {
    const r = clearanceRect(p.e, p.item);
    const rx0 = r.x, ry0 = r.y, rx1 = r.x + r.w, ry1 = r.y + r.d;
    for (const c of cells) {
      const x0 = Math.max(rx0, c.x), y0 = Math.max(ry0, c.y);
      const x1 = Math.min(rx1, c.x + c.w), y1 = Math.min(ry1, c.y + c.d);
      if (x1 > x0 + 1e-9 && y1 > y0 + 1e-9) rects.push({ x0, y0, x1, y1 });
    }
  }
  if (rects.length === 0) return 0;
  const xs = Array.from(new Set(rects.flatMap((r) => [r.x0, r.x1]))).sort((a, b) => a - b);
  let total = 0;
  const intervals: [number, number][] = [];
  for (let i = 0; i < xs.length - 1; i++) {
    const x0 = xs[i], x1 = xs[i + 1], dx = x1 - x0;
    if (dx <= 1e-9) continue;
    intervals.length = 0;
    for (const r of rects) if (r.x0 <= x0 + 1e-9 && r.x1 >= x1 - 1e-9) intervals.push([r.y0, r.y1]);
    if (intervals.length === 0) continue;
    intervals.sort((a, b) => a[0] - b[0]);
    let coveredY = 0, cur0 = intervals[0][0], cur1 = intervals[0][1];
    for (let j = 1; j < intervals.length; j++) {
      const [y0, y1] = intervals[j];
      if (y0 <= cur1) {
        if (y1 > cur1) cur1 = y1;
      } else {
        coveredY += cur1 - cur0;
        cur0 = y0;
        cur1 = y1;
      }
    }
    coveredY += cur1 - cur0;
    total += dx * coveredY;
  }
  return Math.min(area, total);
}

/** Distributed floor load: weight over footprint grown by half of each clearance. */
export function floorLoadKgPerM2(p: Placed): number {
  const r = instanceRect(p.e, p.item);
  const { front, rear, sides } = p.item.clearance;
  const f = frontVector(p.e.rotationDeg);
  const along = (front + rear) / 2;
  const area = Math.abs(f.y) > 0.5 ? (r.w + sides) * (r.d + along) : (r.w + along) * (r.d + sides);
  return area > 0 ? p.item.weightKg / area : 0;
}

export function analyzeSpaceCtx(ctx: Ctx): SpaceAnalysis[] {
  return ctx.project.halls.map((hall) => {
    const items = floorItems(ctx.byHall.get(hall.id) ?? []);
    const areaM2 = regionArea(hall);
    const occupiedM2 = items.reduce((s, p) => s + rectArea(instanceRect(p.e, p.item)), 0);
    const racks = items.filter((p) => RACK_CATEGORIES.has(p.item.category));
    const gpuCount = items.reduce((s, p) => s + (p.item.category === 'gpu-rack' && typeof p.e.meta?.computeSlot !== 'string' ? p.item.compute?.gpus ?? 0 : 0), 0);
    const itKW = items.reduce((s, p) => s + (IT_LOAD_CATEGORIES.has(p.item.category) ? p.item.power?.nameplateKW ?? 0 : 0), 0);
    const intrusions = findClearanceIntrusions(items);
    return {
      hallId: hall.id,
      areaM2,
      occupiedM2,
      whiteSpaceUtilization: areaM2 > 0 ? coveredArea(hall, items) / areaM2 : 0,
      rackCount: racks.length,
      gpuCount,
      itDensityKWPerM2: areaM2 > 0 ? itKW / areaM2 : 0,
      maxFloorLoadKgPerM2: items.reduce((m, p) => Math.max(m, floorLoadKgPerM2(p)), 0),
      clearanceViolations: new Set(intrusions.map((v) => v.id)).size,
    };
  });
}
