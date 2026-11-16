import {expect,it} from 'vitest';import * as T from 'three';
import {auditMountingClearance} from '../../../tools/quality/rack-mounting-clearance.ts';
import {mountingPlate} from '../../web/src/viewer/rackMountingHardware.ts';
import {findCatalogItem,rackSlotMap,rackDeviceLayout,rackCoolantExterior} from '../../../packages/core/src/index.ts';
import {rackDetailModel} from '../../web/src/viewer/rackDetailModel.ts';
import {coolantHoseCurve} from '../../web/src/viewer/rackCoolantModel.ts';
it('detects a cord crossing the middle of a large face even when its ends and the triangle edges are far away',()=>{
 const geometry=new T.PlaneGeometry(10,10);try{const r=auditMountingClearance([{name:'wall',geometry}],[{key:'through',radiusM:.003,path:new T.LineCurve3(new T.Vector3(.2,.1,-.02),new T.Vector3(.2,.1,.02))}]);expect(r.penetratingCords).toBe(1);expect(r.contacts[0].part).toBe('wall');}finally{geometry.dispose();}
});
it('uses the full jacket radius and detects pinching at a real mounting slot while preserving an axial passage',()=>{
 const geometry=mountingPlate(.040,.040,[{x:0,y:0}]),line=(x:number)=>new T.LineCurve3(new T.Vector3(x,0,-.02),new T.Vector3(x,0,.02));
 try{const clear=auditMountingClearance([{name:'slot',geometry}],[{key:'clear',radiusM:.0029,path:line(0)}]),pinched=auditMountingClearance([{name:'slot',geometry}],[{key:'pinched',radiusM:.003,path:line(.003)}]);expect(clear.sampledSeparationPass).toBe(true);expect(pinched.sampledSeparationPass).toBe(false);expect(pinched.contacts[0].part).toBe('slot');}finally{geometry.dispose();}
});
it('retains capsule clearance through rigid coordinate changes and rejects scale or unbounded curves',()=>{
 const geometry=new T.PlaneGeometry(1,1),transform=new T.Matrix4().makeRotationY(.7).setPosition(4,5,6),a=new T.Vector3(0,0,.01).applyMatrix4(transform),b=new T.Vector3(.1,0,.01).applyMatrix4(transform),path=new T.LineCurve3(a,b);
 try{expect(auditMountingClearance([{name:'wall',geometry}],[{key:'rigid',radiusM:.003,path,toLocal:transform.clone().invert()}]).sampledSeparationPass).toBe(true);expect(()=>auditMountingClearance([{name:'wall',geometry}],[{key:'scale',radiusM:.003,path,toLocal:new T.Matrix4().makeScale(2,1,1)}])).toThrow('rigid');expect(()=>auditMountingClearance([{name:'wall',geometry}],[{key:'unknown',radiusM:.003,path:new T.CatmullRomCurve3([new T.Vector3(),new T.Vector3(1,0,0)])}])).toThrow('Unbounded');}finally{geometry.dispose();}
});
it('keeps triangle ownership after BVH ordering and includes a curved bulge between clear endpoints',()=>{
 const a=new T.PlaneGeometry(.1,.1,6,6),b=new T.PlaneGeometry(.1,.1,6,6);a.translate(2,0,0);
 try{const curve=new T.QuadraticBezierCurve3(new T.Vector3(-.04,0,.01),new T.Vector3(0,0,-.012),new T.Vector3(.04,0,.01)),r=auditMountingClearance([{name:'far',geometry:a},{name:'target',geometry:b}],[{key:'bulge',radiusM:.003,path:curve}]);expect(r.penetratingCords).toBe(1);expect(r.contacts[0].part).toBe('target');expect(r.curveChordM).toBe(.0015);expect(r.radiusInflationM).toBe(.000025);}finally{a.dispose();b.dispose();}
});
for(const id of ['amd-mi355x-dlc-8x','amd-mi355x-air-4x'])it(`${id}: keeps existing coolant hoses/manifolds clear of the new mounting surfaces`,()=>{
 const item=findCatalogItem(id)!,map=rackSlotMap(item,[],findCatalogItem),layout=rackDeviceLayout(item,map,findCatalogItem),model=rackDetailModel(item,map,findCatalogItem,true),exterior=rackCoolantExterior(item,layout.devices,findCatalogItem);
 try{
  expect(model.rackMounting!.failures).toBe(0);expect(exterior.hoses.length>0).toBe(id.includes('dlc'));
  const parts=model.parts.filter(p=>p.geometry.userData.aidcRackMounting&&p.geometry.userData.aidcRackMounting.component!=='unit-mark').map(p=>({name:p.geometry.userData.aidcRackMounting.component,geometry:p.geometry})),traces=[...exterior.hoses.map((h,i)=>({key:'hose-'+i,radiusM:h.radiusM,path:coolantHoseCurve(h)})),...exterior.manifolds.map(m=>({key:'pipe-'+m.circuit,radiusM:m.radiusM,path:new T.LineCurve3(new T.Vector3(m.x,m.bottomM,-m.y),new T.Vector3(m.x,m.topM,-m.y))}))],r=auditMountingClearance(parts,traces);
  expect(r.sampledSeparationPass,JSON.stringify(r.contacts.slice(0,2))).toBe(true);
 }finally{for(const p of model.parts){p.geometry.dispose();for(const m of Array.isArray(p.material)?p.material:[p.material])m.dispose();}}
});
