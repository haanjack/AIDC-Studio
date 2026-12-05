import { expect, it } from 'vitest';
import { analyzeProject, cableJacket, createGpuExampleProject, createReferenceProject, duplicateHall, exportLayoutJson, normalizeCableColorCodes, rackCableGroups, resolveCableColorCodes, resolveCatalog, setCableColorCode, UNSPECIFIED_CABLE_JACKET, upgradeProject } from '../../../packages/core/src/index.ts';
import { cableAppearance, cableVisualKind } from '../../web/src/viewer/cableAppearance.ts';

function fixture() { return createReferenceProject({ pods: 1, racksPerRow: 1, calibrate: false }).project; }

it('inherits project conventions by field while keeping hall overrides independent', () => {
  const p = fixture(), hallId = p.halls[0].id;
  p.halls.push({ ...structuredClone(p.halls[0]), id: 'second', name: 'Second' });
  setCableColorCode(p, null, 'oob', { color: '#aabbcc', meaning: 'Management' });
  setCableColorCode(p, hallId, 'oob', { color: '#123456' });
  expect(resolveCableColorCodes(p, hallId).oob).toEqual({ color: '#123456', meaning: 'Management' });
  expect(resolveCableColorCodes(p, 'second').oob).toEqual({ color: '#aabbcc', meaning: 'Management' });
  setCableColorCode(p, null, 'oob', { color: '#ff0000', meaning: 'Control' });
  expect(resolveCableColorCodes(p, hallId).oob).toEqual({ color: '#123456', meaning: 'Control' });
  setCableColorCode(p, hallId, 'oob', { meaning: '' });
  expect(resolveCableColorCodes(p, hallId).oob).toEqual({ color: '#ff0000', meaning: '' });
  setCableColorCode(p, hallId, 'oob', undefined);
  expect(p.halls[0].cableColorCodes).toBeUndefined();
  expect(resolveCableColorCodes(p, hallId).oob).toEqual(resolveCableColorCodes(p, 'second').oob);
  expect(() => setCableColorCode(p, 'missing', 'oob', { color: '#ffffff' })).toThrow('Unknown data hall');
});

it('normalizes invalid imported display data without changing physical semantics', () => {
  expect(normalizeCableColorCodes({ oob: { color: 'url(evil)', meaning: '  a\n b  ' }, roce: { color: '#ABCDEF' }, ethernet: { color: '#123' }, storage: null, unknown: { color: '#ffffff' } })).toEqual({ oob: { meaning: 'a  b' }, roce: { color: '#abcdef' } });
  expect(normalizeCableColorCodes([])).toEqual({});
  expect(normalizeCableColorCodes({ ib: { meaning: 'x'.repeat(100) } }).ib?.meaning).toHaveLength(80);
  const p = fixture(), before = analyzeProject(p);
  setCableColorCode(p, null, 'roce', { color: '#e63946', meaning: 'Customer compute' });
  setCableColorCode(p, p.halls[0].id, 'ethernet', { color: '#ffe100', meaning: 'Front-end' });
  expect({ ...analyzeProject(p), generatedAt: '' }).toEqual({ ...before, generatedAt: '' });
});

it('preserves conventions through JSON/upgrade, hall duplication and renderer-neutral export', () => {
  const p = fixture(), hallId = p.halls[0].id;
  setCableColorCode(p, null, 'storage', { color: '#00ffcc', meaning: 'Storage fabric' });
  setCableColorCode(p, hallId, 'storage', { color: '#a020f0', meaning: 'Hall A storage' });
  const restored = upgradeProject(JSON.parse(JSON.stringify(p)));
  expect(restored.cableColorCodes).toEqual(p.cableColorCodes);
  expect(restored.halls[0].cableColorCodes).toEqual(p.halls[0].cableColorCodes);
  const duplicate = duplicateHall(restored, hallId, { withLayout: false });
  expect(resolveCableColorCodes(duplicate.project, duplicate.hallId).storage).toEqual(resolveCableColorCodes(p, hallId).storage);
  const layout = JSON.parse(exportLayoutJson(restored));
  expect(layout.halls[0].cableColorCodes).toEqual(resolveCableColorCodes(p, hallId));
  expect(cableAppearance(p, hallId).storage).toMatchObject(layout.halls[0].cableColorCodes.storage);
});

it('uses representative aqua for Helios AOC and honors a catalog color override', () => {
  const project=createGpuExampleProject('helios-mi455x',1008), hallId=project.halls[0].id;
  const types=resolveCatalog(project).cables;
  const mmf=types.get('mmf-400-sr4')!;
  const smf=types.get('smf-400-dr4')!;
  const aoc=types.get('aoc-400')!;
  expect(cableJacket(mmf)).toMatchObject({fiberGrade:'OM4',color:'#55c8c5',basis:'indoor-fiber'});
  expect(cableJacket(smf)).toMatchObject({color:'#ffda28',basis:'indoor-fiber'});
  expect(cableJacket(aoc)).toMatchObject({medium:'aoc',color:'#55c8c5',basis:'catalog'});
  expect(cableJacket(types.get('aoc-100'))).toMatchObject({medium:'aoc',color:'#55c8c5',basis:'catalog'});
  expect(cableJacket({...aoc,jacketColor:undefined})).toEqual({medium:'aoc',color:UNSPECIFIED_CABLE_JACKET,basis:'unspecified'});
  expect(cableJacket({...mmf,name:'Custom',fiberGrade:'OM5'})).toMatchObject({color:'#a6ce39'});
  expect(cableJacket({...mmf,jacketColor:'#A04ABD'})).toMatchObject({color:'#a04abd',basis:'catalog'});
  expect(cableJacket({...mmf,jacketColor:'arbitrary'})).toEqual(cableJacket(mmf));

  setCableColorCode(project,hallId,'roce',{color:'#ff66aa'});
  project.cableExtensions=[{...aoc,jacketColor:'#2a3643'}];
  const analysis=analyzeProject(project);
  const runs=analysis.network.cableRuns.filter(run=>cableVisualKind(run.fabric,run.fabricKey,project.network.scaleOut.fabric)==='roce');
  expect(new Set(runs.map(run=>run.cableTypeId))).toEqual(new Set([aoc.id,mmf.id]));
  const fiberRun=runs.find(run=>run.cableTypeId===mmf.id)!;
  const rackIds=[fiberRun.fromId,fiberRun.toId];
  const {groups}=rackCableGroups(project,analysis,hallId,{rackIds,detail:true,portsOnly:true});
  const colors=new Set(groups.filter(group=>group.fabricKey==='scale-out').map(group=>group.jacket?.color));
  expect(colors).toEqual(new Set(['#55c8c5','#2a3643']));
  expect(cableAppearance(project,hallId).roce.color).toBe('#ff66aa');
});

it('preserves the explicit network purpose when multiple networks use Ethernet or RDMA', () => {
  expect(cableVisualKind('Ethernet 800G','scale-out')).toBe('roce');
  expect(cableVisualKind('Ethernet 400G · storage and management','frontend')).toBe('ethernet');
  expect(cableVisualKind('RoCEv2','storage')).toBe('storage');
  expect(cableVisualKind('InfiniBand XDR','scale-out')).toBe('ib');
  expect(cableVisualKind('Storage InfiniBand','storage')).toBe('storage');
});
