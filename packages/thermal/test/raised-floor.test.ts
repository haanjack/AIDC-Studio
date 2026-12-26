import { expect, it } from 'vitest';
import { resolveCatalog, withCatalog } from '../../core/src/index.ts';
import { buildThermalCase, ThermalSolver, type ThermalOptions } from '../src/index.ts';
import { FLAG_FIXED } from '../src/case.ts';
import { simpleHall } from './simple-hall.ts';

function setup() {
  const { project, hallId } = simpleHall({ hallW: 12, hallD: 8, rackKW: 15, rackFlow: 1.5, plenumH: 0.6, rackX: 5 });
  const hall = project.halls[0];
  hall.raisedFloorHeight = 0.3;
  hall.raisedFloorSupply = {
    placement: 'side', side: 'west', sideY: 6.3, belowOutlet: { x: 10.5, y: 6.3 },
    airflowM3s: 2, capacityKW: 100,
    tiles: [1, 7, 17].map(column => ({ column, row: 10, openFraction: 0.3 })),
  };
  const build = (opt: Partial<ThermalOptions> = {}) =>
    withCatalog(resolveCatalog(project, null), () => buildThermalCase(project, { hallId, cellSize: 0.4, loadFactor: 1, ...opt }));
  return { hall, build };
}

it('conserves airflow and shifts tile flow toward the changed plenum feed', () => {
  const { build } = setup();
  const side = build(), below = build({ raisedFloorPlacement: 'below' });
  const west = side.raisedFloor!.tiles.map(t => t.airflowM3s);
  const east = below.raisedFloor!.tiles.map(t => t.airflowM3s);
  for (const [c, flow] of [[side, west], [below, east]] as const) {
    expect(flow.reduce((a, b) => a + b, 0)).toBeCloseTo(2, 6);
    expect(c.coolers).toHaveLength(1);
    const [handler] = c.coolers;
    expect(handler.sinkCells[0]).toBeGreaterThanOrEqual(c.ceilingK * c.grid.nx * c.grid.ny);
    expect([...handler.supplyFractions!].reduce((a, b) => a + b, 0)).toBeCloseTo(1, 8);
    for (const face of handler.supply.faces) {
      expect(face).toBeLessThan(c.grid.nx * c.grid.ny);
      expect(c.flagW[face]).toBe(FLAG_FIXED);
    }
  }
  expect(west[0]).toBeGreaterThan(west[2]);
  expect(east[2]).toBeGreaterThan(east[0]);
  expect(east[2]).toBeGreaterThan(west[2]);
  const solve = (c: typeof side) => {
    const solver = new ThermalSolver(c);
    for (let step = 0; step < 100 && !solver.finished; step++) solver.stepOnce();
    return solver.snapshot().metrics;
  };
  const a = solve(side), b = solve(below);
  expect(a.racks[0].id).toBe(b.racks[0].id);
  expect(Number.isFinite(a.racks[0].inletAvgC)).toBe(true);
  expect(Math.abs(a.racks[0].inletAvgC - b.racks[0].inletAvgC)).toBeGreaterThan(0.001);
  expect(a.raisedFloor?.placement).toBe('side');
  expect(b.raisedFloor?.placement).toBe('below');
}, 12000);

it('keeps inactive or fully obstructed tiles out of the flow and accepts ordinary room-supply projects', () => {
  const { hall, build } = setup();
  const config = hall.raisedFloorSupply!;
  hall.keepouts = [{ id: 'column-on-tile', kind: 'column', rect: { x: 4, y: 5.8, w: 1.2, d: 1.2 } }];
  const c = build();
  expect(c.raisedFloor?.tiles[1]).toMatchObject({ airflowM3s: 0, blocked: true });
  expect(c.raisedFloor?.tiles.reduce((sum, tile) => sum + tile.airflowM3s, 0)).toBeCloseTo(2, 6);
  expect(c.warnings.join(' ')).toMatch(/no exposed CFD floor face/);
  expect(build({ raisedFloorPlacement: 'off' }).coolers[0].id).toBe('crah-1');
  expect(() => build({ region: { x: 0, y: 0, w: 6, d: 6 } })).toThrow(/whole hall/);
  hall.raisedFloorSupply = { ...config, tiles: [config.tiles[1]] };
  expect(() => build()).toThrow(/at least one unobstructed/i);
});

it('preserves airflow across two lateral feeds with identical bilateral tile and outlet layouts', () => {
  const { hall, build } = setup();
  Object.assign(hall.raisedFloorSupply!, {
    side: 'both',
    tiles: [2, 17].map(column => ({ column, row: 10, openFraction: 0.3 })),
  });
  const tiles = build().raisedFloor!.tiles;
  expect(tiles[0].airflowM3s).toBeCloseTo(1, 5);
  expect(tiles[1].airflowM3s).toBeCloseTo(1, 5);
});
