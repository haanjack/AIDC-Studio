import * as THREE from 'three';
import {bevelBox} from './assets/industrialGeometry.ts';
import {rackFrontPanelGeometry} from './rackFrontPanelGeometry.ts';
import type {ChassisPiece} from './hybridGpuRelief.ts';

/** Exterior rear service sockets only; no new network endpoints or device inventory. */
export function rearServiceConnectors(openings:{kind:'usb-a'|'vga';x:number;z:number;widthM:number;heightM:number}[],detailed:boolean):ChassisPiece[]{
 const pieces:ChassisPiece[]=[];
 const add=(kind:string,color:string,g:THREE.BufferGeometry,x:number,y:number,out:number,metalness=.65)=>{
  // Author in the same front-facing plane as rackFrontPanelGeometry, then turn outward.
  g.translate(-x,y,-out);g.rotateY(Math.PI);pieces.push({kind,color,metalness,geometry:g,face:'rear'});
 };
 const box=(kind:string,color:string,bw:number,bh:number,bd:number,x:number,y:number,out:number,metalness=.65)=>
  add(kind,color,detailed?bevelBox(bw,bh,bd,Math.min(.0006,bw/5,bh/5,bd/5)):new THREE.BoxGeometry(bw,bh,bd),x,y,out,metalness);
 for(const port of openings.filter(p=>p.kind==='usb-a')){
  const shape=new THREE.Shape();shape.moveTo(-.0072,-.0032);shape.lineTo(.0072,-.0032);shape.lineTo(.0072,.0032);shape.lineTo(-.0072,.0032);shape.closePath();
  const hole=new THREE.Path();hole.moveTo(-.006,-.0023);hole.lineTo(-.006,.0023);hole.lineTo(.006,.0023);hole.lineTo(.006,-.0023);hole.closePath();shape.holes.push(hole);
  add('rear-usb-shell','#aeb9bf',new THREE.ExtrudeGeometry(shape,{depth:.007,bevelEnabled:false,steps:1}),port.x,port.z,.012,.75);
  box('rear-usb-pocket','#0a1219',.013,.0055,.001,port.x,port.z,.003,.05);
  box('rear-usb-tongue','#385d75',.010,.0014,.004,port.x,port.z-.0009,.007,.1);
  for(let i=0;i<4;i++)box('rear-usb-contact','#b39a64',.00055,.0002,.0025,port.x+(i-1.5)*.0018,port.z-.0001,.006,.5);
 }
 const vga=openings.find(p=>p.kind==='vga')!;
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
