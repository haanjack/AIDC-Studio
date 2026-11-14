import * as THREE from 'three';
import {mergeGeometries} from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {rackDeviceLayout,rackDevicePortPanel,type CatalogItem,type RackSlotMap} from '@aidc/core';
import type {EquipmentModel,ModelPart} from './models.ts';
import {CABLE_APPEARANCE,cableVisualKind,type CablePalette} from './cableAppearance.ts';
import {rackDeviceLabelTexture} from './textures.ts';
import {rackFrontPanelGeometry} from './rackFrontPanelGeometry.ts';
import {serverFaceRelief} from './serverFaceRelief.ts';
import {serverVentZones,perforatedVentMaterial} from './serverVentilation.ts';
import { bevelBox, metricSurfaceUV } from './assets/industrialGeometry.ts';
import { industrialMaterial } from './assets/surfaceMaps.ts';
import { perforatedPanel } from './assets/perforatedPanel.ts';

/** Original, generic open-front cabinet. Uses the same placement/U map as the inspector and cable ports. */
export function rackDetailModel(item:CatalogItem,map:RackSlotMap,lookup:(id:string)=>CatalogItem|undefined,detailed=false,palette:CablePalette=CABLE_APPEARANCE):EquipmentModel{
 const {w,d,h}=item.dims,layout=rackDeviceLayout(item,map,lookup),parts:ModelPart[]=[];
 const buckets=new Map<string,{geometries:THREE.BufferGeometry[];color:string;metalness:number}>();
 const labelParts=new Map<string,THREE.BufferGeometry[]>();
 const ventGeometries:THREE.BufferGeometry[]=[];
 const label=(text:string,geometry:THREE.BufferGeometry)=>{const list=labelParts.get(text)??[];list.push(geometry);labelParts.set(text,list);};
 const add=(key:string,color:string,width:number,height:number,depth:number,x:number,y:number,z:number,metalness=.35)=>{
  const bucket=buckets.get(key)??{geometries:[],color,metalness};buckets.set(key,bucket);
  const g=detailed?bevelBox(width,height,depth,.0012):new THREE.BoxGeometry(width,height,depth);g.translate(x,y,z);bucket.geometries.push(g);
 };
 // No opaque front door or center bar in the inspection representation.
 for(const x of [-w/2+.025,w/2-.025])for(const z of [-d/2+.02,d/2-.02])add('frame','#27323c',.035,h-.06,.035,x,h/2,z,.25);
 for(const x of [-w/2+.04,w/2-.04])for(const z of [-d/2+.04,d/2-.04])add('feet','#171b1f',.04,.022,.04,x,.011,z,.02);
 for(const y of [.04,h-.025]){
  add('frame','#27323c',w,.035,d,0,y,0,.25);
 }
 for(const x of [-w/2+.008,w/2-.008])add('shell','#202830',.012,h-.12,d-.08,x,h/2,0);
 add('shell','#202830',w-.06,h-.12,.012,0,h/2,d/2-.015);
 // Front vertical cable-management rails sit beside the equipment, leaving the device faces clear.
 for(const x of [-w/2+.055,w/2-.055]){
  add('manager','#151c24',.025,h-.18,.035,x,h/2,-d/2-.09);
  for(let y=.18;y<h-.08;y+=.18)add('manager','#151c24',.05,.012,.075,x,y,-d/2-.095);
 }
 for(const device of layout.devices){
  const slot=device.slot;if(['blank','reserved'].includes(slot.category))continue;
  const mh=Math.max(.006,device.heightM-.006),faceZ=-device.frontM;
  const network=device.kind==='network',bodyColor=network?'#536879':device.kind==='power'?'#58616a':device.kind==='server'?'#8b949c':'#36424d';
  const panel=rackDevicePortPanel(item,device,lookup),wall=.002;
  // Chassis walls surround a hollow volume. The front plate is perforated using the same port map as the cables.
  for(const x of [-device.widthM/2+wall/2,device.widthM/2-wall/2])add('body-'+device.kind,bodyColor,wall,mh,device.depthM,x,device.centerM,faceZ+device.depthM/2);
  for(const y of [-mh/2+wall/2,mh/2-wall/2])add('body-'+device.kind,bodyColor,device.widthM,wall,device.depthM,0,device.centerM+y,faceZ+device.depthM/2);
  add('body-'+device.kind,bodyColor,device.widthM,mh,wall,0,device.centerM,faceZ+device.depthM-wall/2);
  const ventZones=serverVentZones(device,panel);
  const face=rackFrontPanelGeometry(device.widthM,mh,[...panel.ports,...ventZones]);face.translate(0,device.centerM,faceZ-.002);
  for(const vent of ventZones){
   const grille=detailed?perforatedPanel(vent.widthM,vent.heightM):new THREE.PlaneGeometry(vent.widthM,vent.heightM),uv=grille.getAttribute('uv');
   if(!detailed)for(let i=0;i<uv.count;i++)uv.setXY(i,uv.getX(i)*vent.widthM/.0045,uv.getY(i)*vent.heightM/.0045);
   grille.rotateY(Math.PI);grille.translate(vent.x,device.centerM+vent.z,faceZ-.0025);ventGeometries.push(grille);
   add('vent-backing','#0c141a',vent.widthM,vent.heightM,.002,vent.x,device.centerM+vent.z,faceZ+.009,.05);
  }
  const faceBucket=buckets.get('body-'+device.kind)!;faceBucket.geometries.push(face);
  if(device.kind==='server')for(const piece of serverFaceRelief(device,panel,(item.cooling?.liquidFraction??0)>.5?'liquid':'air')){
   piece.geometry.translate(0,device.centerM,faceZ);const key='server-'+piece.kind+piece.color,bucket=buckets.get(key)??{geometries:[],color:piece.color,metalness:piece.metalness};bucket.geometries.push(piece.geometry);buckets.set(key,bucket);
  }
  add('ears','#8c969e',.022,Math.min(.08,mh),.018,-device.widthM/2+.008,device.centerM,faceZ-.006,.65);
  add('ears','#8c969e',.022,Math.min(.08,mh),.018,device.widthM/2-.008,device.centerM,faceZ-.006,.65);
  if(typeof document!=='undefined'){
   const text=`${slot.role?slot.role[0].toUpperCase()+slot.role.slice(1):slot.label} · ${map.unit}${slot.uStart}${slot.units>1?'–'+slot.uEnd:''}`;
   const height=Math.min(.008,mh*.10),width=Math.min(.17,device.widthM*.42),geometry=new THREE.PlaneGeometry(width,height);
   geometry.rotateY(Math.PI);geometry.translate(-device.widthM*.19,device.centerM+mh/2-height*.65,faceZ-.011);
   label(text,geometry);
  }
  const cages=new Set<string>();
  for(const port of panel.ports){
   const cage=port.cage??port.name;if(cages.has(cage))continue;cages.add(cage);
   const x=port.x,y=device.centerM+port.z,pw=port.widthM,ph=port.heightM;
   // Four cage walls extend into the open chassis; the dark pocket is recessed, not a block on the face.
   for(const dx of [-pw/2+.0006,pw/2-.0006])add('port-frame','#a6b2bd',.0012,ph,.030,x+dx,y,faceZ+.014,.6);
   for(const dy of [-ph/2+.0006,ph/2-.0006])add('port-frame','#a6b2bd',pw,.0012,.030,x,y+dy,faceZ+.014,.6);
   add('port-socket','#090f15',pw-.002,ph-.002,.001,x,y,faceZ+.030,.1);
  }
  if(network&&slot.ports){
   const role=cableVisualKind(slot.fabric??'',slot.fabricKey),color=palette[role].color;
   add('role-'+role,color,device.widthM*.8,.004,.004,0,device.centerM-mh/2+.006,faceZ-.006,.1);
  }else if(panel.ports.length){
   // Separate front service decks; RDMA cards are centered independently from the host/storage/BMC connectors.
   for(let i=1;i<panel.bands.length;i++){
    const y=device.centerM+(panel.bands[i-1].z+panel.bands[i].z)/2;
    add('io-deck','#202d38',device.widthM-.015,.002,device.depthM*.65,0,y,faceZ+device.depthM*.325+.01);
   }
   if(typeof document!=='undefined'&&panel.profile==='layered-io')for(const band of panel.bands){
    const geometry=new THREE.PlaneGeometry(device.widthM*.16,.006);geometry.rotateY(Math.PI);geometry.translate(-device.widthM*.39,device.centerM+band.z+(band.role==='scale-out'?.022:.016),faceZ-.014);
    label(band.label,geometry);
   }
  }else{
   // Recessed ventilation and handles distinguish a server chassis from the network port bank.
   const slots=Math.min(18,Math.max(4,Math.floor(device.widthM/.025)));
   for(let i=0;i<slots;i++)add('vent','#141d25',.008,Math.max(.008,mh*.55),.004,(i-(slots-1)/2)*.022,device.centerM,faceZ-.003,.05);
   for(const x of [-device.widthM*.42,device.widthM*.42])add('handles','#a6b2bd',.009,Math.min(.07,mh*.65),.035,x,device.centerM,faceZ-.018,.65);
  }
 }
 for(const [key,bucket] of buckets){
  const prepared=bucket.geometries.map(g=>g.index?g.toNonIndexed():g);
  const geometry=mergeGeometries(prepared,false);new Set([...prepared,...bucket.geometries]).forEach(g=>g.dispose());
  if(geometry&&detailed)metricSurfaceUV(geometry);
  if(geometry)parts.push({geometry,material:detailed?industrialMaterial(key.startsWith('body-')||['shell','frame','manager','feet'].includes(key)?'powder':'brushed',bucket.color,bucket.metalness):new THREE.MeshStandardMaterial({color:bucket.color,roughness:.55,metalness:bucket.metalness}),tint:key.startsWith('body-'),castShadow:true});
 }
 for(const [text,geometries] of labelParts){const geometry=mergeGeometries(geometries,false);geometries.forEach(g=>g.dispose());if(geometry)parts.push({geometry,material:new THREE.MeshBasicMaterial({map:rackDeviceLabelTexture(text),toneMapped:false}),tint:false,castShadow:false});}
 if(ventGeometries.length){const geometry=mergeGeometries(ventGeometries,false);ventGeometries.forEach(g=>g.dispose());if(geometry){if(detailed)metricSurfaceUV(geometry);parts.push({geometry,material:detailed?industrialMaterial('brushed','#9da8b0',.65):perforatedVentMaterial(),tint:false,castShadow:detailed});}}
 return {parts,source:'procedural',dims:{w,d,h}};
}
