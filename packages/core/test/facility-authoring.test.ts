import { describe, expect, it } from 'vitest';
import { addFacilityEquipment, analyzeProject, closeSpaceSketch, createReferenceProject, facilityPlacementProblems, findCatalogItem, operationsInventory, projectSpaces, proposeFacilityEquipment, regionArea, saveProjectSpace, snapSpacePoint, spaceOverlapIds, validateObservations, validateRegion,
  type FacilityEquipmentRequest, type FacilitySpace } from '../src/index.ts';

const fixture = () => {
  const p = createReferenceProject({ pods: 1 }).project;
  p.facilitySpaces = [{ id: 'plant', name: 'Plant', kind: 'mechanical', building: 'Building 1', level: 'L1', origin: { x: 200, y: 0 }, width: 20, depth: 12, clearHeight: 4 }];
  return p;
};
const request: FacilityEquipmentRequest = { catalogId: 'ups-generic-500', quantity: 4, columns: 2, gap: .6, rotation: 0, spaceId: 'plant', seed: 'ups-batch' };
describe('facility authoring', () => {
  it('snaps a cursor and closes a multi-segment sketch without introducing a diagonal', () => {
    const region = { width: 12, depth: 8 }, ring = [{ x: 0, y: 0 }, { x: 10, y: 0 }];
    const guide = snapSpacePoint({ x: 9.8, y: 4.1 }, region, ring, .5);
    expect(guide).toEqual({ x: 10, y: 4 });
    const closed = closeSpaceSketch([...ring, guide, { x: 6, y: 4 }, { x: 6, y: 8 }]);
    expect(closed.at(-1)).toEqual({ x: 0, y: 8 });
    expect(validateRegion({ ...region, outline: closed })).toEqual([]);
    expect(regionArea({ ...region, outline: closed })).toBe(64);
    expect(snapSpacePoint({ x: -7, y: 9 }, region, [], .5)).toEqual({ x: 0, y: 8 });
    expect(closeSpaceSketch([...closed, closed[0]])).toEqual(closed);
  });
  it('saves an empty linked data hall atomically and checks actual occupied area', () => {
    const p = fixture(), count = p.equipment.length;
    const room: FacilitySpace = { ...p.facilitySpaces![0], id: 'new-hall', kind: 'data-hall', name: 'Hall B', origin: { x: 240, y: 0 } };
    saveProjectSpace(p, room);
    const linked = projectSpaces(p).find(s => s.id === room.id)!;
    expect(linked.hallId).toBeTruthy();
    expect(p.halls.find(h => h.id === linked.hallId)).toMatchObject({ name: 'Hall B', origin: { x: 240, y: 0 }, width: 20, depth: 12 });
    expect(p.equipment).toHaveLength(count);
    const before = structuredClone(p);
    expect(() => saveProjectSpace(p, { ...room, id: 'overlap' })).toThrow('space-overlap');
    expect(p).toEqual(before);
    const courtyard: FacilitySpace = { ...room, id: 'courtyard', width: 20, depth: 20, holes: [[{ x: 5, y: 5 }, { x: 15, y: 5 }, { x: 15, y: 15 }, { x: 5, y: 15 }]] };
    expect(spaceOverlapIds({ ...room, id: 'inside-hole', origin: { x: 246, y: 6 }, width: 8, depth: 8 }, [courtyard])).toEqual([]);
    expect(spaceOverlapIds({ ...room, id: 'upper', level: 'L2' }, [room])).toEqual([]);
  });
  it('keeps batch previews, committed footprints, inventory and monitoring on the same asset IDs', () => {
    const p = fixture(), analysis = analyzeProject(p), inv = operationsInventory(p, analysis), beforePower = analysis.power, beforeRacks = p.equipment.length;
    const r = { ...request, position: { x: 1, y: 1 } }, preview = proposeFacilityEquipment(p, inv, r);
    expect(preview.problems).toEqual([]);
    expect(p.facilityEquipment).toBeUndefined();
    addFacilityEquipment(p, inv, r);
    expect(p.facilityPlacements).toEqual(preview.placements);
    const inventory = operationsInventory(p, analysis), assetId = preview.placements[0].assetId;
    expect(inventory.assets.find(a => a.id === assetId)).toMatchObject({ spaceId: 'plant', category: 'ups', catalogId: request.catalogId });
    expect(inventory.relationships.some(r => r.from === 'space:plant' && r.to === assetId)).toBe(true);
    expect(validateObservations([{ id: 'o', assetId, metric: 'temperatureC', value: 25, unit: '°C', observedAt: '2026-11-05T00:00:00Z', source: 'fixture' }], inventory)).toHaveLength(1);
    const after = analyzeProject(p);
    expect(after.power).toEqual(beforePower);
    expect(p.equipment).toHaveLength(beforeRacks);
    expect(after.issues.filter(i => i.id.startsWith('facility-placement-'))).toEqual([]);
    expect(JSON.parse(JSON.stringify(p)).facilityEquipment).toEqual(p.facilityEquipment);
    p.catalogExtensions=[{...structuredClone(findCatalogItem('ups-generic-500')!),id:'project-ups',dims:{w:2.2,d:1.4,h:2.5}}];
    const custom=addFacilityEquipment(p,inventory,{...request,catalogId:'project-ups',quantity:1,seed:'project-item',position:{x:10,y:8}});
    expect(custom.placements[0]).toMatchObject({width:2.2,depth:1.4,height:2.5});
    expect(operationsInventory(p,analysis).assets.find(a=>a.id==='facility:project-item-1')?.category).toBe('ups');
  });
  it('rejects the entire batch on partial fit, stale geometry, duplicate IDs or illegal equipment', () => {
    const p = fixture(), inv = operationsInventory(p, analyzeProject(p)), original = structuredClone(p);
    expect(() => addFacilityEquipment(p, inv, { ...request, position: { x: 18, y: 1 } })).toThrow('outside');
    expect(p).toEqual(original);
    expect(proposeFacilityEquipment(p, inv, { ...request, catalogId: 'network-rack-48u', quantity: 2, rotation: 90, position: { x: 1, y: 1 } }).problems).toEqual([]);
    expect(proposeFacilityEquipment(p, inv, { ...request, catalogId: 'missing' }).problems).toContain('geometry');
    expect(proposeFacilityEquipment(p, inv, { ...request, quantity: 51 }).problems).toContain('geometry');
    p.facilityPlacements=[{id:'placement:ups-batch-1',assetId:inv.assets[0].id,spaceId:'plant',position:{x:15,y:8},width:1,depth:1,height:2,rotation:0}];
    expect(proposeFacilityEquipment(p,inv,request).problems).toContain('duplicate');
    delete p.facilityPlacements;
    const preview = proposeFacilityEquipment(p, inv, request);
    expect(preview.placements).toHaveLength(4);
    p.facilitySpaces![0].clearHeight = 1;
    const changed = structuredClone(p);
    expect(() => addFacilityEquipment(p, inv, request)).toThrow('height');
    expect(p).toEqual(changed);
    p.facilitySpaces![0].clearHeight = 4;
    addFacilityEquipment(p, inv, request);
    expect(() => addFacilityEquipment(p, operationsInventory(p, analyzeProject(p)), request)).toThrow('duplicate');
  });
  it('automatic placement respects existing envelopes and courtyard exclusions or makes no edit', () => {
    const p = fixture(), analysis = analyzeProject(p), inv = operationsInventory(p, analysis);
    p.facilitySpaces![0].holes = [[{ x: 5, y: 3 }, { x: 12, y: 3 }, { x: 12, y: 9 }, { x: 5, y: 9 }]];
    addFacilityEquipment(p, inv, { ...request, quantity: 20 });
    const mapped = operationsInventory(p, analysis);
    for (const placement of p.facilityPlacements!) expect(facilityPlacementProblems(p, mapped, placement)).toEqual([]);
    const original = structuredClone(p);
    expect(() => addFacilityEquipment(p, mapped, { ...request, seed: 'large', catalogId: 'genset-2500', quantity: 50 })).toThrow('no-fit');
    expect(p).toEqual(original);
  });
});
