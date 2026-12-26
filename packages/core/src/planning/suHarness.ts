// Pure SU commands shared by the editor, local model and read-only stdio server.
// No project access, model calls, mutable store, or catalog required here.
import type { ScalableUnitPlan } from './scalableUnits.ts';

type Role = keyof ScalableUnitPlan['services'];
export type SuChange = { field: 'count' | 'computeRacks'; value: number } |
  { field: 'perUnit' | 'shared'; role: Role; value: number };

// Both the model and MCP use the same finite vocabulary. No arbitrary paths.
export const SU_SETTINGS = {
  units: { field: 'count' },
  computePerUnit: { field: 'computeRacks' },
  storagePerUnit: { role: 'storage', field: 'perUnit' },
  storageShared: { role: 'storage', field: 'shared' },
  cpuPerUnit: { role: 'cpu', field: 'perUnit' },
  cpuShared: { role: 'cpu', field: 'shared' },
  managementPerUnit: { role: 'management', field: 'perUnit' },
  managementShared: { role: 'management', field: 'shared' },
} as const;
export type SuSetting = keyof typeof SU_SETTINGS;
export function suCommand(setting: SuSetting, value: number): SuChange {
  return { ...SU_SETTINGS[setting], value };
}

/** A plain, deterministic command for review in the app, without any model output or project labels. */
export function suReviewCommand(change: SuChange): string {
  if (!('role' in change)) {
    return change.field === 'count' ? `Set ${change.value} SUs` : `Set ${change.value} compute racks per SU`;
  }
  const role = change.role === 'cpu' ? 'CPU' : change.role;
  const racks = change.field === 'perUnit' ? `${role} racks per SU` : `shared ${role} racks`;
  return `Set ${change.value} ${racks}`;
}

type SuQuantities = Pick<ScalableUnitPlan, 'count' | 'computeRacks' | 'services'>;
type CduCount = number | 'auto';
export interface SuPreviewRules {
  baseRacks: number;
  rowsPerPod: 1 | 2;
  networkPodRacks?: number;
  splitAisles: boolean;
  hallCdu: CduCount;
}

export const SU_LIMITS = {
  count: { min: 1, max: 400 },
  computeRacks: { min: 1, max: 4000 },
  serviceRacks: { min: 0, max: 100 },
  cdus: { min: 0, max: 100 },
  pods: 400,
} as const;

export function validSuQuantity(value: number, limits: {min: number; max: number}) {
  return Number.isInteger(value) && value >= limits.min && value <= limits.max;
}

export function serviceRackCount(plan: SuQuantities, role: Role) {
  const { perUnit, shared } = plan.services[role];
  return perUnit * plan.count + shared;
}

export function validateSuQuantities(plan: SuQuantities) {
  const invalidService = Object.values(plan.services).some(s =>
    !validSuQuantity(s.perUnit, SU_LIMITS.serviceRacks) || !validSuQuantity(s.shared, SU_LIMITS.serviceRacks));
  if (invalidService || !validSuQuantity(plan.count, SU_LIMITS.count)
    || !validSuQuantity(plan.computeRacks, SU_LIMITS.computeRacks)) throw Error('su-count');
}

export function suShape(plan: SuQuantities, unitsPerSU: CduCount, rules: SuPreviewRules) {
  validateSuQuantities(plan);
  const { networkPodRacks, splitAisles, baseRacks, rowsPerPod, hallCdu } = rules;
  const standalone = networkPodRacks === 3 && plan.computeRacks === 1 && plan.count === 1;
  if (networkPodRacks && !standalone && plan.computeRacks % networkPodRacks !== 0) throw Error('su-helios-pod');
  const blockRacks = standalone ? 1 : splitAisles && networkPodRacks === 14 ? 7 : networkPodRacks ?? baseRacks;
  const blocks = plan.computeRacks % blockRacks === 0 ? plan.computeRacks / blockRacks : 1;
  let rowOverride;
  if (plan.computeRacks % blockRacks !== 0 || (networkPodRacks && blockRacks !== baseRacks)) {
    const racks = networkPodRacks ? blockRacks : plan.computeRacks;
    const rows = standalone ? 1 : rowsPerPod;
    if (rows === 2 && racks === 1) throw Error('su-row-pair');
    rowOverride = { rowsPerPod: rows, racksPerRow: Math.ceil(racks / rows), shortSecondRow: rows === 2 && racks % 2 === 1 };
  }
  if (plan.count * blocks > SU_LIMITS.pods) throw Error('su-layout-size');
  if (unitsPerSU !== 'auto') {
    if (!validSuQuantity(unitsPerSU, SU_LIMITS.cdus) || unitsPerSU % blocks !== 0) throw Error('su-cdu-count');
    if (hallCdu !== 'auto' && hallCdu * blocks !== unitsPerSU) throw Error('su-cdu-conflict');
  }
  return { blocks, rowOverride };
}

export function changeSuQuantity<T extends SuQuantities>(plan: T, change: SuChange): T {
  const next = { ...plan };
  if ('role' in change) {
    const { role, field, value } = change;
    next.services = { ...plan.services, [role]: { ...plan.services[role], [field]: value } };
  } else next[change.field] = change.value;
  validateSuQuantities(next);
  return next;
}

export function previewSuChange<T extends SuQuantities>(plan: T, change: SuChange, gpusPerRack: number) {
  const next = changeSuQuantity(plan, change);
  const previous = 'role' in change ? plan.services[change.role][change.field] : plan[change.field];
  function totals(p: SuQuantities) {
    const racks = p.count * p.computeRacks;
    return {
      count: p.count, racksPerUnit: p.computeRacks, racks, plannedGpus: racks * gpusPerRack,
      storage: serviceRackCount(p, 'storage'), cpu: serviceRackCount(p, 'cpu'), management: serviceRackCount(p, 'management'),
    };
  }
  return { next, previous, before: totals(plan), after: totals(next) };
}
