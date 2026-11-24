import { heliosCapacityFixture } from '../../../packages/core/test/fixtures/heliosCapacity.ts';
import { expect, it } from 'vitest';
import { cameraTravelFraction, rackFrontView } from '../../web/src/viewer/rackFrontView.ts';
import { inspectorWidth } from '../../web/src/inspector/useInspectorWidth.ts';
import { buildHallPrims, findCatalogItem, footprintRect, frontVector, type EquipmentInstance } from '../../../packages/core/src/index.ts';

const openHall = { width: 50, depth: 50 };
const openGeometry = { prims: null, containment: false };

it('frames the rack straight from its rotated front and honors rack elevation', () => {
  for (const rotationDeg of [0, 90, 180, 270] as const) {
    const equipment: EquipmentInstance = {
      id: 'rack', tag: 'R1', catalogId: 'test', hallId: 'H1', rotationDeg, position: { x: 12, y: 9 }, elevation: 1.5,
    };
    const dims = { w: .8, d: 1.4, h: 2.3 };
    const view = rackFrontView(equipment, dims, openHall, openGeometry, .5, 45, 'front')!;
    const outward = frontVector(rotationDeg);
    const dx = view.position.x - equipment.position.x;
    const dy = view.position.y - equipment.position.y;
    expect(dx * outward.y - dy * outward.x).toBeCloseTo(0);
    expect(dx * outward.x + dy * outward.y).toBeGreaterThan(dims.d / 2);
    expect(view.position.z).toBeCloseTo(2.65);
    expect(view.target.z).toBeCloseTo(view.position.z);
    const distance = Math.hypot(dx, dy) - dims.d / 2;
    expect(distance * Math.tan(Math.PI / 8)).toBeGreaterThan(dims.h / 2);
    expect(view.fov).toBe(45);
  }
});

it('fits a wide rack in a narrow view and bounds panel resizing while reserving scene space', () => {
  const equipment: EquipmentInstance = {
    id: 'rack', tag: 'R1', catalogId: 'test', hallId: 'H1', rotationDeg: 0, position: { x: 12, y: 9 },
  };
  const dims = { w: 1.2, h: 2, d: 1.4 };
  const wide = rackFrontView(equipment, dims, openHall, openGeometry, 2, 45, 'front')!;
  const narrow = rackFrontView(equipment, dims, openHall, openGeometry, .15, 45, 'front')!;
  expect(narrow.position.y).toBeGreaterThan(wide.position.y);
  expect(inspectorWidth(900, 1000)).toBe(400);
  expect(inspectorWidth(100, 1400)).toBe(280);
  expect(inspectorWidth(2000, 1800)).toBe(640);
  expect(inspectorWidth(NaN, 1200)).toBe(360);
});

it('frames a Helios rack from inside the aisle and stops a zoom-out before the opposite rack', () => {
  const project = heliosCapacityFixture();
  const hall = project.halls[0];
  const selected = project.equipment.find(e => e.id === 'eq-du02-a-01')!;
  const opposite = project.equipment.find(e => e.id === 'eq-du03-a-01')!;
  const dims = findCatalogItem(selected.catalogId)!.dims;
  const oppositeFootprint = footprintRect(dims, opposite.position, opposite.rotationDeg);
  const geometry = { prims: buildHallPrims(project, null, { hallId: hall.id }), containment: true };

  const view = rackFrontView(selected, dims, hall, geometry, 1.26, 45, 'front')!;
  expect(view.position.x).toBeGreaterThan(selected.position.x + dims.d / 2);
  expect(view.position.x).toBeLessThanOrEqual(oppositeFootprint.x - 0.2);
  expect(view.position.y).toBeCloseTo(selected.position.y);
  expect(view.position.z).toBeCloseTo(dims.h / 2);
  expect(view.fov).toBeGreaterThan(45);
  const gap = view.position.x - selected.position.x - dims.d / 2;
  expect(gap * Math.tan(view.fov * Math.PI / 360)).toBeGreaterThan(dims.h / 2);

  const beyond = { ...view.position, x: oppositeFootprint.x + oppositeFootprint.w + 1 };
  expect(cameraTravelFraction(view.position, beyond, geometry)).toBeLessThan(0.01);
  expect(cameraTravelFraction(view.position, { ...view.position, x: view.position.x - 0.5 }, geometry)).toBe(1);
  const rear = rackFrontView(selected, dims, hall, geometry, 1.26, 45, 'rear')!;
  expect(rear.position.x).toBeLessThan(selected.position.x - dims.d / 2);
  expect(cameraTravelFraction(view.position, rear.position, geometry)).toBeLessThan(1);
});

it('keeps the usual lens in open space and shortens the view at a recess in the hall', () => {
  const project = heliosCapacityFixture();
  const hall = project.halls[0];
  const selected = project.equipment.find(e => e.id === 'eq-du02-a-01')!;
  const dims = findCatalogItem(selected.catalogId)!.dims;
  const facing = frontVector(selected.rotationDeg);
  const geometry = { prims: null, containment: false };
  const open = rackFrontView(selected, dims, hall, geometry, 1, 45, 'front')!;
  expect(open.fov).toBe(45);

  const wallX = selected.position.x + facing.x * (dims.d / 2 + 1.5);
  hall.holes = [[
    { x: wallX, y: selected.position.y - 1 }, { x: wallX + 1, y: selected.position.y - 1 },
    { x: wallX + 1, y: selected.position.y + 1 }, { x: wallX, y: selected.position.y + 1 },
  ]];
  const restricted = rackFrontView(selected, dims, hall, geometry, 1, 45, 'front')!;
  expect(restricted.position.x).toBeLessThanOrEqual(wallX - 0.2);
  expect(restricted.fov).toBeGreaterThan(45);
});
