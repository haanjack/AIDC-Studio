import type { Vec2 } from '../model/types.ts';
import type { Region } from './geometry.ts';

const same = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.y - b.y) < 1e-7;
/** One calculation for the cursor guide and the point committed on click. */
export function snapSpacePoint(raw: Vec2, region: Pick<Region, 'width' | 'depth'>, ring: Vec2[], step = .5): Vec2 {
  const snap = (n: number, max: number) => Math.max(0, Math.min(max, Math.round(n / step) * step));
  const p = { x: snap(raw.x, region.width), y: snap(raw.y, region.depth) }, last = ring.at(-1);
  return last ? Math.abs(last.x - p.x) < Math.abs(last.y - p.y) ? { x: last.x, y: p.y } : { x: p.x, y: last.y } : p;
}
/** Close through one orthogonal elbow if needed, never persist a diagonal closing edge. */
export function closeSpaceSketch(points: Vec2[]): Vec2[] {
  const ring = points.filter((p, i) => i === 0 || !same(p, points[i - 1])).map(p => ({ ...p }));
  if (ring.length > 1 && same(ring[0], ring.at(-1)!)) ring.pop();
  const first = ring[0], last = ring.at(-1);
  if (first && last && first.x !== last.x && first.y !== last.y) ring.push({ x: first.x, y: last.y });
  return ring;
}
