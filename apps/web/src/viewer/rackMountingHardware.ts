import * as THREE from 'three';
import type {RackDevice} from '@aidc/core';
import type {ChassisPiece} from './hybridGpuRelief.ts';
import {bevelBox} from './assets/industrialGeometry.ts';

/** Rounded mounting slots through real 2 mm sheet metal. Local face points -Z. */
export function mountingPlate(width:number,height:number,holes:{x:number;y:number;width?:number;height?:number}[],thickness=.002){
 const shape=new THREE.Shape();shape.moveTo(-width/2,-height/2);shape.lineTo(width/2,-height/2);shape.lineTo(width/2,height/2);shape.lineTo(-width/2,height/2);shape.closePath();
 for(const hole of holes){
  const bw=hole.width??.009,bh=hole.height??.007,r=bh/2,dx=Math.max(0,(bw-bh)/2),p=new THREE.Path();
  p.moveTo(hole.x-dx,hole.y+r);p.lineTo(hole.x+dx,hole.y+r);p.absarc(hole.x+dx,hole.y,r,Math.PI/2,-Math.PI/2,true);p.lineTo(hole.x-dx,hole.y-r);p.absarc(hole.x-dx,hole.y,r,-Math.PI/2,-Math.PI*1.5,true);p.closePath();shape.holes.push(p);
 }
 return new THREE.ExtrudeGeometry(shape,{depth:thickness,bevelEnabled:false,steps:1,curveSegments:8});
}

/** Front ears and original adjustable side ledges; no OEM rail kit is inferred.
 * Geometry is device-local, including rear shoes at the shared rack datum. */
export function rackDeviceMountingRelief(device:RackDevice,detailed:boolean):ChassisPiece[]{
 const m=device.mounting;if(!m?.fits)return [];
 const pieces:ChassisPiece[]=[],h=device.heightM;
 const add=(kind:string,color:string,g:THREE.BufferGeometry,metalness=.65)=>pieces.push({kind,color,geometry:g,metalness});
 const box=(kind:string,color:string,w:number,bh:number,d:number,x:number,y:number,z:number)=>{const g=detailed?bevelBox(w,bh,d,Math.min(.0004,w/6,bh/6,d/6)):new THREE.BoxGeometry(w,bh,d);g.translate(x,y,z);add(kind,color,g);};
 for(const side of [-1,1]){
  const inner=m.earInnerX,outer=m.panelSpanM/2,cx=side*(inner+outer)/2,width=outer-inner;
  const ear=mountingPlate(width,h-.008,m.boltYs.map(y=>({x:side*m.holeX-cx,y})));ear.translate(cx,0,-.005);add('mount-ear','#788691',ear);
  for(const y of m.boltYs)pieces.push(...mountingBolt(side*m.holeX,y,-.005,detailed));
  const floor=-h/2+.003,start=device.frontM-m.frontM-.001,end=device.frontM-m.rearM+.001,depth=end-start;
  box('mount-slide-ledge','#7f8c95',.012,.002,depth,side*(m.bodyWidthM/2+.004),floor-.001,(start+end)/2);
  box('mount-slide-web','#596d7b',.0015,.010,depth,side*(m.bodyWidthM/2+.00925),floor+.005,(start+end)/2);
  const shoeY=-h/2+m.pitchM/2,rearZ=device.frontM-m.rearM+.005;
  const shoe=mountingPlate(.016,m.pitchM-.002,[{x:0,y:0}]);shoe.rotateY(Math.PI);shoe.translate(side*m.holeX,shoeY,rearZ);add('mount-rear-shoe','#788691',shoe);
  // This shoe faces +Z; a turned bolt is placed in the same device coordinate system.
  for(const p of mountingBolt(-side*m.holeX,shoeY,-rearZ,detailed)){p.geometry.rotateY(Math.PI);pieces.push(p);}
 }
 return pieces;
}

/** Face surface at z; bolt head projects outward (-Z), shank passes inward. */
export function mountingBolt(x:number,y:number,z:number,detailed:boolean):ChassisPiece[]{
 const pieces:ChassisPiece[]=[],add=(kind:string,color:string,g:THREE.BufferGeometry,metalness=.7)=>{g.translate(x,y,z);pieces.push({kind,color,geometry:g,metalness});};
 const washer=new THREE.RingGeometry(.0031,.006,detailed?24:12);washer.rotateY(Math.PI);washer.translate(0,0,-.0002);add('mount-washer','#929ea6',washer);
 const head=new THREE.CylinderGeometry(.0057,.0057,.004,6);head.rotateX(Math.PI/2);head.translate(0,0,-.0022);add('mount-bolt','#a8b2b9',head);
 const shank=new THREE.CylinderGeometry(.0029,.0029,.011,8);shank.rotateX(Math.PI/2);shank.translate(0,0,.005);add('mount-shank','#697a85',shank);
 const slot=new THREE.BoxGeometry(.0042,.0008,.0002);slot.translate(0,0,-.0043);add('mount-bolt-slot','#1d2a33',slot,.1);
 return pieces;
}
