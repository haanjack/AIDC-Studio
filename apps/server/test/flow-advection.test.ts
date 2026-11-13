import { expect, it } from 'vitest';
import { advectFlow, fluidSegment, sampleFlow, flowScratch, type FlowGrid } from '../../web/src/viewer/flowAdvection.ts';

function grid(nx = 6, ny = 1, nz = 1): FlowGrid {
  const vel = new Float32Array(nx * ny * nz * 3);
  for (let i = 0; i < nx * ny * nz; i++) vel[i * 3] = 1;
  return { nx, ny, nz, cs: 1, origin: { x: 0, y: 0, z: 0 }, solid: new Uint8Array(nx * ny * nz), vel, maxSpeed: 1 };
}

it('interpolates single-cell axes without reading beyond the field', () => {
  const field = grid(1), out = new Float64Array(3);
  expect(sampleFlow(field, .5, .5, .5, out)).toBe(true); expect([...out]).toEqual([1, 0, 0]);
  const positions = new Float32Array([.2, .5, .5]);
  expect(advectFlow(field, positions, 0, .4)).toBe('moved'); expect(positions[0]).toBeCloseTo(.6, 6);
});

it('follows a known spatially varying velocity field with midpoint integration', () => {
  const field = grid(8); field.maxSpeed = 7.5;
  for (let i = 0; i < 8; i++) field.vel![i * 3] = i + .5;
  const positions = new Float32Array([1.2, .5, .5]), scratch = flowScratch();
  for (let i = 0; i < 10; i++) expect(advectFlow(field, positions, 0, .1, scratch)).toBe('moved');
  expect(Math.abs(positions[0] - 1.2 * Math.E)).toBeLessThan(.002);
});

it('prevents fast particles crossing a one-cell solid wall', () => {
  const field = grid(); field.solid[2] = 1; field.maxSpeed = 100;
  for (let i = 0; i < field.nx; i++) field.vel![i * 3] = 100;
  const positions = new Float32Array([.5, .5, .5]);
  expect(advectFlow(field, positions, 0, .05)).toBe('blocked');
  expect(positions[0]).toBeLessThan(2);
  expect(fluidSegment(field, .5, .5, .5, 3.5, .5, .5)).toBe(false);
});

it('blocks a diagonal corner contact instead of stepping past a thin obstacle', () => {
  const field = grid(3, 3); field.solid[1] = 1;
  expect(fluidSegment(field, .1, .1, .5, 1.9, 1.9, .5)).toBe(false);
  expect(fluidSegment(field, .1, 1.5, .5, 1.9, 1.5, .5)).toBe(true);
});

it('respects thin containment faces even when both neighbouring voxel centres are fluid', () => {
  const field = grid(4, 3, 2);
  const faces = field.blockedFaces = { x: new Uint8Array(5 * 3 * 2), y: new Uint8Array(4 * 4 * 2), z: new Uint8Array(4 * 3 * 3) };
  faces.x[2 + 5 * (1 + 3)] = 1;
  expect(fluidSegment(field, 1.5, 1.5, 1.5, 2.5, 1.5, 1.5)).toBe(false);
  expect(fluidSegment(field, 2.5, 1.5, 1.5, 1.5, 1.5, 1.5)).toBe(false);
  expect(fluidSegment(field, 1.5, .5, .5, 2.5, .5, .5)).toBe(true);
  faces.y[1 + 4 * (2 + 4)] = 1;
  expect(fluidSegment(field, 1.5, 1.5, 1.5, 1.5, 2.5, 1.5)).toBe(false);
  faces.z[1 + 4 * (1 + 3)] = 1;
  expect(fluidSegment(field, 1.5, 1.5, .5, 1.5, 1.5, 1.5)).toBe(false);
});

it('does not fabricate motion for invalid data, paused time or exhausted work budgets', () => {
  const field = grid(), positions = new Float32Array([.5, .5, .5]);
  expect(advectFlow(field, positions, 0, 0)).toBe('stationary'); expect(positions[0]).toBe(.5);
  field.vel![0] = NaN; expect(advectFlow(field, positions, 0, .1)).toBe('invalid'); expect(positions[0]).toBe(.5);
  field.vel![0] = 1; field.maxSpeed = 1000;
  expect(advectFlow(field, positions, 0, 1, flowScratch(), 2)).toBe('budget');
  expect(positions[0]).toBeLessThan(.501);
});
