import type { ThermalResult } from './types.ts';

/** Axis-aligned zone in hall-local meters (z up). */
export interface ZoneBox {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  z0: number;
  z1: number;
}

export interface ZoneStats {
  cells: number;
  avgC: number;
  minC: number;
  maxC: number;
  avgSpeed: number;
}

/** Temperature / speed statistics over the fluid cells whose centers lie inside the box. */
export function zoneStats(result: ThermalResult, box: ZoneBox): ZoneStats {
  const { nx, ny, nz, cellSize: h, origin } = result.grid;
  const i0 = Math.max(0, Math.ceil((box.x0 - origin.x) / h - 0.5));
  const i1 = Math.min(nx - 1, Math.floor((box.x1 - origin.x) / h - 0.5));
  const j0 = Math.max(0, Math.ceil((box.y0 - origin.y) / h - 0.5));
  const j1 = Math.min(ny - 1, Math.floor((box.y1 - origin.y) / h - 0.5));
  const k0 = Math.max(0, Math.ceil((box.z0 - origin.z) / h - 0.5));
  const k1 = Math.min(nz - 1, Math.floor((box.z1 - origin.z) / h - 0.5));
  let n = 0;
  let sum = 0;
  let sp = 0;
  let mn = Infinity;
  let mx = -Infinity;
  for (let k = k0; k <= k1; k++)
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const c = i + nx * (j + ny * k);
        if (result.solid[c]) continue;
        const t = result.temperature[c];
        sum += t;
        if (t < mn) mn = t;
        if (t > mx) mx = t;
        const o = 3 * c;
        sp += Math.hypot(result.velocity[o], result.velocity[o + 1], result.velocity[o + 2]);
        n++;
      }
  return { cells: n, avgC: n ? sum / n : Number.NaN, minC: n ? mn : Number.NaN, maxC: n ? mx : Number.NaN, avgSpeed: n ? sp / n : Number.NaN };
}

/** Trilinear temperature sample at a hall-local point (m), excluding solid-cell dummy values when fluid neighbors exist. */
export function sampleTemperature(result: ThermalResult, x: number, y: number, z: number): number {
  const { nx, ny, nz, cellSize: h, origin } = result.grid;
  const fx = Math.min(nx - 1, Math.max(0, (x - origin.x) / h - 0.5));
  const fy = Math.min(ny - 1, Math.max(0, (y - origin.y) / h - 0.5));
  const fz = Math.min(nz - 1, Math.max(0, (z - origin.z) / h - 0.5));
  const i0 = Math.max(0, Math.min(nx - 1, Math.floor(fx)));
  const j0 = Math.max(0, Math.min(ny - 1, Math.floor(fy)));
  const k0 = Math.max(0, Math.min(nz - 1, Math.floor(fz)));
  const i1 = Math.min(nx - 1, i0 + 1);
  const j1 = Math.min(ny - 1, j0 + 1);
  const k1 = Math.min(nz - 1, k0 + 1);
  const tx = fx - i0;
  const ty = fy - j0;
  const tz = fz - k0;
  const T = result.temperature;
  const solid = result.solid;
  const wx = [1 - tx, tx];
  const wy = [1 - ty, ty];
  const wz = [1 - tz, tz];
  const is = [i0, i1];
  const js = [j0, j1];
  const ks = [k0, k1];
  let fluidSum = 0;
  let fluidWeight = 0;
  let allSum = 0;
  for (let dk = 0; dk < 2; dk++) {
    const zOff = ny * ks[dk];
    for (let dj = 0; dj < 2; dj++) {
      const yzOff = nx * (js[dj] + zOff);
      const wyz = wy[dj] * wz[dk];
      for (let di = 0; di < 2; di++) {
        const idx = is[di] + yzOff;
        const w = wx[di] * wyz;
        const t = T[idx];
        allSum += w * t;
        if (!solid[idx]) {
          fluidSum += w * t;
          fluidWeight += w;
        }
      }
    }
  }
  return fluidWeight > 1e-9 ? fluidSum / fluidWeight : allSum;
}
