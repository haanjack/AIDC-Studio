import {
  cableEndpointKey, cableViewRows, estimateCableInstallation, rackCableGroups, rackSlotMap, rackDeviceLayout,
  rackCoolantExterior, resolveCatalog, withCatalog,
  type CableEndpoint, type HallPrims, type Project, type ProjectAnalysis, type Vec3,
} from '@aidc/core';
import {trayCableRoutePaths} from './trayCableRouting.ts';
import {infrastructureReview} from './infrastructureReview.ts';

const sum = <T,>(items: readonly T[], value: (item: T) => number) => items.reduce((total, item) => total + value(item), 0);
const counts = <T,>(items: readonly T[], key: (item: T) => string) => {
  const result: Record<string, number> = {};
  for (const item of items) result[key(item)] = (result[key(item)] ?? 0) + 1;
  return result;
};
const distance = (a: Vec3, b: Vec3) => Math.hypot(a.x-b.x, a.y-b.y, a.z-b.z);

/** Audit design records, never infer installed cable jackets from sampled geometry.
 * Quantities are point-to-point schedule legs: shared cages need a real breakout map.
 * The project, analysis, materials, topology and routing remain untouched. */
export function connectivityReview(project: Project, analysis: ProjectAnalysis, hallId: string, prims: HallPrims | null) {
  const catalog = resolveCatalog(project);
  return withCatalog(catalog, () => {
    const hall = project.halls.find(h => h.id === hallId);
    if (!hall) throw new Error(`Unknown connectivity review hall: ${hallId}`);
    if (prims && prims.hallId !== hallId) throw new Error('Connectivity review prims belong to another hall');
    const equipment = new Map(project.equipment.map(e => [e.id, e]));
    const allRows = cableViewRows(project, analysis);
    const projectActive = allRows.filter(row => row.state === 'active');
    const rows = allRows.filter(row => [row.fromEndpoint, row.toEndpoint].some(end => equipment.get(end.equipmentId)?.hallId === hallId));
    const active = rows.filter(row => row.state === 'active');
    const geometry = trayCableRoutePaths(hall, project.equipment,
      analysis.network.cableRuns.filter(run => run.fromId !== run.toId), project.trays,
      {allEquipment: project.equipment, trunkSleeves: analysis.network.penetrations, containments: project.containments});
    const routes = new Map(geometry.paths.flatMap(path => (path.sourceRunIds ?? [path.runId]).map(id => [id, path] as const)));
    const routeFailures = new Map(geometry.record.failures.map(f => [f.runId, f.reason]));
    const ends = rackCableGroups(project, analysis, hallId, {detail: true, portsOnly: true, limit: Number.MAX_SAFE_INTEGER});
    const portById = new Map(ends.groups.map(group => [cableEndpointKey({equipmentId: group.rackId, port: group.port!}), group]));
    const cages = new Map<string, typeof ends.groups>();
    for (const group of ends.groups) {
      const key = JSON.stringify([group.rackId, group.socketPoint, group.termination.form]);
      const values = cages.get(key) ?? []; values.push(group); cages.set(key, values);
    }
    const sharedCages = [...cages.values()].filter(groups => groups.length > 1).map((groups, i) => ({
      id: `shared-cage-${i+1}`, equipmentId: groups[0].rackId,
      ports: groups.map(group => group.port!), point: {...groups[0].socketPoint},
      basis: 'generic-face-coincidence' as const, breakout: 'unverified' as const,
    }));
    const sharedByPort = new Map(sharedCages.flatMap(cage => cage.ports.map(port => [cableEndpointKey({equipmentId: cage.equipmentId, port}), cage.id] as const)));
    const endpoint = (end: CableEndpoint, speed: number | undefined) => {
      const local = equipment.get(end.equipmentId)?.hallId === hallId;
      const port = local ? portById.get(cableEndpointKey(end)) : undefined;
      const cage = local ? sharedByPort.get(cableEndpointKey(end)) : undefined;
      return {...end, hallId: equipment.get(end.equipmentId)?.hallId ?? null,
        position: port ? {...port.socketPoint} : null,
        positionStatus: !local ? 'outside-reviewed-hall' : port ? 'generic-model' : 'unmapped',
        declaredPortGbps: port?.portGbps ?? null,
        speedMismatch: !!(port?.portGbps && speed && speed > port.portGbps), sharedCageId: cage ?? null};
    };
    const links = rows.map(row => {
      const path = row.runId ? routes.get(row.runId) : undefined;
      const local = row.fromEndpoint.equipmentId === row.toEndpoint.equipmentId;
      const route = row.state !== 'active' ? 'inactive' : local ? 'rack-local' : path?.registered ? 'registered-tray' : path ? 'schematic' : 'missing';
      const a = endpoint(row.fromEndpoint, row.speedGbps), b = endpoint(row.toEndpoint, row.speedGbps);
      const type = catalog.cables.get(row.cableTypeId), issues: string[] = [...row.problems];
      if (row.state === 'active') {
        if (a.positionStatus === 'unmapped' || b.positionStatus === 'unmapped') issues.push('endpoint-position-unmapped');
        if (a.speedMismatch || b.speedMismatch) issues.push('port-speed-mismatch');
        if (a.sharedCageId || b.sharedCageId) issues.push('breakout-map-unverified');
        if (route === 'schematic' || route === 'missing') issues.push('tray-route-unverified');
        if (!type) issues.push('cable-type-missing');
        else {
          if (row.lengthM > type.maxReachM || row.lengthM < type.minReachM) issues.push('cable-reach');
          if (row.speedGbps && row.speedGbps > type.gbps) issues.push('cable-speed');
        }
      }
      return {id: row.cableId, connectionKey: row.connectionKey, runId: row.runId ?? null,
        fabricKey: row.fabricKey ?? 'unassigned', cableTypeId: row.cableTypeId,
        lengthM: row.lengthM, speedGbps: row.speedGbps ?? null, source: row.source, state: row.state,
        a, b, route, trayIds: [...new Set(path?.registered?.trayIds ?? [])],
        routeFailure: row.runId ? routeFailures.get(path?.runId ?? row.runId) ?? null : null,
        issues: [...new Set(issues)]};
    });
    const activeLinks = links.filter(link => link.state === 'active');
    const types = [...new Set([...projectActive.map(row => row.cableTypeId), ...analysis.network.cableRuns.map(run => run.cableTypeId), ...analysis.network.cablesByType.map(type => type.cableTypeId)])].sort();
    const reconciliation = types.map(id => {
      const schedule = projectActive.filter(row => row.cableTypeId === id);
      const runs = analysis.network.cableRuns.filter(run => run.cableTypeId === id);
      const scheduleCount = schedule.length, runCount = sum(runs, run => run.count);
      const aggregateCount = sum(analysis.network.cablesByType.filter(type => type.cableTypeId === id), type => type.count);
      const bomCount = sum(analysis.cost.bom.filter(line => line.domain === 'cabling' && line.itemId === id && line.unit === 'ea'), line => line.qty);
      return {cableTypeId: id, scheduleCount, runCount, aggregateCount, bomCount,
        consistent: scheduleCount === runCount && runCount === aggregateCount && aggregateCount === bomCount};
    });
    const trays = (project.trays ?? []).filter(tray => tray.hallId === hallId).map(tray => {
      const carried = activeLinks.filter(link => link.trayIds.includes(tray.id));
      return {id: tray.id, scheduledLinks: carried.length, byFabric: counts(carried, link => link.fabricKey),
        storedCount: tray.cableCount ?? null, storedFillRatio: tray.fillRatio ?? null,
        storedTier: tray.tier ?? null, storedCarries: tray.carries ?? [],
        physicalCableCount: null, fillRatio: null};
    });
    const coolant: {
      equipmentId: string; circuit: 'supply' | 'return'; upstream: 'unbound'|'planned'; manifoldTop: Vec3;
      connectionId: string|null; plannedLengthM: number|null;
      candidates: {runId: string; branchEnd: Vec3; gapM: number; cduIds: string[]}[];
    }[] = [];
    let serverHoses = 0;
    for (const rack of project.equipment.filter(e => e.hallId === hallId)) {
      const item = catalog.items.get(rack.catalogId);
      if (!item || !item.category.endsWith('-rack')) continue;
      const load = analysis.network.rackLoads?.find(l => l.rackId === rack.id), lookup = (id: string) => catalog.items.get(id);
      const map = rackSlotMap(item, load?.switches, lookup, {ruCapacity: load?.ruCapacity});
      const exterior = rackCoolantExterior(item, rackDeviceLayout(item, map, lookup).devices, lookup);
      serverHoses += exterior.hoses.length;
      const angle = rack.rotationDeg * Math.PI/180;
      for (const manifold of exterior.manifolds) {
        const top = {x: rack.position.x+Math.cos(angle)*manifold.topX-Math.sin(angle)*manifold.y,
          y: rack.position.y+Math.sin(angle)*manifold.topX+Math.cos(angle)*manifold.y,
          z: (rack.elevation ?? 0)+manifold.topM};
        const system = manifold.circuit === 'supply' ? 'tcs-supply' : 'tcs-return';
        // Equipment references on fittings identify candidates; tags and nearest pipes do not bind them.
        const refs = new Set(prims?.pipes?.fittings.filter(f => f.equipmentId === rack.id).map(f => f.runId));
        const candidates = (prims?.pipes?.runs ?? []).filter(run => run.kind === 'branch' && run.system === system && refs.has(run.id)).map(run => {
          const branchEnd = run.points.at(-1)!;
          return {runId: run.id, branchEnd: {...branchEnd}, gapM: distance(top, branchEnd), cduIds: [...run.cduIds]};
        });
        const connections=(prims?.pipes?.rackConnections??[]).filter(c=>c.equipmentId===rack.id&&c.circuit===manifold.circuit&&c.status==='planned'&&
          c.points.length>=2&&candidates.length===1&&c.branchRunId===candidates[0].runId&&distance(c.points[0],candidates[0].branchEnd)<1e-6&&distance(c.points.at(-1)!,top)<1e-6);
        const connection=connections.length===1?connections[0]:undefined;
        coolant.push({equipmentId: rack.id, circuit: manifold.circuit, upstream:connection?'planned':manifold.upstream, manifoldTop: top, candidates,
          connectionId:connection?.id??null,plannedLengthM:connection?connection.points.slice(1).reduce((n,p,i)=>n+distance(p,connection.points[i]),0):null});
      }
    }
    const powerPaths = (analysis.power.paths ?? []).filter(path => path.hallId === hallId).map(path => ({
      id: path.id, kind: path.kind, side: path.side ?? null, fromId: path.fromId, toId: path.toId,
      buswayId: path.buswayId ?? null, equipmentIds: [...(path.equipmentIds ?? [])], lengthM: path.lengthM,
      basis: 'derived-power-path-not-psu-cord' as const,
    }));
    const maintenance=infrastructureReview(prims??null,project)?.items.filter(i=>i.kind==='service')??[];
    return {schema: 'aidc.connectivity-review/1' as const, projectId: project.id, hallId,
      basis: 'design-schedule-not-installed-inventory' as const, units: 'm' as const, axes: 'hall-z-up' as const,
      summary: {scheduledLinks: active.length, inactiveRows: rows.length-active.length,
        byFabric: counts(activeLinks, link => link.fabricKey), byRoute: counts(activeLinks, link => link.route),
        backboneRoutes: {rendered: geometry.record.paths, registered: geometry.record.registeredPaths, schematic: geometry.record.fallbackPaths},
        byIssue: counts(activeLinks.flatMap(link => link.issues), issue => issue),
        uniqueCableIds: new Set(activeLinks.map(link => link.id)).size,
        uniqueConnections: new Set(activeLinks.map(link => link.connectionKey)).size,
        unmappedEndpoints: ends.unknown, sharedCages: sharedCages.length, serverHoses,
        unboundManifolds: coolant.filter(c=>c.upstream==='unbound').length, plannedManifolds:coolant.filter(c=>c.upstream==='planned').length, powerPaths: powerPaths.length,
        powerByKind: counts(powerPaths, path => path.kind), projectReconciled: reconciliation.every(type => type.consistent)},
      reconciliation, links, sharedCages, trays, coolant, powerPaths,maintenance,
      preliminary: estimateCableInstallation(project,analysis,hallId,geometry.paths),
      limits: {countUnit: 'point-to-point-schedule-leg', hallScope: 'incident-links-counted-once',
        installedCount: 'unverified', breakoutHarnesses: 'unverified',
        trayFill: 'requires-verified-jacket-diameters-routing-and-tray-internal-section',
        genericCableDiameter: 'rendering-only', coolantCandidates: 'fitting-references-not-physical-bindings',
        powerCables: 'not-in-network-cable-schedule'}};
  });
}

export type ConnectivityReview = ReturnType<typeof connectivityReview>;
