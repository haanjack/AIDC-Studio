import { describe, expect, it } from 'vitest';
import { resolveCatalog, withCatalog } from '../../core/src/index.ts';
import { buildThermalCase, runThermal, ThermalSolver, type ThermalOptions, type ThermalResult } from '../src/index.ts';
import { simpleHall } from './simple-hall.ts';

// What a run is told about a rack can be overridden: the heat it gives to the air, its airflow, a rear-door heat exchanger.
// Measured before this was seen to: an airflow override of 0 took a 20 kW rack's heat away with it (airHeatKW 0,
// "converged", nothing said); −1 and NaN were used as they came; a heat override was ignored for a rack cooled by liquid,
// whose design heat is 0; and a NaN heat override made every temperature NaN while the hottest intake was reported as the
// supply temperature, 20 °C.
describe('overrides', () => {
  const solve = (hall: ReturnType<typeof simpleHall>, options: Partial<ThermalOptions>) =>
    withCatalog(resolveCatalog(hall.project, null), () => runThermal(hall.project, { maxSteps: 120, tolerance: 0, ...options, hallId: hall.hallId, cellSize: .5 } as ThermalOptions));
  const said = (result: ThermalResult) => (result.warnings ?? []).join('\n');
  const rack = (result: ThermalResult) => result.metrics.racks[0];

  it('no airflow for a rack that heats: its heat goes to the room, and it is said', async () => {
    const result = await solve(simpleHall({ rackKW: 20, rackFlow: 1.5 }), { airflowOverridesM3s: { 'rack-1': 0 } });
    expect(result.metrics.airHeatKW).toBeCloseTo(20, 0);
    expect(said(result)).toMatch(/R1: no airflow/);
  });

  it('an airflow that is not a number ≥ 0 is ignored — the rack\'s own is used — and it is said', async () => {
    for (const bad of [-1, NaN, Infinity]) {
      const result = await solve(simpleHall({ rackKW: 20, rackFlow: 1.5 }), { airflowOverridesM3s: { 'rack-1': bad } });
      expect(rack(result).airflowM3s).toBeCloseTo(1.5, 5);
      expect(said(result)).toMatch(/R1: airflow override is not a number ≥ 0/);
    }
  });

  it('a heat override is used for a rack cooled by liquid too', async () => {
    const { metrics } = await solve(simpleHall({ rackKW: 20, rackFlow: 0, rackLiquid: 1 }), { airHeatOverridesKW: { 'rack-1': 25 } });
    expect(metrics.airHeatKW).toBeCloseTo(25, 0);
    expect(rack({ metrics } as ThermalResult).airflowM3s).toBeGreaterThan(0);
  });

  it('a heat override that is not a number ≥ 0 is ignored, and it is said', async () => {
    for (const bad of [NaN, -3, Infinity]) {
      const result = await solve(simpleHall({ rackKW: 20, rackFlow: 1.5 }), { airHeatOverridesKW: { 'rack-1': bad } });
      expect(result.metrics.airHeatKW).toBeCloseTo(20, 0);
      expect(said(result)).toMatch(/R1: heat override is not a number ≥ 0/);
      expect(Number.isFinite(result.metrics.maxInletC)).toBe(true);
    }
  });

  it('a rear-door exchanger that is not a number is ignored, and it is said', async () => {
    const result = await solve(simpleHall({ rackKW: 20, rackFlow: 1.5 }), { rdhx: { rackIds: ['rack-1'], doorKW: NaN, fraction: NaN } });
    expect(Number.isFinite(result.metrics.maxInletC)).toBe(true);
    expect(said(result)).toMatch(/R1: rear-door heat exchanger .* is not a number/);
  });

  it('and should the field go to NaN all the same, the hottest intake is said to be none — not to be the supply temperature', () => {
    const hall = simpleHall({ rackKW: 20, rackFlow: 1.5 });
    const field = withCatalog(resolveCatalog(hall.project, null), () => buildThermalCase(hall.project, { hallId: hall.hallId, cellSize: .5 } as ThermalOptions));
    field.racks[0].airKW = NaN;
    const solver = new ThermalSolver(field);
    solver.step(60);
    const result = solver.snapshot();
    expect(Number.isNaN(result.metrics.maxInletC)).toBe(true);
    expect(said(result)).toMatch(/not a finite number/);
  });
});
