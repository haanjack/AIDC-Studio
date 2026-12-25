import {bridgeGalleryLeg,clearsGalleryObstacles,galleryFeedProfile,singleRiseGalleryPaths} from '../../../packages/core/src/layout/galleryElevation.ts';
import {galleryPipeOpening,galleryWallPanels} from '../../../packages/core/src/layout/galleryEnclosure.ts';
import { heliosCapacityFixture } from '../../../packages/core/test/fixtures/heliosCapacity.ts';
import {expect,it} from 'vitest';
import * as THREE from 'three';
import {buildHallPipes,buildHydraulicGraph,cduLocalPorts,cduWorldPorts,createGpuExampleProject,createNvidiaReferenceProject,findCatalogItem,hydraulicSettings,rowGroupsFromEquipment,analyzeHydraulics,pipeOdM,TCS_PIPE_CLEARANCE_M,compareHeliosCduLayouts,withHeliosCduLayout,partitionWalls,shellPrims,type PipeRun} from '../../../packages/core/src/index.ts';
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
 for(const riser of net.runs.filter(r=>r.kind==='riser'||r.kind==='drop'))for(const other of net.runs.filter(r=>r.system!==riser.system)){
  expect(pipeSurfaceGap(riser,other),`${riser.id} / ${other.id}`).toBeGreaterThanOrEqual(TCS_PIPE_CLEARANCE_M.value-1e-5);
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

it('solves every Helios shared-header leg while the disconnected pump risers stay idle', () => {
 const project=createGpuExampleProject('helios-mi455x',1008);
 const hall=project.halls[0],offline=project.cooling.hydraulics!.offlineCduIds!;
 const cdus=project.equipment.filter(e=>findCatalogItem(e.catalogId)?.category==='cdu');
 const network=buildHallPipes(project,hall,rowGroupsFromEquipment(hall.id,project.equipment));
 const runs=new Map(network.runs.map(run=>[run.id,run]));
 const scenarios=[offline,...cdus.filter(cdu=>!offline.includes(cdu.id)).map(cdu=>[cdu.id])];
 for(const offlineCduIds of scenarios){
  const result=analyzeHydraulics(project,hall.id,{offlineCduIds});
  expect(result.converged).toBe(true);
  expect(result.maxMassResidualLpm).toBeLessThan(.001);
  expect(result.racks).toHaveLength(14);
  expect(result.racks.every(rack=>rack.flowLpm>=rack.requiredFlowLpm)).toBe(true);
  for(const pipe of result.pipes){
   const run=runs.get(pipe.runId);
   const idleRiser=run?.kind==='riser'&&offlineCduIds.includes(run.equipmentId!);
   if(run?.kind==='header')expect(pipe.segments.every(segment=>segment.flowLpm>.0001&&!segment.offlineCduConnection),pipe.runId).toBe(true);
   if(idleRiser){
    const [port]=run.points;
    const atPort=pipe.segments.find(segment=>[segment.a,segment.b].some(point=>
     Math.hypot(point.x-port.x,point.y-port.y,point.z-port.z)<1e-5));
    expect(atPort?.flowLpm,pipe.runId).toBeLessThan(.0001);
    expect(atPort?.offlineCduConnection,pipe.runId).toBe(true);
    expect(atPort?.status,pipe.runId).toBe('offline-cdu');
   }else if(run?.kind==='riser'){
    expect(pipe.segments.every(segment=>!segment.offlineCduConnection),pipe.runId).toBe(true);
    expect(pipe.segments.every(segment=>segment.status==='normal'),pipe.runId).toBe(true);
   }
  }
 }
});

it('routes each 6,912 GPU cooling zone as two separate clearance-checked trees', () => {
 const project=createGpuExampleProject('helios-mi455x',6912);
 const hall=project.halls[0];
 const {graph,network}=buildHydraulicGraph(project,hall.id,hydraulicSettings(project.cooling.hydraulics));
 const trunks=network.runs.filter(run=>run.part==='zone-trunk');
 expect(trunks).toHaveLength(16);
 expect(new Set(trunks.map(run=>run.loopId)).size).toBe(8);
 expect(trunks.every(run=>run.cduIds.length===4)).toBe(true);
 const supply=network.runs.filter(run=>run.system==='tcs-supply');
 const returns=network.runs.filter(run=>run.system==='tcs-return');
 for(const a of supply)for(const b of returns){
  expect(pipeSurfaceGap(a,b),`${a.id} / ${b.id}`).toBeGreaterThanOrEqual(TCS_PIPE_CLEARANCE_M.value-1e-5);
 }
 // Closing a pump does not remove a header path. Within each pipe circuit,
 // every new segment should extend a tree, with no same-circuit back edges.
 const parent=graph.nodes.map((_,index)=>index);
 const root=(index:number):number=>parent[index]===index?index:root(parent[index]);
 for(const edge of graph.edges.filter(edge=>edge.kind==='pipe')){
  const a=root(edge.from),b=root(edge.to);
  expect(a,`${edge.id} closes a same-circuit loop`).not.toBe(b);
  parent[a]=b;
 }
 const result=analyzeHydraulics(project,hall.id);
 expect(result.converged).toBe(true);
 expect(result.racks).toHaveLength(96);
 expect(result.racks.every(rack=>rack.flowLpm>=rack.requiredFlowLpm)).toBe(true);
},20000);

it('preserves cooling assignments when switching between central and perimeter CDU layouts', () => {
 const project=createGpuExampleProject('helios-mi455x',6912);
 const hallId=project.halls[0].id;
 const perimeter=withHeliosCduLayout(project,hallId,'perimeter');
 const units=perimeter.equipment.filter(unit=>unit.meta?.perimeter===true);
 expect(units).toHaveLength(32);
 expect(new Set(units.map(unit=>unit.meta?.coolingZone)).size).toBe(8);
 expect(perimeter.cooling).toEqual(project.cooling);
 expect(perimeter.equipment.filter(unit=>unit.meta?.perimeter!==true)).toEqual(
  project.equipment.filter(unit=>unit.meta?.headerRouting!=='zone-tree'),
 );
 expect(withHeliosCduLayout(perimeter,hallId,'central')).toEqual(project);
 const [central,outer]=compareHeliosCduLayouts(project,hallId);
 for(const comparison of [central,outer]){
  expect(comparison.verifies).toBe(true);
  expect(comparison.racks).toBe(96);
  expect(comparison.failoverCount).toBe(24);
  expect(comparison.minimumFailoverLpm).toBeGreaterThanOrEqual(comparison.requiredFlowLpm!);
  expect(comparison.minClearanceMm).toBeGreaterThanOrEqual(20-1e-5);
 }
 expect(outer.pipeM).toBeGreaterThan(central.pipeM!);
 expect(outer.farthestRouteM).toBeGreaterThan(central.farthestRouteM!);
 expect(outer.farthestRackDpKPa).toBeLessThan(central.farthestRackDpKPa!);
 expect(outer.minimumFailoverLpm).toBeLessThan(central.minimumFailoverLpm!);
 expect(analyzeHydraulics(perimeter,hallId).racks.every(rack=>rack.maxSupplyC===40)).toBe(true);
},20000);


it.each([72,216,1008,6912])('sizes and verifies a compact CDU bank with an enclosure for %s GPUs',gpu=>{
 const project=createGpuExampleProject('helios-mi455x',gpu),hall=project.halls[0];
 const comparison=compareHeliosCduLayouts(project,hall.id);
 const compact=comparison.find(row=>row.mode==='compact')!;
 const screened=comparison.find(row=>row.mode==='partitioned')!;
 for(const row of [compact,screened]){
  expect(row.verifies).toBe(true);
  expect(row.racks).toBe(gpu/72);
  expect(row.minClearanceMm).toBeGreaterThanOrEqual(20-1e-5);
  expect(row.minimumFailoverLpm).toBeGreaterThanOrEqual(row.requiredFlowLpm!);
  expect(row.totalM2).toBeLessThan(hall.width*hall.depth);
 }
 expect(screened.itM2).toBeLessThan(screened.totalM2!);
 const alternate=withHeliosCduLayout(project,hall.id,'partitioned'),smaller=alternate.halls[0];
 const dividers=partitionWalls(smaller,alternate.reservations,alternate.equipment);
 expect(dividers.length).toBeGreaterThan(0);
 expect(dividers.every(divider=>divider.height===smaller.clearHeight)).toBe(true);
 const galleries=alternate.reservations?.filter(r=>r.galleryBoundary)??[];
 expect(galleries).toHaveLength(dividers.length);
 expect(galleries.length).toBeGreaterThan(0);
 expect(galleries.every(({axis,rect,galleryBoundary})=>galleryBoundary==='front'&&
   (axis==='x'?rect.x===0&&rect.w===smaller.width:rect.y===0&&rect.d===smaller.depth))).toBe(true);
 const shell=shellPrims(smaller,alternate);
 expect(shell.some(prim=>prim.id.startsWith('door:cdu-gallery-door:'))).toBe(true);
 expect(shell.some(prim=>prim.meta?.cduDivider&&prim.a.z>0&&prim.b.z===smaller.clearHeight)).toBe(true);
 expect(withHeliosCduLayout(alternate,hall.id,'central')).toEqual(project);
},30000);

it('replaces end walls when reapplying a saved enclosed Helios layout', () => {
  const project=createGpuExampleProject('helios-mi455x',1008),hallId=project.halls[0].id;
  const straight=withHeliosCduLayout(project,hallId,'partitioned');
  const previous=structuredClone(straight);
  const front=previous.reservations!.find(wall=>wall.galleryBoundary==='front')!;
  const span=front.axis==='x'?'w':'d';
  front.rect={...front.rect,[front.axis]:1,[span]:front.rect[span]-2};
  previous.reservations!.push({...front,id:front.id.replace(/:front$/,':end-0'),galleryBoundary:'end'});
  expect(withHeliosCduLayout(previous,hallId,'partitioned')).toEqual(straight);
});

it('ends each 8,064 GPU hot aisle at the occupied racks when the CDUs move into enclosed galleries', () => {
  const project = createGpuExampleProject('helios-mi455x', 8064);
  const hallId = project.halls[0].id;
  const gallery = withHeliosCduLayout(project, hallId, 'partitioned');
  const original = new Map(project.containments.map(aisle => [aisle.id, aisle.rect]));
  expect(gallery.containments).toHaveLength(16);
  for (const aisle of gallery.containments) {
    expect(aisle.rect.w).toBeLessThan(original.get(aisle.id)!.w);
    expect(aisle.rect.d).toBe(original.get(aisle.id)!.d);
    expect(aisle.centralLayoutRect).toEqual(original.get(aisle.id));
  }
  expect(withHeliosCduLayout(gallery, hallId, 'partitioned')).toEqual(gallery);
  expect(withHeliosCduLayout(gallery, hallId, 'central')).toEqual(project);
});

it.each([4032, 6048])('distributes the %s-GPU CDU zones across both outer banks near their rack rows', gpu => {
  const project = createGpuExampleProject('helios-mi455x', gpu);
  const hallId = project.halls[0].id;
  const gallery = withHeliosCduLayout(project, hallId, 'partitioned');
  const cdus = gallery.equipment.filter(unit => findCatalogItem(unit.catalogId)?.category === 'cdu');
  const racks = gallery.equipment.filter(unit => findCatalogItem(unit.catalogId)?.category === 'gpu-rack');
  const rows = rowGroupsFromEquipment(hallId, racks);
  const north = cdus.filter(unit => unit.rotationDeg === 270);
  const south = cdus.filter(unit => unit.rotationDeg === 90);
  expect(north.length).toBe(cdus.length / 2);
  expect(south.length).toBe(cdus.length / 2);

  const zones = new Set(cdus.map(unit => unit.meta?.coolingZone));
  for (const zone of zones) {
    const units = cdus.filter(unit => unit.meta?.coolingZone === zone);
    expect(new Set(units.map(unit => unit.rotationDeg)).size).toBe(1);
    const pods = new Set(String(units[0].meta?.pods).split(','));
    const served = rows.filter(row => row.podId && pods.has(row.podId));
    const bankCenter = units.reduce((sum, unit) => sum + unit.position.x, 0) / units.length;
    expect(bankCenter).toBeGreaterThan(Math.min(...served.map(row => row.a0)));
    expect(bankCenter).toBeLessThan(Math.max(...served.map(row => row.a1)));
  }
  expect(withHeliosCduLayout(gallery, hallId, 'central')).toEqual(project);
});

it('cuts a pipe sleeve only at a straight crossing and models a solid lintel above the service door',()=>{
 const wall={x:0,y:4,w:8,d:.2};
 const a={x:2,y:3,z:3},b={x:2,y:5,z:3};
 const sleeve=galleryPipeOpening('x',wall,6,a,b,.2)!;
 expect(sleeve).toEqual({lo:1.8,hi:2.2,bottom:2.8,top:3.2});
 expect(galleryPipeOpening('x',wall,6,a,{...b,x:3},.2)).toBeUndefined();
 expect(galleryPipeOpening('x',wall,6,a,{...b,z:4},.2)).toBeUndefined();
 expect(galleryPipeOpening('x',wall,6,a,b,.2,{lo:1,hi:3,bottom:0,top:3})).toBeUndefined();
 const panels=galleryWallPanels({lo:0,hi:8,bottom:0,top:6},[sleeve,{lo:4,hi:5.2,bottom:0,top:2.4}]);
 expect(panels.filter(panel=>panel.lo===1.8)).toEqual([{lo:1.8,hi:2.2,bottom:0,top:2.8},{lo:1.8,hi:2.2,bottom:3.2,top:6}]);
 expect(panels.filter(panel=>panel.lo===4)).toEqual([{lo:4,hi:5.2,bottom:2.4,top:6}]);
});

it.each([1008,6912])('verifies the single-rise rule for the %s-GPU outer CDU bank',gpu=>{
 const project=createGpuExampleProject('helios-mi455x',gpu),hallId=project.halls[0].id;
 const chosen=compareHeliosCduLayouts(project,hallId,true).find(row=>row.mode==='partitioned')!;
 expect(chosen.verifies).toBe(true);
 expect(chosen.route?.feedProfile).toBe('single-transition');
 if(gpu===1008){
  expect(chosen.feedHeights?.return).toBeLessThan(3.2);
  expect(chosen.route?.rackReturnTier).toBe('above-first-tray');
  expect(chosen.feedBends).toBe(0);
  expect(chosen.pipeM).toBeLessThan(chosen.baselinePipeM!);
 }
 expect(chosen.minimumFailoverLpm).toBeGreaterThanOrEqual(chosen.requiredFlowLpm!);
 expect(chosen.minClearanceMm).toBeGreaterThanOrEqual(20-1e-5);
 const applied=withHeliosCduLayout(project,hallId,'partitioned');
 applied.halls[0].tcsZoneRouting=chosen.route;
 const {network}=buildHydraulicGraph(applied,hallId,hydraulicSettings(applied.cooling.hydraulics));
 const feeds=network.runs.filter(run=>run.id.includes(':gallery-feed'));
 expect(feeds.length).toBeGreaterThan(0);
 expect(feeds.every(feed=>galleryFeedProfile(feed.points).valid)).toBe(true);
 const actual=compareHeliosCduLayouts(applied,hallId).find(row=>row.mode==='partitioned')!;
 expect(actual.pipeM).toBeCloseTo(chosen.pipeM!,6);
 expect(actual.minimumFailoverLpm).toBeCloseTo(chosen.minimumFailoverLpm!,6);
 expect(withHeliosCduLayout(applied,hallId,'central')).toEqual(project);
},90000);

it('stays level below a high tray and bridges only the service crossing its bore',()=>{
 const from={x:0,y:0,z:2.6},to={x:10,y:0,z:2.6};
 const upper={min:{x:2,y:-.3,z:3.4},max:{x:2.5,y:.3,z:3.5}};
 const crossing={min:{x:6,y:-.3,z:2.6},max:{x:6.5,y:.3,z:2.7}};
 expect(bridgeGalleryLeg(from,to,[upper],.1)).toEqual([from,to]);
 const pipe=bridgeGalleryLeg(from,to,[upper,crossing],.1);
 expect(pipe.filter(p=>p.z>2.6)).toHaveLength(2);
 expect(pipe.filter(p=>p.z>2.6).every(p=>p.x>5&&p.x<7&&p.z<2.81)).toBe(true);
 expect(clearsGalleryObstacles(pipe,[upper,crossing],.1)).toBe(true);
});

it('makes a single 30° or 45° rise and rejects vertical jogs and descents',()=>{
 const a={x:0,y:0,z:2.6},b={x:4,y:0,z:2.6},c={x:4,y:6,z:2.6};
 const plan=[a,b,c];
 expect([...singleRiseGalleryPaths(plan,2.6,2.6)]).toEqual([plan]);
 const slopes=[...singleRiseGalleryPaths(plan,2.6,3.2)];
 expect(slopes).toHaveLength(8);
 expect(slopes.every(points=>galleryFeedProfile(points).valid)).toBe(true);
 expect(galleryFeedProfile([a,{...a,z:3.2},b]).valid).toBe(false);
 expect(galleryFeedProfile([a,{x:.6,y:0,z:3.2},{x:1.2,y:0,z:2.6},b]).valid).toBe(false);
 expect([...singleRiseGalleryPaths(plan,3.2,2.6)]).toEqual([]);
 const lowBox={min:{x:1.5,y:-.2,z:2.5},max:{x:1.9,y:.2,z:2.68}};
 const slope=[{...a,z:2.6},{x:2,y:0,z:3.7547}];
 expect(clearsGalleryObstacles(slope,[lowBox],.1)).toBe(true);
 expect(clearsGalleryObstacles([a,b],[lowBox],.1)).toBe(false);
});

it('can select a longer CDU feed when that removes verified maintenance obstructions',()=>{
 const project=createGpuExampleProject('helios-mi455x',1008),hallId=project.halls[0].id;
 const id='compact';
 const shortest=compareHeliosCduLayouts(project,hallId,true,'length').find(row=>row.mode===id)!;
 const accessible=compareHeliosCduLayouts(project,hallId,true,'aisle').find(row=>row.mode===id)!;
 expect(shortest.verifies).toBe(true);
 expect(shortest.access?.blocked.length).toBeGreaterThan(0);
 expect(accessible.verifies).toBe(true);
 expect(accessible.access?.total).toBe(shortest.access?.total);
 expect(accessible.access?.blocked).toEqual([]);
 expect(accessible.pipeM).toBeGreaterThan(shortest.pipeM!);
 expect(accessible.minimumFailoverLpm).toBeGreaterThanOrEqual(accessible.requiredFlowLpm!);
},30000);

it.each([72,144,288,576])('keeps GB300 socket elbows clear of the next rack at %i GPUs', count=>{
 const project=createGpuExampleProject('gb300-nvl72',count), hall=project.halls[0];
 const net=buildHallPipes(project,hall,rowGroupsFromEquipment(hall.id,project.equipment));
 const risers=net.runs.filter(r=>r.kind==='riser');
 expect(risers.length).toBeGreaterThan(0);
 for(const riser of risers){
  const unit=project.equipment.find(e=>e.id===riser.equipmentId)!;
  const item=findCatalogItem(unit.catalogId)!;
  const margin=pipeOdM(riser.dnMM)/2+TCS_PIPE_CLEARANCE_M.value;
  const angle=unit.rotationDeg*Math.PI/180;
  for(const p of riser.points){
   const along=(p.x-unit.position.x)*Math.cos(angle)+(p.y-unit.position.y)*Math.sin(angle);
   expect(Math.abs(along)+margin,riser.id).toBeLessThanOrEqual(item.dims.w/2+1e-5);
  }
  for(const other of net.runs.filter(r=>r.system!==riser.system))
   expect(pipeSurfaceGap(riser,other),riser.id+' / '+other.id).toBeGreaterThanOrEqual(TCS_PIPE_CLEARANCE_M.value-1e-5);
 }
 expect(analyzeHydraulics(project,hall.id).racks.every(r=>r.flowLpm>0)).toBe(true);
});
