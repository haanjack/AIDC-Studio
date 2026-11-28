import { standaloneManagementPorts } from '../catalog/managementPorts.ts';
import { cableEndpointKey } from '../engines/cabling.ts';
import type { CableEndpoint, CablePlanRow, CatalogItem, EquipmentInstance, Vec3 } from './types.ts';

export interface PortPositionRecord extends CableEndpoint {
  modelId: string;
  localM: Vec3;
  source: string;
}

export interface BreakoutRecord {
  equipmentId: string;
  modelId: string;
  /** Physical connector including device location, e.g. U32/C1. */
  cage: string;
  partNumber: string;
  opticPartNumber?: string;
  source: string;
  branchCount: number;
  branchGbps: number;
  branches: {
    port: string; branch: number; peer: CableEndpoint; connectionKey: string; cableTypeId: string;
  }[];
}

export interface CablePhysicalMap {
  schema: 'aidc.cable-physical-map/1';
  positions: PortPositionRecord[];
  breakouts: BreakoutRecord[];
}

const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const name = (v: unknown): v is string => typeof v === 'string' && !!v.trim();
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const integer = (v: unknown): v is number => finite(v) && Number.isSafeInteger(v) && v >= 1;
const point = (v: unknown): v is Vec3 => object(v) && finite(v.x) && finite(v.y) && finite(v.z);
const end = (v: unknown): v is CableEndpoint => object(v) && name(v.equipmentId) && name(v.port) && !v.port.includes('?');
const validPosition = (v: unknown): v is PortPositionRecord =>
  object(v) && name(v.modelId) && name(v.source) && point(v.localM) && end(v);

function validBreakout(v: unknown): v is BreakoutRecord {
  if (!object(v) || !name(v.equipmentId) || !name(v.modelId) || !name(v.cage) || !name(v.source) || !name(v.partNumber)
    || (v.opticPartNumber !== undefined && !name(v.opticPartNumber)) || !integer(v.branchCount)
    || !finite(v.branchGbps) || v.branchGbps <= 0 || !Array.isArray(v.branches)
    || !v.branches.length || v.branches.length > v.branchCount) return false;
  const used = new Set<number>();
  let device: string | undefined;
  for (const b of v.branches) {
    if (!object(b) || !name(b.port) || b.port.includes('?') || !name(b.connectionKey) || !name(b.cableTypeId)
      || !end(b.peer) || !integer(b.branch) || b.branch > v.branchCount || used.has(b.branch)) return false;
    const prefix = /^(?:U\d+:)?(?:N\d+:)?/.exec(b.port)?.[0] ?? '';
    if (device !== undefined && device !== prefix) return false;
    device = prefix;
    used.add(b.branch);
  }
  return true;
}

const unique = (keys: string[]) => new Set(keys).size === keys.length;
export function validCablePhysicalMap(value: unknown): value is CablePhysicalMap {
  if (!object(value) || value.schema !== 'aidc.cable-physical-map/1' || !Array.isArray(value.positions)
    || !Array.isArray(value.breakouts) || !value.positions.every(validPosition) || !value.breakouts.every(validBreakout)) return false;
  return unique(value.positions.map(cableEndpointKey))
    && unique(value.breakouts.map(g => JSON.stringify([g.equipmentId, g.cage])))
    && unique(value.breakouts.flatMap(g => g.branches.map(b => cableEndpointKey({equipmentId: g.equipmentId, port: b.port}))));
}

export function equipmentPoint(e: EquipmentInstance, p: Vec3): Vec3 {
  const a = e.rotationDeg * Math.PI / 180;
  return {x: e.position.x + Math.cos(a) * p.x - Math.sin(a) * p.y,
    y: e.position.y + Math.sin(a) * p.x + Math.cos(a) * p.y, z: (e.elevation ?? 0) + p.z};
}

/** A planning position on the rear service face. The model has no OEM controller coordinates. */
export function managementPlanningPoint(item: CatalogItem, port: string): Vec3 | undefined {
  const match = /^MGMT([1-9]\d*)$/.exec(port);
  if (!match) return undefined;
  const n = Number(match[1]), count = standaloneManagementPorts(item);
  if (n > count || !item.dims.w || !item.dims.d || !item.dims.h) return undefined;
  return {x: ((n - .5) / count - .5) * Math.min(item.dims.w * .8, count * .024),
    y: -item.dims.d / 2, z: item.dims.h / 2};
}

export type PhysicalEndpointContext = {equipment: EquipmentInstance; item: CatalogItem; modelId: string; cageGbps?: number; cageNumber?: {id: string} | null};

/** Reconcile supplied records against the effective schedule each time it changes. */
export function reconcileCablePhysicalMap(input: unknown, rows: readonly CablePlanRow[], context: (end: CableEndpoint) => PhysicalEndpointContext | undefined) {
  const positions = new Map<string, PortPositionRecord>();
  const breakouts = new Map<string, {record: BreakoutRecord; branch: number}>();
  const rejected: {equipmentId: string; portOrCage: string; reason: string}[] = [];
  const result = {positions, breakouts, rejected};
  if (input === undefined) return result;
  if (!validCablePhysicalMap(input)) {
    rejected.push({equipmentId: '', portOrCage: '', reason: 'invalid-physical-map'});
    return result;
  }
  if (!input.positions.length && !input.breakouts.length) return result;
  const current = new Map<string, {row: CablePlanRow; peer: CableEndpoint} | null>();
  for (const row of rows) if (row.state === 'active') {
    for (const [end, peer] of [[row.fromEndpoint, row.toEndpoint], [row.toEndpoint, row.fromEndpoint]]) {
      const key = cableEndpointKey(end);
      current.set(key, current.has(key) ? null : {row, peer});
    }
  }
  for (const p of input.positions) {
    const key = cableEndpointKey(p), owner = context(p);
    const d = owner?.item.dims, v = p.localM;
    if (!current.get(key) || owner?.modelId !== p.modelId || !d || Math.abs(v.x) > d.w / 2 || Math.abs(v.y) > d.d / 2 || v.z < 0 || v.z > d.h) {
      rejected.push({equipmentId: p.equipmentId, portOrCage: p.port, reason: 'position-outside-equipment-or-stale'});
    } else positions.set(key, p);
  }
  for (const g of input.breakouts) {
    const matches = g.branches.every(b => {
      const e = {equipmentId: g.equipmentId, port: b.port}, active = current.get(cableEndpointKey(e));
      const ctx = context(e);
      return active && ctx?.modelId === g.modelId && (!ctx.cageNumber || ctx.cageNumber.id === g.cage)
        && (!ctx.cageGbps || g.branchCount * g.branchGbps <= ctx.cageGbps) && active.row.connectionKey === b.connectionKey
        && cableEndpointKey(b.peer) === cableEndpointKey(active.peer) && active.row.cableTypeId === b.cableTypeId
        && active.row.speedGbps === g.branchGbps;
    });
    if (!matches) rejected.push({equipmentId: g.equipmentId, portOrCage: g.cage, reason: 'breakout-schedule-mismatch'});
    else for (const b of g.branches) breakouts.set(cableEndpointKey({equipmentId: g.equipmentId, port: b.port}), {record: g, branch: b.branch});
  }
  return result;
}
