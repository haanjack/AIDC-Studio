import { advectFlow, fluidCell, fluidSegment, flowScratch, type FlowGrid } from './flowAdvection.ts';

export type FlowClip = [number, number, number, number];
export interface FlowSeeds { fast: Int32Array; fluid: Int32Array }
export const TRAIL_SEGMENTS = 3;
export function flowSeeds(field: FlowGrid, clip: FlowClip): FlowSeeds {
  if (!field.vel) return { fast: new Int32Array(), fluid: new Int32Array() };
  const fast: number[] = [], fluid: number[] = [], n = field.nx * field.ny * field.nz;
  const stride = Math.max(1, Math.ceil(n / 300_000)), threshold = Math.max(.05, field.maxSpeed * .3);
  for (let cell = 0; cell < n; cell++) {
    if (field.solid[cell]) continue;
    const x = field.origin.x + (cell % field.nx + .5) * field.cs;
    const y = field.origin.y + (Math.floor(cell / field.nx) % field.ny + .5) * field.cs;
    if (x < clip[0] || x > clip[2] || y < clip[1] || y > clip[3]) continue;
    const speed = Math.hypot(field.vel[cell * 3], field.vel[cell * 3 + 1], field.vel[cell * 3 + 2]);
    if (!Number.isFinite(speed)) continue;
    if (speed >= threshold && fast.length < 200_000) fast.push(cell);
    if (speed > .01 && cell % stride === 0) fluid.push(cell);
  }
  return { fast: Int32Array.from(fast.length ? fast : fluid), fluid: Int32Array.from(fluid.length ? fluid : fast) };
}

/** Deterministic state; trail buffers contain only paths that pass solid-cell traversal checks. */
export class FlowParticles {
  readonly count: number;
  readonly positions: Float32Array;
  readonly history: Float32Array;
  readonly age: Float32Array;
  readonly life: Float32Array;
  readonly heads: Float32Array;
  readonly lines: Float32Array;
  readonly headAlpha: Float32Array;
  readonly lineAlpha: Float32Array;
  readonly cells: Int32Array;
  elapsed = 0;
  private randomState = 2317;
  private scratch = flowScratch();
  constructor(readonly field: FlowGrid, count: number, public seeds: FlowSeeds, readonly clip: FlowClip) {
    this.count = seeds.fluid.length && Number.isFinite(count) ? Math.max(0, Math.min(20_000, Math.floor(count))) : 0;
    this.positions = new Float32Array(this.count * 3); this.history = new Float32Array(this.count * (TRAIL_SEGMENTS + 1) * 3);
    this.age = new Float32Array(this.count); this.life = new Float32Array(this.count);
    this.heads = new Float32Array(this.count * 3); this.lines = new Float32Array(this.count * TRAIL_SEGMENTS * 6);
    this.headAlpha = new Float32Array(this.count); this.lineAlpha = new Float32Array(this.count * TRAIL_SEGMENTS * 2); this.cells = new Int32Array(this.count);
    for (let p = 0; p < this.count; p++) { this.spawn(p); this.age[p] = this.random() * this.life[p] * .8; }
    this.step(0);
  }
  private random() { this.randomState = (Math.imul(this.randomState, 1664525) + 1013904223) >>> 0; return this.randomState / 4294967296; }
  private spawn(p: number) {
    const pool = this.random() < .75 && this.seeds.fast.length ? this.seeds.fast : this.seeds.fluid;
    if (!pool.length) { this.cells[p] = -1; this.life[p] = 0; return; }
    const cell = pool[Math.floor(this.random() * pool.length)], { nx, ny, cs, origin } = this.field;
    const offset = p * 3;
    this.positions[offset] = origin.x + (cell % nx + .05 + this.random() * .9) * cs;
    this.positions[offset + 1] = origin.y + (Math.floor(cell / nx) % ny + .05 + this.random() * .9) * cs;
    this.positions[offset + 2] = origin.z + (Math.floor(cell / (nx * ny)) + .05 + this.random() * .9) * cs;
    this.age[p] = 0; this.life[p] = 3 + this.random() * 5;
    for (let h = 0; h <= TRAIL_SEGMENTS; h++) for (let axis = 0; axis < 3; axis++) this.history[(p * (TRAIL_SEGMENTS + 1) + h) * 3 + axis] = this.positions[offset + axis];
  }
  step(seconds: number) {
    if (!Number.isFinite(seconds) || seconds < 0) return;
    this.elapsed += seconds;
    const field = this.field;
    for (let p = 0; p < this.count; p++) {
      const offset = p * 3, h0 = p * (TRAIL_SEGMENTS + 1) * 3;
      this.age[p] += seconds;
      let result = this.life[p] <= 0 || this.age[p] > this.life[p] ? 'expired' : advectFlow(field, this.positions, offset, seconds, this.scratch);
      const x = this.positions[offset], y = this.positions[offset + 1];
      if (x < this.clip[0] || y < this.clip[1] || x > this.clip[2] || y > this.clip[3]) result = 'outside';
      if (result !== 'moved' && result !== 'stationary') this.spawn(p);
      else if (seconds > 0) {
        for (let h = TRAIL_SEGMENTS; h > 0; h--) for (let axis = 0; axis < 3; axis++) this.history[h0 + h * 3 + axis] = this.history[h0 + (h - 1) * 3 + axis];
        for (let axis = 0; axis < 3; axis++) this.history[h0 + axis] = this.positions[offset + axis];
      }
      this.cells[p] = fluidCell(field, this.positions[offset], this.positions[offset + 1], this.positions[offset + 2]);
      const alpha = this.cells[p] < 0 ? 0 : Math.max(0, Math.min(.85, this.age[p] * 2, (this.life[p] - this.age[p]) * 1.5));
      this.headAlpha[p] = alpha;
      this.heads[offset] = this.positions[offset]; this.heads[offset + 1] = this.positions[offset + 2]; this.heads[offset + 2] = -this.positions[offset + 1];
      for (let h = 0; h < TRAIL_SEGMENTS; h++) {
        const a = h0 + h * 3, b = a + 3, line = (p * TRAIL_SEGMENTS + h) * 6, opacity = (p * TRAIL_SEGMENTS + h) * 2;
        const valid = alpha > 0 && fluidSegment(field, this.history[a], this.history[a + 1], this.history[a + 2], this.history[b], this.history[b + 1], this.history[b + 2]);
        this.lineAlpha[opacity] = valid ? alpha * (1 - h / TRAIL_SEGMENTS) : 0;
        this.lineAlpha[opacity + 1] = valid ? alpha * (1 - (h + 1) / TRAIL_SEGMENTS) : 0;
        this.lines[line] = this.history[a]; this.lines[line + 1] = this.history[a + 2]; this.lines[line + 2] = -this.history[a + 1];
        this.lines[line + 3] = this.history[b]; this.lines[line + 4] = this.history[b + 2]; this.lines[line + 5] = -this.history[b + 1];
      }
    }
  }
}
