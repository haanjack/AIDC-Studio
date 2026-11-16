import {expect,it} from 'vitest';
import {findCatalogItem,rackSlotMap} from '../../../packages/core/src/index.ts';
import {referenceServerSpec} from '../../web/src/viewer/assets/referenceServers.ts';
import {referenceRackCablePlan} from '../../web/src/viewer/assets/referenceRackCables.ts';
import {rackDetailModel} from '../../web/src/viewer/rackDetailModel.ts';
import {auditCableClearance,auditCableBends} from '../../../tools/quality/cable-clearance.ts';
import {auditMountingClearance} from '../../../tools/quality/rack-mounting-clearance.ts';

it.each(['liquid','air'] as const)('keeps representative %s cords clear of each other and cabinet, server, mounting, manager and coolant surfaces',cooling=>{
  const {item}=referenceServerSpec(cooling),before=JSON.stringify(item),plan=referenceRackCablePlan(item,findCatalogItem);
  const traces=plan.leads.map(l=>({key:l.jacket.key,rackId:l.group.rackId,radiusM:l.jacket.radiusM,path:l.path}));
  expect(plan.record.ports).toBe(traces.length);expect(new Set(traces.map(t=>t.key)).size).toBe(traces.length);
  expect(plan.record.managerOverflows+plan.record.serviceOverflows+plan.record.roofOverflows).toBe(0);
  expect(plan.record.unboundCollectors).toBe(traces.length);expect(plan.leads.every(l=>!l.group.connectedToRoute)).toBe(true);
  const clear=auditCableClearance(traces,{curveStepM:.0015,toleranceM:0});expect(clear.witnesses).toEqual([]);expect(clear.sampledSeparationPass).toBe(true);
  const bends=auditCableBends(traces);expect(bends.continuityPass).toBe(true);expect(bends.nonFiniteSamples).toBe(0);expect(bends.minimum!.insideRadiusM).toBeGreaterThan(0);
  const model=rackDetailModel(item,rackSlotMap(item,undefined,findCatalogItem),findCatalogItem,true);
  try{
    const parts=model.parts.filter(p=>/^(frame|shell|body-|server-mount-|mounting-|blanking-|manager|coolant-)/.test(p.geometry.userData.component??'')).map(p=>({name:p.geometry.userData.component,geometry:p.geometry}));
    expect(parts.some(p=>p.name==='manager')).toBe(true);
    const metal=auditMountingClearance(parts,traces);expect(metal.contacts).toEqual([]);expect(metal.sampledSeparationPass).toBe(true);
  }finally{for(const p of model.parts){p.geometry.dispose();for(const m of Array.isArray(p.material)?p.material:[p.material])m.dispose();}}
  expect(JSON.stringify(item)).toBe(before);
});
