import {describe,it,expect} from 'vitest';
import {analyzeProject,buildCableSchedule,buildSwitchUnits,createShowcaseProject,exportSpaceBundle,facilityPlacementReview,findCatalogItem,operationsInventory,summarizeCableSchedule,simulateOperations,validateSpaceBundle} from '../src/index.ts';
describe('MI355X fictional Kimi K3 campus',()=>{
 const p=createShowcaseProject(),a=analyzeProject(p),cables=buildCableSchedule(p,a);
 it('places exactly 140 MI355X DLC racks with explicit P/D pools and no unrelated training workload',()=>{
  const racks=p.equipment.filter(e=>e.catalogId==='amd-mi355x-dlc-8x');expect(racks).toHaveLength(140);
  expect(racks.filter(e=>e.hallId==='hall-prefill')).toHaveLength(100);expect(racks.filter(e=>e.hallId==='hall-decode')).toHaveLength(40);
  expect(a.summary.gpus).toBe(8960);expect(p.workloads).toHaveLength(1);expect(p.workloads[0].inference?.disaggregated).toBe(true);expect(a.workloads[0].details?.prefillReplicas).toBe(800);expect(a.workloads[0].details?.decodeReplicas).toBe(320);
  expect(a.workloads[0].servedRequestsPerSec).toBeCloseTo(70);expect(a.workloads[0].details?.calibrationApplied).toBe(0);
 });
 it('terminates every inter-hall trunk without rounding beyond host capacity and preserves a real expert cable',()=>{
  expect(a.summary.errors).toBe(0);expect(summarizeCableSchedule(cables,buildSwitchUnits(p,a))).toMatchObject({unresolvedEnds:0,overflowPorts:0});
  expect(a.network.cablePlan?.rows.filter(r=>r.state==='conflict')).toHaveLength(0);expect(p.network.cableEdits).toHaveLength(1);
  expect(cables.filter(r=>r.tier==='inter-hall').length).toBeGreaterThan(0);
 });
 it('loads complete support spaces and demonstrates storage reducing constrained IT energy',()=>{
  expect(validateSpaceBundle(exportSpaceBundle(p)).spaces).toHaveLength(8);
  expect(p.facilityPlacements).toHaveLength(19);expect(p.facilityEquipment).toHaveLength(7);expect(p.facilityEquipment!.filter(e=>e.catalogId==='network-rack-48u')).toHaveLength(4);expect(facilityPlacementReview(p,operationsInventory(p,a)).every(r=>!r.problems.length)).toBe(true);
  const [storage,noStorage]=p.operationsScenarios!.map(s=>simulateOperations(s));
  expect(storage.summary.curtailedITKWh).toBeLessThan(noStorage.summary.curtailedITKWh);expect(storage.summary.constrainedMinutes).toBeGreaterThan(0);
  expect(p.notes[0].body).toContain('not a measured optimum');expect(p.equipment.filter(e=>findCatalogItem(e.catalogId)?.asset?.glb?.includes('NVIDIA'))).toHaveLength(0);
 });
});
