import {beforeAll, expect, it} from 'vitest';
import {analyzeProject, cablePortReview, createGpuExampleProject, rackCableGroups, validCablePhysicalMap, validateProjectFile,
  type CablePhysicalMap, type Project, type ProjectAnalysis} from '../src/index.ts';

let project: Project, analysis: ProjectAnalysis, template: ReturnType<ReturnType<typeof cablePortReview>['template']>;
beforeAll(() => {
  project = createGpuExampleProject('dgx-b300', 576);
  analysis = analyzeProject(project);
  template = cablePortReview(project, analysis, project.halls[0].id).template();
});

function records(): CablePhysicalMap {
  const p = template.candidates.positions[0];
  const g = template.candidates.breakouts.find(b => b.modelId === 'nvidia-q3400' && b.branches.length === 2 && b.branchGbps === 800)!;
  return {schema: 'aidc.cable-physical-map/1',
    positions: [{equipmentId: p.equipmentId, port: p.port, modelId: p.modelId!, localM: {x: .1, y: -.2, z: .5}, source: 'Example drawing A, sheet 2'}],
    breakouts: [{...g, modelId: g.modelId!, source: 'Example patch sheet B', partNumber: 'TEST-ASSEMBLY', branchCount: 2, branchGbps: 800,
      branches: g.branches.map((b, i) => ({...b, branch: i + 1}))}]};
}

it('locates all 17 management endpoints from the model, keeps their basis and rotates a saved survey coordinate with the equipment', () => {
  const p = structuredClone(project), hall = p.halls[0].id;
  expect(template.candidates.positions).toHaveLength(17);
  expect(cablePortReview(p, analysis, hall).positionCounts['management-planning']).toBe(17);
  const map = records(), coord = map.positions[0], e = p.equipment.find(item => item.id === coord.equipmentId)!;
  e.position = {x: 5, y: 7}; e.rotationDeg = 90; e.elevation = 2;
  p.cablePhysicalMap = map;
  const loaded = validateProjectFile(JSON.parse(JSON.stringify(p)));
  if ('field' in loaded) throw new Error(loaded.field);
  expect(loaded.project.cablePhysicalMap).toEqual(map);
  const reviewed = cablePortReview(loaded.project, analysis, hall);
  expect(reviewed.rejected).toEqual([]);
  expect(reviewed.describe(coord)).toMatchObject({positionStatus: 'source-mapped', position: {x: 5.2, y: 7.1, z: 2.5}, positionSource: coord.source});
  const view = rackCableGroups(p, analysis, hall, {rackIds: [coord.equipmentId], detail: true, portsOnly: true});
  const markers = view.markers;
  expect(view.unlocatedEndpoints).not.toContainEqual({equipmentId: coord.equipmentId, port: coord.port});
  expect(markers.find(m => m.port === coord.port)?.position).toEqual(reviewed.describe(coord).position);
  expect(reviewed.describe({...coord, port: 'MGMT99999'}).positionStatus).toBe('unmapped');
  const g = map.breakouts[0];
  const ports = g.branches.map(b => reviewed.describe({equipmentId: g.equipmentId, port: b.port}));
  expect(ports.map(p => p.catalogCage?.port).sort()).toEqual([1, 2]);
  expect(ports.every(p => p.breakout?.partNumber === g.partNumber && !p.needsBreakout)).toBe(true);
  expect(reviewed.sharedCages.find(c => c.id === ports[0].sharedCageId)?.breakout).toBe('documented');
  expect(reviewed.sharedCages.some(c => c.breakout === 'unverified')).toBe(true);
});

it('rejects duplicate and out-of-range branch assignments and ignores unfinished candidates', () => {
  const map = records();
  expect(validCablePhysicalMap(template)).toBe(true);
  expect(validCablePhysicalMap(map)).toBe(true);
  const g = map.breakouts[0];
  expect(validCablePhysicalMap({...map, breakouts: [g, {...g, cage: 'copy'}]})).toBe(false);
  for (const branch of [1, 3, .5]) {
    const bad = structuredClone(map);
    bad.breakouts[0].branches[1].branch = branch;
    expect(validCablePhysicalMap(bad)).toBe(false);
  }
  expect(validCablePhysicalMap({...map, positions: [map.positions[0], map.positions[0]]})).toBe(false);
});

it('rechecks the complete cage after peer, speed, medium, hardware or capacity changes', () => {
  const p = structuredClone(project), original = records(), g = original.breakouts[0];
  const changes: ((map: CablePhysicalMap) => void)[] = [
    m => {m.breakouts[0].branches[1].peer.port = 'U1:other';},
    m => {m.breakouts[0].branches[0].cableTypeId = 'replaced';},
    m => {m.breakouts[0].branchGbps = 200;}, m => {m.breakouts[0].branchCount = 4;},
    m => {m.breakouts[0].modelId = 'changed-model';}, m => {m.breakouts[0].cage = 'wrong-socket';},
  ];
  for (const change of changes) {
    const map = structuredClone(original);
    change(map);
    map.positions[0].localM.z = 200;
    p.cablePhysicalMap = map;
    const review = cablePortReview(p, analysis, p.halls[0].id);
    expect(review.rejected.map(e => e.reason)).toEqual(['position-outside-equipment-or-stale','breakout-schedule-mismatch']);
    expect(g.branches.every(b => review.describe({equipmentId: g.equipmentId, port: b.port}).needsBreakout)).toBe(true);
  }
});
