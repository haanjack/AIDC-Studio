import { round6 } from '../model/geometry.ts';
import type { Hall, LayoutReservation, Vec3 } from '../model/types.ts';
import { gallerySpanDistance } from './galleryElevation.ts';
import { galleryPipeOpening } from './galleryEnclosure.ts';

export interface GalleryHose {
  id: string;
  wall: LayoutReservation;
  start: Vec3;
  end: Vec3;
  radius: number;
}

interface Span {
  a: Vec3;
  b: Vec3;
  radius: number;
}

const axes = ['x', 'y', 'z'] as const;
const spanLength = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

function overlaps(a: Span, b: Span, clearance: number): boolean {
  const limit = a.radius + b.radius + clearance - 1e-7;
  return axes.every(axis => Math.max(Math.min(a.a[axis], a.b[axis]), Math.min(b.a[axis], b.b[axis]))
    - Math.min(Math.max(a.a[axis], a.b[axis]), Math.max(b.a[axis], b.b[axis])) < limit)
    && gallerySpanDistance(a.a, a.b, b.a, b.b) < limit;
}

/** Level gallery crossings and staggered horizontal legs. The assigned wall openings follow the solved paths. */
export function bundleGalleryHoses(
  hall: Hall, hoses: readonly GalleryHose[], lowestZ: number, clearance: number,
  smooth: (vertices: Vec3[]) => Vec3[],
  valid: (hose: GalleryHose, points: Vec3[]) => boolean,
): Map<string, Vec3[]> {
  const result = new Map<string, Vec3[]>();
  if (!hoses.length) return result;
  const maxRadius = Math.max(...hoses.map(hose => hose.radius));
  const pitch = 2 * maxRadius + clearance + .004;
  const heightLimit = hall.clearHeight - maxRadius - clearance;
  const levels = Array.from({ length: Math.max(0, Math.floor((heightLimit - lowestZ) / pitch) + 1) }, (_, i) => round6(lowestZ + i * pitch));
  const ordered = [...hoses].sort((a, b) => spanLength(b.start,b.end) - spanLength(a.start,a.end) || a.id.localeCompare(b.id));
  const occupiedIds = new Set<string>();
  const cells = new Map<number, Span[]>();
  const posts = new Map<number, (Span & { id: string })[]>();
  const cellWidth = 1;
  const cellsFor = (span: Span) => {
    const pad = span.radius + clearance;
    const keys: number[] = [];
    const x0 = Math.floor((Math.min(span.a.x,span.b.x) - pad) / cellWidth);
    const x1 = Math.floor((Math.max(span.a.x,span.b.x) + pad) / cellWidth);
    const y0 = Math.floor((Math.min(span.a.y,span.b.y) - pad) / cellWidth);
    const y1 = Math.floor((Math.max(span.a.y,span.b.y) + pad) / cellWidth);
    const stride = Math.ceil(hall.width / cellWidth) + 4;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) keys.push(y * stride + x);
    return keys;
  };
  const spansFor = (points: Vec3[], radius: number) => points.slice(1).map((b, i) => ({ a:points[i], b, radius }));
  const offsets = (step: number, count: number) => [0, ...Array.from({ length: count }, (_, i) => [step * (i + 1), -step * (i + 1)]).flat()];
  const laneOffsets = offsets(pitch, 6);
  const landingOffsets = offsets(pitch, 16);
  const offsetsByLength = landingOffsets.flatMap((dy, i) => laneOffsets.map((dx, j) => ({ dy, dx, rank: i + 2 * j })))
    .sort((a, b) => a.rank - b.rank);
  for (const hose of hoses) for (const point of [hose.start, hose.end]) {
    // Keep each unrouted hose’s landing and launch columns clear at every candidate deck.
    const post = { id: hose.id, a: point, b: { ...point, z: heightLimit }, radius: hose.radius };
    for (const cell of cellsFor(post)) {
      const list = posts.get(cell) ?? [];
      if (!posts.has(cell)) posts.set(cell, list);
      list.push(post);
    }
  }
  for (const hose of ordered) {
    const along = hose.wall.axis;
    const normal = along === 'x' ? 'y' : 'x';
    const wallStart = hose.wall.rect[normal];
    const wallEnd = wallStart + hose.wall.rect[normal === 'x' ? 'w' : 'd'];
    const direction = hose.start[normal] < wallStart ? 1 : -1;
    const near = direction > 0 ? wallStart : wallEnd;
    const far = direction > 0 ? wallEnd : wallStart;
    const launch = near - direction * .55;
    const safeLanding = far + direction * .55;
    const at = (a: number, n: number, z: number): Vec3 => along === 'x' ? { x:a, y:n, z } : { x:n, y:a, z };
    // Prefer short runs through the wall first, then the smallest lane changes and lowest available deck.
    candidate: for (const { dx, dy } of offsetsByLength) {
      const landing = hose.end[normal] + dy;
      if ((landing - safeLanding) * direction < 0) continue;
      const lane = hose.start[along] + dx;
      for (const z of levels) {
        const vertices = [hose.start, { ...hose.start, z }];
        if (dx !== 0) vertices.push(at(hose.start[along], launch, z), at(lane, launch, z));
        vertices.push(at(lane, landing, z), at(hose.end[along], landing, z), { ...hose.end, z }, hose.end);
        const points = smooth(vertices);
        if (points.some(p => p.x < hose.radius || p.y < hose.radius || p.x > hall.width - hose.radius || p.y > hall.depth - hose.radius)) break;
        const spans = spansFor(points, hose.radius);
        if (!spans.some(span => galleryPipeOpening(along, hose.wall.rect, hall.clearHeight, span.a, span.b, hose.radius + clearance))) break;
        const clashes = spans.some(span => cellsFor(span).some(cell =>
          cells.get(cell)?.some(other => overlaps(span, other, clearance))
          || posts.get(cell)?.some(post => post.id !== hose.id && !occupiedIds.has(post.id) && overlaps(span, post, clearance))));
        if (clashes || !valid(hose, points)) continue;
        occupiedIds.add(hose.id);
        for (const span of spans) for (const cell of cellsFor(span)) {
          const list = cells.get(cell) ?? [];
          if (!cells.has(cell)) cells.set(cell, list);
          list.push(span);
        }
        result.set(hose.id, points);
        break candidate;
      }
    }
  }
  return result;
}
