import { resolveCatalog, withCatalog } from '../catalog/registry.ts';
import { cableEndpointKey } from '../engines/cabling.ts';
import { cablePhysicalEvidence, portPositionMarker } from '../engines/cablePhysicalEvidence.ts';
import { rackCableGroups } from '../engines/rackCableView.ts';
import { validCablePhysicalMap, type CablePhysicalMap } from '../model/cablePhysicalMap.ts';
import type { CableEndpoint, Project, ProjectAnalysis } from '../model/types.ts';

/** Review the effective design schedule; positions use the hall's Z-up coordinate system. */
export function cablePortReview(project: Project, analysis: ProjectAnalysis, hallId: string) {
  const catalog = resolveCatalog(project);
  return withCatalog(catalog, () => {
    const evidence = cablePhysicalEvidence(project, analysis);
    const {rows, equipment, mapped, owner} = evidence;
    const ends = rackCableGroups(project, analysis, hallId, {detail: true, portsOnly: true, limit: Number.MAX_SAFE_INTEGER}, evidence);
    const groupsByFace = new Map<string, typeof ends.groups>();
    const portById = new Map(ends.groups.map(g => [cableEndpointKey({equipmentId: g.rackId, port: g.port!}), g]));
    for (const group of ends.groups) {
      const native = owner({equipmentId: group.rackId, port: group.port!})?.cageNumber;
      const face = native ? JSON.stringify([group.rackId, native.id]) : JSON.stringify([group.rackId, group.socketPoint, group.termination.form]);
      const same = groupsByFace.get(face);
      if (same) same.push(group); else groupsByFace.set(face, [group]);
    }
    const sharedCages = [...groupsByFace.values()].filter(gs => gs.length > 1 || gs.some(g => g.termination.logicalLanes > 1 || /\/\d+$/.test(g.port!))).map((gs, i) => {
      const equipmentId = gs[0].rackId, ports = gs.map(g => g.port!);
      const known = ports.filter(port => mapped.breakouts.has(cableEndpointKey({equipmentId, port}))).length;
      return {id: `shared-cage-${i + 1}`, equipmentId, ports, point: {...gs[0].socketPoint},
        basis: owner({equipmentId, port: ports[0]})?.cageNumber ? 'catalog-port-map' : gs.length > 1 ? 'generic-face-coincidence' : 'logical-lane',
        breakout: known === ports.length ? 'documented' : known ? 'partial' : 'unverified'};
    });
    const byPort = new Map(sharedCages.flatMap(c => c.ports.map(port => [cableEndpointKey({equipmentId: c.equipmentId, port}), c.id] as const)));
    const describe = (end: CableEndpoint, speed?: number) => {
      const key = cableEndpointKey(end), ctx = owner(end);
      const e = equipment.get(end.equipmentId), local = e?.hallId === hallId;
      const bank = local ? portById.get(key) : undefined;
      const marker = local && ctx ? portPositionMarker(end, ctx.equipment, ctx.item, evidence) : undefined;
      const binding = local ? mapped.breakouts.get(key) : undefined;
      const declaredPortGbps = bank?.portGbps ?? null;
      const positionStatus = !local ? 'outside-reviewed-hall' : marker?.status ?? (bank ? 'generic-model' : 'unmapped');
      return {...end, hallId: e?.hallId ?? null, modelId: ctx?.modelId ?? null,
        position: marker?.status === 'source-mapped' ? marker.position : bank?.socketPoint ?? marker?.position ?? null,
        catalogCage: ctx?.cageNumber ?? null, positionStatus, positionSource: marker?.source ?? null, declaredPortGbps,
        speedMismatch: !!(declaredPortGbps && speed && speed > declaredPortGbps),
        sharedCageId: byPort.get(key) ?? null, needsBreakout: local && (byPort.has(key) || /\/\d+$/.test(end.port)) && !binding,
        breakout: binding ? {cage: binding.record.cage, partNumber: binding.record.partNumber, opticPartNumber: binding.record.opticPartNumber,
          branch: binding.branch, branchCount: binding.record.branchCount, source: binding.record.source} : null};
    };
    const active = new Map<string, {end: CableEndpoint; peer: CableEndpoint; row: typeof rows[number]}>();
    for (const row of rows) if (row.state === 'active') {
      for (const [end, peer] of [[row.fromEndpoint, row.toEndpoint], [row.toEndpoint, row.fromEndpoint]]) {
        if (equipment.get(end.equipmentId)?.hallId === hallId) active.set(cableEndpointKey(end), {end, peer, row});
      }
    }
    const positionCounts: Record<string, number> = {};
    for (const {end} of active.values()) {
      const status = describe(end).positionStatus;
      positionCounts[status] = (positionCounts[status] ?? 0) + 1;
    }
    const template = () => {
      const saved: CablePhysicalMap = validCablePhysicalMap(project.cablePhysicalMap) ? project.cablePhysicalMap
        : {schema: 'aidc.cable-physical-map/1', positions: [], breakouts: []};
      const positions = [], candidates = new Map<string, {equipmentId: string; modelId: string | null; cage: string; partNumber: string; source: string; branchCount: null;
        branchGbps: number | undefined; branches: {port: string; branch: null; connectionKey: string; cableTypeId: string; peer: CableEndpoint}[]}>();
      for (const [key, {end, peer, row}] of active) {
        const view = describe(end), ctx = owner(end);
        if (view.positionStatus === 'management-planning' || view.positionStatus === 'unmapped') {
          positions.push({...end, modelId: view.modelId, localM: null, source: ''});
        }
        if (!view.needsBreakout || !ctx) continue;
        const groupKey = view.sharedCageId ?? key;
        const group = candidates.get(groupKey) ?? {equipmentId: end.equipmentId, modelId: view.modelId, cage: view.catalogCage?.id ?? '', partNumber: '', source: '',
          branchCount: null, branchGbps: row.speedGbps, branches: []};
        group.branches.push({port: end.port, branch: null, connectionKey: row.connectionKey, cableTypeId: row.cableTypeId, peer});
        candidates.set(groupKey, group);
      }
      return {...saved, forProject: project.id, hallId, candidates: {positions, breakouts: [...candidates.values()]}};
    };
    return {describe, sharedCages, positionCounts, rejected: mapped.rejected, template};
  });
}
