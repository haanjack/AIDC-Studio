import {expect,it} from 'vitest';
import * as THREE from 'three';
import {COOLANT_EXTERIOR,findCatalogItem,hybridGpuCoolantPorts,hybridGpuRegions,rackCoolantExterior,rackCoolantSocket,rackDeviceLayout} from '../../../packages/core/src/index.ts';
import {referenceServerSpec} from '../../web/src/viewer/assets/referenceServers.ts';
import {coolantHoseCurve,rackCoolantModel} from '../../web/src/viewer/rackCoolantModel.ts';
import {equipmentMatrix} from '../../web/src/viewer/coords.ts';
import {portableSceneSnapshot} from '../../web/src/viewer/assets/exportGlb.ts';

const three=(p:{x:number;y:number;z:number})=>new THREE.Vector3(p.x,p.z,-p.y);

it.each(['liquid','air'] as const)('adds external service hardware only to supported liquid GPU drawers (%s)',cooling=>{
  const {item,map}=referenceServerSpec(cooling),before=JSON.stringify({item,map});
  const devices=rackDeviceLayout(item,map,findCatalogItem).devices,exterior=rackCoolantExterior(item,devices,findCatalogItem);
  expect(exterior.hoses).toHaveLength(cooling==='liquid'?16:0);
  expect(exterior.manifolds).toHaveLength(cooling==='liquid'?2:0);
  expect(exterior.manifolds.every(m=>m.upstream==='unbound')).toBe(true);
  expect(JSON.stringify({item,map})).toBe(before);
  if(cooling==='air')expect(hybridGpuCoolantPorts(devices.find(d=>d.kind==='server')!,'air')).toEqual([]);
});

it('does not attach DLC hoses to an air drawer when its rack uses a rear-door liquid loop',()=>{
 const {item,map}=referenceServerSpec('air'),rack={...item,cooling:{...item.cooling!,liquidFraction:.95}},devices=rackDeviceLayout(rack,map,findCatalogItem).devices;
 expect(rackCoolantExterior(rack,devices,findCatalogItem)).toMatchObject({manifolds:[],hoses:[]});
});

it('mates both ends axially at the common coupling coordinates, preserving GPU/NIC/host separation and manager clearance',()=>{
  const {item,map}=referenceServerSpec('liquid'),devices=rackDeviceLayout(item,map,findCatalogItem).devices;
  const exterior=rackCoolantExterior(item,devices,findCatalogItem);
  const managers:THREE.Box3[]=[];
  const box=(x:number,y:number,z:number,w:number,h:number,d:number)=>new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(x,y,z),new THREE.Vector3(w,h,d));
  for(const side of [-1,1])for(const face of [-1,1]){
    const x=side*(item.dims.w/2-.0295),z=face*(item.dims.d/2-.12);
    managers.push(box(x,item.dims.h/2,z,.012,item.dims.h-.18,.02));
    for(let y=.18;y<item.dims.h-.08;y+=.18)managers.push(box(x,y,z,.025,.012,.055));
  }
  for(const manifold of exterior.manifolds){
    expect(manifold.y).toBeLessThan(0);
    expect(Math.abs(manifold.y)+manifold.radiusM).toBeLessThan(item.dims.d/2);
    for(let i=0;i<=100;i++){
      const point=three({x:manifold.x,y:manifold.y,z:manifold.bottomM+(manifold.topM-manifold.bottomM)*i/100});
      for(const manager of managers)expect(manager.distanceToPoint(point)).toBeGreaterThan(manifold.radiusM);
    }
  }
  for(const hose of exterior.hoses){
    const device=devices.find(d=>d.key===hose.deviceKey)!,port=hybridGpuCoolantPorts(device).find(p=>p.circuit===hose.circuit)!;
    expect(hose.server).toEqual(rackCoolantSocket(device,port));
    const curve=coolantHoseCurve(hose),start=three(hose.server).addScaledVector(three(hose.serverNormal),COOLANT_EXTERIOR.mateLengthM),end=three(hose.tap).addScaledVector(three(hose.tapNormal),COOLANT_EXTERIOR.mateLengthM);
    expect(curve.getPoint(0).distanceTo(start)).toBeLessThan(1e-9);expect(curve.getPoint(1).distanceTo(end)).toBeLessThan(1e-9);
    // Three.js estimates endpoint tangents with a finite difference.
    expect(curve.getTangent(0).dot(three(hose.serverNormal))).toBeGreaterThan(1-1e-6);
    expect(curve.getTangent(1).dot(three(hose.tapNormal).negate())).toBeGreaterThan(1-1e-6);
    const gpu=hybridGpuRegions(device).gpuTray,manifold=exterior.manifolds.find(m=>m.circuit===hose.circuit)!;
    expect(hose.tap.z).toBeGreaterThan(manifold.bottomM);expect(hose.tap.z).toBeLessThan(manifold.topM);
    for(const p of curve.getPoints(200)){
      expect(p.y-hose.radiusM).toBeGreaterThan(device.centerM+gpu.z-gpu.heightM/2);
      expect(p.y+hose.radiusM).toBeLessThan(device.centerM+gpu.z+gpu.heightM/2);
      expect(Math.abs(p.x)+hose.radiusM).toBeLessThan(item.dims.w/2);
      expect(Math.abs(p.z)+hose.radiusM).toBeLessThan(item.dims.d/2);
      for(const box of managers)expect(box.distanceToPoint(p)).toBeGreaterThan(hose.radiusM);
      expect(-p.z+hose.radiusM).toBeLessThan(device.frontM-device.depthM);
    }
    // A geometric tube-quality guard, not a manufacturer's hose bend-radius rating.
    const [a,b,c,d]=[curve.v0,curve.v1,curve.v2,curve.v3];
    for(let t=.01;t<1;t+=.01){
      const first=b.clone().sub(a).multiplyScalar(3*(1-t)**2).addScaledVector(c.clone().sub(b),6*(1-t)*t).addScaledVector(d.clone().sub(c),3*t*t);
      const second=c.clone().add(a).addScaledVector(b,-2).multiplyScalar(6*(1-t)).addScaledVector(d.clone().add(b).addScaledVector(c,-2),6*t);
      const radius=first.length()**3/first.clone().cross(second).length();
      expect(radius).toBeGreaterThan(hose.radiusM*3);
    }
  }
});

it('extends each manifold to cover a GPU drawer installed at the very top of the rack',()=>{
  const {item,map}=referenceServerSpec('liquid'),slot=map.slots.find(s=>s.category==='gpu-node')!;
  const full={...map,slots:[{...slot,uStart:map.totalU-slot.units+1,uEnd:map.totalU}]};
  const exterior=rackCoolantExterior(item,rackDeviceLayout(item,full,findCatalogItem).devices,findCatalogItem);
  expect(exterior.hoses).toHaveLength(2);
  for(const hose of exterior.hoses){
    const manifold=exterior.manifolds.find(m=>m.circuit===hose.circuit)!;
    expect(manifold.topM).toBeGreaterThan(hose.tap.z);expect(manifold.topM+.005).toBeLessThan(item.dims.h);
    // A topmost populated drawer leaves no neck space; retain its straight manifold/tap interface.
    expect(manifold.topX).toBe(manifold.x);expect(manifold.neckStartM).toBe(manifold.topM);
  }
});

it.each([0,90,180,270])('retains coupling positions and directions under rack rotation/elevation (%s degrees)',rotation=>{
  const {item,map}=referenceServerSpec('liquid'),exterior=rackCoolantExterior(item,rackDeviceLayout(item,map,findCatalogItem).devices,findCatalogItem),matrix=equipmentMatrix(4,7,rotation,.35);
  for(const hose of exterior.hoses){
    const curve=coolantHoseCurve(hose),port=three(hose.server).applyMatrix4(matrix),endpoint=curve.getPoint(0).applyMatrix4(matrix);
    const n=three(hose.serverNormal).transformDirection(matrix);
    expect(endpoint.clone().sub(port).distanceTo(n.multiplyScalar(COOLANT_EXTERIOR.mateLengthM))).toBeLessThan(1e-7);
    expect(endpoint.y).toBeCloseTo(hose.server.z+.35,7);
  }
});

it('keeps ordinary meshes, metric corrugation UVs and explicit unbound provenance in the portable snapshot',()=>{
  const {item,map}=referenceServerSpec('liquid'),parts=rackCoolantModel(item,rackDeviceLayout(item,map,findCatalogItem).devices,findCatalogItem,true),root=new THREE.Group();
  for(const p of parts){
    expect([...p.geometry.attributes.position.array].every(Number.isFinite)).toBe(true);
    const mesh=new THREE.InstancedMesh(p.geometry,p.material,1);mesh.setMatrixAt(0,new THREE.Matrix4());
    mesh.userData={aidcCoolantExterior:p.geometry.userData.aidcCoolantExterior,equipmentIds:['rack-a']};root.add(mesh);
  }
  const snapshot=portableSceneSnapshot(root);
  try{
    const hose=root.children.find(n=>(n as THREE.Mesh).geometry.userData.component==='coolant-hose') as THREE.Mesh;
    expect((hose.material as THREE.MeshStandardMaterial).metalness).toBe(0);
    expect((hose.material as THREE.MeshStandardMaterial).normalMap).toBeTruthy();
    let maxUv=-Infinity;for(const value of hose.geometry.attributes.uv.array)maxUv=Math.max(maxUv,value);
    expect(maxUv).toBeGreaterThan(1);
    const tagged=snapshot.root.children.filter(n=>n.userData.aidcCoolantExterior?.component==='hose');
    expect(tagged).toHaveLength(1);expect(tagged[0].userData.aidcCoolantExterior.layout.hoses).toHaveLength(16);
    expect(tagged[0].children[0].userData.equipmentId).toBe('rack-a');
    expect(snapshot.root.children.every(n=>n.userData.aidcCoolantExterior.representation==='generic-unrated-exterior')).toBe(true);
  }finally{
    snapshot.dispose();root.children.forEach(n=>(n as THREE.InstancedMesh).dispose());
    for(const p of parts){p.geometry.dispose();for(const m of Array.isArray(p.material)?p.material:[p.material])m.dispose();}
  }
});
