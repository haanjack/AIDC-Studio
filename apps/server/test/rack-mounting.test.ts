import {expect,it} from 'vitest';
import * as T from 'three';
import {findCatalogItem,rackDeviceLayout,rackDevicePortPanel,rackSlotMap,type RackSlotMap} from '../../../packages/core/src/index.ts';
import {rackDetailModel} from '../../web/src/viewer/rackDetailModel.ts';
import {rackBlankingLayout} from '../../web/src/viewer/rackBlanking.ts';
import {rackDeviceMountingRelief} from '../../web/src/viewer/rackMountingHardware.ts';

function rig(){
 const item=structuredClone(findCatalogItem('cpu-rack-2s-20')!);item.dims.h=.25;item.compute={...item.compute!,nodesPerRack:1,cpus:2,frontendPorts:2,oobPorts:1};item.formFactor={...item.formFactor!,heightUnits:4,usableUnits:4};
 const map:RackSlotMap={totalU:4,unit:'U',source:'estimate',note:'mounting fixture',slots:[
  {uStart:4,uEnd:4,units:1,category:'blank',label:'Blank',model:'Blank',source:'estimate'},
  {uStart:2,uEnd:3,units:2,category:'cpu-server',nodeIndex:0,label:'S01',model:'2U host',source:'estimate'},
  {uStart:1,uEnd:1,units:1,category:'blank',label:'Blank',model:'Blank',source:'estimate'},
 ]};return {item,map};
}
const material=new T.MeshBasicMaterial({side:T.DoubleSide});
const mesh=(g:T.BufferGeometry)=>{const m=new T.Mesh(g,material);m.updateMatrixWorld();return m;};
const dispose=(m:ReturnType<typeof rackDetailModel>)=>{for(const p of m.parts){p.geometry.dispose();for(const mat of Array.isArray(p.material)?p.material:[p.material])mat.dispose();}};
for(const detailed of [false,true])it(`detail ${detailed}: punches the three-hole U pattern through front/rear uprights at the actual device datum`,()=>{
 const {item,map}=rig(),model=rackDetailModel(item,map,findCatalogItem,detailed),layout=rackDeviceLayout(item,map,findCatalogItem),p=layout.frame.mounting!,rails=model.parts.filter(p=>p.geometry.userData.component==='mounting-rail').map(p=>mesh(p.geometry)),ray=new T.Raycaster();
 try{expect(model.rackMounting!.failures).toBe(0);expect(p.holeSpacingM).toBe(.4651);
  for(const rear of [false,true])for(const side of [-1,1])for(let u=0;u<4;u++)for(const offset of [.00635,.022225,.0381]){
   const x=side*.4651/2,y=layout.frame.baseM+u*.04445+offset,z=rear?-p.rearM+.05:-p.frontM-.05,direction=rear?-1:1;
   ray.set(new T.Vector3(x,y,z),new T.Vector3(0,0,direction));ray.far=.052;expect(ray.intersectObjects(rails)).toHaveLength(0);
   ray.ray.origin.x=x+side*.006;expect(ray.intersectObjects(rails).length).toBeGreaterThan(0);
  }
 }finally{dispose(model);}
});

it('aligns actual ear slots, blank slots and fitted cage-nut bores at the shared bolt centres',()=>{
 const {item,map}=rig(),model=rackDetailModel(item,map,findCatalogItem,true),layout=rackDeviceLayout(item,map,findCatalogItem),device=layout.devices.find(d=>d.kind==='server')!,p=layout.frame.mounting!,ray=new T.Raycaster();
 const ears=model.parts.filter(p=>String(p.geometry.userData.component).startsWith('server-mount-ear')).map(p=>mesh(p.geometry)),blanks=model.parts.filter(p=>p.geometry.userData.component==='blanking-panel').map(p=>mesh(p.geometry)),nuts=model.parts.filter(p=>p.geometry.userData.component==='mounting-cage-nut').map(p=>mesh(p.geometry));
 try{
  for(const side of [-1,1])for(const localY of device.mounting!.boltYs)for(const dx of [-.0028,0,.0028])for(const dy of [-.0028,0,.0028]){
   ray.set(new T.Vector3(side*p.holeSpacingM/2+dx,device.centerM+localY+dy,-p.frontM-.05),new T.Vector3(0,0,1));ray.far=.052;expect(ray.intersectObjects(ears)).toHaveLength(0);
  }
  for(const b of model.rackBlanking!.panels){expect(b.widthM).toBe(.4826);expect(b.boltXs).toEqual([-.23255,.23255]);for(const x of b.boltXs!){ray.set(new T.Vector3(x,b.centerM,-p.frontM-.05),new T.Vector3(0,0,1));ray.far=.052;expect(ray.intersectObjects(blanks)).toHaveLength(0);}}
  for(const side of [-1,1])for(const u of [1,2,3,4])for(const dx of [-.0019,0,.0019])for(const dy of [-.0019,0,.0019]){ray.set(new T.Vector3(side*p.holeSpacingM/2+dx,layout.frame.baseM+(u-.5)*.04445+dy,-p.frontM-.05),new T.Vector3(0,0,1));ray.far=.060;expect(ray.intersectObjects(nuts)).toHaveLength(0);}
 }finally{dispose(model);}
});

it('supports the chassis floor on actual side ledges and clears the first unit above the base plate',()=>{
 const {item,map}=rig(),model=rackDetailModel(item,map,findCatalogItem,true),layout=rackDeviceLayout(item,map,findCatalogItem),d=layout.devices.find(d=>d.kind==='server')!;
 try{
  const body=model.parts.find(p=>p.geometry.userData.component==='body-server')!.geometry,ledges=model.parts.find(p=>String(p.geometry.userData.component).startsWith('server-mount-slide-ledge'))!.geometry;body.computeBoundingBox();ledges.computeBoundingBox();expect(ledges.boundingBox!.max.y).toBeCloseTo(body.boundingBox!.min.y,7);
  const frame=mesh(model.parts.find(p=>p.geometry.userData.component==='frame')!.geometry),ray=new T.Raycaster(new T.Vector3(0,layout.frame.baseM+.001,-d.frontM-.02),new T.Vector3(0,0,1));ray.far=.04;expect(ray.intersectObject(frame)).toHaveLength(0);
  expect(d.widthM).toBe(.445);expect(d.mounting!.frontPanelWidthM).toBe(.4826);
 }finally{dispose(model);}
});

it('retains an oversized declared component and exposes mounting failure without removing its ports',()=>{
 const {item,map}=rig(),component={...item,id:'wide-host',dims:{w:.510,d:.9,h:.0889}};map.slots.find(s=>s.category==='cpu-server')!.catalogId=component.id;
 const lookup=(id:string)=>id===component.id?component:findCatalogItem(id),layout=rackDeviceLayout(item,map,lookup),d=layout.devices.find(d=>d.kind==='server')!,panel=rackDevicePortPanel(item,d,lookup),model=rackDetailModel(item,map,lookup);
 try{expect(d.widthM).toBe(.510);expect(d.mounting!.fits).toBe(false);expect(d.mounting!.reasons).toContain('body-width');expect(d.mounting!.bodyWidthM).toBe(.510);expect(panel.ports).toHaveLength(3);expect(rackDeviceMountingRelief(d,false)).toHaveLength(0);expect(model.rackMounting!.failures).toBeGreaterThan(0);const body=model.parts.find(p=>p.geometry.userData.component==='body-server')!.geometry;body.computeBoundingBox();expect(body.boundingBox!.max.x-body.boundingBox!.min.x).toBeCloseTo(.510,6);}finally{dispose(model);}
});

it('leaves ORv3 geometry under its separate datum and rejects a cabinet shorter than its EIA mounting span',()=>{
 const item=findCatalogItem('ubb8-oam-dlc-hpr-5x')!,map=rackSlotMap(item,[],findCatalogItem),layout=rackDeviceLayout(item,map,findCatalogItem);expect(layout.frame.mounting).toBeUndefined();expect(layout.devices.every(d=>!d.mounting)).toBe(true);
 const small=rig();small.item.dims.h=.15;const model=rackDetailModel(small.item,small.map,findCatalogItem);try{expect(model.rackMounting!.profile.fits).toBe(false);expect(model.rackMounting!.profile.reasons).toContain('rack-height');expect(model.parts.some(p=>p.geometry.userData.component==='mounting-rail'||p.geometry.userData.component==='body-server')).toBe(false);}finally{dispose(model);}
});
