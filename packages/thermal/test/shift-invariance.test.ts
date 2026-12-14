import { describe, expect, it } from 'vitest';
import { resolveCatalog, withCatalog } from '../../core/src/index.ts';
import { buildThermalCase, ThermalSolver, type ThermalOptions, type ThermalResult } from '../src/index.ts';
import { simpleHall } from './simple-hall.ts';

// The temperature of the air is solved for in °C. Where the flow into a cell is not the flow out of it — while the pressure
// solve is still converging, for good where the hall is cut in two — the cell's update took its outflow for its inflow and
// made up the difference with air at 0 °C. Measured before this was seen to: a room with nothing in it that heats, started at
// its supply temperature, cooled by 0.2 °C at a supply of 25 °C and 0.4 °C at 50 °C; the error of the energy balance grew
// with the supply temperature (0.36 % at 0 °C, 1.7 % at 40 °C); with a wall across the hall, air that came in at 25 °C left
// a rack at 3.9 °C, at 50 °C at 8.9 °C.
describe('where zero is', () => {
  /** Solves from the room at its supply temperature, as a room with nothing heating stays. */
  const solve = (hall: ReturnType<typeof simpleHall>, options: Partial<ThermalOptions> & { supplyAirC: number; maxSteps: number }) =>
    withCatalog(resolveCatalog(hall.project, null), () => {
      const solver = new ThermalSolver(buildThermalCase(hall.project, { cellSize: .5, ...options, hallId: hall.hallId } as ThermalOptions));
      for (const field of ['T', 'Told', 'Tavg']) (solver as unknown as Record<string, Float32Array>)[field].fill(options.supplyAirC);
      solver.step(options.maxSteps ?? 100);
      return solver.snapshot();
    });
  const air = (result: ThermalResult) => {
    let min = Infinity, max = -Infinity;
    for (let n = 0; n < result.temperature.length; n++) if (!result.solid[n]) { min = Math.min(min, result.temperature[n]); max = Math.max(max, result.temperature[n]); }
    return { min, max };
  };

  it.each([0, 25, 50])('a room in which nothing heats stays at its supply temperature, here %i °C', async (supplyAirC) => {
    const result = await solve(simpleHall({ rackKW: 0, rackFlow: 1.5, crahKW: 100, crahFlow: 3 }), { supplyAirC, maxSteps: 100, tolerance: 0 });
    const { min, max } = air(result);
    expect(Math.abs(min - supplyAirC)).toBeLessThan(.05);
    expect(Math.abs(max - supplyAirC)).toBeLessThan(.05);
    expect(Math.abs(result.metrics.removedKW)).toBeLessThan(.02);
  });

  it('the answer does not depend on it: the same rack, the same cooling, another supply temperature', async () => {
    const runs = [];
    for (const supplyAirC of [0, 20, 40]) {
      const { metrics } = await solve(simpleHall({ rackKW: 20, rackFlow: 1.5, crahKW: 100, crahFlow: 3 }), { supplyAirC, maxSteps: 800, tolerance: 1e-4 });
      runs.push({ inlet: metrics.racks[0].inletAvgC - supplyAirC, balance: metrics.balanceError });
    }
    expect(Math.max(...runs.map((run) => run.inlet)) - Math.min(...runs.map((run) => run.inlet))).toBeLessThan(.02);
    for (const run of runs) expect(Math.abs(run.balance)).toBeLessThan(.005);
  });

  it.each([0, 25])('nor does a wall across the hall, which keeps the flow from closing: nothing heats, supply %i °C', async (supplyAirC) => {
    const result = await solve(simpleHall({ rackKW: 0, rackFlow: 1.5, crahKW: 100, crahFlow: 3, partition: true }), { supplyAirC, maxSteps: 100, tolerance: 0 });
    const { min, max } = air(result);
    expect(Math.abs(min - supplyAirC)).toBeLessThan(.1);
    expect(Math.abs(max - supplyAirC)).toBeLessThan(.1);
  });
});
