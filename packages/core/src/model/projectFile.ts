import { normalizeLoadedProject } from '../layout/halls.ts';
import { validatePlanning } from '../planning/readiness.ts';
import { validateScheduleAdjustments } from '../planning/schedule.ts';
import type { Project } from './types.ts';
import { isStandardsProfile, upgradeProject } from './upgrade.ts';
import { validClosWiring } from './referenceWiring.ts';

const sections = ['site', 'power', 'cooling', 'network', 'schedule', 'pricing'] as const;
const lists = ['halls', 'equipment', 'containments', 'workloads', 'notes'] as const;
const isRecord = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const isRecordList = (value: unknown) => Array.isArray(value) && value.every(isRecord);

export type ProjectFileCheck = { project: Project } | { field: string };

/** Validate the saved design at the file boundary, then apply the same upgrades as a normal load. */
export function validateProjectFile(value: unknown): ProjectFileCheck {
  if (!isRecord(value)) return { field: '$' };
  if (value.schemaVersion !== 1) return { field: 'schemaVersion' };
  if (typeof value.id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(value.id) || value.id.includes('..') || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(value.id)) return { field: 'id' };
  if (typeof value.name !== 'string') return { field: 'name' };
  if (value.locale !== undefined && value.locale !== 'en' && value.locale !== 'ko') return { field: 'locale' };
  for (const section of sections) if (!isRecord(value[section])) return { field: section };
  for (const list of lists) if (!isRecordList(value[list])) return { field: list };

  const project = value as unknown as Project;
  // the engines read the standards profile's rack power and liquid unconditionally: a value of another shape is refused here
  // (a project that is loaded anyway gets the inferred profile, see upgradeProject)
  if (project.standards != null && !isStandardsProfile(project.standards)) return { field: 'standards' };
  if (project.halls.some((hall) => hall.standards != null && !isRecord(hall.standards))) return { field: 'halls.standards' };
  if (!isRecord(project.site.climate)) return { field: 'site.climate' };
  if (!isRecordList(project.site.utility)) return { field: 'site.utility' };
  for (const key of ['scaleOut', 'frontend', 'storage', 'oob', 'cabling'] as const) {
    if (!isRecord(project.network[key])) return { field: `network.${key}` };
  }
  if (typeof project.network.scaleOut.fabric !== 'string') return { field: 'network.scaleOut.fabric' };
  if (project.network.scaleOut.closWiring !== undefined && !validClosWiring(project.network.scaleOut.closWiring)) return {field: 'network.scaleOut.closWiring'};
  if (!isRecordList(project.schedule.waves)) return { field: 'schedule.waves' };
  if (typeof project.schedule.projectStart === 'string' && !/^\d{4}-\d{2}-\d{2}$/.test(project.schedule.projectStart)) return { field: 'schedule.projectStart' };
  if (project.power.powerFactor !== undefined && !(Number.isFinite(project.power.powerFactor) && project.power.powerFactor > 0 && project.power.powerFactor <= 1)) return { field: 'power.powerFactor' };
  if (project.power.distributionVoltageV !== undefined && !(Number.isFinite(project.power.distributionVoltageV) && project.power.distributionVoltageV > 0)) return { field: 'power.distributionVoltageV' };
  if (project.halls.length === 0) return { field: 'halls' };
  for (const [index, hall] of project.halls.entries()) {
    if (typeof hall.id !== 'string' || typeof hall.name !== 'string' || !isRecord(hall.origin)
      || ![hall.origin.x, hall.origin.y].every(Number.isFinite)
      || ![hall.width, hall.depth, hall.clearHeight].every(n => Number.isFinite(n) && n > 0)
      || !isRecordList(hall.keepouts)) return { field: `halls[${index}]` };
  }
  for (const [index, item] of project.equipment.entries()) {
    if (typeof item.id !== 'string' || typeof item.catalogId !== 'string' || typeof item.hallId !== 'string'
      || !isRecord(item.position) || ![item.position.x, item.position.y].every(Number.isFinite)) return { field: `equipment[${index}]` };
  }
  try {
    validatePlanning(project.planning);
  } catch { return { field: 'planning' }; }
  try {
    if (project.schedule.adjustments !== undefined) validateScheduleAdjustments(project.schedule.adjustments);
  } catch { return { field: 'schedule.adjustments' }; }
  try {
    const normalized = normalizeLoadedProject(upgradeProject(project));
    if (!(Number.isFinite(normalized.power.powerFactor) && normalized.power.powerFactor > 0 && normalized.power.powerFactor <= 1)) {
      normalized.power.powerFactor = 0.95;
    }
    if (!(Number.isFinite(normalized.power.distributionVoltageV) && normalized.power.distributionVoltageV > 0)) {
      normalized.power.distributionVoltageV = 415;
    }
    return { project: normalized };
  } catch { return { field: '$' }; }
}
