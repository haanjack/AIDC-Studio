import { findCatalogItem, interpCurve } from '../../catalog/catalog.ts';
import { cduPrimaryCapacityKW, DEFAULT_HYDRAULIC_SETTINGS } from '../../hydraulics/index.ts';
import type { CatalogItem, EquipmentInstance, Project } from '../../model/types.ts';
import { liquidHeatKW } from '../estimates.ts';
import type { HallLayout, PodTemplate } from '../generate.ts';
import { optimizeHeliosCduPlacement } from './heliosCduPlacement.ts';

const rackPressureDropKPa = 80;
const pipePressureBudgetKPa = 45;
const reserve = 1;

export function heliosCoolingDuty(project: Project, rack: CatalogItem, cdu: CatalogItem, racks: number) {
  const rackFlow = interpCurve(rack.cooling?.liquidFlowCurve, project.cooling.tcsSupplyC, rack.cooling?.liquidFlowLpm ?? 0);
  const ratedFlow = cdu.capacity?.liquidFlowLpm ?? 0;
  const capacity = cduPrimaryCapacityKW(cdu, project.cooling);
  if (capacity <= 0 || ratedFlow <= 0) throw new Error('The Helios CDU has no usable duty rating');
  const active = Math.ceil(Math.max(racks * liquidHeatKW(rack) / capacity, racks * rackFlow / ratedFlow));
  return { active, flowPerCdu: racks * rackFlow / active };
}

export function heliosCduSlots(project: Project, rack: CatalogItem, cdu: CatalogItem, racks: number) {
  return heliosCoolingDuty(project, rack, cdu, racks).active + reserve;
}

export function heliosCoolingModels(project: Project, hall: Project['halls'][number], template: PodTemplate) {
  if (project.cooling.tcsPlanningMode !== 'helios-duty-zones' || project.halls.length !== 1
    || (hall.coolingPlacement?.cduRedundancy ?? project.cooling.cduRedundancy) !== 'N+1'
    || hall.tcsRouting?.mode === 'direct-hose' || hall.coolingPlacement?.cduPlacement === 'gallery'
    || (hall.coolingPlacement && hall.coolingPlacement.cduPerPod !== 'auto') || template.cdusExact || template.accelerators?.length) return;
  const rack = findCatalogItem(template.gpuRackCatalogId), cdu = findCatalogItem(template.cduCatalogId);
  if (rack?.asset?.parametricDetail === 'helios-rack' && cdu?.cdu && cdu.capacity?.liquidFlowLpm && cduPrimaryCapacityKW(cdu, project.cooling) > 0) return {rack, cdu};
}

/** Form engineering zones from adjoining rail pods without changing the network's pod identities. */
export function applyHeliosCoolingZones(project: Project, rack: CatalogItem, cdu: CatalogItem, layout: Pick<HallLayout, 'grid' | 'pods'>) {
  const podRacks = new Map<string, EquipmentInstance[]>();
  const cdus = new Map<string, EquipmentInstance[]>();
  for (const equipment of project.equipment) {
    if (!equipment.podId) continue;
    const groups = equipment.catalogId === rack.id ? podRacks : equipment.catalogId === cdu.id ? cdus : undefined;
    if (groups) groups.set(equipment.podId, [...(groups.get(equipment.podId) ?? []), equipment]);
  }
  // The generator emits compute pods in grid order. A support rack can move
  // the centroid of one pod without moving it to a different column.
  const pods = layout.pods.filter(pod => pod.kind === 'compute');
  const zones = new Map<string, {id: string; racks: number}[]>();
  const columns = layout.grid.columns;
  for (const [i, pod] of pods.entries()) {
    const racks = podRacks.get(pod.id)?.length;
    if (!racks) continue;
    const x = i % columns, y = Math.floor(i / columns);
    let key = pod.id;
    if (racks <= 3) key = `block:${Math.floor(x / 2)}:${Math.floor(y / 2)}`;
    if (racks === 7) {
      // An unpaired last column can share its header with the next row.
      key = columns % 2 && x === columns - 1
        ? `edge:${Math.floor(y / 2)}` : `aisles:${y}:${Math.floor(x / 2)}`;
    }
    const members = zones.get(key) ?? [];
    members.push({ id: pod.id, racks });
    zones.set(key, members);
  }
  const retained = new Set<string>();
  const standby: string[] = [];
  let maximumFlow = 0;
  for (const [index, pods] of [...zones.values()].entries()) {
    const required = heliosCoolingDuty(project, rack, cdu, pods.reduce((sum, pod) => sum + pod.racks, 0));
    maximumFlow = Math.max(maximumFlow, required.flowPerCdu);
    const members = pods.map(pod => pod.id).join(',');
    const candidates = pods.flatMap(pod => (cdus.get(pod.id) ?? []).map((unit, order) => ({unit, order})));
    const placed = candidates.sort((a, b) => a.order - b.order || a.unit.id.localeCompare(b.unit.id)).slice(0, required.active + reserve);
    if (placed.length > reserve) standby.push(placed.at(-1)!.unit.id);
    for (const {unit} of placed) {
      unit.meta = {...unit.meta, pods: members, coolingZone: `TCS-${index + 1}`};
      retained.add(unit.id);
    }
  }
  project.equipment = project.equipment.filter(item => findCatalogItem(item.catalogId)?.category !== 'cdu' || retained.has(item.id));
  const head = cdu.cdu?.availableDpKPa ?? 100;
  const shutoff = head * (project.cooling.hydraulics?.shutoffRatio ?? DEFAULT_HYDRAULIC_SETTINGS.shutoffRatio);
  const flowFraction = maximumFlow / cdu.capacity!.liquidFlowLpm!;
  const speed = Math.min(100, Math.ceil(100 * Math.sqrt((rackPressureDropKPa + pipePressureBudgetKPa + (shutoff - head) * flowFraction ** 2) / shutoff)));
  project.cooling.tcsReserveCdusPerLoop = reserve;
  project.cooling.tcsDesignVelocityMs = 1.4;
  project.cooling.hydraulics = {...project.cooling.hydraulics, rackDpKPa: rackPressureDropKPa, pumpSpeedPct: speed, offlineCduIds: standby};
  const placement = project.halls[0].coolingPlacement ? undefined : optimizeHeliosCduPlacement(project, rack, cdu);
  const id = 'reference-hydraulic-basis';
  project.notes = [...project.notes.filter(note => note.id !== id), {id,section:'cooling',title:'Helios cooling-zone duty and standby',
    body: `${zones.size} cooling zone(s), with ${standby.length} CDU(s) on standby. CDU count uses facility-side heat rejection and rack flow demand. Pump speed ${speed}% uses the estimated curve with an 80 kPa rack allowance and a 45 kPa piping allowance. Confirm vendor pump curves and physical pipe clearance at shared CDU risers.${placement ? ` The automatic placement reduced modeled TCS pipe centerline length from ${placement.beforeM.toFixed(1)} m to ${placement.afterM.toFixed(1)} m.` : ''}`}];
  return {pumpSpeedPct: speed, zones: zones.size, standby: standby.length};
}
