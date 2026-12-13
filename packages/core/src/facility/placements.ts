import type { Project, Rect, Vec2 } from '../model/types.ts';
import type { OperationsAsset, OperationsInventory } from '../operations/assets.ts';
import { projectSpaces } from './spaces.ts';
import { regionContainsRect } from './geometry.ts';

/** A manually sized planning envelope for one existing design asset or asset group. Metres, local minimum X/Y corner. */
export interface FacilityPlacement {
  id: string;
  assetId: string;
  spaceId: string;
  position: Vec2;
  width: number;
  depth: number;
  height: number;
  rotation: 0 | 90 | 180 | 270;
  notes?: string;
}
export type FacilityPlacementProblem = 'geometry' | 'asset-missing' | 'asset-ineligible' | 'space-missing' | 'space-ineligible' | 'outside' | 'height' | 'duplicate' | 'overlap';
const floorCategories = new Set(['ups','transformer','switchgear','generator','battery','rpp','cdu','crah','chiller','dry-cooler','cooling-tower','network-rack']);
const categories = new Set(['transformer', 'generator', 'switchgear', 'ups', 'battery', 'pdu', 'rpp', 'mech']);
export const canPlaceFacilityAsset = (asset: OperationsAsset): boolean => (asset.kind === 'power-element' && categories.has(asset.category ?? '')) || (asset.kind === 'facility-equipment' && floorCategories.has(asset.category ?? ''));
export function placementFootprint(p: FacilityPlacement): Rect {
  const swap = p.rotation === 90 || p.rotation === 270;
  return { x: p.position.x, y: p.position.y, w: swap ? p.depth : p.width, d: swap ? p.width : p.depth };
}
function geometryValid(p: FacilityPlacement): boolean {
  return !!p && typeof p.id === 'string' && !!p.id && p.id.length <= 160 && typeof p.assetId === 'string' && typeof p.spaceId === 'string'
    && !!p.position && [p.position.x, p.position.y, p.width, p.depth, p.height].every(Number.isFinite)
    && p.width > 0 && p.depth > 0 && p.height > 0 && Math.max(p.width, p.depth, p.height) <= 1000
    && [0, 90, 180, 270].includes(p.rotation) && (p.notes === undefined || (typeof p.notes === 'string' && p.notes.length <= 4000));
}
const overlaps = (a: Rect, b: Rect) => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 1e-7 && Math.min(a.y + a.d, b.y + b.d) - Math.max(a.y, b.y) > 1e-7;
export function facilityPlacementProblems(project: Project, inventory: OperationsInventory, p: FacilityPlacement, others = project.facilityPlacements ?? []): FacilityPlacementProblem[] {
  if (!geometryValid(p)) return ['geometry'];
  const problems: FacilityPlacementProblem[] = [], spaces = projectSpaces(project), space = spaces.find(s => s.id === p.spaceId), asset = inventory.assets.find(a => a.id === p.assetId);
  if (!asset) problems.push('asset-missing'); else if (!canPlaceFacilityAsset(asset)) problems.push('asset-ineligible');
  if (!space) problems.push('space-missing');
  else {
    if (space.hallId) problems.push('space-ineligible');
    if (!regionContainsRect(space, placementFootprint(p))) problems.push('outside');
    if (p.height > space.clearHeight) problems.push('height');
    const rect = placementFootprint(p), world = { ...rect, x: rect.x + space.origin.x, y: rect.y + space.origin.y };
    if (others.some(other => {
      if (other.id === p.id || !geometryValid(other)) return false;
      const room = spaces.find(s => s.id === other.spaceId);
      if (!room || room.building !== space.building || room.level !== space.level) return false;
      const r = placementFootprint(other);
      return overlaps(world, { ...r, x: r.x + room.origin.x, y: r.y + room.origin.y });
    })) problems.push('overlap');
  }
  if (others.some(other => other.id !== p.id && other.assetId === p.assetId)) problems.push('duplicate');
  return problems;
}
/** Invalid old references remain reviewable after a design or room change; never silently drop them. */
export function facilityPlacementReview(project: Project, inventory: OperationsInventory) {
  const placements = project.facilityPlacements ?? [], counts = new Map<string, number>();
  for (const p of placements) if(p)counts.set(p.id, (counts.get(p.id) ?? 0) + 1);
  return placements.map(placement => ({ placement, problems: [...new Set([...facilityPlacementProblems(project, inventory, placement), ...(placement && (counts.get(placement.id) ?? 0) > 1 ? ['duplicate' as const] : [])])] }));
}
export function saveFacilityPlacement(project: Project, inventory: OperationsInventory, placement: FacilityPlacement): void {
  if ((project.facilityPlacements?.length ?? 0) >= 1000 && !project.facilityPlacements?.some(p => p.id === placement.id)) throw new Error('facility-placement-limit');
  const problems = facilityPlacementProblems(project, inventory, placement);
  if (problems.length) throw new Error(`facility-placement:${problems.join(',')}`);
  project.facilityPlacements = [...(project.facilityPlacements ?? []).filter(p => p.id !== placement.id), structuredClone(placement)];
}
