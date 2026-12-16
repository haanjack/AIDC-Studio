import * as THREE from 'three';
import {compactHostRegions,type RackDevice,type rackDevicePortPanel} from '@aidc/core';
import {bevelBox} from './assets/industrialGeometry.ts';
import {perforatedPanel} from './assets/perforatedPanel.ts';
import {rackFrontPanelGeometry} from './rackFrontPanelGeometry.ts';
import {rearServiceConnectors} from './serverServiceConnectors.ts';
import type {ChassisPiece} from './hybridGpuRelief.ts';

/** Unbranded exterior carrier blanks / service covers, not an installed drive or PSU BOM.
 * Same physical rear sockets as cabling. No internal boards or memory are modelled. */
export function compactHostRelief(device:RackDevice,panel:ReturnType<typeof rackDevicePortPanel>,detailed:boolean):ChassisPiece[]{
 const r=compactHostRegions(device),w=device.widthM,h=device.heightM,result:ChassisPiece[]=[];
 const add=(kind:string,color:string,g:THREE.BufferGeometry,x:number,y:number,out:number,face:'front'|'rear'='front',metalness=.5)=>{
  g.translate(face==='rear'?-x:x,y,-out);if(face==='rear')g.rotateY(Math.PI);result.push({kind,color,metalness,geometry:g,face});
 };
 const box=(kind:string,color:string,bw:number,bh:number,bd:number,x:number,y:number,out:number,face:'front'|'rear'='front',metalness=.5)=>
  add(kind,color,detailed?bevelBox(bw,bh,bd,Math.min(.0005,bw/5,bh/5,bd/5)):new THREE.BoxGeometry(bw,bh,bd),x,y,out,face,metalness);
 const screw=(x:number,y:number,out:number,face:'front'|'rear')=>{
  const g=new THREE.CylinderGeometry(.0016,.0016,.0013,8);g.rotateX(Math.PI/2);add('host-captive-screw','#acb6bd',g,x,y,out,face,.75);
  box('host-screw-slot','#17212a',.0020,.0004,.00025,x,y,out+.0008,face,.1);
 };
 for(const face of ['front','rear'] as const){
  for(const y of [-h/2+.004,h/2-.004])box('host-fold','#7a8790',w-.004,.002,.010,0,y,.002,face,.65);
  for(const x of [-w/2+.009,w/2-.009])screw(x,h/2-.010,.005,face);
 }
 // Recessed carrier seats and formed latch faces make 8-bay CPU and 24-bay
 // storage appearances distinct, without declaring drive populations.
 for(const bay of r.bays){
  const {x,z:y,widthM:bw,heightM:bh}=bay;
  box('host-carrier-seat','#090e13',bw+.0006,bh+.0006,.001,x,y,-.004,'front',.05);
  const vents=[];
  const rows=r.storage?8:3,columns=r.storage?1:5;
  for(let row=0;row<rows;row++)for(let col=0;col<columns;col++)vents.push({x:x+(col-(columns-1)/2)*(bw*.68/columns),z:y+(row-(rows-1)/2)*(bh*.55/rows),widthM:bw*.48/columns,heightM:Math.min(.0022,bh*.30/rows)});
  const face=rackFrontPanelGeometry(bw-.001,bh-.001,vents.map(v=>({...v,x:v.x-x,z:v.z-y})));
  add('host-carrier-face','#26313a',face,x,y,.006,'front',.25);
  for(const dy of [-bh/2+.001,bh/2-.001])box('host-carrier-fold','#5b6873',bw-.001,.0015,.007,x,y+dy,.007,'front',.5);
  const latchW=r.storage?bw*.65:.009,latchH=r.storage?.005:bh*.64,latchX=r.storage?x:x+bw*.39,latchY=r.storage?y-bh*.39:y;
  box('host-carrier-latch','#82939e',latchW,latchH,.003,latchX,latchY,.010,'front',.65);
  box('host-carrier-release',r.storage?'#bc8650':'#40697f',latchW*.68,Math.min(.004,latchH*.65),.0018,latchX,latchY,.012,'front',.1);
  // Pivoting pulls follow the long edge, clear of the perforated carrier faces.
  const span=r.storage?bh*.65:bw*.68;
  const px=r.storage?x-bw*.388:x, py=r.storage?y:y-bh*.36;
  box('host-bail','#697986',r.storage?.002:span,r.storage?span:.002,.0028,px,py,.010,'front',.62);
  for(const side of [-1,1]){
   const pinX=r.storage?px:px+side*span/2,pinY=r.storage?py+side*span/2:py;
   box('host-bail','#697986',.0025,.0025,.005,pinX,pinY,.008,'front',.62);
   if(detailed)add('host-pivot','#acb6bd',new THREE.CylinderGeometry(.001,.001,.0008,8).rotateX(Math.PI/2),pinX,pinY,.0116,'front',.75);
  }
  box('host-carrier-id-window','#0c1821',Math.min(.006,bw*.42),.003,.0008,x,y+bh*.38,.008,'front',.05);
 }
 // Front rack ears, formed grips and a recessed control strip.
 for(const side of [-1,1]){
  const x=side*(w/2-.012);
  if(!device.mounting?.fits)box('host-rack-ear','#6f7d88',.019,h-.010,.005,x,0,.006,'front',.6);
  const gripH=Math.min(.035,h*.45);
  for(const dy of [-gripH/2,gripH/2])box('host-grip-foot','#a3b0ba',.009,.004,.016,x,dy,.016,'front',.65);
  box('host-grip','#24323d',.006,gripH,.006,x,0,.025,'front',.15);
  if(detailed)for(let i=-2;i<=2;i++)box('host-grip-rib','#42535f',.0064,.001,.0012,x,i*gripH*.13,.028,'front',.1);
 }
 const controlX=-w/2+.023;
 box('host-control-strip','#17222c',.009,h-.020,.003,controlX,0,.008,'front',.1);
 for(const [i,color] of ['#7b9aab','#a6b4bd','#314d61'].entries()){
  const g=new THREE.CylinderGeometry(.0015,.0015,.0014,10);g.rotateX(Math.PI/2);add('host-control-button',color,g,controlX,(i-1)*.007,.010);
 }
 // Individual rear adapter shields are actually cut at every addressed cage.
 for(const role of ['frontend','storage','oob'] as const){
  const ports=panel.ports.filter(p=>p.role===role);if(!ports.length)continue;
  const left=Math.min(...ports.map(p=>p.x-p.widthM/2))-.004,right=Math.max(...ports.map(p=>p.x+p.widthM/2))+.004,y=ports[0].z,bh=Math.max(...ports.map(p=>p.heightM))+.007,x=(left+right)/2;
  add('host-adapter-shield','#a0acb5',rackFrontPanelGeometry(right-left,bh,ports.map(p=>({...p,x:-(p.x-x),z:p.z-y}))),x,y,.004,'rear',.7);
  for(const dx of [-1,1])screw(x+dx*((right-left)/2-.002),y+bh/2-.002,.006,'rear');
 }
 // The host I/O shield has real USB/VGA cut-outs; shared hardware preserves
 // the GPU asset's existing VGA/USB geometry rather than substituting blocks.
 const ioX=-w*.18,ioWidth=w*.27,ioHeight=.023;
 add('host-io-shield','#9eabb3',rackFrontPanelGeometry(ioWidth,ioHeight,r.rearIoOpenings.map(p=>({...p,x:-(p.x-ioX),z:p.z-r.hostZ}))),ioX,r.hostZ,.004,'rear',.7);
 result.push(...rearServiceConnectors(r.rearIoOpenings,detailed));
 for(const vent of r.rearVents){
  box('host-exhaust-pocket','#080f15',vent.widthM,vent.heightM,.001,vent.x,vent.z,-.004,'rear',.05);
  const g=perforatedPanel(vent.widthM,vent.heightM,detailed?.0045:.008,160);g.rotateY(Math.PI);add('host-exhaust','#82919c',g,vent.x,vent.z,.003,'rear',.6);
 }
 for(const cover of r.unusedRisers){
  box('host-riser-cover','#788a96',cover.widthM,cover.heightM,.002,cover.x,cover.z,.005,'rear',.6);
  for(const x of [-cover.widthM*.47,cover.widthM*.47])screw(x,cover.z,.007,'rear');
 }
 for(const bay of r.powerBays){
  const {x,z:y,widthM:bw,heightM:bh}=bay;
  box('host-power-seat','#101820',bw+.002,bh+.002,.002,x,y,-.003,'rear',.05);
  const slots=Array.from({length:5},(_,i)=>({x:x-bw*.20,z:y+(i-2)*.004,widthM:bw*.38,heightM:.0015}));
  add('host-power-service-cover','#596b77',rackFrontPanelGeometry(bw,bh,slots.map(p=>({...p,x:-(p.x-x),z:p.z-y}))),x,y,.006,'rear',.65);
  for(const dx of [-bw*.42,bw*.42])box('host-power-fold','#8f9fa9',.0015,bh,.009,x+dx,y,.007,'rear',.65);
  if(device.slot.componentRef==='node-storage-nvme-24'){
   box('host-ac-inlet-rim','#9baab3',.021,.015,.002,x-.004,y,.008,'rear',.65);
   box('host-ac-inlet','#111a21',.017,.011,.001,x-.004,y,.0095,'rear',.1);
  }
  box('host-power-release','#4b7c88',.007,bh*.52,.003,x+bw*.32,y,.010,'rear',.1);
  screw(x-bw*.40,y+bh*.36,.008,'rear');
 }
 return result;
}
