/** Solver boundary conditions for one rack. Times are relative to the CDU trip. */
export interface TrayThermalRack {
  id: string;
  tag: string;
  trayCount: number;
  fluidCapacityKJPerLiterK: number;
  normal: TrayThermalState;
  states: TrayThermalState[];
  durationSec: number;
}

interface TrayThermalState {
  second: number;
  flowLpm: number;
  heatKW: number;
  supplyC: number | null;
}

export interface TrayThermalAssumptions {
  computeSharePct: number;
  weakestFlowPct: number;
  flowSensitivePct: number;
  flowExponent: number;
  gpuBaselineC: number;
  hbmBaselineC: number;
  gpuLimitC: number;
  hbmLimitC: number;
  gpuTimeConstantSec: number;
  hbmTimeConstantSec: number;
}

export const EXAMPLE_TRAY_THERMAL_ASSUMPTIONS: TrayThermalAssumptions = {
  computeSharePct: 90, weakestFlowPct: 80, flowSensitivePct: 30, flowExponent: 0.7,
  gpuBaselineC: 80, hbmBaselineC: 75, gpuLimitC: 90, hbmLimitC: 85,
  gpuTimeConstantSec: 0.6, hbmTimeConstantSec: 1.5,
};

export const TRAY_THERMAL_INPUT_BOUNDS: Record<keyof TrayThermalAssumptions, readonly [number, number]> = {
  computeSharePct: [1, 100], weakestFlowPct: [10, 100], flowSensitivePct: [0, 100], flowExponent: [0, 2],
  gpuBaselineC: [0, 150], hbmBaselineC: [0, 150], gpuLimitC: [1, 150], hbmLimitC: [1, 150],
  gpuTimeConstantSec: [0.01, 600], hbmTimeConstantSec: [0.01, 600],
};

interface SensorSummary {
  initialC: number;
  peakC: number;
  firstLimitSec: number | null;
}

interface TrayPoint {
  second: number;
  gpuC: number;
  hbmC: number;
}

export interface TrayThermalEstimate {
  number: number;
  normalFlowLpm: number;
  minimumFlowLpm: number;
  flowPoints: { second: number; flowLpm: number }[];
  thermal: { gpu: SensorSummary; hbm: SensorSummary; points: TrayPoint[] } | null;
}

/**
 * One low-flow compute branch, equal shares for the others. Chips respond to the mean tray coolant
 * and to an adjustable flow-sensitive share of the normal chip-to-coolant temperature difference.
 * These open-loop estimates count limit crossings without modeling firmware or changing load.
 */
export function estimateTrayThermals(
  rack: TrayThermalRack, assumptions: TrayThermalAssumptions, measuredTrayFlows?: readonly number[],
): TrayThermalEstimate[] {
  for (const key of Object.keys(TRAY_THERMAL_INPUT_BOUNDS) as (keyof TrayThermalAssumptions)[]) {
    const [min, max] = TRAY_THERMAL_INPUT_BOUNDS[key];
    const value = assumptions[key];
    if (!Number.isFinite(value) || value < min || value > max) throw new RangeError(key);
  }
  const { trayCount: count, normal, states, fluidCapacityKJPerLiterK } = rack;
  if (!Number.isInteger(count) || count < 1 || !states.length) return [];
  const computeShare = assumptions.computeSharePct / 100;
  const measuredTotal = measuredTrayFlows?.reduce((sum, flow) => sum + flow, 0);
  if (measuredTrayFlows && (measuredTrayFlows.length !== count || !Number.isFinite(measuredTotal) || measuredTotal! <= 0
    || measuredTrayFlows.some(flow => !Number.isFinite(flow) || flow < 0))) throw new RangeError('measuredTrayFlows');
  const equalNormalFlow = normal.flowLpm * computeShare / count;
  const weakest = count === 1 ? 1 : assumptions.weakestFlowPct / 100;
  const others = count === 1 ? 1 : (count - weakest) / (count - 1);
  const estimate = (share: number) => {
    const trayFlow = (state: TrayThermalState) => state.flowLpm * computeShare * share / count;
    const trayMeanCoolant = (state: TrayThermalState, flow: number) => state.supplyC! +
      (state.heatKW * computeShare / count) * 30 / (flow * fluidCapacityKJPerLiterK);
    const flowPoints = states.map(state => ({ second: state.second, flowLpm: trayFlow(state) }));
    flowPoints.push({ second: rack.durationSec, flowLpm: trayFlow(states.at(-1)!) });
    const result = { normalFlowLpm: trayFlow(normal), minimumFlowLpm: Math.min(...flowPoints.map(point => point.flowLpm)), flowPoints };
    // Below the modeled flow range, report only the flow. A stagnant plate needs a different model.
    if (normal.supplyC === null || !(equalNormalFlow > 0) || !(normal.heatKW > 0)
      || !(fluidCapacityKJPerLiterK > 0) || states.some(state => state.supplyC === null)
      || result.minimumFlowLpm / equalNormalFlow < 0.1) return { ...result, thermal: null };
    const referenceCoolant = trayMeanCoolant(normal, equalNormalFlow);
    if (assumptions.gpuBaselineC < referenceCoolant || assumptions.hbmBaselineC < referenceCoolant) return { ...result, thermal: null };
    const faster = Math.min(assumptions.gpuTimeConstantSec, assumptions.hbmTimeConstantSec);
    const slower = Math.max(assumptions.gpuTimeConstantSec, assumptions.hbmTimeConstantSec);
    const intervals = states.map((state, i) => {
      const end = states[i + 1]?.second ?? rack.durationSec;
      const sampleTimes = [state.second, state.second + faster / 4, state.second + faster,
        state.second + slower, state.second + 3 * slower, state.second + 5 * slower, 10];
      return { elapsed: end - state.second,
        sampleTimes: [...new Set(sampleTimes.filter(t => t >= state.second && t < end))].sort((a, b) => a - b) };
    });
    const response = (baseline: number, limit: number, tau: number) => {
      const target = (state: TrayThermalState) => {
        const flow = trayFlow(state);
        const convection = (equalNormalFlow / flow) ** assumptions.flowExponent;
        const resistance = 1 + assumptions.flowSensitivePct / 100 * (convection - 1);
        return trayMeanCoolant(state, flow) + (baseline - referenceCoolant) * state.heatKW / normal.heatKW * resistance;
      };
      const initialC = target(normal);
      let current = initialC;
      let peakC = current;
      let firstLimitSec: number | null = current >= limit ? 0 : null;
      const temperatures: number[] = [];
      for (let i = 0; i < states.length; i++) {
        const { second } = states[i];
        const equilibrium = target(states[i]);
        const at = (elapsed: number) => current + (equilibrium - current) * -Math.expm1(-elapsed / tau);
        const { elapsed, sampleTimes } = intervals[i];
        const next = at(elapsed);
        temperatures.push(...sampleTimes.map(t => at(t - second)));
        if (firstLimitSec === null && next >= limit) {
          firstLimitSec = equilibrium > limit
            ? second - tau * Math.log1p(-(limit - current) / (equilibrium - current))
            : second + elapsed;
        }
        current = next;
        peakC = Math.max(peakC, current);
      }
      temperatures.push(current);
      return { summary: { initialC, peakC, firstLimitSec }, temperatures };
    };
    const gpu = response(assumptions.gpuBaselineC, assumptions.gpuLimitC, assumptions.gpuTimeConstantSec);
    const hbm = response(assumptions.hbmBaselineC, assumptions.hbmLimitC, assumptions.hbmTimeConstantSec);
    const points = [...intervals.flatMap(interval => interval.sampleTimes), rack.durationSec].map((second, i) => ({
      second, gpuC: gpu.temperatures[i], hbmC: hbm.temperatures[i],
    }));
    return { ...result, thermal: { gpu: gpu.summary, hbm: hbm.summary, points } };
  };
  if (measuredTrayFlows) return measuredTrayFlows.map((flow, i) => ({
    number: i + 1, ...estimate(flow / measuredTotal! * count),
  }));
  const constrained = estimate(weakest);
  const remaining = weakest === others ? constrained : estimate(others);
  return Array.from({ length: count }, (_, i) => ({ number: i + 1, ...(i === 0 ? constrained : remaining) }));
}
