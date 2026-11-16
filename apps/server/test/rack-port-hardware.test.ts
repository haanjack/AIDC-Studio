import {expect,it} from 'vitest';
import * as THREE from 'three';
import {createShowcaseProject,analyzeProject,findCatalogItem,rackCableGroups,cableViewRows,cableTermination,type CableType} from '../../../packages/core/src/index.ts';
import {buildRackPortHardware,portHardwareInstances,disposePortHardware} from '../../web/src/viewer/rackPortHardware.ts';
import {buildRackCableGeometry} from '../../web/src/viewer/rackCableGeometry.ts';
import {cablePlugGeometry} from '../../web/src/viewer/cablePlugGeometry.ts';

const project=createShowcaseProject({nodesPerRack:4}),rack=project.equipment.find(e=>e.catalogId==='amd-mi355x-dlc-4x')!;
project.equipment=project.equipment.filter(e=>e.id===rack.id||e.hallId===rack.hallId&&findCatalogItem(e.catalogId)?.category==='network-rack');
project.network.cableEdits=[];
const optic:CableType={id:'test-optic-mpo',kind:'mmf',name:'400G SR4 MPO',gbps:400,maxReachM:100,minReachM:0,cableUSD:1,cableUSDPerM:1,transceiverUSD:1,transceiverW:1,latencyNsPerM:5,source:'estimate'};
project.cableExtensions=[...(project.cableExtensions??[]),optic];
const analysis=analyzeProject(project);
analysis.network.cablePlan={rows:cableViewRows(project,analysis).map(row=>row.fabricKey==='scale-out'?{...row,cableTypeId:optic.id}:row),baseline:[],topologyChanged:false};
const groups=rackCableGroups(project,analysis,rack.hallId,{detail:true}).groups;
const base=groups.find(g=>g.rackId===rack.id&&g.termination.attachment==='optic')!;

it('builds optical modules for the cable overview without a selected rack',()=>{
  const before=JSON.stringify(project),hardware=buildRackPortHardware(project,analysis,rack.hallId);
  expect(hardware.opticalModules).toBeGreaterThanOrEqual(4*8);
  const ports=rackCableGroups(project,analysis,rack.hallId,{detail:true,portsOnly:true}).groups;
  expect(ports.map(g=>({rackId:g.rackId,port:g.port,socketPoint:g.socketPoint,termination:g.termination}))).toEqual(groups.map(g=>({rackId:g.rackId,port:g.port,socketPoint:g.socketPoint,termination:g.termination})));
  expect(hardware.batches.some(b=>b.kind==='metal')).toBe(true);expect(hardware.batches.some(b=>b.kind==='optic')).toBe(true);
  for(const batch of hardware.batches){expect(batch.count).toBeGreaterThan(0);expect(batch.matrices.length).toBe(batch.count*16);expect([...batch.matrices,...batch.geometry.attributes.position.array].every(Number.isFinite)).toBe(true);}
  expect(JSON.stringify(project)).toBe(before);disposePortHardware(hardware.batches);
});

it('keeps detailed routing tubes while avoiding duplicate module geometry in the cable layer',()=>{
  const wires=buildRackCableGeometry(project,analysis,rack.hallId,[rack.id],undefined,{includePortHardware:false});
  const refined=buildRackCableGeometry(project,analysis,rack.hallId,[rack.id],undefined,{includePortHardware:false,detailed:true});
  expect(refined.groups).toEqual(wires.groups);expect(refined.supports?.record).toEqual(wires.supports?.record);
  expect([...refined.jackets!.values()].map(j=>[j.key,j.radiusM])).toEqual([...wires.jackets!.values()].map(j=>[j.key,j.radiusM]));
  for(const bucket of wires.buckets)if(bucket.tubes)expect(refined.buckets.find(b=>b.id===bucket.id)!.tubes!.index!.count).toBe(bucket.tubes.index!.count*2);
  expect(wires.groups.some(g=>g.termination.attachment==='optic')).toBe(true);expect(wires.collars).toBeNull();expect(wires.optics).toBeNull();expect(wires.copper).toBeNull();expect(wires.contacts).toBeNull();expect(wires.sockets).toBeNull();
  expect(wires.connectorLines).toHaveLength(0);
  expect(wires.buckets.some(b=>b.tubes)).toBe(true);expect(wires.buckets.every(b=>!b.boots)).toBe(true);
  wires.buckets.forEach(b=>b.tubes?.dispose());wires.supports?.parts.forEach(p=>p.geometry.dispose());
  refined.buckets.forEach(b=>b.tubes?.dispose());refined.supports?.parts.forEach(p=>p.geometry.dispose());
});

it('places shared module templates at the exact socket and orientation used by detailed plugs',()=>{
  for(const rotationDeg of [0,90,180,270]) {
    const group={...base,rotationDeg,socketPoint:{x:3.4,y:9.1,z:1.6}},hardware=portHardwareInstances([group],project.network.scaleOut.fabric),direct=cablePlugGeometry(group);
    for(const batch of hardware.batches) {
      batch.geometry.computeBoundingBox();const actual=batch.geometry.boundingBox!.clone().applyMatrix4(new THREE.Matrix4().fromArray(batch.matrices));
      const expected=new THREE.Box3();for(const geometry of direct[batch.kind]){geometry.computeBoundingBox();expected.union(geometry.boundingBox!);}
      for(const side of ['min','max'] as const)for(const axis of ['x','y','z'] as const)expect(actual[side][axis]).toBeCloseTo(expected[side][axis],4);
    }
    disposePortHardware(hardware.batches);Object.values(direct).flat().forEach(g=>g.dispose());
  }
});

it('shares geometry across a thousand ports and counts a breakout cage once',()=>{
  const one=portHardwareInstances([base],project.network.scaleOut.fabric),many=portHardwareInstances(Array.from({length:1000},(_,i)=>({...base,socketPoint:{...base.socketPoint,x:i*.04}})),project.network.scaleOut.fabric);
  expect(many.opticalModules).toBe(1000);expect(many.batches.length).toBe(one.batches.length);
  expect(many.batches.reduce((n,b)=>n+b.geometry.attributes.position.count,0)).toBe(one.batches.reduce((n,b)=>n+b.geometry.attributes.position.count,0));
  const duplicate=portHardwareInstances([base,{...base,port:'second-logical-lane',termination:{...base.termination,logicalLanes:2}}],project.network.scaleOut.fabric);
  expect(duplicate.endpoints).toBe(1);expect(duplicate.opticalModules).toBe(1);
  for(const result of [one,many,duplicate])disposePortHardware(result.batches);
});

it('does not invent a transceiver for an unknown medium or treat an integrated AOC as a detachable optic',()=>{
  const unknown=portHardwareInstances([{...base,termination:{...base.termination,attachment:'unknown'}}],project.network.scaleOut.fabric);
  expect(unknown.endpoints).toBe(0);expect(unknown.unknown).toBe(1);expect(unknown.batches).toHaveLength(0);
  const aoc=portHardwareInstances([{...base,termination:cableTermination({name:'be0',role:'scale-out',form:'osfp',x:0,z:0,widthM:.025,heightM:.015,basis:'generic'},{...optic,id:'test-aoc',kind:'aoc',name:'AOC'})}],project.network.scaleOut.fabric);
  expect(aoc.endpoints).toBe(1);expect(aoc.opticalModules).toBe(0);expect(aoc.batches.some(b=>b.kind==='metal')).toBe(true);expect(aoc.batches.some(b=>b.kind==='optic')).toBe(false);disposePortHardware(aoc.batches);
});


it('uses the same selected connection scope as the visible cable leads',()=>{
  const row=analysis.network.cablePlan!.rows.find(r=>r.fabricKey==='scale-out')!;
  const options={connectionKey:row.connectionKey,rackIds:[rack.id]};
  const visible=rackCableGroups(project,analysis,rack.hallId,{...options,detail:true,limit:1024,portsOnly:true});
  const expected=portHardwareInstances(visible.groups,project.network.scaleOut.fabric);
  const actual=buildRackPortHardware(project,analysis,rack.hallId,options);
  expect(actual.endpoints).toBe(expected.endpoints);expect(actual.endpoints).toBeGreaterThan(0);
  expect(actual.opticalModules).toBe(expected.opticalModules);
  expect(actual.endpoints).toBeLessThan(groups.length);
  disposePortHardware(actual.batches);disposePortHardware(expected.batches);
});
