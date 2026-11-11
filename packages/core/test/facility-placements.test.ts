import { describe, expect, it } from 'vitest';
import { analyzeProject, canPlaceFacilityAsset, createReferenceProject, facilityPlacementProblems, facilityPlacementReview, operationsInventory, placementFootprint, saveFacilityPlacement, type FacilityPlacement } from '../src/index.ts';
const p = createReferenceProject({ pods: 1 }).project, a = analyzeProject(p);
p.facilitySpaces = [{ id: 'electrical', name: 'Electrical room', kind: 'electrical', building: 'Building', level: 'L1', origin: { x: 100, y: 0 }, width: 20, depth: 12, clearHeight: 4 }];
const inventory = operationsInventory(p, a), candidates = inventory.assets.filter(canPlaceFacilityAsset);
const placement = (assetId = candidates[0].id): FacilityPlacement => ({ id: 'placement-1', assetId, spaceId: 'electrical', position: { x: 1, y: 1 }, width: 5, depth: 2, height: 2.4, rotation: 0 });
describe('manual facility planning envelopes', () => {
  it('uses rotation and courtyard boundaries to reject a real spatial collision before saving', () => {
    const project = structuredClone(p), first = placement();
    saveFacilityPlacement(project, inventory, first);
    const copy = structuredClone(project);
    expect(() => saveFacilityPlacement(project, inventory, { ...first, position: { x: 18, y: 1 } })).toThrow('outside');
    expect(project).toEqual(copy);
    expect(placementFootprint({ ...first, rotation: 90 })).toEqual({ x: 1, y: 1, w: 2, d: 5 });
    expect(facilityPlacementProblems(project, inventory, { ...first, height: 4.1 })).toContain('height');
    project.facilitySpaces![0].holes = [[{ x: 3, y: 3 }, { x: 7, y: 3 }, { x: 7, y: 7 }, { x: 3, y: 7 }]];
    expect(facilityPlacementProblems(project, inventory, { ...first, rotation: 90, position: { x: 2, y: 2 } })).toContain('outside');
  });
  it('checks shared floor coordinates, distinct floors and single placement per asset', () => {
    const project = structuredClone(p), first = placement();
    saveFacilityPlacement(project, inventory, first);
    expect(facilityPlacementProblems(project, inventory, { ...first, id: 'other', position: { x: 10, y: 1 } })).toContain('duplicate');
    project.facilitySpaces!.push({ ...project.facilitySpaces![0], id: 'overlapping-room', origin: { x: 102, y: 0 } });
    const second = { ...first, id: 'placement-2', assetId: candidates[1].id, spaceId: 'overlapping-room' };
    expect(facilityPlacementProblems(project, inventory, second)).toContain('overlap');
    project.facilitySpaces![1].level = 'L2';
    expect(facilityPlacementProblems(project, inventory, second)).toEqual([]);
    expect(facilityPlacementProblems(project, inventory, { ...first, assetId: inventory.assets[0].id })).toContain('asset-ineligible');
  });
  it('maps containment into the inventory without duplicating power capacity and retains removed references for review', () => {
    const project = structuredClone(p); saveFacilityPlacement(project, inventory, placement());
    const mapped = operationsInventory(project, a), asset = mapped.assets.find(x => x.id === candidates[0].id)!;
    expect(mapped.assets).toHaveLength(inventory.assets.length);
    expect(asset).toMatchObject({ spaceId: 'electrical', placementId: 'placement-1' });
    expect(mapped.relationships.filter(r => r.kind === 'contains' && r.to === asset.id).map(r => r.from)).toEqual(['space:electrical']);
    project.facilitySpaces = [];
    expect(facilityPlacementReview(project, mapped)[0].problems).toContain('space-missing');
    expect(analyzeProject(project).issues.some(i=>i.id==='facility-placement-placement-1'&&i.severity==='warning')).toBe(true);
    expect(project.facilityPlacements).toHaveLength(1);
    const fallback = operationsInventory(project, a);
    expect(fallback.relationships.find(r => r.kind === 'contains' && r.to === asset.id)?.from).toBe('site:' + project.id);
    expect(JSON.parse(JSON.stringify(project)).facilityPlacements).toEqual(project.facilityPlacements);
  });
});
