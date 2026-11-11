import type { EquipmentCategory, Project, Vec2 } from '../model/types.ts';
import type { OperationsAsset, OperationsInventory } from '../operations/assets.ts';
import { findCatalogItem } from '../catalog/catalog.ts';
import { resolveCatalog } from '../catalog/registry.ts';
import { facilityPlacementProblems, type FacilityPlacement } from './placements.ts';
import { projectSpaces } from './spaces.ts';

/** Individual spatial planning items. Capacity and cost stay in the engineering design until explicitly reconciled. */
export interface FacilityEquipment { id: string; catalogId: string; name: string }
export const FACILITY_EQUIPMENT_CATEGORIES: EquipmentCategory[] = ['ups', 'transformer', 'switchgear', 'generator', 'battery', 'rpp', 'cdu', 'crah', 'chiller', 'dry-cooler', 'cooling-tower', 'network-rack'];
export function facilityEquipmentAssets(project: Project): OperationsAsset[] {
  const catalog=resolveCatalog(project);
  return (project.facilityEquipment ?? []).map(e => ({ id: 'facility:' + e.id, name: e.name, kind: 'facility-equipment', refId: e.id, catalogId: e.catalogId, category: (catalog.items.get(e.catalogId)??findCatalogItem(e.catalogId))?.category }));
}
export interface FacilityEquipmentRequest {
  catalogId: string; quantity: number; spaceId: string; seed: string;
  rotation: FacilityPlacement['rotation']; gap: number; columns: number;
  /** Local minimum corner of the first item. Omit to find free positions throughout the room. */
  position?: Vec2;
}
export interface FacilityEquipmentProposal { equipment: FacilityEquipment[]; placements: FacilityPlacement[]; problems: string[] }

/** Preview and commit share the same geometry. Never changes the project, including on a partial fit. */
export function proposeFacilityEquipment(project: Project, inventory: OperationsInventory, request: FacilityEquipmentRequest): FacilityEquipmentProposal {
  const { catalogId, quantity, spaceId, seed, rotation, gap, columns } = request;
  const item = resolveCatalog(project).items.get(catalogId)??findCatalogItem(catalogId), room = projectSpaces(project).find(s => s.id === spaceId);
  const result: FacilityEquipmentProposal = { equipment: [], placements: [], problems: [] };
  if (!item || !FACILITY_EQUIPMENT_CATEGORIES.includes(item.category) || !Number.isInteger(quantity) || quantity < 1 || quantity > 50 || !Number.isInteger(columns) || columns < 1 || columns > 50 || !Number.isFinite(gap) || gap < 0 || gap > 10 || ![0, 90, 180, 270].includes(rotation) || typeof seed !== 'string' || !seed.trim() || seed.length > 100 || (request.position && ![request.position.x, request.position.y].every(Number.isFinite))) return { ...result, problems: ['geometry'] };
  if (!room) return { ...result, problems: ['space-missing'] };
  if (room.hallId) return { ...result, problems: ['space-ineligible'] };
  if ((project.facilityEquipment?.length ?? 0) + quantity > 1000 || (project.facilityPlacements?.length ?? 0) + quantity > 1000) return { ...result, problems: ['limit'] };
  const { w, d, h } = item.dims, swap = rotation === 90 || rotation === 270, width = swap ? d : w, depth = swap ? w : d;
  if (![w, d, h].every(n => Number.isFinite(n) && n > 0)) return { ...result, problems: ['geometry'] };
  if(!request.position&&h>room.clearHeight)return {...result,problems:['height']};
  const equipment = Array.from({ length: quantity }, (_, i) => ({ id: `${seed}-${i + 1}`, catalogId, name: `${item.model || item.name} · ${i + 1}` }));
  if (equipment.some(e => project.facilityEquipment?.some(old => old.id === e.id) || project.facilityPlacements?.some(old=>old.id==='placement:'+e.id) || inventory.assets.some(a => a.id === 'facility:' + e.id))) return { ...result, problems: ['duplicate'] };
  result.equipment = equipment;
  const extended = { ...inventory, assets: [...inventory.assets, ...facilityEquipmentAssets({ ...project, facilityEquipment: equipment })] };
  const others = [...(project.facilityPlacements ?? [])];
  let tries=0;
  for (let i = 0; i < quantity; i++) {
    const placement: FacilityPlacement = { id: `placement:${equipment[i].id}`, assetId: 'facility:' + equipment[i].id, spaceId, position: { x: 0, y: 0 }, width: w, depth: d, height: h, rotation };
    if (request.position) {
      placement.position = { x: request.position.x + (i % columns) * (width + gap), y: request.position.y + Math.floor(i / columns) * (depth + gap) };
      result.problems.push(...facilityPlacementProblems(project, extended, placement, others));
    } else {
      // A bounded deterministic scan also handles courtyards and previously placed groups.
      let found = false;
      const stepX = Math.max(.1, width + gap), stepY = Math.max(.1, depth + gap);
      for (let y = .3; y + depth <= room.depth + 1e-7 && !found && tries < 20000; y += stepY) {
        for (let x = .3; x + width <= room.width + 1e-7 && !found && tries < 20000; x += stepX) {
          tries++; placement.position = { x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000 };
          found = facilityPlacementProblems(project, extended, placement, others).length === 0;
        }
      }
      if (!found) { result.problems.push(h > room.clearHeight ? 'height' : 'no-fit'); break; }
    }
    result.placements.push(placement); others.push(placement);
  }
  result.problems = [...new Set(result.problems)];
  return result;
}

/** Recheck against current geometry before publishing the entire batch as one undoable edit. */
export function addFacilityEquipment(project: Project, inventory: OperationsInventory, request: FacilityEquipmentRequest): FacilityEquipmentProposal {
  const proposal = proposeFacilityEquipment(project, inventory, request);
  if (proposal.problems.length || proposal.placements.length !== request.quantity) throw new Error(`facility-equipment:${proposal.problems.join(',')}`);
  project.facilityEquipment = [...(project.facilityEquipment ?? []), ...proposal.equipment];
  project.facilityPlacements = [...(project.facilityPlacements ?? []), ...proposal.placements];
  return proposal;
}
