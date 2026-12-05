import { round6 } from '../model/geometry.ts';
import type { CableTray, Hall, Rect, RowGroup, Vec3 } from '../model/types.ts';
import type { SystemId } from '../drawings/palette.ts';
import { blockingKeepouts, clipPolyline } from './rows.ts';

const V=(x:number,y:number,z:number):Vec3=>({x:round6(x),y:round6(y),z:round6(z)});
const P=(axis:'x'|'y',a:number,c:number,z:number)=>axis==='x'?V(a,c,z):V(c,a,z);

/** G4 fallback trays: one rule for sheets and 3D (row tray T1; cross trays at the row ends, FE +0.6 and OOB +1.0; x and y rows). */
export function fallbackTrays(hall: Hall, rows: readonly RowGroup[]): { id: string; points: Vec3[]; widthM: number; kind: CableTray['kind'] | 'cross'; tier: string; system: SystemId; rowId?: string }[] {
  const out: { id: string; points: Vec3[]; widthM: number; kind: CableTray['kind'] | 'cross'; tier: string; system: SystemId; rowId?: string }[] = [];
  const zt = hall.trayHeight > 0 ? hall.trayHeight : 2.9;
  const zc = zt + 0.35;
  const rect: Rect = { x: 0.05, y: 0.05, w: Math.max(0, hall.width - 0.1), d: Math.max(0, hall.depth - 0.1) };
  const blockers = blockingKeepouts(hall.keepouts);
  const emit = (id: string, pts: Vec3[], widthM: number, kind: CableTray['kind'] | 'cross', tier: string, system: SystemId, rowId?: string) => {
    const parts = clipPolyline(pts, rect, blockers);
    parts.forEach((p, i) => out.push({ id: parts.length > 1 ? `${id}-${i + 1}` : id, points: p, widthM, kind, tier, system, ...(rowId ? { rowId } : {}) }));
  };
  for (const axis of ['x', 'y'] as const) {
    const ax = rows.filter((r) => r.axis === axis);
    for (const r of ax) {
      if (r.a1 - r.a0 <= 0) continue;
      const c = r.center + r.frontSign * 0.3;
      emit(`tray-${r.id}`, [P(axis, r.a0, c, zt), P(axis, r.a1, c, zt)], 0.3, 'row', 'T1', 'trays', r.id);
    }
    if (ax.length > 1) {
      const L = axis === 'x' ? hall.width : hall.depth;
      const ac = Math.min(Math.max(...ax.map((r) => r.a1)) + 0.45, L - 0.35);
      const cs = ax.map((r) => r.center + r.frontSign * 0.3);
      const c0 = Math.min(...cs) - 0.15;
      const c1 = Math.max(...cs) + 0.15;
      const cross = (a: number, c: number) => (axis === 'x' ? V(a, c, zc) : V(c, a, zc));
      emit(`tray-cross-${axis}`, [cross(ac, c0), cross(ac, c1)], 0.45, 'cross', 'T2', 'trays');
      emit(`tray-cross-${axis}-fe`, [cross(ac + 0.6, c0), cross(ac + 0.6, c1)], 0.3, 'cross', 'T2', 'frontend');
      emit(`tray-cross-${axis}-oob`, [cross(ac + 1.0, c0), cross(ac + 1.0, c1)], 0.2, 'cross', 'T2', 'oob');
      for (const r of ax) {
        const c = r.center + r.frontSign * 0.3;
        if (ac - 0.22 - r.a1 > 1e-3) emit(`tray-${r.id}-link`, [P(axis, r.a1, c, zt), P(axis, ac - 0.22, c, zt)], 0.3, 'row', 'T1', 'trays', r.id);
      }
    }
  }
  return out;
}
