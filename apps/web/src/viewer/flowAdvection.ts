/** Numerical airflow tracer integration in hall-local metres (x, y plan, z up).
 * This transports massless tracers through an existing velocity field; it is not a dust solver.
 * Allocation-free inner loops let the browser share scratch buffers across many particles.
 */
export interface FlowGrid {
  nx: number; ny: number; nz: number; cs: number;
  origin: { x: number; y: number; z: number };
  solid: Uint8Array;
  blockedFaces?: { x: Uint8Array; y: Uint8Array; z: Uint8Array };
  vel: Float32Array | null;
  maxSpeed: number;
}
export type FlowStep = 'moved' | 'stationary' | 'blocked' | 'invalid' | 'budget';
export const flowScratch = () => ({ velocity: new Float64Array(3), midpoint: new Float64Array(3) });

export function fluidCell(field: FlowGrid, x: number, y: number, z: number): number {
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z) || field.cs <= 0) return -1;
  const i = Math.floor((x - field.origin.x) / field.cs), j = Math.floor((y - field.origin.y) / field.cs), k = Math.floor((z - field.origin.z) / field.cs);
  if (i < 0 || j < 0 || k < 0 || i >= field.nx || j >= field.ny || k >= field.nz) return -1;
  const index = i + field.nx * (j + field.ny * k);
  return field.solid[index] ? -1 : index;
}

/** Cell-centred trilinear interpolation, excluding solid neighbours and renormalizing fluid weights. */
export function sampleFlow(field: FlowGrid, x: number, y: number, z: number, out: Float64Array): boolean {
  const velocity = field.vel;
  if (!velocity || fluidCell(field, x, y, z) < 0) return false;
  const gx = (x - field.origin.x) / field.cs - .5, gy = (y - field.origin.y) / field.cs - .5, gz = (z - field.origin.z) / field.cs - .5;
  const i0 = Math.max(0, Math.min(field.nx - 1, Math.floor(gx))), j0 = Math.max(0, Math.min(field.ny - 1, Math.floor(gy))), k0 = Math.max(0, Math.min(field.nz - 1, Math.floor(gz)));
  const i1 = Math.min(field.nx - 1, i0 + 1), j1 = Math.min(field.ny - 1, j0 + 1), k1 = Math.min(field.nz - 1, k0 + 1);
  const fx = Math.max(0, Math.min(1, gx - i0)), fy = Math.max(0, Math.min(1, gy - j0)), fz = Math.max(0, Math.min(1, gz - k0));
  out[0] = out[1] = out[2] = 0;
  let total = 0;
  for (let corner = 0; corner < 8; corner++) {
    const weight = (corner & 1 ? fx : 1 - fx) * (corner & 2 ? fy : 1 - fy) * (corner & 4 ? fz : 1 - fz);
    if (weight < 1e-12) continue;
    const index = (corner & 1 ? i1 : i0) + field.nx * ((corner & 2 ? j1 : j0) + field.ny * (corner & 4 ? k1 : k0));
    if (field.solid[index]) continue;
    const vx = velocity[index * 3], vy = velocity[index * 3 + 1], vz = velocity[index * 3 + 2];
    if (!Number.isFinite(vx) || !Number.isFinite(vy) || !Number.isFinite(vz)) return false;
    out[0] += vx * weight; out[1] += vy * weight; out[2] += vz * weight; total += weight;
  }
  if (total < 1e-12) return false;
  out[0] /= total; out[1] /= total; out[2] /= total;
  return true;
}

/** Conservative voxel traversal. Even a diagonal touching an obstructed corner cannot tunnel through it. */
export function fluidSegment(field: FlowGrid, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): boolean {
  if (fluidCell(field, x0, y0, z0) < 0 || fluidCell(field, x1, y1, z1) < 0) return false;
  const { cs, nx, ny, nz, origin } = field;
  let i = Math.floor((x0 - origin.x) / cs), j = Math.floor((y0 - origin.y) / cs), k = Math.floor((z0 - origin.z) / cs);
  const endI = Math.floor((x1 - origin.x) / cs), endJ = Math.floor((y1 - origin.y) / cs), endK = Math.floor((z1 - origin.z) / cs);
  const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0, sx = Math.sign(dx), sy = Math.sign(dy), sz = Math.sign(dz);
  const stepX = dx === 0 ? Infinity : cs / Math.abs(dx), stepY = dy === 0 ? Infinity : cs / Math.abs(dy), stepZ = dz === 0 ? Infinity : cs / Math.abs(dz);
  let tx = dx === 0 ? Infinity : (origin.x + (i + (sx > 0 ? 1 : 0)) * cs - x0) / dx;
  let ty = dy === 0 ? Infinity : (origin.y + (j + (sy > 0 ? 1 : 0)) * cs - y0) / dy;
  let tz = dz === 0 ? Infinity : (origin.z + (k + (sz > 0 ? 1 : 0)) * cs - z0) / dz;
  for (let visited = 0; visited < nx + ny + nz + 3; visited++) {
    if (i === endI && j === endJ && k === endK) return true;
    const next = Math.min(tx, ty, tz);
    const cross = (tx <= next + 1e-10 ? 1 : 0) | (ty <= next + 1e-10 ? 2 : 0) | (tz <= next + 1e-10 ? 4 : 0);
    for (let subset = 1; subset < 8; subset++) {
      if (subset & ~cross) continue;
      const a = i + (subset & 1 ? sx : 0), b = j + (subset & 2 ? sy : 0), c = k + (subset & 4 ? sz : 0);
      if (a < 0 || b < 0 || c < 0 || a >= nx || b >= ny || c >= nz || field.solid[a + nx * (b + ny * c)]) return false;
      const faces = field.blockedFaces;
      if (faces) {
        if ((subset & 1) && faces.x[i + (sx > 0 ? 1 : 0) + (nx + 1) * (b + ny * c)] === 1) return false;
        if ((subset & 2) && faces.y[a + nx * (j + (sy > 0 ? 1 : 0) + (ny + 1) * c)] === 1) return false;
        if ((subset & 4) && faces.z[a + nx * (b + ny * (k + (sz > 0 ? 1 : 0)))] === 1) return false;
      }
    }
    if (cross & 1) { i += sx; tx += stepX; }
    if (cross & 2) { j += sy; ty += stepY; }
    if (cross & 4) { k += sz; tz += stepZ; }
  }
  return false;
}

/** Midpoint RK2 with a quarter-cell CFL bound and a finite work budget.
 * Blocked/invalid paths never move into the obstructed cell. Callers respawn on 'budget'.
 */
export function advectFlow(field: FlowGrid, positions: Float32Array, offset: number, seconds: number, scratch = flowScratch(), maxSteps = 128): FlowStep {
  if (!Number.isFinite(seconds) || seconds < 0 || fluidCell(field, positions[offset], positions[offset + 1], positions[offset + 2]) < 0) return 'invalid';
  if (seconds === 0) return 'stationary';
  let remaining = seconds;
  for (let step = 0; step < maxSteps; step++) {
    const x = positions[offset], y = positions[offset + 1], z = positions[offset + 2];
    if (!sampleFlow(field, x, y, z, scratch.velocity)) return 'invalid';
    const speed = Math.hypot(scratch.velocity[0], scratch.velocity[1], scratch.velocity[2]);
    if (speed < 1e-8) return 'stationary';
    const bound = Math.max(speed, Number.isFinite(field.maxSpeed) ? field.maxSpeed : 0, .01);
    const dt = Math.min(remaining, field.cs * .25 / bound);
    const mx = x + scratch.velocity[0] * dt * .5, my = y + scratch.velocity[1] * dt * .5, mz = z + scratch.velocity[2] * dt * .5;
    if (!fluidSegment(field, x, y, z, mx, my, mz)) return 'blocked';
    if (!sampleFlow(field, mx, my, mz, scratch.midpoint)) return 'invalid';
    const nx = Math.fround(x + scratch.midpoint[0] * dt), ny = Math.fround(y + scratch.midpoint[1] * dt), nz = Math.fround(z + scratch.midpoint[2] * dt);
    if (!fluidSegment(field, x, y, z, nx, ny, nz)) return 'blocked';
    positions[offset] = nx; positions[offset + 1] = ny; positions[offset + 2] = nz;
    remaining -= dt;
    if (remaining <= 1e-9) return 'moved';
  }
  return 'budget';
}
