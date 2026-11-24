import { heliosCapacityFixture } from '../../../packages/core/test/fixtures/heliosCapacity.ts';
import {expect,it} from 'vitest';
import * as THREE from 'three';
import {buildHallPipes,buildHydraulicGraph,cduLocalPorts,cduWorldPorts,createGpuExampleProject,createNvidiaReferenceProject,findCatalogItem,hydraulicSettings,rowGroupsFromEquipment,analyzeHydraulics,pipeOdM,type PipeRun} from '../../../packages/core/src/index.ts';
import {primaryCircuit} from '../../../packages/core/src/energy/primary.ts';
import {energySettings} from '../../../packages/core/src/energy/settings.ts';
import {serviceEquipmentModel} from '../../web/src/viewer/assets/serviceEquipment.ts';
import {equipmentMatrix,threeToPlan} from '../../web/src/viewer/coords.ts';
import {cableSegmentDistanceSquared} from '../../web/src/viewer/cablePathClearance.ts';

function pipeSurfaceGap(a: PipeRun, b: PipeRun) {
 const vector=(p: (typeof a.points)[number])=>new THREE.Vector3(p.x,p.y,p.z);
 let distanceSquared=Infinity;
 for(let i=1;i<a.points.length;i++)for(let j=1;j<b.points.length;j++){
  const distance=cableSegmentDistanceSquared(vector(a.points[i-1]),vector(a.points[i]),vector(b.points[j-1]),vector(b.points[j]));
  distanceSquared=Math.min(distanceSquared,distance.distanceSquared);
 }
 return Math.sqrt(distanceSquared)-(pipeOdM(a.dnMM)+pipeOdM(b.dnMM))/2;
}

it.each([false,true])('rendered CDU sockets match the piping contract at every rotation (detail=%s)',detailed=>{
 const project=heliosCapacityFixture(),cdu=project.equipment.find(e=>findCatalogItem(e.catalogId)?.category==='cdu')!,item=findCatalogItem(cdu.catalogId)!;
 const model=serviceEquipmentModel('cdu',item.dims,detailed),local=cduLocalPorts(item.dims);
 try{
  expect(local.filter(p=>p.circuit==='tcs')).toHaveLength(2);expect(local.filter(p=>p.circuit==='fws').every(p=>p.capped)).toBe(true);
  for(const rotationDeg of [0,90,180,270] as const){
   const e={...cdu,rotationDeg,elevation:.25},matrix=equipmentMatrix(e.position.x,e.position.y,e.rotationDeg,e.elevation);
   for(const port of cduWorldPorts(e,item.dims)){
    const part=model.parts.find(p=>p.geometry.userData.component===(port.circuit==='fws'?'fws-ports':port.id))!;expect(part).toBeTruthy();
    const localPort=local.find(p=>p.id===port.id)!,mesh=new THREE.Mesh(part.geometry,part.material),ray=new THREE.Raycaster(new THREE.Vector3(localPort.tip.x,localPort.tip.z+.1,-localPort.tip.y),new THREE.Vector3(0,-1,0));mesh.updateMatrixWorld();
    const hits=ray.intersectObject(mesh);expect(hits.length).toBeGreaterThan(0);const tip=hits[0].point.clone();if(port.capped)tip.y-=.014;tip.applyMatrix4(matrix);const actual=threeToPlan(tip);
    expect(actual.x).toBeCloseTo(port.tip.x,5);expect(actual.y).toBeCloseTo(port.tip.y,5);expect(actual.z).toBeCloseTo(port.tip.z,5);
   }
  }
 }finally{for(const p of model.parts){p.geometry.dispose();for(const m of Array.isArray(p.material)?p.material:[p.material])m.dispose();}}
});

it.each([864,3456,1008] as const)('%i GPU: each CDU is connected from its rendered TCS ports through to the header and solver',count=>{
 const project=count===1008?createGpuExampleProject('helios-mi455x',count):heliosCapacityFixture(count);
 const hall=project.halls[0],net=buildHallPipes(project,hall,rowGroupsFromEquipment(hall.id,project.equipment)),{graph}=buildHydraulicGraph(project,hall.id,hydraulicSettings());
 const cdus=project.equipment.filter(e=>findCatalogItem(e.catalogId)?.category==='cdu');
 for(const cdu of cdus){const ports=cduWorldPorts(cdu,findCatalogItem(cdu.catalogId)!.dims),pump=graph.edges.find(e=>e.kind==='pump'&&e.equipmentId===cdu.id)!;expect(pump).toBeTruthy();
  for(const port of ports.filter(p=>p.circuit==='tcs')){
   const run=net.runs.find(r=>r.kind==='riser'&&r.cduIds.includes(cdu.id)&&r.system===port.id)!;
   expect(run.points[0]).toEqual(port.tip);
   expect(net.runs.some(link=>link.part==='link'&&link.cduIds.includes(cdu.id)&&link.system===port.id&&JSON.stringify(link.points[0])===JSON.stringify(run.points.at(-1)))).toBe(true);
   expect(graph.nodes[port.direction==='supply'?pump.to:pump.from].position).toEqual(port.tip);
  }
  const tcsNodes=[graph.nodes[pump.from].position,graph.nodes[pump.to].position];
  expect(ports.filter(p=>p.circuit==='fws').some(p=>tcsNodes.some(n=>JSON.stringify(n)===JSON.stringify(p.tip)))).toBe(false);
 }
 for(const riser of net.runs.filter(r=>r.kind==='riser'))for(const other of net.runs.filter(r=>r.system!==riser.system)){
  expect(pipeSurfaceGap(riser,other),`${riser.id} / ${other.id}`).toBeGreaterThanOrEqual(.02-1e-5);
 }
 const result=analyzeHydraulics(project,hall.id);expect(result.converged).toBe(true);expect(result.racks.every(r=>r.flowLpm>0)).toBe(true);expect(result.maxMassResidualLpm).toBeLessThan(.005);
});

it.each([0,90,180,270] as const)('preserves port/header continuity with CDU rotation %i and a raised base',rotationDeg=>{
 const project=heliosCapacityFixture(),hall=project.halls[0],cdu=project.equipment.find(e=>findCatalogItem(e.catalogId)?.category==='cdu')!;cdu.rotationDeg=rotationDeg;cdu.elevation=.25;
 const net=buildHallPipes(project,hall,rowGroupsFromEquipment(hall.id,project.equipment));
 for(const port of cduWorldPorts(cdu,findCatalogItem(cdu.catalogId)!.dims).filter(p=>p.circuit==='tcs')){
  const run=net.runs.find(r=>r.kind==='riser'&&r.cduIds.includes(cdu.id)&&r.system===port.id)!;
  expect(run.points[0]).toEqual(port.tip);expect(run.points.every(p=>Number.isFinite(p.x+p.y+p.z))).toBe(true);
  expect(net.runs.some(r=>r.part==='link'&&r.cduIds.includes(cdu.id)&&r.system===port.id&&JSON.stringify(r.points[0])===JSON.stringify(run.points.at(-1)))).toBe(true);
 }
});

it('does not bridge a clipped connection: the affected CDU has zero flow while its peer can circulate',()=>{
 const project=heliosCapacityFixture(),hall=project.halls[0],cdu=project.equipment.find(e=>findCatalogItem(e.catalogId)?.category==='cdu')!,port=cduWorldPorts(cdu,findCatalogItem(cdu.catalogId)!.dims).find(p=>p.id==='tcs-supply')!;
 hall.keepouts.push({id:'blocked-port',kind:'column',rect:{x:port.tip.x-.015,y:port.tip.y-.015,w:.03,d:.03},label:'Blocked CDU port'});
 const {graph}=buildHydraulicGraph(project,hall.id,hydraulicSettings());
 const pump=graph.edges.find(e=>e.kind==='pump'&&e.equipmentId===cdu.id)!;
 expect(graph.nodes[pump.to].position).toEqual(port.tip);
 const result=analyzeHydraulics(project,hall.id);expect(result.converged).toBe(true);
 expect(result.pumps.find(p=>p.equipmentId===cdu.id)!.flowLpm).toBeLessThan(.005);
 expect(result.totalFlowLpm).toBeGreaterThan(0);
});

it.each([0,90,180,270] as const)('ties the XDU2300 TCS and FWS circuits to the vendor flanges at rotation %i', rotationDeg => {
 const project=createGpuExampleProject('gb300-nvl72',144),hall=project.halls[0];
 const cdu=project.equipment.find(e=>e.catalogId==='vertiv-xdu2300')!;
 cdu.rotationDeg=rotationDeg;
 cdu.elevation=.08;
 const item=findCatalogItem(cdu.catalogId)!;
 const ports=cduWorldPorts(cdu,item.dims,item.cdu!.pipeConnections);
 expect(ports.every(port=>!port.capped && port.radiusM===.0762)).toBe(true);
 expect(new Set(ports.map(port=>JSON.stringify(port.tip))).size).toBe(4);
 const net=buildHallPipes(project,hall,rowGroupsFromEquipment(hall.id,project.equipment));
 const {graph}=buildHydraulicGraph(project,hall.id,hydraulicSettings());
 const pump=graph.edges.find(edge=>edge.kind==='pump'&&edge.equipmentId===cdu.id)!;
 expect(pump).toMatchObject({referenceFlowLpm:3400,referenceDpKPa:320});
 const primary=primaryCircuit(project,hall.id,'fws',energySettings(project),[cdu]);
 const hx=primary.graph.edges.find(edge=>edge.kind==='heat-exchanger')!;
 for(const port of ports){
  if(port.circuit==='tcs'){
   const run=net.runs.find(r=>r.kind==='riser'&&r.equipmentId===cdu.id&&r.system===port.id)!;
   expect(run.points[0]).toEqual(port.tip);
   expect(net.runs.some(r=>r.part==='link'&&r.cduIds.includes(cdu.id)&&r.system===port.id&&JSON.stringify(r.points[0])===JSON.stringify(run.points.at(-1)))).toBe(true);
   expect(graph.nodes[port.direction==='supply'?pump.to:pump.from].position).toEqual(port.tip);
  }else{
   expect(primary.graph.nodes[port.direction==='supply'?hx.from:hx.to].position).toEqual(port.tip);
  }
 }
 expect(primary.solution.converged).toBe(true);
 expect(primary.flowLpm).toBeGreaterThan(0);
});

it.each([
 ['144-GPU example',()=>createGpuExampleProject('gb300-nvl72',144)],
 ['GB300 reference cluster',()=>createNvidiaReferenceProject().project],
] as const)('clears the opposite pipe circuit around the XDU2300 risers in the %s', (_,createProject) => {
 const project=createProject(),hall=project.halls[0];
 const net=buildHallPipes(project,hall,rowGroupsFromEquipment(hall.id,project.equipment));
 const risers=net.runs.filter(r=>r.kind==='riser' && project.equipment.some(e=>e.id===r.equipmentId&&e.catalogId==='vertiv-xdu2300'));
 expect(risers.length).toBeGreaterThan(0);
 for(const riser of risers)for(const other of net.runs.filter(r=>r.system!==riser.system)){
  expect(pipeSurfaceGap(riser,other),`${riser.id} / ${other.id}`).toBeGreaterThanOrEqual(.02-1e-5);
 }
 const result=analyzeHydraulics(project,hall.id);
 expect(result.converged).toBe(true);
 expect(result.pumps.every(pump=>pump.flowLpm>0)).toBe(true);
});
