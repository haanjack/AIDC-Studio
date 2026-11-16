import {expect,it} from 'vitest';
import * as T from 'three';
import {rackPatchLead} from '../../web/src/viewer/cableGeometry.ts';
import {physicalCableSectionRoles} from '../../../tools/quality/physical-cable-sections.ts';
const v=(x:number,y:number,z:number)=>new T.Vector3(x,y,z);
function route(){
 const side=v(.27,1.08,.02),points=[v(0,1,0),v(0,1,-.04),v(0,.98,-.04),side,v(.27,2.4,.02)],guides=[v(.25,.94,-.08),v(.25,.94,-.025),v(.25,.985,.02),side];
 const path=new T.CurvePath<T.Vector3>();path.add(rackPatchLead(points,guides));path.add(new T.LineCurve3(side,points[4]));path.add(new T.LineCurve3(points[4],v(0,2.4,.02)));
 const roofRoute={segments:[],layer:0,radiusM:.06,anchorOffsetM:0,logicalAnchor:{x:0,y:0,z:0},handoff:'unbound-representative-route' as const,fits:true};
 return{path,context:{leadGuides:guides.map(p=>({x:p.x,y:-p.z,z:p.y})),roofRoute}};
}
it('classifies the actual lead return, S transition, manager stem and collector without mutating curves',()=>{
 const {path,context}=route(),before=JSON.stringify(path),head=(path.curves[0] as T.CurvePath<T.Vector3>).curves.length,roles=physicalCableSectionRoles(context,path);
 expect(roles.slice(head-3,head)).toEqual(['side-return','side-return','manager-transition']);expect(roles.slice(head)).toEqual(['vertical-manager','roof-collector']);expect(roles.slice(0,head-3).every(r=>r==='service-fan')).toBe(true);expect(JSON.stringify(path)).toBe(before);
});
it('retains explicit legacy-tail and local-cord scope instead of guessing from height',()=>{
 const {path,context}=route(),legacy=physicalCableSectionRoles({...context,roofRoute:undefined},path);expect(legacy.slice(-2)).toEqual(['legacy-tail','legacy-tail']);
 const local=physicalCableSectionRoles({...context,localCord:{id:'connection',controls:[],end:'a'}},path);expect(local.every(r=>r==='local-patch')).toBe(true);
});
