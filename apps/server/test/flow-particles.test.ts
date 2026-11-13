import { expect, it } from 'vitest';
import { FlowParticles, flowSeeds, TRAIL_SEGMENTS } from '../../web/src/viewer/flowParticles.ts';
import { fluidSegment, type FlowGrid } from '../../web/src/viewer/flowAdvection.ts';
import { parseFlowPlayback } from '../../web/src/app/flowPlayback.ts';

function field(): FlowGrid {
  const vel = new Float32Array(12 * 4 * 3);
  for (let n = 0; n < 48; n++) vel[n * 3] = 3;
  const solid = new Uint8Array(48);
  for (let y = 0; y < 4; y++) solid[6 + y * 12] = 1;
  return { nx: 12, ny: 4, nz: 1, cs: 1, origin: { x: 0, y: 0, z: 0 }, solid, vel, maxSpeed: 3 };
}
const clip: [number, number, number, number] = [0, 0, 12, 4];

it('is deterministic, pauses without advancing, and retains only traversable real history', () => {
  const f = field(), seeds = flowSeeds(f, clip), a = new FlowParticles(f, 100, seeds, clip), b = new FlowParticles(f, 100, seeds, clip);
  const initial = a.positions.slice();
  a.step(0); expect(a.positions).toEqual(initial); expect(a.elapsed).toBe(0);
  for (let step = 0; step < 60; step++) {
    a.step(.04); b.step(.04);
    for (let p = 0; p < a.count; p++) {
      expect(a.cells[p]).toBeGreaterThanOrEqual(0); expect(f.solid[a.cells[p]]).toBe(0);
      for (let h = 0; h < TRAIL_SEGMENTS; h++) {
        if (a.lineAlpha[(p * TRAIL_SEGMENTS + h) * 2] <= 0) continue;
        const j = (p * (TRAIL_SEGMENTS + 1) + h) * 3;
        expect(fluidSegment(f, a.history[j], a.history[j + 1], a.history[j + 2], a.history[j + 3], a.history[j + 4], a.history[j + 5])).toBe(true);
      }
    }
  }
  expect(a.positions).toEqual(b.positions); expect(a.positions).not.toEqual(initial);
});

it('does not invent particles for absent, stationary, invalid or fully clipped velocity fields', () => {
  const f = field(); f.vel = null;
  expect(new FlowParticles(f, 100, flowSeeds(f, clip), clip).count).toBe(0);
  f.vel = new Float32Array(48 * 3);
  expect(flowSeeds(f, clip).fluid.length).toBe(0);
  f.vel.fill(NaN); expect(flowSeeds(f, clip).fluid.length).toBe(0);
  expect(flowSeeds(field(), [50, 50, 60, 60]).fluid.length).toBe(0);
});

it('responds to updated solver buffers without recreating the particle state', () => {
  const f = field(), particles = new FlowParticles(f, 10, flowSeeds(f, clip), clip);
  particles.step(.01);
  const initial = particles.positions.slice();
  f.vel!.fill(0); particles.seeds = flowSeeds(f, clip); particles.step(.01);
  expect(particles.positions).toEqual(initial);
});

it('bounds memory and validates persisted playback controls', () => {
  const f = field(); expect(new FlowParticles(f, 1e8, flowSeeds(f, clip), clip).count).toBe(20_000);
  expect(new FlowParticles(f, NaN, flowSeeds(f, clip), clip).count).toBe(0);
  expect(parseFlowPlayback('{bad')).toEqual({ paused: false, speed: 1, count: 10000 });
  expect(parseFlowPlayback('{"paused":true,"speed":4,"count":4000}')).toEqual({ paused: true, speed: 4, count: 4000 });
  expect(parseFlowPlayback('{"speed":999,"count":999999}').speed).toBe(1);
});
