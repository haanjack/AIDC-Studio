import { expect, it } from 'vitest';
import { estimateTrayThermals, EXAMPLE_TRAY_THERMAL_ASSUMPTIONS as example, type TrayThermalRack } from '../src/index.ts';

const normal = { second: 0, flowLpm: 360, heatKW: 232, supplyC: 35 };
const rack: TrayThermalRack = {
  id: 'rack', tag: 'Rack', trayCount: 18, fluidCapacityKJPerLiterK: 4.18, normal, durationSec: 10,
  states: [{ ...normal, flowLpm: 311 }, { ...normal, second: 2.2 }],
};

it('conserves the compute branch flow and starts from the stated temperatures at equal flow', () => {
  const trays = estimateTrayThermals(rack, { ...example, weakestFlowPct: 100 });
  expect(trays).toHaveLength(18);
  expect(trays[0].thermal?.gpu.initialC).toBeCloseTo(example.gpuBaselineC);
  expect(trays[0].thermal?.hbm.initialC).toBeCloseTo(example.hbmBaselineC);
  const split = estimateTrayThermals(rack, example);
  expect(split.reduce((sum, row) => sum + row.flowPoints[0].flowLpm, 0)).toBeCloseTo(311 * 0.9);
  expect(split[0].minimumFlowLpm).toBeLessThan(split[1].minimumFlowLpm);
  expect(split[0].thermal!.gpu.peakC).toBeGreaterThan(split[1].thermal!.gpu.peakC);
});

it('finds GPU and HBM crossings separately, and distinguishes warm baselines from outage crossings', () => {
  const [tray] = estimateTrayThermals(rack, { ...example, weakestFlowPct: 100, gpuLimitC: 81, hbmLimitC: 90 });
  expect(tray.thermal!.gpu.firstLimitSec).toBeGreaterThan(0);
  expect(tray.thermal!.gpu.firstLimitSec).toBeLessThan(2.2);
  expect(tray.thermal!.hbm.firstLimitSec).toBeNull();
  const [warm] = estimateTrayThermals(rack, { ...example, weakestFlowPct: 100, hbmLimitC: 74 });
  expect(warm.thermal!.hbm.firstLimitSec).toBe(0);
});

it('returns flow but withholds uncalibrated temperatures when coolant circulation stops', () => {
  const [tray] = estimateTrayThermals({ ...rack, states: [{ ...normal, flowLpm: 0, supplyC: null }] }, example);
  expect(tray.minimumFlowLpm).toBe(0);
  expect(tray.thermal).toBeNull();
});

it('uses normalized measured shares and identifies a low-flow physical tray by its index', () => {
  const measured = Array.from({ length: 18 }, (_, index) => index === 4 ? 10 : 20);
  const trays = estimateTrayThermals(rack, example, measured);
  expect(trays[4].normalFlowLpm).toBeCloseTo(trays[0].normalFlowLpm / 2);
  expect(trays.reduce((sum, row) => sum + row.normalFlowLpm, 0)).toBeCloseTo(rack.normal.flowLpm * 0.9);
  expect(() => estimateTrayThermals(rack, example, [1, 2])).toThrow('measuredTrayFlows');
});
