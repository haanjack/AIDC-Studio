import * as THREE from 'three';
import {RoundedBoxGeometry} from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type {RackCableGroup} from '@aidc/core';
import {metricSurfaceUV} from './assets/industrialGeometry.ts';
import {CABLE_JACKET_TILE_M} from './cableSurfaceUV.ts';

export const PLUGGABLE_EXTERIOR_MODEL = 'generic-pluggable/3';

/** Original generic exteriors, not manufacturer CAD. Socket, insertion depth and
 * jacket exit are the existing panel/termination datums, in metres. No internal
 * optics, extra sockets or inferred breakout branches are added here. */
export function cablePlugGeometry(group:Pick<RackCableGroup,'socketPoint'|'rotationDeg'|'termination'>) {
  const metal:THREE.BufferGeometry[]=[],dark:THREE.BufferGeometry[]=[],optic:THREE.BufferGeometry[]=[],copper:THREE.BufferGeometry[]=[],contact:THREE.BufferGeometry[]=[],boot:THREE.BufferGeometry[]=[];
  const parts={metal,dark,optic,copper,contact,boot},t=group.termination;
  if(t.attachment==='unknown')return parts;
  const origin=new THREE.Vector3(group.socketPoint.x,group.socketPoint.z,-group.socketPoint.y),a=group.rotationDeg*Math.PI/180;
  const place=(out:THREE.BufferGeometry[],source:THREE.BufferGeometry)=>{
    // Consistent attributes/index format for templates and merged wire layers.
    const g=source.index?source.toNonIndexed():source;
    if(g!==source)source.dispose();
    metricSurfaceUV(g,out===boot?CABLE_JACKET_TILE_M:.12);g.rotateY(a);g.translate(origin.x,origin.y,origin.z);out.push(g);
  };
  const box=(out:THREE.BufferGeometry[],w:number,h:number,d:number,x:number,y:number,offset:number,bevel=0)=>{
    const g=bevel?new RoundedBoxGeometry(w,h,d,1,Math.min(bevel,w/4,h/4,d/4)):new THREE.BoxGeometry(w,h,d);
    g.translate(x,y,-offset);place(out,g);
  };
  const strainRelief=(start:number,end:number,r1:number)=>{
    const r2=t.radiusM;
    // Recessed moulding grooves stay inside the previous taper envelope. The
    // final cylindrical land meets the jacket at its exact radius and exit.
    const stations=[0,.04,.12,.18,.24,.36,.42,.48,.60,.66,.72,.84,.94,1];
    const profile=stations.map(u=>{
      const q=THREE.MathUtils.clamp((u-.04)/.90,0,1),s=q*q*(3-2*q);
      let r=Math.min(THREE.MathUtils.lerp(r1,r2,s),THREE.MathUtils.lerp(r1,r2,u));
      if(u===.18||u===.42||u===.66)r-=Math.min(.0003,(r-r2)*.22);
      return new THREE.Vector2(r,start+(end-start)*u);
    });
    const g=new THREE.LatheGeometry(profile,16);
    if(t.sideExitM)g.rotateZ(-Math.sign(t.sideExitM)*3*Math.PI/4).translate(0,0,-t.exitM);
    else g.rotateX(-Math.PI/2);
    place(boot,g);
  };
  const pullBail=(w:number,h:number)=>{
    const inset=.0001,x=Math.max(w/2,w*.48+.00075)-inset,y=h*.4+.00075-inset;
    const contour=(path:THREE.Path,rx:number,ry:number,corner:number,reverse=false)=>{
      const points=[[-rx+corner,-ry],[rx-corner,-ry],[rx,-ry+corner],[rx,ry-corner],[rx-corner,ry],[-rx+corner,ry],[-rx,ry-corner],[-rx,-ry+corner]];
      if(reverse)points.reverse();
      points.forEach(([px,py],i)=>i?path.lineTo(px,py):path.moveTo(px,py));path.closePath();
    };
    const shape=new THREE.Shape(),hole=new THREE.Path();
    contour(shape,x,y,.0005);contour(hole,x-.0015,y-.0015,.0003,true);shape.holes.push(hole);
    const g=new THREE.ExtrudeGeometry(shape,{depth:.0018,steps:1,curveSegments:1,bevelEnabled:true,bevelSize:inset,bevelThickness:inset,bevelSegments:1});
    g.translate(0,0,-.0299);place(dark,g);
  };
  if(t.attachment==='rj45') {
    box(copper,.012,.010,.021,0,0,.009,.0003);
    const clip=new THREE.BoxGeometry(.005,.0012,.014).rotateX(.15).translate(0,.0062,-.012);
    place(copper,clip);
    box(copper,.006,.0015,.002,0,.007,.0165);
    for(const side of [-1,1])box(dark,.001,.003,.006,side*.004,.005,.016);
    for(let i=0;i<3;i++)box(dark,.009,.0006,.0008,0,-.005,.011+i*.0026);
    for(let i=0;i<8;i++)box(contact,.0007,.0008,.008,(i-3.5)*.0011,-.003,-.003);
    if(t.sideExitM){
      // The boot turns inside the moulding. Its last ring is normal to
      // the lateral lead and seats exactly at the shared exit datum.
      box(dark,.014,.012,.012,0,0,t.exitM,.001);
      strainRelief(.006,Math.SQRT2*Math.abs(t.sideExitM),.0055);
    }else strainRelief(.019,t.exitM,.006);
  } else {
    const w=t.form==='osfp'?.022:t.form==='sfp'?.0125:.019,h=t.form==='sfp'?.008:.011;
    box(metal,w,h,.056,0,0,0,.00035);
    if(t.form==='osfp')for(let i=0;i<6;i++)box(metal,w*.85,.0015,.0015,0,h/2+.0008,.008+i*.003);
    pullBail(w,h);
    for(const side of [-1,1]){
      box(dark,.00065,h*.50,.012,side*w*.5,0,.021);
      box(metal,.001,h*.24,.002,side*(w*.5+.00025),0,.016);
    }
    if(t.attachment==='optic') {
      if(t.fibre==='lc'){
        for(const x of [-.0035,.0035]){
          box(optic,.0055,.006,.016,x,0,.036,.00025);
          box(dark,.002,.001,.008,x,.0033,.035);
        }
        box(optic,.009,.0012,.003,0,.0041,.040);
      }else{
        box(optic,.011,.007,.016,0,0,.036,.0003);
        box(dark,.003,.001,.005,0,.0037,.033);
        for(const side of [-1,1])for(let i=0;i<3;i++)
          box(optic,.001,.005,.0008,side*.0056,0,.038+i*.002);
      }
      strainRelief(.044,t.exitM,.005);
    } else {
      strainRelief(.028,t.exitM,t.attachment==='direct-copper'?.007:.0055);
      for(let i=0;i<3;i++)box(dark,w*.60,.0015,.002,0,-h*.48,.031+i*.006,.0002);
    }
  }
  return parts;
}
