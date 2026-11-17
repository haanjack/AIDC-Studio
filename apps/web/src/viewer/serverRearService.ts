import * as THREE from 'three';
import {hybridGpuRegions,type RackDevice,type rackDevicePortPanel,type ServerCoolingProfile} from '@aidc/core';
import {bevelBox} from './assets/industrialGeometry.ts';
import {rackFrontPanelGeometry} from './rackFrontPanelGeometry.ts';
import type {ChassisPiece} from './hybridGpuRelief.ts';
import {rearServiceConnectors} from './serverServiceConnectors.ts';

/** Original exterior service hardware. Chassis-local +z points out of the rear.
 * No internal boards, PSU inventory, network ports or cooling capacities are inferred. */
export function rearServerService(device:RackDevice,panel:ReturnType<typeof rackDevicePortPanel>,cooling:ServerCoolingProfile,detailed:boolean):ChassisPiece[]{
 const pieces:ChassisPiece[]=[],r=hybridGpuRegions(device,cooling),w=device.widthM;
 const add=(kind:string,color:string,g:THREE.BufferGeometry,x:number,y:number,out:number,metalness=.65)=>{
  // Author in the same front-facing plane as rackFrontPanelGeometry, then turn outward.
  g.translate(-x,y,-out);g.rotateY(Math.PI);pieces.push({kind,color,metalness,geometry:g,face:'rear'});
 };
 const box=(kind:string,color:string,bw:number,bh:number,bd:number,x:number,y:number,out:number,metalness=.65)=>
  add(kind,color,detailed?bevelBox(bw,bh,bd,Math.min(.0006,bw/5,bh/5,bd/5)):new THREE.BoxGeometry(bw,bh,bd),x,y,out,metalness);
 const screw=(x:number,y:number,out:number)=>{
  const g=new THREE.CylinderGeometry(.0017,.0017,.0014,8);g.rotateX(Math.PI/2);add('rear-captive-screw','#b6bcc0',g,x,y,out,.75);
  box('rear-screw-slot','#30383e',.0022,.00045,.0003,x,y,out+.0009,.1);
 };
 const plate=(kind:string,x:number,y:number,bw:number,bh:number,out:number,holes:{x:number;z:number;widthM:number;heightM:number}[],color='#75838b')=>{
  add(kind,color,rackFrontPanelGeometry(bw,bh,holes.map(h=>({...h,x:-(h.x-x),z:h.z-y}))),x,y,out);
  // Sheet-metal return folds cast a narrow seam instead of a floating decorative line.
  for(const dx of [-bw/2,bw/2])box('rear-panel-hem','#a0aab0',.0013,bh,.006,x+dx,y,out+.001);
  for(const dy of [-bh/2,bh/2])box('rear-panel-hem','#8b979e',bw,.0013,.006,x,y+dy,out+.001);
 };
 // A flange, sloping return and inset face form one folded cassette. The rear
 // body has a matching aperture, so this depth is geometry rather than a decal.
 const formedFrame=(kind:string,x:number,y:number,bw:number,bh:number,bezelOut=.007,faceOut=-.004,lip=.002,fold=.003)=>{
  const mouthW=bw-2*lip,mouthH=bh-2*lip,innerW=mouthW-2*fold,innerH=mouthH-2*fold;
  plate(kind,x,y,bw,bh,bezelOut,[{x,z:y,widthM:mouthW,heightM:mouthH}],'#9aa8b1');
  const corners=(width:number,height:number,out:number)=>[[-width/2,-height/2,-out],[width/2,-height/2,-out],[width/2,height/2,-out],[-width/2,height/2,-out]];
  const outer=corners(mouthW,mouthH,bezelOut),inner=corners(innerW,innerH,faceOut),positions:number[]=[];
  for(let i=0;i<4;i++){const j=(i+1)%4;for(const p of [outer[i],inner[i],inner[j],outer[i],inner[j],outer[j]])positions.push(...p);}
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(positions.flatMap((_,i)=>i%3===0?[positions[i]/bw+.5,positions[i+1]/bh+.5]:[]),2));g.computeVertexNormals();
  add(kind+'-return','#788c98',g,x,y,0,.72);
  return {innerW,innerH,faceOut};
 };
 const recessedPanel=(kind:string,x:number,y:number,bw:number,bh:number,holes:{x:number;z:number;widthM:number;heightM:number}[],color='#60727e')=>{
  const {innerW,innerH,faceOut}=formedFrame(kind+'-bezel',x,y,bw,bh);
  box('rear-cassette-shadow','#0a1219',bw-.002,bh-.002,.001,x,y,faceOut-.005,.02);
  add(kind,color,rackFrontPanelGeometry(innerW,innerH,holes.map(h=>({...h,x:-(h.x-x),z:h.z-y}))),x,y,faceOut,.7);
 };
 const pressedBead=(x:number,y:number,width:number)=>{
  const shape=new THREE.Shape(),height=.0036,taper=.004;
  shape.moveTo(-width/2+taper,-height/2);shape.lineTo(width/2-taper,-height/2);shape.lineTo(width/2,0);shape.lineTo(width/2-taper,height/2);shape.lineTo(-width/2+taper,height/2);shape.lineTo(-width/2,0);shape.closePath();
  add('rear-cover-pressed-bead','#8c9ca6',new THREE.ExtrudeGeometry(shape,{depth:.0012,bevelEnabled:true,bevelSize:.0008,bevelThickness:.0008,bevelSegments:detailed?2:1,steps:1}),x,y,-.001,.72);
 };
 const pull=(x:number,y:number,height:number)=>{
  const points=[new THREE.Vector3(0,-height/2,-.012),new THREE.Vector3(0,-height/2+.003,-.023),new THREE.Vector3(0,height/2-.003,-.023),new THREE.Vector3(0,height/2,-.012)];
  const curve=new THREE.CatmullRomCurve3(points,false,'centripetal');
  const g=new THREE.TubeGeometry(curve,detailed?18:10,.0018,6,false);
  add('rear-tray-pull','#b5bec4',g,x,y,0,.75);
  for(const dy of [-height/2,height/2])box('rear-pull-foot','#68767f',.008,.006,.008,x,y+dy,.010);
 };

 const gpu=r.gpuTray;
 if(cooling==='liquid'){
  for(const cover of r.rearGpuCovers){
   const {x,z:y,widthM:bw,heightM:bh}=cover;
   recessedPanel('rear-gpu-service-cover',x,y,bw,bh,[]);
   for(const dx of [-bw/2+.005,bw/2-.005])for(const dy of [-bh/2+.005,bh/2-.005])screw(x+dx,gpu.z+dy,.008);
   for(const dy of [-bh*.19,bh*.19])pressedBead(x,y+dy,bw*.64);
   box('rear-cover-release-pocket','#16232c',.016,.004,.001,x+bw*.31,y,.000,.05);
   box('rear-cover-release','#758e9e',.010,.0017,.004,x+bw*.31,y,.001,.4);
  }
  // DLC still needs air for auxiliary electronics. Vent only this lower strip;
  // it is deliberately separate from the sealed upper GPU cassettes.
  const aux=r.rearAuxCover!,vents:{x:number;z:number;widthM:number;heightM:number}[]=[];
  const columns=Math.floor((aux.widthM-.020)/.0065);
  for(let row=-1;row<=1;row++)for(let col=0;col<columns;col++){
   const v={x:aux.x+(col-(columns-1)/2)*.0065,z:aux.z+row*.007,widthM:.0037,heightM:.0028};
   if(!r.rearFans.some(f=>Math.abs(v.x-f.x)<(v.widthM+f.widthM)/2+.003&&Math.abs(v.z-f.z)<(v.heightM+f.heightM)/2+.003))vents.push(v);
  }
  add('rear-aux-shadow','#091219',rackFrontPanelGeometry(aux.widthM-.003,aux.heightM-.003,r.rearFans.map(f=>({...f,x:-(f.x-aux.x),z:f.z-aux.z}))),aux.x,aux.z,-.007,.03);
  plate('rear-aux-vent-panel',aux.x,aux.z,aux.widthM,aux.heightM,.004,[...r.rearFans,...vents],'#8b9ca7');
  for(const side of [-1,1])screw(aux.x+side*(aux.widthM/2-.004),aux.z,.007);
 }else{
  plate('rear-fan-bulkhead',0,gpu.z,gpu.widthM,gpu.heightM*.94,.005,r.rearFans,'#34434e');
  // Removable carriers share the front tray's folds, latches and captive screws.
  for(const fan of r.rearFans){
   const {x,z:y,widthM:bw,heightM:bh}=fan;
   const {innerW,innerH,faceOut}=formedFrame('rear-fan-carrier',x,y,bw+.004,bh+.004,.022,.016,.002,.002);
   const radius=Math.min(bw,bh)*.40,face=new THREE.Shape();
   face.moveTo(-innerW/2,-innerH/2);face.lineTo(innerW/2,-innerH/2);face.lineTo(innerW/2,innerH/2);face.lineTo(-innerW/2,innerH/2);face.closePath();
   const bore=new THREE.Path();bore.absarc(0,0,radius,0,Math.PI*2,true);face.holes.push(bore);
   add('rear-fan-cassette-face','#81949f',new THREE.ExtrudeGeometry(face,{depth:.002,bevelEnabled:false,curveSegments:detailed?20:12,steps:1}),x,y,faceOut,.7);
   const ring=new THREE.TorusGeometry(Math.min(bw,bh)*.40,.0012,6,detailed?48:24);
   add('rear-fan-guard-seat','#a0adb5',ring,x,y,.022,.7);
   for(const ratio of [.25,.44,.63,.82]){
    add('rear-fan-wire-guard','#b0bcc3',new THREE.TorusGeometry(radius*ratio,.00085,5,detailed?48:28),x,y,.023,.75);
   }
   for(const angle of [Math.PI/4,-Math.PI/4]){
    const g=new THREE.CylinderGeometry(.001,.001,radius*2,6);g.rotateZ(angle);add('rear-fan-guard-spoke','#8d9faa',g,x,y,.022,.7);
   }
   for(const dx of [-bw*.43,bw*.43])screw(x+dx,y-bh*.40,.024);
  }
  for(const cover of r.rearAccessCovers){
   const {x,z:y,widthM:bw,heightM:bh}=cover,vents=[];
   for(let row=0;row<6;row++)for(const side of [-1,1])vents.push({x:x+side*bw*.19,z:y+(row-2.5)*.006,widthM:bw*.25,heightM:.0024});
   recessedPanel('rear-riser-service-cover',x,y,bw,bh,vents,'#7e929f');
   for(const dx of [-bw*.39,bw*.39])screw(x+dx,y+bh*.39,.010);
   box('rear-riser-release','#557b94',bw*.24,.005,.006,x,y-bh*.40,.014,.2);
   box('rear-riser-release-inset','#16242f',bw*.13,.0015,.001,x,y-bh*.40,.0175,.05);
  }
  for(const y of [gpu.z-gpu.heightM/2-.005,r.hostTray.z+r.hostTray.heightM/2+.003])box('rear-tier-divider','#647783',w*.88,.003,.014,0,y,.008,.65);
 }
 for(const side of [-1,1])pull(side*w*.435,gpu.z,Math.min(.050,gpu.heightM*.62));
 for(const fan of r.rearFans){
  const x=fan.x+fan.widthM*.39,height=fan.heightM*.48;
  pull(x,fan.z,height);
 }

 const host=r.hostTray,io=r.management,holes=[...panel.ports.filter(p=>p.face==='rear'),...r.rearIoOpenings];
 plate('rear-host-tray',0,host.z,host.widthM,host.heightM-.008,.004,holes,'#596a76');
 plate('rear-io-shield',io.x,io.z,io.widthM,io.heightM,.007,holes,'#9ca8af');
 for(const x of [-host.widthM*.46,host.widthM*.46]){screw(x,host.z,.007);pull(x,host.z,.023);}
 for(const x of [io.x-io.widthM/2+.004,io.x+io.widthM/2-.004])for(const dy of [-io.heightM/2+.004,io.heightM/2-.004])screw(x,io.z+dy,.010);

 pieces.push(...rearServiceConnectors(r.rearIoOpenings,detailed));
 return pieces;
}
