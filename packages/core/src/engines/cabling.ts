import { cableUnitUSD } from './context.ts';
import { cableTypes } from '../catalog/catalog.ts';
import type { CableEdit, CableEndpoint, CablePlan, CablePlanRow, CableRun, CableScheduleRow, Project, ProjectAnalysis } from '../model/types.ts';
import { buildGeneratedCableSchedule, buildSwitchUnits, cablePortU, type SwitchUnit } from './links.ts';
import type { NetworkResult } from './network.ts';

export const cableEndpointKey = (e: CableEndpoint) => `${e.equipmentId}\0${e.port}`;
const PREFIX = { 'scale-out': 'BE', frontend: 'FE', storage: 'ST', oob: 'OOB' } as const;
const keyOf = (row: CableScheduleRow) => row.connectionKey ?? `${row.fabric}\0${row.fromPort}\0${row.toPort}`;

/** Inventory includes unused switch ports as well as the generated NIC and management endpoints. */
export function cablePortInventory(rows: CableScheduleRow[], units: SwitchUnit[]): Map<string, { endpoint: CableEndpoint; speedGbps: number; fabrics: Set<string> }> {
  const ports = new Map<string, { endpoint: CableEndpoint; speedGbps: number; fabrics: Set<string> }>();
  const add = (endpoint: CableEndpoint, speedGbps: number, fabric: string) => {
    const k = cableEndpointKey(endpoint), prev = ports.get(k);
    if (prev) prev.fabrics.add(fabric);
    else ports.set(k, { endpoint, speedGbps, fabrics: new Set([fabric]) });
  };
  for (const row of rows) for (const e of [row.fromEndpoint, row.toEndpoint]) if (e && !e.port.includes('?')) add(e, row.speedGbps ?? 0, row.fabricKey ?? 'scale-out');
  for (const u of units) for (let n = 1; n <= u.downlinks + u.uplinks; n++) {
    const port = n > u.ports ? `UP${n - u.ports}` : `P${n}`;
    add({ equipmentId: u.rackId, port: `U${u.u}:${port}` }, u.portGbps, u.fabricKey);
  }
  return ports;
}

export function cableEditFromRow(row: CablePlanRow, id: string): CableEdit {
  return { id, baseKey: row.source === 'automatic' ? row.connectionKey : undefined, from: row.fromEndpoint, to: row.toEndpoint,
    cableTypeId: row.cableTypeId, lengthM: row.lengthM, fabricKey: (row.fabricKey ?? 'scale-out') as CableEdit['fabricKey'], tier: row.tier, speedGbps: row.speedGbps ?? 0 };
}

/** Pure merge: no tag-based matching, no lost edits when a generated rack disappears. */
export function resolveCablePlan(project: Project, baseline: CableScheduleRow[], units: SwitchUnit[]): CablePlan {
  const edits = project.network.cableEdits ?? [];
  const equipment = new Map(project.equipment.map(e => [e.id, e]));
  const ports = cablePortInventory(baseline, units);
  const byKey = new Map(baseline.map(r => [keyOf(r), r]));
  const replaced = new Set(edits.map(e => e.baseKey).filter(Boolean));
  const rows: CablePlanRow[] = baseline.filter(r => !replaced.has(keyOf(r))).map(r => ({ ...r, connectionKey: keyOf(r),
    fromEndpoint: r.fromEndpoint!, toEndpoint: r.toEndpoint!, source: 'automatic', state: r.fromEndpoint?.port.includes('?') || r.toEndpoint?.port.includes('?') ? 'conflict' : 'active', problems: r.fromEndpoint?.port.includes('?') || r.toEndpoint?.port.includes('?') ? ['port-missing'] : [] }));
  const types = new Map(cableTypes().map(t => [t.id, t]));
  const endpointLabel = (e: CableEndpoint) => {
    const rack = equipment.get(e.equipmentId);
    const hall = rack ? project.halls.findIndex(h => h.id === rack.hallId) : -1;
    return rack ? `H${hall + 1}.${rack.tag}${e.port.startsWith('U') ? '-' : ':'}${e.port}` : `${e.equipmentId}:${e.port}`;
  };
  let topologyChanged = false;
  const editIds = new Set<string>(), bases = new Set<string>();
  for (const edit of edits) {
    const base = edit.baseKey ? byKey.get(edit.baseKey) : undefined;
    const problems: string[] = [];
    if (editIds.has(edit.id)) problems.push('duplicate-edit');
    editIds.add(edit.id);
    if (edit.baseKey && bases.has(edit.baseKey)) problems.push('duplicate-base');
    if (edit.baseKey) bases.add(edit.baseKey);
    if (edit.baseKey && !base) problems.push('baseline-missing');
    for (const end of [edit.from, edit.to]) {
      if (!equipment.has(end.equipmentId)) problems.push('equipment-missing');
      else {
        const p = ports.get(cableEndpointKey(end));
        if (!p) problems.push('port-missing');
        else {
          if (!p.fabrics.has(edit.fabricKey)) problems.push('fabric-mismatch');
          if (edit.speedGbps > p.speedGbps && p.speedGbps > 0) problems.push('port-speed');
        }
      }
    }
    if (cableEndpointKey(edit.from) === cableEndpointKey(edit.to)) problems.push('same-port');
    const type = types.get(edit.cableTypeId);
    if (!type) problems.push('cable-type');
    if (!(Number.isFinite(edit.lengthM) && edit.lengthM > 0)) problems.push('length');
    if (!(Number.isFinite(edit.speedGbps) && edit.speedGbps > 0)) problems.push('speed');
    if (type && edit.lengthM > type.maxReachM) problems.push('reach');
    if (type && edit.speedGbps > type.gbps) problems.push('cable-speed');
    const from = equipment.get(edit.from.equipmentId), to = equipment.get(edit.to.equipmentId);
    const fromRack = from ? `H${project.halls.findIndex(h => h.id === from.hallId) + 1}.${from.tag}` : edit.from.equipmentId;
    const toRack = to ? `H${project.halls.findIndex(h => h.id === to.hallId) + 1}.${to.tag}` : edit.to.equipmentId;
    const fromPort = endpointLabel(edit.from), toPort = endpointLabel(edit.to);
    const cableId = base?.cableId ?? `M-${edit.id}`;
    rows.push({ ...base, cableId, fabric: base?.fabric ?? PREFIX[edit.fabricKey], fabricKey: edit.fabricKey, tier: edit.tier,
      connectionKey: edit.baseKey ?? `manual:${edit.id}`, fromEndpoint: edit.from, toEndpoint: edit.to,
      fromRack, toRack, fromPort, toPort, fromU: cablePortU(from, edit.from.port),
      toU: cablePortU(to, edit.to.port), fromHallId: from?.hallId, toHallId: to?.hallId,
      cableTypeId: edit.cableTypeId, lengthM: edit.lengthM, speedGbps: edit.speedGbps,
      labelA: `${cableId} | THIS ${fromPort} | FAR ${toPort} | ${type?.name ?? edit.cableTypeId} ${edit.lengthM} m`,
      labelB: `${cableId} | THIS ${toPort} | FAR ${fromPort} | ${type?.name ?? edit.cableTypeId} ${edit.lengthM} m`,
      source: 'manual', editId: edit.id, state: edit.disabled ? 'disabled' : problems.length ? 'conflict' : 'active', problems: [...new Set(problems)] });
    if (!base || edit.disabled || cableEndpointKey(edit.from) !== cableEndpointKey(base.fromEndpoint!) || cableEndpointKey(edit.to) !== cableEndpointKey(base.toEndpoint!)) topologyChanged = true;
  }
  // Whole-port and breakout-lane occupancy cannot overlap. Mark every affected cable, not just the last one.
  const occupancy = new Map<string, { row: CablePlanRow; lane?: string }[]>();
  for (const row of rows) if (row.state !== 'disabled') for (const e of [row.fromEndpoint, row.toEndpoint]) {
    if (!e || e.port.includes('?')) continue;
    const [whole, lane] = e.port.split('/');
    const k = cableEndpointKey({ equipmentId: e.equipmentId, port: whole });
    const previous = occupancy.get(k) ?? [];
    for (const p of previous) if (!lane || !p.lane || p.lane === lane) {
      for (const r of [p.row, row]) { if (!r.problems.includes('port-occupied')) r.problems.push('port-occupied'); r.state = 'conflict'; }
    }
    previous.push({ row, lane }); occupancy.set(k, previous);
  }
  return { rows, baseline, topologyChanged };
}

/** Applied once, before cooling, power and BOM are computed. Default projects retain their old results. */
export function applyExpertCabling(project: Project, result: NetworkResult): NetworkResult {
  if (!project.network.cableEdits?.length) return result;
  const skeleton = { network: result.analysis } as ProjectAnalysis;
  const baseline = buildGeneratedCableSchedule(project, skeleton);
  const plan = resolveCablePlan(project, baseline, buildSwitchUnits(project, skeleton));
  const types = new Map(cableTypes().map(t => [t.id, t]));
  const cost = (runs: CableRun[]) => runs.reduce((s, r) => {
    const t = types.get(r.cableTypeId); if (!t) return s;
    return s + r.count * cableUnitUSD(project,t,r.lengthM);
  }, 0);
  const oldCost = cost(result.analysis.cableRuns);
  const baseRunById = new Map(result.analysis.cableRuns.map((r) => [r.id, r]));
  const clusterByHall = new Map<string, string>();
  for (const c of result.analysis.clusters ?? []) for (const hid of c.hallIds) clusterByHall.set(hid, c.id);
  const eqById = new Map(project.equipment.map((e) => [e.id, e]));
  const planLabelByKey = new Map<string, string>(result.plans.map((p) => [p.key, p.label]));
  const metaFor = (row: CablePlanRow) => {
    const raw = row.runId ? baseRunById.get(row.runId) : undefined;
    const sameRoute = !!raw && raw.fabricKey === row.fabricKey && raw.tier === row.tier
      && raw.fromId === row.fromEndpoint.equipmentId && raw.toId === row.toEndpoint.equipmentId;
    const baseRun = sameRoute ? raw : undefined;
    const fromHall = eqById.get(row.fromEndpoint.equipmentId)?.hallId;
    const toHall = eqById.get(row.toEndpoint.equipmentId)?.hallId;
    const clusterId = baseRun?.clusterId ?? (fromHall ? clusterByHall.get(fromHall) : undefined) ?? (toHall ? clusterByHall.get(toHall) : undefined);
    const fabric = baseRun?.fabric ?? (row.fabricKey ? planLabelByKey.get(row.fabricKey) : undefined) ?? row.fabric;
    return { baseRun, clusterId, fabric };
  };
  const groups = new Map<string, CableRun>();
  const runKey = (row: CablePlanRow, meta: ReturnType<typeof metaFor>) =>
    JSON.stringify([
      row.fromEndpoint.equipmentId, row.toEndpoint.equipmentId, row.fabricKey, row.tier,
      row.cableTypeId, row.lengthM, row.speedGbps,
      meta.baseRun?.plane ?? null, meta.clusterId ?? null, meta.baseRun?.leafGroupId ?? null,
    ]);
  for (const row of plan.rows) if (row.state === 'active') {
    const meta = metaFor(row);
    const key = runKey(row, meta);
    const existing = groups.get(key);
    if (existing) existing.count++;
    else groups.set(key, {
      id: `expert-run-${groups.size + 1}`,
      fromId: row.fromEndpoint.equipmentId,
      toId: row.toEndpoint.equipmentId,
      fabric: meta.fabric,
      fabricKey: row.fabricKey,
      tier: row.tier,
      cableTypeId: row.cableTypeId,
      lengthM: row.lengthM,
      speedGbps: row.speedGbps,
      count: 1,
      ...(meta.baseRun?.plane !== undefined ? { plane: meta.baseRun.plane } : {}),
      ...(meta.clusterId !== undefined ? { clusterId: meta.clusterId } : {}),
      ...(meta.baseRun?.leafGroupId !== undefined ? { leafGroupId: meta.baseRun.leafGroupId } : {}),
    });
  }
  const runs = [...groups.values()];
  // Connect the effective port rows to the physical bundles used for geometry.
  for (const row of plan.rows) if (row.state === 'active') {
    const meta = metaFor(row);
    const k = runKey(row, meta);
    row.runId = groups.get(k)!.id;
  }
  const byType = new Map<string, NetworkResult['analysis']['cablesByType'][number]>();
  const unreachableRuns: string[] = [];
  let opticalKW = 0;
  for (const run of runs) {
    const type = types.get(run.cableTypeId)!;
    const agg = byType.get(type.id) ?? { cableTypeId: type.id, count: 0, totalLengthM: 0, transceivers: 0 };
    agg.count += run.count; agg.totalLengthM += run.count * run.lengthM;
    if (type.transceiverUSD > 0) agg.transceivers += run.count * 2;
    opticalKW += run.count * (run.tier === 'endpoint-leaf' ? 1 : 2) * (type.wattsPerEnd ?? type.transceiverW) / 1000;
    byType.set(type.id, agg);
    if (run.lengthM > type.maxReachM) {
      run.unreachable = true;
      const fromTag = eqById.get(run.fromId)?.tag ?? run.fromId;
      const toTag = eqById.get(run.toId)?.tag ?? run.toId;
      unreachableRuns.push(`${fromTag}→${toTag} ${run.lengthM} m @${run.speedGbps ?? type.gbps}G`);
    }
  }
  const updatedClusters = result.analysis.clusters?.map((c) => ({
    ...c,
    cables: runs.filter((r) => r.clusterId === c.id).reduce((s, r) => s + r.count, 0),
  }));
  result.analysis = {
    ...result.analysis,
    cablePlan: plan,
    cableRuns: runs,
    cablesByType: [...byType.values()].sort((a, b) => b.count - a.count),
    transceiverKW: opticalKW,
    costUSD: result.analysis.costUSD - oldCost + cost(runs),
    unreachableRuns,
    ...(updatedClusters ? { clusters: updatedClusters } : {}),
  };
  if (plan.topologyChanged) result.notes.push('Expert physical connections are in use. Fabric performance remains a topology-sizing estimate, not an emulation of the edited network.');
  return result;
}
