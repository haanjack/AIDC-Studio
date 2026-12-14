import { describe, expect, it } from 'vitest';
import { builtinCatalog, resolveCatalog, withCatalog } from '../../core/src/index.ts';
import { buildThermalCase, runThermal, type ThermalOptions } from '../src/index.ts';
import { simpleHall } from './simple-hall.ts';

// Measured before this was seen to:
// 1. SHI accumulated `this.avgTin[r] - c.supplyC` instead of `inletAvg - actualSupplyC`: turning off rack blanking
//    raised `inletAvgC` from 25.50 °C to 26.39 °C while SHI stayed identical (0.3306), and an under-sized cooler
//    discharging above setpoint inflated SHI as if the warmer supply were recirculation.
// 2. A heated connected air volume with no cooler (e.g. a rack behind a full-height partition or all CRAHs disabled)
//    produced no geometry warning in `buildThermalCase`, because the existing checks only verified each rack's own
//    inlet/exhaust and each cooler's own supply/return stayed in the same component.
describe('SHI definition and uncooled heated air volumes', () => {
  const solve = (hall: ReturnType<typeof simpleHall>, options: Partial<ThermalOptions> = {}) =>
    withCatalog(resolveCatalog(hall.project, null), () =>
      runThermal(hall.project, { cellSize: 0.5, maxSteps: 160, tolerance: 0, ...options, hallId: hall.hallId } as ThermalOptions));

  it('removing rack blanking increases SHI alongside inletAvgC', async () => {
    const withBlanking = await solve(simpleHall({ rackKW: 20, rackFlow: 1.5, crahKW: 100, crahFlow: 2.0, blanking: true }));
    const noBlanking = await solve(simpleHall({ rackKW: 20, rackFlow: 1.5, crahKW: 100, crahFlow: 2.0, blanking: false }));
    expect(noBlanking.metrics.avgInletC).toBeGreaterThan(withBlanking.metrics.avgInletC + 0.3);
    expect(noBlanking.metrics.shi).toBeGreaterThan(withBlanking.metrics.shi + 0.02);
    expect(noBlanking.metrics.shi).toBeLessThan(1);
  });

  it('SHI references actual flow-weighted cooler supply temperature, not setpoint, when a cooler is capacity-limited', async () => {
    // 40 kW rack vs 15 kW cooler: the cooler saturates and discharges well above the 20 °C setpoint
    const res = await solve(simpleHall({ rackKW: 40, rackFlow: 1.5, crahKW: 15, crahFlow: 2.0 }), { supplyAirC: 20, maxSteps: 100 });
    const cooler = res.metrics.coolers[0];
    const rack = res.metrics.racks[0];
    expect(cooler.supplyC).toBeGreaterThan(21);
    const dT = rack.exhaustC - rack.inletAvgC;
    // Note: exhaustC is avgTin + dT while inletAvg = avgTin + recirc; for blanking: true, recirc === 0 so dT = exhaustC - inletAvgC
    const expectedShi = (rack.inletAvgC - cooler.supplyC) / (rack.inletAvgC + dT - cooler.supplyC);
    const setpointShi = (rack.inletAvgC - 20) / (rack.inletAvgC + dT - 20);
    expect(res.metrics.shi).toBeCloseTo(expectedShi, 5);
    expect(res.metrics.shi).toBeLessThan(setpointShi - 0.05);
  });

  it('warns when a heated air volume has no cooler (partitioned room or all coolers disabled), and stays quiet otherwise', () => {
    const build = (hall: ReturnType<typeof simpleHall>, options: Partial<ThermalOptions> = {}) =>
      withCatalog(resolveCatalog(hall.project, null), () =>
        buildThermalCase(hall.project, { cellSize: 0.5, loadFactor: 1, ...options, hallId: hall.hallId } as ThermalOptions));

    // Rack R1 is behind a full-height partition with C1 on the other side
    const partitioned = build(simpleHall({ partition: true, rackKW: 20, rackFlow: 1.5 }));
    expect(partitioned.warnings.some((w) => /no cooler/i.test(w) && w.includes('R1'))).toBe(true);

    // All placed CRAHs disabled -> heated volume has no cooler
    const outage = build(simpleHall({ rackKW: 20, rackFlow: 1.5 }), { disabledCoolerIds: ['crah-1'] });
    expect(outage.warnings.some((w) => /no cooler/i.test(w) && w.includes('R1'))).toBe(true);

    // Normal open hall with cooler in the same volume -> no uncooled-zone warning
    const normal = build(simpleHall({ rackKW: 20, rackFlow: 1.5 }));
    expect(normal.warnings.some((w) => /no cooler/i.test(w))).toBe(false);

    // Partitioned room with a zero-heat rack -> no uncooled-zone warning
    const cold = build(simpleHall({ partition: true, rackKW: 0, rackFlow: 1.5 }));
    expect(cold.warnings.some((w) => /no cooler/i.test(w))).toBe(false);

    // Partitioned room whose rack has a 100% rear-door heat exchanger -> no net air heat, no warning
    const doorCooled = build(simpleHall({ partition: true, rackKW: 20, rackFlow: 1.5 }), { rdhx: { fraction: 1 } });
    expect(doorCooled.warnings.some((w) => /no cooler/i.test(w))).toBe(false);

    // Partitioned room with a heat source that is not a rack — a UPS with an air-heat override — warns with its tag
    const hsHall = simpleHall({ partition: true, rackKW: 0, rackFlow: 1.5 });
    const upsCat = builtinCatalog().list().find((i) => i.category === 'ups')!;
    hsHall.project.equipment.push({
      id: 'ups-iso',
      catalogId: upsCat.id,
      hallId: hsHall.hallId,
      tag: 'UPS-ISO',
      position: { x: 7, y: 6 },
      rotationDeg: 0,
      blanking: true,
    });
    const hsCase = build(hsHall, { airHeatOverridesKW: { 'ups-iso': 5 } });
    expect(hsCase.heatSources.some((hs) => hs.id === 'ups-iso')).toBe(true);
    expect(hsCase.warnings.some((w) => /no cooler/i.test(w) && w.includes('UPS-ISO'))).toBe(true);
  });
});
