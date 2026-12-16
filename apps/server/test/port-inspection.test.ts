import { expect, it } from 'vitest';
import { BoxGeometry, Group, InstancedMesh, Mesh, MeshBasicMaterial, Ray, Raycaster, Vector3, DoubleSide } from 'three';
import {
  analyzeEnergy, analyzeHydraulics, analyzeProject, buildHallPipes, createGpuExampleProject,
  findCatalogItem, rackCableGroups, rowGroupsFromEquipment,
} from '../../../packages/core/src/index.ts';
import { equipmentMatrix, planToThree } from '../../web/src/viewer/coords.ts';
import { fittedGb300Height } from '../../web/src/viewer/models.ts';
import { cduFlanges } from '../../web/src/viewer/assets/serviceEquipment.ts';
import { nativePortMap } from '../../web/src/viewer/assets/nativePorts.ts';
import { portableSceneSnapshot } from '../../web/src/viewer/assets/exportGlb.ts';
import { socketCollar } from '../../web/src/viewer/socketCollar.ts';
import { cduReading, cduSockets, hitCduSocket, hitRackSocket, rackInspection, rackLinks } from '../../web/src/viewer/portInspection.ts';

const project = createGpuExampleProject('vr-nvl72',72);
const analysis = analyzeProject(project);
const hall = project.halls[0];
const network = buildHallPipes(project,hall,rowGroupsFromEquipment(hall.id,project.equipment));
const sockets = cduSockets(project.equipment,network.runs);
const equipment = (category:string) => project.equipment.find(e=>findCatalogItem(e.catalogId)?.category===category)!;

it.each(['gpu-rack','storage-rack','cpu-rack','network-rack'])('picks the same %s socket as its cable at oblique incidence',category=>{
  const rack = equipment(category);
  const item = findCatalogItem(rack.catalogId)!;
  const { map, sockets } = rackInspection(rack,item,analysis);
  const links = rackLinks(project,analysis,rack.id,map);
  const socket = sockets.find(s=>s.lanes[0].role!=='oob'&&links.has(s.device.slot.uStart+':'+s.lanes[0].name))!;
  const lane=socket.lanes[0], link=links.get(socket.device.slot.uStart+':'+lane.name)![0];
  expect(lane.portGbps).toBeGreaterThan(0);
  expect(link.peer.equipmentId).not.toBe(rack.id);
  for(const rotationDeg of [0,90,180,270] as const){
    const rotated={...rack,rotationDeg,elevation:.08};
    const matrix=equipmentMatrix(rack.position.x,rack.position.y,rotationDeg,.08);
    const offset=new Vector3(.09,.07,socket.rear?.42:-.42);
    const ray=new Ray(socket.center.clone().add(offset),offset.negate().normalize()).applyMatrix4(matrix);
    expect(hitRackSocket(ray,rotated,sockets)).toBe(socket);
  }
  const group=rackCableGroups(project,analysis,hall.id,{detail:true,portsOnly:true,connectionKey:link.row.connectionKey})
    .groups.find(g=>g.rackId===rack.id)!;
  const point=group.socketPoint;
  const center=socket.center.clone().applyMatrix4(equipmentMatrix(rack.position.x,rack.position.y,rack.rotationDeg,rack.elevation));
  expect(center.distanceTo(planToThree(point.x,point.y,point.z))).toBeLessThan(.00001);
  const disabled={...analysis,network:{...analysis.network,cablePlan:{rows:[{...link.row,state:'disabled' as const}],baseline:[],topologyChanged:true}}};
  expect(rackLinks(project,disabled,rack.id,map).size).toBe(0);
});

it('matches GB300 NICs to the first and last SimReady trays in each stack and to the routed cable',()=>{
  const p=createGpuExampleProject('gb300-nvl72',72);
  const a=analyzeProject(p);
  const rack=p.equipment.find(e=>e.catalogId==='nvidia-gb300-nvl72')!;
  const item=findCatalogItem(rack.catalogId)!;
  const {map,sockets}=rackInspection(rack,item,a);
  const links=rackLinks(p,a,rack.id,map);
  // Sampled orthographic projection, 1 mm per pixel before fitting to catalog width.
  for(const [unit,row] of [[38,696],[29,1096],[18,1541],[11,1852]]){
    const nics=sockets.filter(s=>s.device.slot.uStart===unit&&s.lanes[0].role==='scale-out');
    expect(nics).toHaveLength(4);
    for(const [i,column] of [516,471,214,170].entries()){
      const point=nics[i].center;
      expect(Math.abs(point.x-(332.5-column)*item.dims.w/658)).toBeLessThan(.001);
      expect(Math.abs(point.y-fittedGb300Height(2.451-row/1000))).toBeLessThan(.002);
    }
    const link=links.get(unit+':be0')![0];
    const group=rackCableGroups(p,a,rack.hallId,{detail:true,portsOnly:true,connectionKey:link.row.connectionKey})
      .groups.find(g=>g.rackId===rack.id)!;
    const pos=group.socketPoint;
    const matrix=equipmentMatrix(rack.position.x,rack.position.y,rack.rotationDeg,rack.elevation);
    expect(nics[0].center.clone().applyMatrix4(matrix).distanceTo(planToThree(pos.x,pos.y,pos.z))).toBeLessThan(.00001);
  }
  expect(fittedGb300Height(0)).toBe(0);
  expect(fittedGb300Height(2.45)).toBe(2.45);
});

it('retains both logical peers of a Q3400 OSFP and leaves its insertion axis open',()=>{
  const rack=equipment('network-rack');
  const {map,sockets}=rackInspection(rack,findCatalogItem(rack.catalogId)!,analysis);
  const links=rackLinks(project,analysis,rack.id,map);
  const socket=sockets.find(s=>s.lanes.length===2&&s.lanes.every(l=>links.has(s.device.slot.uStart+':'+l.name)))!;
  expect(new Set(socket.lanes.map(l=>links.get(socket.device.slot.uStart+':'+l.name)![0].row.connectionKey)).size).toBe(2);
  const {widthM,heightM}=socket.lanes[0];
  const mesh=new Mesh(socketCollar(widthM,heightM),new MeshBasicMaterial({side:DoubleSide}));
  const ray=new Raycaster(new Vector3(0,0,-.02),new Vector3(0,0,1));
  expect(ray.intersectObject(mesh)).toHaveLength(0);
  ray.ray.origin.x=widthM/2-.0003;
  expect(ray.intersectObject(mesh).length).toBeGreaterThan(0);
  mesh.geometry.dispose();
  mesh.material.dispose();
});

it('registers the recessed manufacturer flanges and reads the selected CDU circuit once',()=>{
  const cdu=equipment('cdu');
  const parts=cduFlanges(findCatalogItem(cdu.catalogId)!,false);
  expect(parts).toHaveLength(1);
  const mesh=new Mesh(parts[0].geometry,parts[0].material);
  mesh.applyMatrix4(equipmentMatrix(cdu.position.x,cdu.position.y,cdu.rotationDeg,cdu.elevation));
  mesh.updateMatrixWorld();
  const hydraulic=analyzeHydraulics(project,hall.id);
  const energy=analyzeEnergy(project);
  const pump=hydraulic.pumps.find(p=>p.equipmentId===cdu.id)!;
  const metadata=nativePortMap(project,analysis,hall.id,network.runs,key=>key,hydraulic,energy);
  const native=metadata.get(cdu.id)!;
  expect(native.find(port=>port.text.includes('tcs-supply'))?.text).toContain(pump.flowLpm.toFixed(2)+' L/min');
  const rack=equipment('network-rack');
  expect(metadata.get(rack.id)?.some(port=>port.text.includes('P1 · 800 Gb/s')&&port.text.includes('P2 · 800 Gb/s'))).toBe(true);
  const group=new Group();
  const pick=new InstancedMesh(new BoxGeometry(.6,2,1),new MeshBasicMaterial(),2);
  pick.userData={pick:true,equipmentIds:[cdu.id,rack.id]};
  group.add(pick);
  for(const interior of [true,false]){
    const scene=portableSceneSnapshot(group,{},{interior,ports:metadata});
    expect(scene.root.getObjectByName('equipment-envelope-0')?.userData.aidcPorts).toEqual(interior?native:undefined);
    expect(scene.root.getObjectByName('equipment-envelope-1')?.userData.aidcPorts).toEqual(interior?metadata.get(rack.id):undefined);
    scene.dispose();
  }
  pick.geometry.dispose();
  pick.material.dispose();
  pick.dispose();
  const own=sockets.filter(s=>s.equipmentId===cdu.id);
  expect(own).toHaveLength(4);
  for(const socket of own){
    const ray=new Raycaster(socket.center.clone().add(new Vector3(0,.5,0)),new Vector3(0,-1,0));
    expect(hitCduSocket(ray.ray,cdu.id,sockets)).toBe(socket);
    ray.ray.origin.x+=.080;
    expect(ray.intersectObject(mesh)[0].point.y).toBeCloseTo(socket.center.y,5);
    expect(cduReading(socket,hall.id).flow).toBeUndefined();
    expect(cduReading(socket,'other',hydraulic,energy).flow).toBeUndefined();
    if(socket.port.circuit==='tcs'){
      expect(socket.pipes.length).toBeGreaterThan(0);
      expect(cduReading({...socket,pipes:[...socket.pipes,...socket.pipes]},hall.id,hydraulic).flow).toBe(pump.flowLpm);
      expect(cduReading(socket,hall.id,{...hydraulic,converged:false}).flow).toBeUndefined();
      const segment=hydraulic.pipes.find(p=>p.runId===socket.pipes[0].id)!.segments[0];
      expect((segment.b.z-segment.a.z)*segment.flowDirection!*(socket.port.direction==='supply'?1:-1)).toBeGreaterThan(0);
    }else{
      const circuit=energy.circuits.find(c=>c.kind==='fws'&&c.hallId===hall.id)!;
      const reading=cduReading(socket,hall.id,hydraulic,energy);
      expect(reading.flow).toBe(circuit.branches.find(b=>b.equipmentId===cdu.id)!.flowLpm);
      expect(reading.equivalent?.id).toBe(cdu.id+':'+socket.port.direction);
      expect(cduReading(socket,hall.id,hydraulic).flow).toBeUndefined();
    }
  }
  mesh.geometry.dispose();
  mesh.material.dispose();
});

it('matches dedicated roof outlets to individual solved hose branches and excludes other CDUs',()=>{
  const example=createGpuExampleProject('mi355x',512);
  const room=example.halls[0];
  const cdus=example.equipment.filter(e=>e.tag.endsWith('-CDU1'));
  const racks=example.equipment.filter(e=>/^SU01-[AB]-0[1-4]$/.test(e.tag));
  room.tcsRouting={mode:'direct-hose',rackCdus:Object.fromEntries(racks.map(r=>[r.id,cdus.find(c=>c.rowId===r.rowId)!.id]))};
  const net=buildHallPipes(example,room,rowGroupsFromEquipment(room.id,example.equipment));
  const result=analyzeHydraulics(example,room.id);
  const hoses=cduSockets(example.equipment,net.runs).filter(s=>s.hose);
  expect(hoses).toHaveLength(16);
  for(const s of hoses){
    const flow=result.pipes.find(p=>p.runId===s.hose!.id)!.flowLpm;
    expect(s.pipes).toHaveLength(1);
    expect(cduReading(s,room.id,result).flow).toBe(flow);
    expect(flow).toBeLessThan(result.pumps.find(p=>p.equipmentId===s.equipmentId)!.flowLpm);
    expect(hitCduSocket(new Ray(s.center.clone().add(new Vector3(0,.6,0)),new Vector3(0,-1,0)),s.equipmentId,hoses)).toBe(s);
  }
});
