import { regionContainsPoint, type Hall, type PerforatedFloorTile, type RaisedFloorSupply } from '../../core/src/index.ts';
import { FLAG_FIXED, RHO_AIR, type ThermalCooler } from './case.ts';
import type { RaisedFloorResult, ThermalGrid } from './types.ts';

/** Apply the pressure-network outlets as mass-conserving floor jets to the 3D room grid. */
export function buildRaisedFloorBoundary(
  hall: Hall, config: RaisedFloorSupply, grid: ThermalGrid, component: Int32Array,
  flagW: Uint8Array, ceilingK: number, ceilingReturn: boolean, warnings: string[],
): { coolers: ThermalCooler[]; result: RaisedFloorResult } {
  if (!(hall.raisedFloorHeight > 0)) throw new Error('Set a raised-floor height before running underfloor supply.');
  if (![hall.tileSize, config.airflowM3s, config.capacityKW].every(v => Number.isFinite(v) && v > 0)) {
    throw new Error('Raised-floor tile size, airflow and cooling capacity must be positive.');
  }
  if (config.placement === 'side') {
    if (!['west', 'east', 'both'].includes(config.side) || !(config.sideY >= 0 && config.sideY <= hall.depth)) {
      throw new Error('The side supply outlet must lie along a side wall of the hall.');
    }
  } else if (config.placement !== 'below' || !regionContainsPoint(hall, config.belowOutlet)) {
    throw new Error('The riser outlet must be inside the data hall footprint.');
  }
  const { nx, ny, nz, cellSize: h } = grid;
  const plane = nx * ny;
  const size = hall.tileSize;
  const tiles: RaisedFloorResult['tiles'] = [];
  const outlets: (Outlet & { faces: [number, number][]; resultIndex: number })[] = [];
  const ids = new Set<string>();
  for (const tile of config.tiles) {
    const { column, row, openFraction } = tile;
    const key = `${column}:${row}`;
    const x = column * size, y = row * size;
    if (!Number.isSafeInteger(column) || !Number.isSafeInteger(row) || column < 0 || row < 0
      || x >= hall.width || y >= hall.depth || !(openFraction > 0 && openFraction <= 1) || ids.has(key)) {
      throw new Error('Perforated tiles must have unique, valid grid positions and a positive open area.');
    }
    ids.add(key);
    const x1 = Math.min(x + size, hall.width), y1 = Math.min(y + size, hall.depth);
    const faces: [number, number][] = [];
    const valid = regionContainsPoint(hall, { x: (x + x1) / 2, y: (y + y1) / 2 });
    if (valid) for (let j = Math.floor(y / h); j < Math.min(ny, Math.ceil(y1 / h)); j++) {
      for (let i = Math.floor(x / h); i < Math.min(nx, Math.ceil(x1 / h)); i++) {
        const f = i + j * nx;
        if (component[f] < 0) continue;
        const area = (Math.min(x1, (i + 1) * h) - Math.max(x, i * h))
          * (Math.min(y1, (j + 1) * h) - Math.max(y, j * h));
        if (area > 1e-10) faces.push([f, area]);
      }
    }
    const resultIndex = tiles.length;
    tiles.push({ column, row, airflowM3s: 0, pressurePa: 0, blocked: faces.length === 0 });
    if (faces.length) outlets.push({ ...tile, resultIndex, faces, areaM2: faces.reduce((sum, [, area]) => sum + area, 0) });
  }
  if (!outlets.length) throw new Error('Place at least one unobstructed perforated tile before running underfloor supply.');
  const flows = solveRaisedFloor(hall, config, outlets, RHO_AIR);
  const byComponent = new Map<number, Map<number, number>>();
  outlets.forEach(({ resultIndex, faces, areaM2 }, index) => {
    const { airflowM3s, pressurePa } = flows[index];
    Object.assign(tiles[resultIndex], { airflowM3s, pressurePa });
    for (const [face, area] of faces) {
      const zone = component[face];
      let zoneFaces = byComponent.get(zone);
      if (!zoneFaces) byComponent.set(zone, zoneFaces = new Map());
      zoneFaces.set(face, (zoneFaces.get(face) ?? 0) + airflowM3s * area / areaM2);
      flagW[face] = FLAG_FIXED;
    }
  });
  const coolers: ThermalCooler[] = [];
  for (const [zone, faceFlows] of byComponent) {
    const quantity = [...faceFlows.values()].reduce((sum, q) => sum + q, 0);
    const faces = Int32Array.from(faceFlows.keys());
    const plenumReturn = ceilingK > 0 && ceilingReturn;
    const returnAt = (k: number) => {
      const sinks: number[] = [];
      for (let f = 0; f < plane; f++) if (component[k * plane + f] === zone) sinks.push(k * plane + f);
      return sinks;
    };
    let sinks = returnAt(plenumReturn || ceilingK < 0 ? nz - 1 : ceilingK - 1);
    if (!sinks.length && plenumReturn) {
      sinks = returnAt(ceilingK - 1);
      if (sinks.length) warnings.push('A floor-supplied air volume cannot reach the ceiling plenum; its return is at the top of the room.');
    }
    if (!sinks.length) throw new Error('A floor-supplied air volume has no path to the upper-level return. Check the containment and tile placement.');
    coolers.push({
      id: `raised-floor-${zone}`, tag: 'Raised-floor supply', catalogId: 'raised-floor-supply',
      capacityKW: config.capacityKW * quantity / config.airflowM3s,
      maxAirflowM3s: quantity, supplyAirflowM3s: quantity,
      supply: { axis: 2, sign: 1, faces, cells: faces },
      supplyFractions: Float64Array.from(faceFlows.values(), q => q / quantity),
      sinkCells: Int32Array.from(sinks), returnFaces: null, virtual: false,
    });
  }
  const blocked = tiles.length - outlets.length;
  if (blocked) warnings.push(`${blocked} perforated floor tile(s) have no exposed CFD floor face; airflow is zero.`);
  return { coolers, result: { placement: config.placement, tiles } };
}

interface Outlet extends PerforatedFloorTile {
  /** Exposed area before applying the tile's perforation ratio. */
  areaM2: number;
}

interface Resistance {
  from: number;
  to: number; // −1 is the common room pressure reference
  conductance: number; // m³/s / sqrt(Pa)
}

/**
 * Height-averaged pressure network below the access floor. Local mass balance
 * connects rectangular passages (Darcy–Weisbach) and the exposed tile area
 * (orifice loss). The space above each tile uses the same pressure reference.
 */
export function solveRaisedFloor(
  hall: Hall, config: RaisedFloorSupply, outlets: Outlet[], density: number,
): { pressurePa: number; airflowM3s: number }[] {
  const step = Math.max(0.6, hall.width / 48, hall.depth / 48);
  const nx = Math.ceil(hall.width / step);
  const ny = Math.ceil(hall.depth / step);
  const dx = hall.width / nx;
  const dy = hall.depth / ny;
  const nodes = new Int32Array(nx * ny).fill(-1);
  const points: { x: number; y: number }[] = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const p = { x: (i + 0.5) * dx, y: (j + 0.5) * dy };
    if (!regionContainsPoint(hall, p)) continue;
    if (hall.keepouts.some(({ kind, rect: r }) => kind === 'column'
      && p.x >= r.x && p.x < r.x + r.w && p.y >= r.y && p.y < r.y + r.d)) continue;
    nodes[i + j * nx] = points.length;
    points.push(p);
  }
  const height = hall.raisedFloorHeight;
  const resistances: Resistance[] = [];
  const connections: number[][] = points.map(() => []);
  function link(from: number, to: number, width: number, length: number) {
    if (from < 0 || to < 0) return;
    const hydraulicDiameter = 2 * width * height / (width + height);
    const loss = 0.03 * length / hydraulicDiameter;
    resistances.push({ from, to, conductance: width * height * Math.sqrt(2 / (density * loss)) });
    connections[from].push(to);
    connections[to].push(from);
  }
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const n = i + j * nx;
    if (i + 1 < nx) link(nodes[n], nodes[n + 1], dy, dx);
    if (j + 1 < ny) link(nodes[n], nodes[n + nx], dx, dy);
  }
  const nearest = (x: number, y: number): number => {
    let best = -1, distance = Infinity;
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      const d = (x - p.x) ** 2 + (y - p.y) ** 2;
      if (d < distance) { best = i; distance = d; }
    }
    return best;
  };
  const feeds = config.placement === 'below'
    ? [nearest(config.belowOutlet.x, config.belowOutlet.y)]
    : [
      ...(config.side !== 'east' ? [nearest(0, config.sideY)] : []),
      ...(config.side !== 'west' ? [nearest(hall.width, config.sideY)] : []),
    ];
  if (feeds.some(n => n < 0)) throw new Error('No open raised-floor plenum at the supply outlets.');
  const fed = new Set(feeds);
  const queue = [...fed];
  for (let i = 0; i < queue.length; i++) {
    for (const other of connections[queue[i]]) {
      if (!fed.has(other)) { fed.add(other); queue.push(other); }
    }
  }
  const tileTerms = outlets.map(tile => {
    const x = Math.min(hall.width, (tile.column + 1) * hall.tileSize);
    const y = Math.min(hall.depth, (tile.row + 1) * hall.tileSize);
    const from = nearest((x + tile.column * hall.tileSize) / 2, (y + tile.row * hall.tileSize) / 2);
    return { from, to: -1, conductance: 0.65 * tile.areaM2 * tile.openFraction * Math.sqrt(2 / density) };
  });
  if (tileTerms.some(term => !fed.has(term.from))) throw new Error('An open perforated tile is disconnected from the plenum supply.');
  // Remap to the fed components. Unfed underfloor cavities cannot carry any supply.
  const compact = new Map(queue.map((node, i) => [node, i]));
  const network = [...resistances.filter(edge => fed.has(edge.from)), ...tileTerms]
    .map(edge => ({ ...edge, from: compact.get(edge.from)!, to: edge.to < 0 ? -1 : compact.get(edge.to)! }));
  const vented = new Set(tileTerms.map(term => term.from));
  const seen = new Set<number>();
  for (const feed of feeds) {
    if (seen.has(feed)) continue;
    const island = [feed];
    seen.add(feed);
    for (let i = 0; i < island.length; i++) for (const other of connections[island[i]]) {
      if (!seen.has(other)) { seen.add(other); island.push(other); }
    }
    if (!island.some(n => vented.has(n))) throw new Error('A plenum supply outlet has no connected perforated tile.');
  }

  const source = new Float64Array(queue.length);
  for (const feed of feeds) source[compact.get(feed)!] += config.airflowM3s / feeds.length;
  const meanPressure = (config.airflowM3s / tileTerms.reduce((sum, t) => sum + t.conductance, 0)) ** 2;
  const pressures = solvePressures(network, source, meanPressure, config.airflowM3s);
  return tileTerms.map(term => {
    const pressurePa = pressures[compact.get(term.from)!];
    return { pressurePa, airflowM3s: term.conductance * flowFactor(pressurePa, meanPressure * 1e-7) };
  });
}

/** Regularize the square-root slope at zero to keep the Newton matrix finite. */
function flowFactor(dp: number, epsilon: number) {
  return dp / (dp * dp + epsilon * epsilon) ** 0.25;
}

function solvePressures(edges: Resistance[], source: Float64Array, initial: number, supply: number): Float64Array {
  const n = source.length;
  const p = new Float64Array(n).fill(initial);
  const residual = new Float64Array(n);
  const slopes = new Float64Array(edges.length);
  const diagonal = new Float64Array(n);
  const epsilon = initial * 1e-7;
  const rhsTolerance = supply * 1e-10;
  const evaluate = (trial: Float64Array, linearize: boolean) => {
    residual.set(source);
    if (linearize) diagonal.fill(0);
    edges.forEach(({ from, to, conductance }, index) => {
      const dp = trial[from] - (to < 0 ? 0 : trial[to]);
      const flow = conductance * flowFactor(dp, epsilon);
      residual[from] -= flow;
      if (to >= 0) residual[to] += flow;
      if (!linearize) return;
      const squared = dp * dp;
      const slope = conductance * (0.5 * squared + epsilon * epsilon) / (squared + epsilon * epsilon) ** 1.25;
      slopes[index] = slope;
      diagonal[from] += slope;
      if (to >= 0) diagonal[to] += slope;
    });
    return Math.sqrt(dot(residual, residual));
  };
  for (let iteration = 0; iteration < 100; iteration++) {
    const norm = evaluate(p, true);
    if (norm < supply * 1e-7) return p;
    const change = new Float64Array(n);
    const r = residual.slice();
    const direction = r.map((value, i) => value / diagonal[i]);
    const applied = new Float64Array(n);
    let rz = dot(r, direction);
    // The linearized conductance matrix is a grounded Laplacian.
    for (let k = 0; k < n && rz > 0; k++) {
      applied.fill(0);
      edges.forEach(({ from, to }, i) => {
        const q = slopes[i] * (direction[from] - (to < 0 ? 0 : direction[to]));
        applied[from] += q;
        if (to >= 0) applied[to] -= q;
      });
      const alpha = rz / dot(direction, applied);
      let nextRz = 0, rr = 0;
      for (let i = 0; i < n; i++) {
        change[i] += alpha * direction[i];
        r[i] -= alpha * applied[i];
        rr += r[i] * r[i];
        nextRz += r[i] * r[i] / diagonal[i];
      }
      if (rr <= rhsTolerance ** 2) break;
      const beta = nextRz / rz;
      for (let i = 0; i < n; i++) direction[i] = r[i] / diagonal[i] + beta * direction[i];
      rz = nextRz;
    }
    const trial = new Float64Array(n);
    let accepted = false;
    for (let scale = 1; scale >= 1 / 1024; scale /= 2) {
      for (let i = 0; i < n; i++) trial[i] = p[i] + scale * change[i];
      if (evaluate(trial, false) < norm) {
        p.set(trial);
        accepted = true;
        break;
      }
    }
    if (!accepted) break;
  }
  throw new Error('Raised-floor airflow balance did not converge.');
}

function dot(a: Float64Array, b: Float64Array) {
  let value = 0;
  for (let i = 0; i < a.length; i++) value += a[i] * b[i];
  return value;
}
