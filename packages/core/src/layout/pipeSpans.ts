import type { PipeNetwork, PipeRun, Vec3 } from '../model/types.ts';

const length = (a: Vec3, b: Vec3) => Math.hypot(a.x-b.x, a.y-b.y, a.z-b.z);

/** Same tees, circuit isolation and tolerances for layout and hydraulic analysis.
 * A crossing alone isn't a tee. At least one run must have a vertex there. */
export function indexPipeSpans(network: PipeNetwork, visit: (
  run: PipeRun, from: number, to: number, segment: number, i: number, j: number, subdivisions: number,
) => void) {
  const parent = new Map<string, string>();
  const root = (id: string): string => {
    const next = parent.get(id) ?? id;
    const result = next === id ? id : root(next);
    parent.set(id, result);
    return result;
  };
  for (const run of network.runs) {
    for (const id of run.cduIds) parent.set(root(id), root(run.cduIds[0]));
  }

  const nodes: { id: string; position: Vec3 }[] = [];
  const keys = new Map<string, number>(), nodeGroup: string[] = [];
  const group = (run: PipeRun) => run.cduIds.length ? root(run.cduIds[0]) : `unserved:${run.podId ?? run.id}`;
  const node = (p: Vec3, g: string, system: string) => {
    const key = `${g}|${system}|${p.x.toFixed(5)},${p.y.toFixed(5)},${p.z.toFixed(5)}`;
    let index = keys.get(key);
    if (index === undefined) {
      index = nodes.length;
      keys.set(key, index);
      nodes.push({ id: key, position: p });
      nodeGroup.push(`${g}|${system}`);
    }
    return index;
  };
  const sharedRuns = network.runs.filter(run => run.medium !== 'hose');
  for (const run of sharedRuns) for (const p of run.points) node(p, group(run), run.system);
  // Register flexible branch takeoffs before subdividing the shared header spans.
  for (const run of network.runs) {
    if (run.medium === 'hose' && !run.cduPort) node(run.points[0], group(run), run.system);
  }
  const grouped = new Map<string, number[]>();
  nodeGroup.forEach((g, i) => {
    let list = grouped.get(g);
    if (!list) {
      list = [];
      grouped.set(g, list);
    }
    list.push(i);
  });
  const BIN = 1e-3;
  const binOf = (v: number) => Math.floor(v / BIN);
  const addBin = (map: Map<string, number[]>, key: string, idx: number) => {
    let list = map.get(key);
    if (!list) {
      list = [];
      map.set(key, list);
    }
    list.push(idx);
  };
  interface GroupSpatialIndex {
    sortedX: { index: number; x: number; y: number; z: number }[];
    byYZ: Map<string, number[]>;
    byXZ: Map<string, number[]>;
    byXY: Map<string, number[]>;
  }
  const spatialByGroup = new Map<string, GroupSpatialIndex>();
  for (const [gKey, indices] of grouped) {
    const sortedX: { index: number; x: number; y: number; z: number }[] = [];
    const byYZ = new Map<string, number[]>();
    const byXZ = new Map<string, number[]>();
    const byXY = new Map<string, number[]>();
    for (const index of indices) {
      const p = nodes[index].position;
      sortedX.push({ index, x: p.x, y: p.y, z: p.z });
      const bx = binOf(p.x), by = binOf(p.y), bz = binOf(p.z);
      addBin(byYZ, `${by}|${bz}`, index);
      addBin(byXZ, `${bx}|${bz}`, index);
      addBin(byXY, `${bx}|${by}`, index);
    }
    sortedX.sort((u, v) => u.x - v.x);
    spatialByGroup.set(gKey, { sortedX, byYZ, byXZ, byXY });
  }
  const lowerBoundX = (arr: { x: number }[], target: number) => {
    let lo = 0, hi = arr.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (arr[mid].x < target) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  for (const run of sharedRuns) {
    const g = group(run);
    const sp = spatialByGroup.get(`${g}|${run.system}`);
    if (!sp) continue;
    for (let i = 1; i < run.points.length; i++) {
      const a = run.points[i - 1], b = run.points[i], span = length(a, b);
      if (span < 1e-7) continue;
      const dx = (b.x - a.x) / span, dy = (b.y - a.y) / span, dz = (b.z - a.z) / span;
      const tolerance = 1e-5;
      const minX = Math.min(a.x, b.x) - tolerance, maxX = Math.max(a.x, b.x) + tolerance;
      const minY = Math.min(a.y, b.y) - tolerance, maxY = Math.max(a.y, b.y) + tolerance;
      const minZ = Math.min(a.z, b.z) - tolerance, maxZ = Math.max(a.z, b.z) + tolerance;
      const hits: { index: number; along: number }[] = [];
      const testNode = (index: number) => {
        const p = nodes[index].position;
        if (p.x < minX || p.x > maxX || p.y < minY || p.y > maxY || p.z < minZ || p.z > maxZ) return;
        const x = p.x - a.x, y = p.y - a.y, z = p.z - a.z;
        const along = x * dx + y * dy + z * dz;
        if (along >= -tolerance && along <= span + tolerance && Math.hypot(x - along * dx, y - along * dy, z - along * dz) < tolerance) {
          hits.push({ index, along });
        }
      };
      const constX = Math.abs(b.x - a.x) < 1e-6;
      const constY = Math.abs(b.y - a.y) < 1e-6;
      const constZ = Math.abs(b.z - a.z) < 1e-6;
      if (constY && constZ) {
        const by0 = binOf(minY), by1 = binOf(maxY), bz0 = binOf(minZ), bz1 = binOf(maxZ);
        for (let by = by0; by <= by1; by++) for (let bz = bz0; bz <= bz1; bz++) {
          const bucket = sp.byYZ.get(`${by}|${bz}`);
          if (bucket) for (const idx of bucket) testNode(idx);
        }
      } else if (constX && constZ) {
        const bx0 = binOf(minX), bx1 = binOf(maxX), bz0 = binOf(minZ), bz1 = binOf(maxZ);
        for (let bx = bx0; bx <= bx1; bx++) for (let bz = bz0; bz <= bz1; bz++) {
          const bucket = sp.byXZ.get(`${bx}|${bz}`);
          if (bucket) for (const idx of bucket) testNode(idx);
        }
      } else if (constX && constY) {
        const bx0 = binOf(minX), bx1 = binOf(maxX), by0 = binOf(minY), by1 = binOf(maxY);
        for (let bx = bx0; bx <= bx1; bx++) for (let by = by0; by <= by1; by++) {
          const bucket = sp.byXY.get(`${bx}|${by}`);
          if (bucket) for (const idx of bucket) testNode(idx);
        }
      } else {
        for (let k = lowerBoundX(sp.sortedX, minX); k < sp.sortedX.length && sp.sortedX[k].x <= maxX; k++) {
          testNode(sp.sortedX[k].index);
        }
      }
      hits.sort((u, v) => u.along - v.along);
      const candidates = hits;
      for (let j = 1; j < candidates.length; j++) {
        const from = candidates[j - 1].index, to = candidates[j].index, segment = length(nodes[from].position, nodes[to].position);
        if (segment < 1e-6) continue;
        visit(run, from, to, segment, i, j, candidates.length - 1);
      }
    }
  }
  return { nodes, node, group, parent, root };
}
