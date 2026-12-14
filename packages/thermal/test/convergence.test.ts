import { describe, expect, it } from 'vitest';
import { resolveCatalog, withCatalog } from '../../core/src/index.ts';
import { runThermal, type ThermalOptions } from '../src/index.ts';
import { simpleHall } from './simple-hall.ts';

const solve = (hall: ReturnType<typeof simpleHall>, options: Partial<ThermalOptions> = {}) =>
  withCatalog(resolveCatalog(hall.project, null), () => runThermal(hall.project, { ...options, hallId: hall.hallId, cellSize: .5, supplyAirC: 20 } as ThermalOptions));
const warningsOf = (result: { warnings?: string[] }) => (result.warnings ?? []).join('\n');

describe('what the solver reports of itself', () => {
  it('a case that cannot close — heat going in and nothing taking it out — is not reported as converged', async () => {
    const hall = simpleHall({ hallW: 20, hallD: 20, clearH: 6, rackKW: 10, rackFlow: 1 });
    const result = await solve(hall, { maxSteps: 600, disabledCoolerIds: ['crah-1'] });
    // it ends before the step limit: the drift is steady, and going on would not close it
    expect(result.metrics.step).toBeLessThan(600);
    expect(result.metrics.airHeatKW).toBeGreaterThan(5);
    expect(result.metrics.removedKW).toBeLessThan(result.metrics.airHeatKW / 10);
    expect(result.metrics.balanceError).toBeGreaterThan(.5);
    expect(result.metrics.converged).toBe(false);
    expect(warningsOf(result)).toMatch(/balance/i);
  });

  it('a case whose balance closes is', async () => {
    const result = await solve(simpleHall({ rackKW: 20, rackFlow: 1.5, crahKW: 100, crahFlow: 3 }), { maxSteps: 600 });
    expect(result.metrics.converged).toBe(true);
    expect(Math.abs(result.metrics.balanceError)).toBeLessThan(.02);
    expect(warningsOf(result)).not.toMatch(/balance/i);
  });
});
