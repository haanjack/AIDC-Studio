import * as THREE from 'three';
import {hybridGpuRegions,type RackDevice,type rackDevicePortPanel,type ServerCoolingProfile} from '@aidc/core';
import {bevelBox} from './assets/industrialGeometry.ts';
import {rackFrontPanelGeometry} from './rackFrontPanelGeometry.ts';
import type {ChassisPiece} from './hybridGpuRelief.ts';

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
 const pull=(x:number,y:number,height:number)=>{
  const points=[new THREE.Vector3(0,-height/2,-.012),new THREE.Vector3(0,-height/2+.003,-.023),new THREE.Vector3(0,height/2-.003,-.023),new THREE.Vector3(0,height/2,-.012)];
  const curve=new THREE.CatmullRomCurve3(points,false,'centripetal');
  const g=new THREE.TubeGeometry(curve,detailed?18:10,.0018,6,false);
  add('rear-tray-pull','#b5bec4',g,x,y,0,.75);
  for(const dy of [-height/2,height/2])box('rear-pull-foot','#68767f',.008,.006,.008,x,y+dy,.010);
 };

 const gpu=r.gpuTray;
 if(cooling==='liquid'){
  for(const side of [-1,1]){
   const x=side*w*.19,bw=w*.36,bh=gpu.heightM*.82;
   plate('rear-gpu-service-cover',x,gpu.z,bw,bh,.006,[]);
   for(const dx of [-bw/2+.005,bw/2-.005])for(const dy of [-bh/2+.005,bh/2-.005])screw(x+dx,gpu.z+dy,.008);
   for(const dy of [-bh*.20,bh*.20])box('rear-cover-pressed-rib','#87949c',bw*.70,.0014,.002,x,gpu.z+dy,.007);
  }
 }else{
  plate('rear-fan-bulkhead',0,gpu.z,gpu.widthM,gpu.heightM*.94,.005,r.rearFans,'#34434e');
  // Removable carriers share the front tray's folds, latches and captive screws.
  for(const fan of r.rearFans){
   const {x,z:y,widthM:bw,heightM:bh}=fan;
   for(const dx of [-bw/2,bw/2])box('rear-fan-carrier','#2b3741',.005,bh+.005,.006,x+dx,y,.021,.35);
   for(const dy of [-bh/2,bh/2])box('rear-fan-carrier','#2b3741',bw+.005,.005,.006,x,y+dy,.021,.35);
   const ring=new THREE.TorusGeometry(Math.min(bw,bh)*.40,.0012,6,detailed?48:24);
   add('rear-fan-guard-seat','#a0adb5',ring,x,y,.022,.7);
   for(const dx of [-bw*.43,bw*.43])screw(x+dx,y-bh*.40,.024);
  }
  for(const cover of r.rearAccessCovers){
   const {x,z:y,widthM:bw,heightM:bh}=cover,vents=[];
   for(let row=0;row<6;row++)for(const side of [-1,1])vents.push({x:x+side*bw*.19,z:y+(row-2.5)*.006,widthM:bw*.25,heightM:.0024});
   box('rear-riser-shadow','#0b131a',bw-.004,bh-.004,.001,x,y,-.009,.05);
   plate('rear-riser-service-cover',x,y,bw,bh,.007,vents,'#87949d');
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

 for(const port of r.rearIoOpenings.filter(p=>p.kind==='usb-a')){
  const shape=new THREE.Shape();shape.moveTo(-.0072,-.0032);shape.lineTo(.0072,-.0032);shape.lineTo(.0072,.0032);shape.lineTo(-.0072,.0032);shape.closePath();
  const hole=new THREE.Path();hole.moveTo(-.006,-.0023);hole.lineTo(-.006,.0023);hole.lineTo(.006,.0023);hole.lineTo(.006,-.0023);hole.closePath();shape.holes.push(hole);
  add('rear-usb-shell','#aeb9bf',new THREE.ExtrudeGeometry(shape,{depth:.007,bevelEnabled:false,steps:1}),port.x,port.z,.012,.75);
  box('rear-usb-pocket','#0a1219',.013,.0055,.001,port.x,port.z,.003,.05);
  box('rear-usb-tongue','#385d75',.010,.0014,.004,port.x,port.z-.0009,.007,.1);
  for(let i=0;i<4;i++)box('rear-usb-contact','#b39a64',.00055,.0002,.0025,port.x+(i-1.5)*.0018,port.z-.0001,.006,.5);
 }
 const vga=r.rearIoOpenings.find(p=>p.kind==='vga')!;
 const outline=(bw:number,bh:number)=>{
  const shape=new THREE.Shape();shape.moveTo(-bw*.40,-bh/2);shape.lineTo(bw*.40,-bh/2);shape.lineTo(bw/2,bh*.35);shape.lineTo(bw*.46,bh/2);shape.lineTo(-bw*.46,bh/2);shape.lineTo(-bw/2,bh*.35);shape.closePath();return shape;
 };
 // HD15 shell-E proportions: 30.80 mm flange, 24.99 mm screw centres,
 // 16.34 mm insert and 2.29 mm horizontal contact pitch (NorComp 180 drawing).
 const flangeHoles=[vga,...[-1,1].map(s=>({x:vga.x+s*.02499/2,z:vga.z,widthM:.003,heightM:.003}))];
 add('vga-flange','#aab4bd',rackFrontPanelGeometry(.0308,.0126,flangeHoles.map(h=>({...h,x:-(h.x-vga.x),z:h.z-vga.z}))),vga.x,vga.z,.008,.8);
 const shell=outline(.0192,.0094),mouth=outline(.0170,.0082);shell.holes.push(new THREE.Path(mouth.getPoints().reverse()));
 add('vga-shell','#aab4bd',new THREE.ExtrudeGeometry(shell,{depth:.005,bevelEnabled:false,steps:1}),vga.x,vga.z,.014,.8);
 const insert=outline(.01634,.0079);
 for(let row=0;row<3;row++)for(let col=0;col<5;col++){
  const x=(col-2)*.00229+(row%2)*.001145,y=(row-1)*.002,hole=new THREE.Path();hole.absarc(-x,y,.00043,0,Math.PI*2,true);insert.holes.push(hole);
 }
 add('vga-female-insert','#365681',new THREE.ExtrudeGeometry(insert,{depth:.0015,bevelEnabled:false,steps:1,curveSegments:6}),vga.x,vga.z,.012,.1);
 const backing=new THREE.ShapeGeometry(outline(.01634,.0079));backing.rotateY(Math.PI);
 add('vga-contact-pocket','#111a20',backing,vga.x,vga.z,.0095,.05);
 for(const dx of [-.02499/2,.02499/2]){
  const hex=new THREE.Shape();for(let i=0;i<6;i++){const a=i*Math.PI/3;if(i)hex.lineTo(Math.cos(a)*.0025,Math.sin(a)*.0025);else hex.moveTo(Math.cos(a)*.0025,Math.sin(a)*.0025);}hex.closePath();
  const hole=new THREE.Path();hole.absarc(0,0,.0009,0,Math.PI*2,true);hex.holes.push(hole);
  add('vga-jackscrew','#adb6bb',new THREE.ExtrudeGeometry(hex,{depth:.006,bevelEnabled:false,steps:1,curveSegments:5}),vga.x+dx,vga.z,.014,.8);
 }
 return pieces;
}
