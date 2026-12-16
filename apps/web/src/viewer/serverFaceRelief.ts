import * as THREE from 'three';
import type {RackDevice,DeviceFacePort,rackDevicePortPanel} from '@aidc/core';
import {rackFrontPanelGeometry} from './rackFrontPanelGeometry.ts';
import {bevelBox} from './assets/industrialGeometry.ts';
import {hybridGpuRelief,type ChassisPiece} from './hybridGpuRelief.ts';
/** Original serviceable chassis relief. Coordinates are device-local, front at z=0, outward toward -z. */
export function serverFaceRelief(device:RackDevice,panel:ReturnType<typeof rackDevicePortPanel>,cooling:'air'|'liquid'=panel.chassisCooling??'liquid',detailed=false):ChassisPiece[]{
 if(panel.chassis==='hybrid-gpu/1')return hybridGpuRelief(device,panel,cooling,detailed);
 const parts:ChassisPiece[]=[],mh=device.heightM-.006;
 const add=(kind:string,color:string,geometry:THREE.BufferGeometry,metalness=.5)=>parts.push({kind,color,metalness,geometry});
 const box=(kind:string,color:string,w:number,h:number,d:number,x:number,y:number,z:number)=>{const g=new THREE.BoxGeometry(w,h,d);g.translate(x,y,z);add(kind,color,g);};
 const cassette=(ports:DeviceFacePort[],w:number,h:number,x:number,y:number,depth:number,vents:{x:number;z:number;widthM:number;heightM:number}[]=[])=>{
  // Dense/custom layouts can have adjacent rows too close for a projecting bezel. Preserve every other opening.
  const own=new Set(ports);if(panel.ports.some(p=>!own.has(p)&&Math.abs(p.x-x)<(w+p.widthM)/2+.001&&Math.abs(p.z-y)<(h+p.heightM)/2+.001))return;
  const holes=[...ports,...vents],face=rackFrontPanelGeometry(w,h,holes.map(p=>({...p,x:p.x-x,z:p.z-y})));face.translate(x,y,-depth);add('cassette',ports[0]?.role==='scale-out'?'#afafaa':'#292929',face,.65);
  for(const vent of vents)box('cassette-recess','#101920',vent.widthM+.001,vent.heightM+.001,.001,vent.x,vent.z,-depth+.004);
  for(const dx of [-w/2+.0008,w/2-.0008])box('cassette-edge','#777773',.0016,h,depth,x+dx,y,-depth/2);
  for(const dy of [-h/2+.0008,h/2-.0008])box('cassette-edge','#777773',w,.0016,depth,x,y+dy,-depth/2);
  for(const dx of [-w/2+.0035,w/2-.0035])for(const dy of [-h/2+.0035,h/2-.0035]){
   const g=new THREE.CylinderGeometry(.0012,.0012,.002,6);g.rotateX(Math.PI/2);g.translate(x+dx,y+dy,-depth-.0008);add('fastener','#303e49',g,.7);
  }
 };
 if(device.widthM<.12||mh<.02)return parts;
 // A projecting tray lip and a pair of U-shaped pull handles remain visible even in a frontal view.
 for(const y of [-mh/2+.002,mh/2-.002])box('tray-lip','#898985',device.widthM-.008,.004,.018,0,y,-.009);
 const gripH=Math.min(.095,mh*.62);
 for(const x of [-device.widthM/2+.022,device.widthM/2-.022]){
  for(const y of [-gripH/2,gripH/2])box('handle','#a1a19d',.014,.010,.040,x,y,-.020);
  const grip=bevelBox(.012,gripH+.008,.014,.0025).translate(x,0,-.044);
  add('handle-grip','#202c36',grip,.15);
  for(const y of [-gripH/2,gripH/2]){
   const pivot=new THREE.CylinderGeometry(.003,.003,.0016,10).rotateX(Math.PI/2).translate(x,y,-.051);
   add('handle-pivot','#a1a19d',pivot,.72);
   if(detailed)box('handle-slot','#202c36',.0035,.00065,.0005,x,y,-.052);
  }
  if(detailed)for(let i=-2;i<=2;i++)box('handle-rib','#47515a',.009,.001,.001,x,i*gripH*.11,-.051);
 }
 if(panel.profile==='layered-io'){
  // Public GPU-server photos show tall PCIe brackets rather than isolated square sockets.
  for(const port of panel.ports.filter(p=>p.role==='scale-out')){
   const vents=[];for(let row=0;row<4;row++)for(let col=0;col<3;col++)vents.push({x:port.x+(col-1)*.0075,z:port.z-.012-row*.005,widthM:.0035,heightM:.003});
   cassette([port],.035,.052,port.x,port.z-.005,.012,vents);
  }
  for(const role of ['frontend','storage','oob'] as const){
   const ports=panel.ports.filter(p=>p.role===role);if(!ports.length)continue;
   const left=Math.min(...ports.map(p=>p.x-p.widthM/2)),right=Math.max(...ports.map(p=>p.x+p.widthM/2));
   const bottom=Math.min(...ports.map(p=>p.z-p.heightM/2)),top=Math.max(...ports.map(p=>p.z+p.heightM/2));
   cassette(ports,right-left+.014,top-bottom+.010,(left+right)/2,(bottom+top)/2,role==='storage'?.010:.008);
  }
  // Shallow slats in the free space between service decks add real relief without covering port openings.
  for(let i=1;i<panel.bands.length;i++){
   const y=(panel.bands[i-1].z+panel.bands[i].z)/2;
   for(let j=0;j<12;j++)box('service-grille','#1b2934',.018,.003,.008,(j-5.5)*.026,y,-.004);
  }
  // Unpopulated service-bay covers: a visual chassis detail, not a declaration of installed NVMe drives.
  for(const z of [-device.heightM*.08,-device.heightM*.30]){
   const x=device.widthM*.35,w=.072,h=.022;
   if(panel.ports.some(p=>Math.abs(p.x-x)<(w+p.widthM)/2+.003&&Math.abs(p.z-z)<(h+p.heightM)/2+.003))continue;
   box('blank-bay','#101920',w,h,.009,x,z,-.006);
   for(const dy of [-h/2,h/2])box('bay-guide','#75828d',w,.0015,.012,x,z+dy,-.006);
   box('bay-latch','#687581',.009,.014,.006,x+w*.38,z,-.013);
   for(let i=0;i<6;i++)box('bay-vent','#2b3a46',.006,.0013,.002,x-w*.32+i*.007,z,-.011);
  }
  const controlX=-device.widthM*.43,controlY=-device.heightM*.20;
  box('control-panel','#292929',.013,.042,.008,controlX,controlY,-.006);
  for(const dy of [-.012,0,.012]){const g=new THREE.CylinderGeometry(.0023,.0023,.003,10);g.rotateX(Math.PI/2);g.translate(controlX,controlY+dy,-.012);add('control-button',dy===0?'#5e8aa6':'#a3adb6',g,.3);}
  if(cooling==='liquid')for(const [i,x] of [-device.widthM*.43,device.widthM*.43].entries()){
   const y=device.heightM*.18,body=new THREE.CylinderGeometry(.0045,.0045,.024,10,1,true);body.rotateX(Math.PI/2);body.translate(x,y,-.013);add('coolant-qd','#aab4bc',body,.75);
   for(const z of [-.026,-.017]){const ring=new THREE.TorusGeometry(.0055,.0012,4,12);ring.translate(x,y,z);add('coolant-collar','#8a98a3',ring,.7);}
   const band=new THREE.TorusGeometry(.005,.001,4,12);band.translate(x,y,-.020);add('coolant-band',i===0?'#386f9c':'#9a4c49',band,.2);
  }
  if(cooling==='air'){
   const nic=panel.bands.find(b=>b.role==='scale-out'),host=panel.bands.find(b=>b.role==='frontend');
   if(nic&&host){
    const low=host.z+.016,high=nic.z-.034,size=Math.min(.067,high-low-.006),y=(low+high)/2;
    if(size>.035)for(let i=0;i<5;i++){
     const x=(i-2)*device.widthM*.16,r=size*.41;
     box('fan-tray','#18232d',size,size,.018,x,y,-.011);
     for(const dx of [-size*.46,size*.46])box('fan-tray-edge','#73828f',.002,size,.022,x+dx,y,-.011);
     for(let ring=1;ring<=3;ring++){const g=new THREE.TorusGeometry(r*ring/3,.001,4,18);g.translate(x,y,-.023);add('fan-guard','#87939d',g,.6);}
     const hub=new THREE.CylinderGeometry(r*.19,r*.19,.005,10);hub.rotateX(Math.PI/2);hub.translate(x,y,-.020);add('fan-hub','#596a79',hub);
     for(let blade=0;blade<7;blade++){const a=blade*Math.PI*2/7,g=new THREE.BoxGeometry(r*.74,r*.20,.002);g.rotateZ(a+.35);g.translate(x+Math.cos(a)*r*.51,y+Math.sin(a)*r*.51,-.019);add('fan-blade','#374856',g,.15);}
    }
   }
  }
 }
 return parts;
}
