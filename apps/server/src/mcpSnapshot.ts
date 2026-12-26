// Only named scalar fields cross the MCP boundary. Never serialize the project, UI, session,
// a raw worker result, free-form notes, an IP plan, or the model settings.
import { designFields, type DesignField } from '../../../packages/core/src/planning/designHarness.ts';
import { z } from 'zod';

const text = z.string().max(512);
const num = z.number().finite();
const flag = z.boolean();
const nullable = num.nullable();
const serviceRacks = z.object({ catalogId: text, perUnit: num, shared: num, total: num });
const unitPlan = z.object({
  source: z.enum(['definition', 'derived']), count: num, platformId: text,
  racksPerUnit: num, racks: num, gpusPerRack: num.optional(), plannedGpus: num.optional(),
  storage: serviceRacks, cpu: serviceRacks, management: serviceRacks,
  switchCatalogId: text, topology: text, cduCatalogId: text, cdusPerUnit: z.union([num, z.literal('auto')]),
  rules: z.object({
    baseRacks: num.int().positive(), rowsPerPod: z.union([z.literal(1), z.literal(2)]),
    networkPodRacks: num.int().positive().optional(), splitAisles: flag,
    hallCdu: z.union([num.int().nonnegative(), z.literal('auto')]),
  }).optional(),
});
const parallel = z.object({
  tp: num.optional(), pp: num.optional(), dp: num.optional(), ep: num.optional(), cp: num.optional(),
  expertMapping: z.enum(['orthogonal', 'shared']).optional(),
});

const settingValue = z.union([num, text]);
const control = z.object({
  setting: z.enum(Object.keys(designFields) as DesignField[]),
  scope: z.enum(['su', 'hall', 'project', 'workload']), index: num.int().nonnegative().optional(),
  current: settingValue, min: num.optional(), max: num.optional(), integer: flag.optional(), exclusiveMin: flag.optional(),
  options: z.array(z.object({ value: text, rack: text.optional(), gpus: num.optional(), switchId: text.optional(),
    template: text.optional(), topology: text.optional() })).max(64).optional(),
});

export const snapshotSchema = z.strictObject({
  controls: z.array(control).optional(),
  project: z.object({
    name: text, analysisAt: text, unsaved: flag, halls: num, racks: num, gpus: num, itMW: num, facilityMW: num,
    designPue: nullable, errors: num, warnings: num, liquidHeatKW: num, airHeatKW: num, networkKW: num,
    unconnectedLinks: num,
  }),
  hall: z.object({
    scalableUnits: z.array(unitPlan).optional(),
    name: text, widthM: num, depthM: num, heightM: num, raisedFloorM: num, rackCount: num, gpuCount: num,
    itKW: num.optional(), budgetKW: num, airKW: num.optional(), liquidKW: num.optional(),
  }),
  equipment: z.array(z.object({
    tag: text, catalogId: text, category: text, xM: num, yM: num, rotationDeg: num, role: text.optional(),
    suInstance: num.optional(), pod: text.optional(), gpuCount: num.optional(),
  })),
  fabrics: z.array(z.object({
    name: text, fabric: text, plane: num.optional(), endpoints: num, linkGbps: num.optional(), totalSwitches: num,
    switchCatalogId: text, bisectionGbps: num, oversubscription: nullable, feasible: flag.optional(),
    tiers: z.array(z.object({ name: text, switches: num, portsPerSwitch: num, downlinks: num, uplinks: num })).max(16),
  })),
  links: z.array(z.object({
    fromRack: text, toRack: text, fabric: text, tier: text.optional(), count: num, speedGbps: num.optional(),
    cableTypeId: text, lengthM: num, railCounts: z.array(num).max(256).optional(),
  })),
  workloads: z.array(z.object({
    name: text, kind: text, presetId: text.optional(), gpus: num, computeRackCatalogId: text.optional(),
    avgPowerKW: num, peakPowerKW: num, energyMWh: num, tokensPerSec: num.optional(), stepTimeS: num.optional(),
    mfu: num.optional(), servedRequestsPerSec: num.optional(), outputTokensPerSec: num.optional(),
    outputCapacityTokensPerSec: num.optional(), ttftMs: nullable.optional(), tpotMs: nullable.optional(),
    ttftSloMs: num.optional(), tpotSloMs: num.optional(), disaggregated: flag.optional(),
    prefill: parallel.optional(), decode: parallel.optional(), memoryInfeasible: flag.optional(),
    memoryOverBudget: flag.optional(), networkReadiness: text.optional(), inferenceXEvidence: text.optional(),
  })),
  energy: z.object({
    facilityKWh: num, itKWh: num, coolingKWh: num, peakKW: num, pue: nullable, thermalIssueHours: num,
    overBudgetHours: num, unremovedKWh: num,
    hours: z.array(z.object({ hour: num, loadPct: num, outdoorC: num, itKW: num, facilityKW: num, pue: nullable,
      overBudgetKW: num, unremovedKW: num, hydraulicConverged: flag })),
  }).nullable(),
  hydraulics: z.object({
    totalFlowLpm: num, heatKW: num, estimatedPumpKW: num, converged: flag, energyHour: num.optional(),
    warnings: z.array(z.object({ code: text, count: num })),
    racks: z.array(z.object({ tag: text, heatKW: num, requiredFlowLpm: num, flowLpm: num, dpKPa: num,
      supplyC: nullable, returnC: nullable, status: text })),
    pumps: z.array(z.object({ tag: text, flowLpm: num, externalDpKPa: num, estimatedInputKW: num, offline: flag })),
    pipes: z.array(z.object({ runId: text, system: text, dnMM: num, flowLpm: num, temperatureC: nullable,
      velocityMs: num, statuses: z.array(text).max(8) })),
  }).nullable(),
  thermal: z.object({
    converged: flag, avgInletC: num, maxInletC: num, airHeatKW: num, removedKW: num, rciHi: num, rciLo: num,
    racks: z.array(z.object({ tag: text, inletAvgC: num, inletMaxC: num, exhaustC: num, airflowM3s: num })),
    floorSupply: text.optional(),
    tiles: z.array(z.object({ column: num, row: num, airflowM3s: num, pressurePa: num, blocked: flag })),
  }).nullable(),
});

export type McpSnapshot = z.infer<typeof snapshotSchema>;
export interface McpShare {
  id: string;
  project: string;
  hall: string;
  publishedAt: number;
  expiresAt: number | null;
  studies: ('energy' | 'hydraulics' | 'thermal')[];
}
export interface McpSettingsView {
  restoreFailed: boolean;
  share: McpShare | null;
  chatgpt: string;
  claude: string;
}
export type McpPublication = { share: McpShare; snapshot: McpSnapshot };
