import {expect,it} from 'vitest';
import * as THREE from 'three';
import {hybridGpuRegions,rackDevicePortPanel,findCatalogItem} from '../../../packages/core/src/index.ts';
import {referenceServerSpec} from '../../web/src/viewer/assets/referenceServers.ts';
import {rearServerService} from '../../web/src/viewer/serverRearService.ts';
import {rackDetailModel} from '../../web/src/viewer/rackDetailModel.ts';
import {serverFaceRelief} from '../../web/src/viewer/serverFaceRelief.ts';

const material=new THREE.MeshBasicMaterial({side:THREE.DoubleSide});
const mesh=(geometry:THREE.BufferGeometry)=>{const m=new THREE.Mesh(geometry,material);m.updateMatrixWorld();return m;};
const bounds=(geometry:THREE.BufferGeometry)=>{geometry.computeBoundingBox();return geometry.boundingBox!;};
for(const cooling of ['liquid','air'] as const)for(const detailed of [false,true]){
 it(`${cooling} / detail ${detailed}: keeps actual network mouths and rear cable exits clear`,()=>{
  const {device,item}=referenceServerSpec(cooling),panel=rackDevicePortPanel(item,device,findCatalogItem),before=JSON.stringify({device,panel,item});
  const parts=rearServerService(device,panel,cooling,detailed),objects=parts.map(p=>mesh(p.geometry)),ray=new THREE.Raycaster();
  for(const p of panel.ports.filter(p=>p.face==='rear'))for(const x of [-.42,0,.42])for(const y of [-.42,0,.42]){
   ray.set(new THREE.Vector3(p.x+x*p.widthM,p.z+y*p.heightM,.08),new THREE.Vector3(0,0,-1));ray.far=.085;
   expect(ray.intersectObjects(objects),p.name).toHaveLength(0);
  }
  for(const p of parts){const b=bounds(p.geometry);expect(b.min.x).toBeGreaterThan(-device.widthM/2);expect(b.max.x).toBeLessThan(device.widthM/2);expect(b.min.y).toBeGreaterThan(-device.heightM/2+.002);expect(b.max.y).toBeLessThan(device.heightM/2-.002);expect(b.max.z).toBeLessThan(.030);expect([...p.geometry.attributes.position.array].every(Number.isFinite)).toBe(true);p.geometry.dispose();}
  expect(JSON.stringify({device,panel,item})).toBe(before);
 });
 it(`${cooling} / detail ${detailed}: cuts USB and VGA through the assembled rear sheet metal`,()=>{
  const {device,item,map}=referenceServerSpec(cooling),r=hybridGpuRegions(device,cooling),model=rackDetailModel(item,map,findCatalogItem,detailed);
  const bodies=model.parts.filter(p=>p.geometry.userData.component==='body-server').map(p=>mesh(p.geometry)),ray=new THREE.Raycaster();
  const rear=-device.frontM+device.depthM;
  for(const p of r.rearIoOpenings){ray.set(new THREE.Vector3(p.x,device.centerM+p.z,rear+.020),new THREE.Vector3(0,0,-1));ray.far=.025;expect(ray.intersectObjects(bodies),p.kind).toHaveLength(0);}
  // The small region between the service ports remains real sheet metal.
  ray.set(new THREE.Vector3(device.widthM*.085,device.centerM+r.hostTray.z,rear+.020),new THREE.Vector3(0,0,-1));expect(ray.intersectObjects(bodies).length).toBeGreaterThan(0);
  for(const p of model.parts){p.geometry.dispose();for(const m of Array.isArray(p.material)?p.material:[p.material])m.dispose();}
 });
}

it('fits two rows of large air fan modules in the GPU tier with physical webbing between apertures',()=>{
 const {device}=referenceServerSpec('air'),r=hybridGpuRegions(device,'air'),fan=r.rearFans;
 expect(new Set(fan.map(f=>f.z)).size).toBe(2);expect(fan).toHaveLength(6);
 for(const f of fan){expect(f.widthM).toBeGreaterThan(.10);expect(f.z-f.heightM/2).toBeGreaterThan(r.gpuTray.z-r.gpuTray.heightM/2);expect(f.z+f.heightM/2).toBeLessThan(r.gpuTray.z+r.gpuTray.heightM/2);expect(Math.abs(f.x)+f.widthM/2).toBeLessThan(r.gpuTray.widthM/2);}
 for(let i=0;i<fan.length;i++)for(const g of fan.slice(i+1))expect(Math.abs(fan[i].x-g.x)>(fan[i].widthM+g.widthM)/2+.005||Math.abs(fan[i].z-g.z)>(fan[i].heightM+g.heightM)/2+.005).toBe(true);
});

it('gives only air drawers four vented rear riser covers with matching body apertures and removable fan carriers',()=>{
 const {device,item,map}=referenceServerSpec('air'),panel=rackDevicePortPanel(item,device,findCatalogItem),regions=hybridGpuRegions(device,'air'),parts=rearServerService(device,panel,'air',true),model=rackDetailModel(item,map,findCatalogItem,true),ray=new THREE.Raycaster();
 expect(regions.rearAccessCovers).toHaveLength(4);expect(regions.rearAccessOpenings).toHaveLength(4);expect(parts.filter(p=>p.kind==='rear-riser-service-cover')).toHaveLength(4);expect(parts.filter(p=>p.kind==='rear-fan-guard-seat')).toHaveLength(6);
 const bodies=model.parts.filter(p=>p.geometry.userData.component==='body-server').map(p=>mesh(p.geometry)),rear=-device.frontM+device.depthM;
 for(const [i,c]of regions.rearAccessCovers.entries()){
  expect(c.z-c.heightM/2).toBeGreaterThan(regions.nicField.z-regions.nicField.heightM/2);expect(c.z+c.heightM/2).toBeLessThan(regions.nicField.z+regions.nicField.heightM/2);
  ray.set(new THREE.Vector3(c.x,device.centerM+c.z,rear+.02),new THREE.Vector3(0,0,-1));ray.far=.025;expect(ray.intersectObjects(bodies)).toHaveLength(0);
  const cover=mesh(parts.filter(p=>p.kind==='rear-riser-service-cover')[i].geometry);
  for(const side of [-1,1])for(let row=0;row<6;row++){ray.set(new THREE.Vector3(c.x+side*c.widthM*.19,c.z+(row-2.5)*.006,.03),new THREE.Vector3(0,0,-1));ray.far=.050;expect(ray.intersectObject(cover)).toHaveLength(0);}
  ray.set(new THREE.Vector3(c.x,c.z,.03),new THREE.Vector3(0,0,-1));expect(ray.intersectObject(cover).length).toBeGreaterThan(0);
 }
 const liquid=referenceServerSpec('liquid'),liquidPanel=rackDevicePortPanel(liquid.item,liquid.device,findCatalogItem),liquidParts=rearServerService(liquid.device,liquidPanel,'liquid',true);
 expect(hybridGpuRegions(liquid.device,'liquid').rearAccessOpenings).toEqual([]);expect(liquidParts.some(p=>/rear-riser|rear-fan-carrier|rear-fan-guard-seat/.test(p.kind))).toBe(false);
 for(const p of [...parts,...liquidParts])p.geometry.dispose();for(const p of model.parts){p.geometry.dispose();for(const m of Array.isArray(p.material)?p.material:[p.material])m.dispose();}
});

it('recesses sealed DLC GPU cassettes through the body while keeping auxiliary airflow in the NIC tier',()=>{
 const {device,item,map}=referenceServerSpec('liquid'),r=hybridGpuRegions(device,'liquid'),panel=rackDevicePortPanel(item,device,findCatalogItem),parts=rearServerService(device,panel,'liquid',true),model=rackDetailModel(item,map,findCatalogItem,true),ray=new THREE.Raycaster();
 const bodies=model.parts.filter(p=>p.geometry.userData.component==='body-server').map(p=>mesh(p.geometry)),rear=-device.frontM+device.depthM;
 const covers=parts.filter(p=>p.kind==='rear-gpu-service-cover');expect(covers).toHaveLength(2);expect(r.rearServiceOpenings).toHaveLength(3);
 for(const [i,c] of r.rearGpuCovers.entries()){
  ray.set(new THREE.Vector3(c.x,device.centerM+c.z,rear+.020),new THREE.Vector3(0,0,-1));ray.far=.025;expect(ray.intersectObjects(bodies)).toHaveLength(0);
  ray.set(new THREE.Vector3(c.x,c.z,.030),new THREE.Vector3(0,0,-1));ray.far=.05;const hits=ray.intersectObject(mesh(covers[i].geometry));expect(hits.length).toBeGreaterThan(0);expect(hits[0].distance).toBeCloseTo(.034,6);
 }
 expect(parts.some(p=>p.kind==='rear-fan-cassette-face')).toBe(false);
 const aux=r.rearAuxCover!;expect(aux.z-aux.heightM/2).toBeGreaterThan(r.nicField.z-r.nicField.heightM/2);expect(aux.z+aux.heightM/2).toBeLessThan(r.nicField.z+r.nicField.heightM/2);
 for(const f of r.rearFans)expect(f.z).toBe(r.nicField.z);
 const vent=mesh(parts.find(p=>p.kind==='rear-aux-vent-panel')!.geometry),columns=Math.floor((aux.widthM-.020)/.0065),x=aux.x-((columns-1)/2)*.0065;
 ray.set(new THREE.Vector3(x,device.centerM+aux.z,rear+.02),new THREE.Vector3(0,0,-1));ray.far=.025;expect(ray.intersectObjects(bodies)).toHaveLength(0);
 ray.set(new THREE.Vector3(x,aux.z,.03),new THREE.Vector3(0,0,-1));ray.far=.035;expect(ray.intersectObject(vent)).toHaveLength(0);
 ray.set(new THREE.Vector3(x+.00325,aux.z,.03),new THREE.Vector3(0,0,-1));expect(ray.intersectObject(vent).length).toBeGreaterThan(0);
 for(const p of parts)p.geometry.dispose();for(const p of model.parts){p.geometry.dispose();for(const m of Array.isArray(p.material)?p.material:[p.material])m.dispose();}
});

it('gives air drawers six open fan cassettes with wire guards and no sealed DLC GPU covers',()=>{
 const {device,item}=referenceServerSpec('air'),r=hybridGpuRegions(device,'air'),panel=rackDevicePortPanel(item,device,findCatalogItem),parts=rearServerService(device,panel,'air',true),faces=parts.filter(p=>p.kind==='rear-fan-cassette-face'),ray=new THREE.Raycaster();ray.far=.05;
 expect(r.rearGpuCovers).toEqual([]);expect(r.rearAuxCover).toBeNull();expect(r.rearServiceOpenings).toEqual([]);expect(faces).toHaveLength(6);expect(parts.filter(p=>p.kind==='rear-fan-wire-guard')).toHaveLength(24);
 expect(parts.some(p=>p.kind==='rear-gpu-service-cover'||p.kind==='rear-aux-vent-panel')).toBe(false);
 for(const [i,f] of r.rearFans.entries()){
  const face=mesh(faces[i].geometry);ray.set(new THREE.Vector3(f.x,f.z,.04),new THREE.Vector3(0,0,-1));expect(ray.intersectObject(face)).toHaveLength(0);
  ray.set(new THREE.Vector3(f.x+f.widthM*.44,f.z,.04),new THREE.Vector3(0,0,-1));expect(ray.intersectObject(face).length).toBeGreaterThan(0);
 }
 for(const p of parts)p.geometry.dispose();
});

it('makes two single USB mouths and a recessed HD15 female face with real contact bores',()=>{
 const {device,item}=referenceServerSpec('liquid'),panel=rackDevicePortPanel(item,device,findCatalogItem),parts=rearServerService(device,panel,'liquid',true),r=hybridGpuRegions(device,'liquid');
 expect(parts.filter(p=>p.kind==='rear-usb-shell')).toHaveLength(2);expect(parts.filter(p=>p.kind==='rear-usb-tongue')).toHaveLength(2);
 const vga=r.rearIoOpenings.find(p=>p.kind==='vga')!,insert=mesh(parts.find(p=>p.kind==='vga-female-insert')!.geometry),ray=new THREE.Raycaster();ray.far=.02;
 for(let row=0;row<3;row++)for(let col=0;col<5;col++){ray.set(new THREE.Vector3(vga.x+(col-2)*.00229+(row%2)*.001145,vga.z+(row-1)*.002,.020),new THREE.Vector3(0,0,-1));expect(ray.intersectObject(insert)).toHaveLength(0);}
 ray.set(new THREE.Vector3(vga.x+.001145,vga.z-.002,.020),new THREE.Vector3(0,0,-1));expect(ray.intersectObject(insert).length).toBeGreaterThan(0);
 const centres=parts.filter(p=>p.kind==='vga-jackscrew').map(p=>bounds(p.geometry).getCenter(new THREE.Vector3()).x).sort((a,b)=>a-b);expect(centres[1]-centres[0]).toBeCloseTo(.02499,7);
 const frontMaterial=new THREE.MeshBasicMaterial({side:THREE.FrontSide}),backing=new THREE.Mesh(parts.find(p=>p.kind==='vga-contact-pocket')!.geometry,frontMaterial);backing.updateMatrixWorld();
 ray.set(new THREE.Vector3(vga.x,vga.z,.020),new THREE.Vector3(0,0,-1));expect(ray.intersectObject(backing).length).toBeGreaterThan(0);frontMaterial.dispose();
 for(const p of parts)p.geometry.dispose();
});

it.each(['liquid','air'] as const)('gives %s fan modules open circular ducts, recessed depth and curved blades',cooling=>{
 const {device,item}=referenceServerSpec(cooling),panel=rackDevicePortPanel(item,device,findCatalogItem),parts=serverFaceRelief(device,panel,cooling,true),r=hybridGpuRegions(device,cooling);
 const ducts=parts.filter(p=>p.kind==='fan-duct'),backs=parts.filter(p=>p.kind==='fan-depth'),blades=parts.filter(p=>p.kind==='fan-impeller');
 expect(ducts).toHaveLength(r.rearFans.length);expect(blades).toHaveLength(r.rearFans.length*7);
 const ray=new THREE.Raycaster();ray.far=.08;
 for(let i=0;i<ducts.length;i++){
  const f=r.rearFans[i];ray.set(new THREE.Vector3(f.x,f.z,.04),new THREE.Vector3(0,0,-1));expect(ray.intersectObject(mesh(ducts[i].geometry))).toHaveLength(0);
  const front=new THREE.MeshBasicMaterial({side:THREE.FrontSide}),back=new THREE.Mesh(backs[i].geometry,front);back.updateMatrixWorld();expect(ray.intersectObject(back)[0].distance).toBeCloseTo(.061,5);front.dispose();
  ray.set(new THREE.Vector3(f.x+f.widthM*.46,f.z+f.heightM*.46,.04),new THREE.Vector3(0,0,-1));expect(ray.intersectObject(mesh(ducts[i].geometry)).length).toBeGreaterThan(0);
 }
 for(const blade of blades){const positions=blade.geometry.attributes.position;expect(positions.count).toBeGreaterThan(60);expect([...positions.array].every(Number.isFinite)).toBe(true);}
 for(const p of parts)p.geometry.dispose();
});
