import { resolveCatalog, withCatalog } from '../catalog/registry.ts';
import { equipmentPoint, managementPlanningPoint, reconcileCablePhysicalMap } from '../model/cablePhysicalMap.ts';
import type { CableEndpoint, CatalogItem, EquipmentInstance, Project, ProjectAnalysis } from '../model/types.ts';
import { cableEndpointKey } from './cabling.ts';
import { cableViewRows } from './cableView.ts';
import { buildSwitchUnits } from './links.ts';

export function cablePhysicalEvidence(project: Project, analysis: ProjectAnalysis) {
  const catalog = resolveCatalog(project);
  return withCatalog(catalog, () => {
    const rows = cableViewRows(project, analysis), equipment = new Map(project.equipment.map(e => [e.id, e]));
    const units = new Map(buildSwitchUnits(project, analysis).map(u => [JSON.stringify([u.rackId, u.u]), u.catalogId]));
    const owner = (end: CableEndpoint) => {
      const e = equipment.get(end.equipmentId), item = e && catalog.items.get(e.catalogId);
      if (!e || !item) return undefined;
      const u = /^U(\d+):/.exec(end.port);
      const modelId = (u && units.get(JSON.stringify([e.id, Number(u[1])]))) || item.id;
      const sw = catalog.items.get(modelId)?.switch, number = /:P([1-9]\d*)(?:\/\d+)?$/.exec(end.port);
      const logical = number ? Number(number[1]) : 0, perCage = sw?.portsPerCage;
      const cageNumber = sw?.consecutiveCageSource && perCage && u && logical > 0 && logical <= sw.ports
        ? {id: `U${u[1]}/C${Math.ceil(logical / perCage)}`, port: (logical - 1) % perCage + 1, source: sw.consecutiveCageSource} : null;
      const c = item.compute;
      const cageGbps = sw && perCage && logical ? sw.portGbps * perCage
        : /:be\d/.test(end.port) ? c?.scaleOutPortGbps : /:st\d/.test(end.port) ? c?.storagePortGbps
        : /:fe\d/.test(end.port) ? c?.frontendPortGbps : undefined;
      return {equipment: e, item, modelId, cageGbps, cageNumber};
    };
    const mapped = reconcileCablePhysicalMap(project.cablePhysicalMap, rows, owner);
    return {owner, mapped, equipment, rows};
  });
}

export function portPositionMarker(end: CableEndpoint, e: EquipmentInstance, item: CatalogItem, evidence?: ReturnType<typeof cablePhysicalEvidence>) {
  const record = evidence?.mapped.positions.get(cableEndpointKey(end));
  const local = record?.localM ?? managementPlanningPoint(item, end.port);
  if (!local) return undefined;
  return {...end, position: equipmentPoint(e, local), status: record ? 'source-mapped' as const : 'management-planning' as const,
    source: record?.source ?? null};
}
