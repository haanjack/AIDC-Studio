import { sceneHash } from '../scene/prims.ts';
import type { Project } from '../model/types.ts';

export interface AcceptanceCheck {
  id: string;
  measured: number | string | null;
  pass: boolean | null;
  note?: string;
}

export interface AcceptanceRun {
  evidenceKind?: 'commissioning' | 'software-rdma';
  projectId?: string;
  designFingerprint?: string;
  scopeId?: string;
  scopeName?: string;
  runId: string;
  importedAt: string;
  checks: AcceptanceCheck[];
  failedHosts: string[];
  failedCables: string[];
}

/** Record the design tested without treating a later note, save or report import as an engineering change. */
export function acceptanceDesignFingerprint(project: Project): string {
  return sceneHash(JSON.stringify([
    project.halls, project.equipment, project.trays, project.containments, project.network, project.clusters,
    project.cooling, project.power, project.catalogExtensions, project.cableExtensions,
    project.site, project.busways, project.cablePlanning, project.facilityEquipment, project.facilityPlacements,
    project.facilitySpaces, project.facilityPowerBindings, project.facilityThermalBindings,
  ], (_key, value) => record(value)
    ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]])) : value));
}

const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const label = (value: unknown, limit = 180): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= limit;
const list = (value: unknown): string[] => Array.isArray(value) ? [...new Set(value.filter(x => label(x)))].slice(0, 5000) : [];

export function acceptanceRunKey(run: AcceptanceRun): string {
  return JSON.stringify([run.evidenceKind ?? 'commissioning', run.scopeId, run.designFingerprint, run.runId]);
}

export function readAcceptanceResult(value: unknown, projectId: string, importedAt = new Date().toISOString()): AcceptanceRun {
  if (!record(value) || !['aidc-testkit/1', 'aidc-testkit/2'].includes(String(value.schema))
    || !label(value.runId) || !Array.isArray(value.checks) || value.checks.length > 500) throw new Error('acceptance-invalid');
  const linked = value.schema === 'aidc-testkit/2';
  if (value.evidenceKind !== undefined && value.evidenceKind !== 'commissioning' && value.evidenceKind !== 'software-rdma') {
    throw new Error('acceptance-invalid');
  }
  if (linked && (!label(value.projectId, 128) || !label(value.scopeId) || !label(value.scopeName, 320)
    || typeof value.designFingerprint !== 'string' || !/^[a-f0-9]{16}$/i.test(value.designFingerprint))) {
    throw new Error('acceptance-invalid');
  }
  if (linked && value.projectId !== projectId) throw new Error('acceptance-project');
  const checks = value.checks.map((check): AcceptanceCheck => {
    if (!record(check) || !label(check.id) || !(check.pass === null || typeof check.pass === 'boolean')) {
      throw new Error('acceptance-invalid');
    }
    const measured = typeof check.measured === 'number' && Number.isFinite(check.measured) ? check.measured
      : typeof check.measured === 'string' && check.measured.length ? check.measured.slice(0, 420) : null;
    return { id: check.id, measured, pass: check.pass, note: typeof check.note === 'string' ? check.note.slice(0, 420) : undefined };
  });
  const stages = value.evidenceKind !== 'software-rdma' && record(value.stages) ? value.stages : {};
  const inventory = stages['00-inventory'];
  const links = stages['10-links'];
  const failedHosts = record(inventory) && record(inventory.gpuMismatch) ? list(Object.keys(inventory.gpuMismatch)) : [];
  const failedCables = record(links) ? list(links.missingCableIds) : [];
  return {
    runId: value.runId, importedAt, checks, failedHosts, failedCables, evidenceKind: value.evidenceKind,
    ...(linked ? { projectId, scopeId: value.scopeId as string, scopeName: value.scopeName as string,
      designFingerprint: value.designFingerprint as string } : {}),
  };
}

/** Project imports and older client data may bypass the report picker. */
export function storedAcceptanceRuns(value: unknown): AcceptanceRun[] {
  return Array.isArray(value) ? value.slice(-25).filter((run): run is AcceptanceRun =>
    record(run) && label(run.runId) && label(run.importedAt)
    && (run.evidenceKind === undefined || run.evidenceKind === 'commissioning' || run.evidenceKind === 'software-rdma')
    && [run.projectId, run.designFingerprint, run.scopeId, run.scopeName].every(x => x === undefined || label(x, 320))
    && Array.isArray(run.checks) && run.checks.length <= 500 && run.checks.every(check =>
      record(check) && label(check.id) && (check.measured === null || label(check.measured, 420)
        || (typeof check.measured === 'number' && Number.isFinite(check.measured)))
      && (check.pass === null || typeof check.pass === 'boolean')
      && (check.note === undefined || (typeof check.note === 'string' && check.note.length <= 420)))
    && Array.isArray(run.failedHosts) && run.failedHosts.length <= 5000 && run.failedHosts.every(x => label(x))
    && Array.isArray(run.failedCables) && run.failedCables.length <= 5000 && run.failedCables.every(x => label(x))) : [];
}
