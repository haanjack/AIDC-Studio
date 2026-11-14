import * as THREE from 'three';
import type {RackCableGroup} from '@aidc/core';
/** Generic pluggable housings. Physical medium drives the shape, separately from role colors. */
export function cablePlugGeometry(group:Pick<RackCableGroup,'socketPoint'|'rotationDeg'|'termination'>){
 const metal:THREE.BufferGeometry[]=[],dark:THREE.BufferGeometry[]=[],optic:THREE.BufferGeometry[]=[],copper:THREE.BufferGeometry[]=[],boot:THREE.BufferGeometry[]=[];
 const origin=new THREE.Vector3(group.socketPoint.x,group.socketPoint.z,-group.socketPoint.y),a=group.rotationDeg*Math.PI/180;
 const axis=new THREE.Vector3(-Math.sin(a),0,-Math.cos(a)),t=group.termination;
 const box=(out:THREE.BufferGeometry[],w:number,h:number,d:number,x:number,y:number,offset:number)=>{
  const g=new THREE.BoxGeometry(w,h,d);g.translate(x,y,-offset);g.rotateY(a);g.translate(origin.x,origin.y,origin.z);out.push(g);
 };
 const taper=(start:number,end:number,r1:number,r2:number)=>{
  const g=new THREE.CylinderGeometry(r2,r1,end-start,8,1),q=new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),axis);
  g.applyQuaternion(q);const center=origin.clone().addScaledVector(axis,(start+end)/2);g.translate(center.x,center.y,center.z);boot.push(g);
 };
 if(t.attachment==='rj45'){
  box(copper,.012,.010,.021,0,0,.009);box(copper,.005,.002,.015,0,.006,.012);
  for(let i=0;i<8;i++)box(metal,.0007,.0008,.008,(i-3.5)*.0011,-.003,-.003);
  taper(.019,t.exitM,.006,t.radiusM);
 }else{
  const w=t.form==='osfp'?.022:t.form==='sfp'?.0125:.019,h=t.form==='sfp'?.008:.011;
  // Part of the metal transceiver or AOC/DAC plug is inserted in the cage, with a visible exposed nose.
  box(metal,w,h,.056,0,0,0);
  if(t.form==='osfp')for(let i=0;i<6;i++)box(metal,w*.85,.0015,.0015,0,h/2+.0008,.008+i*.003);
  // Pull bail: four narrow bars around an open center, not a solid RJ-45-like block.
  for(const x of [-w*.48,w*.48])box(dark,.0015,h*.8,.002,x,0,.029);
  for(const y of [-h*.4,h*.4])box(dark,w,.0015,.002,0,y,.029);
  if(t.attachment==='optic'){
   if(t.fibre==='lc')for(const x of [-.0035,.0035])box(optic,.0055,.006,.016,x,0,.036);
   else box(optic,.011,.007,.016,0,0,.036);
   taper(.044,t.exitM,.005,t.radiusM);
  }else{
   // AOC has integrated optics and strain relief; DAC/AEC/ACC have an integrated copper plug.
   taper(.028,t.exitM,t.attachment==='direct-copper'?.007:.0055,t.radiusM);
   for(let i=0;i<3;i++)box(dark,w*.60,.0015,.002,0,-h*.48,.031+i*.006);
  }
 }
 return {metal,dark,optic,copper,boot};
}
