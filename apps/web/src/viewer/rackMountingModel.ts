import * as THREE from 'three';
import {mergeGeometries} from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type {rackDeviceLayout,RackMountingProfile} from '@aidc/core';
import {EIA_RENDER_INTERFACE} from '@aidc/core';
import type {ModelPart} from './models.ts';
import type {RackBlankingLayout} from './rackBlanking.ts';
import {rackFrontPanelGeometry} from './rackFrontPanelGeometry.ts';
import {mountingPlate} from './rackMountingHardware.ts';
import {industrialMaterial} from './assets/surfaceMaps.ts';
import {metricSurfaceUV} from './assets/industrialGeometry.ts';

export type RackMountingState={schema:'aidc.rack-mounting/1';profile:RackMountingProfile;devices:{slotU:number;units:number;kind:string;mounting:NonNullable<ReturnType<typeof rackDeviceLayout>['devices'][number]['mounting']>}[];failures:number};
const atlases=new Map<number,THREE.Texture>();
function unitAtlas(units:number){
 if(typeof document==='undefined')return undefined;const cached=atlases.get(units);if(cached)return cached;
 const cell=Math.max(1,Math.min(256,Math.floor(16384/units))),canvas=document.createElement('canvas');canvas.width=Math.max(16,Math.round(cell*.135));canvas.height=cell*units;
 const ctx=canvas.getContext('2d');if(!ctx)return undefined;
 ctx.fillStyle='#d7dce0';ctx.font=`bold ${Math.max(1,Math.round(cell*.07))}px monospace`;ctx.textAlign='center';ctx.textBaseline='middle';
 for(let u=1;u<=units;u++)ctx.fillText(String(u),canvas.width/2,canvas.height-(u-.5)*cell);
 const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;texture.name=`rack-unit-atlas-${units}`;atlases.set(units,texture);return texture;
}

/** Original punched uprights, attachment tabs and fitted cage nuts. All
 * mounting positions use the same U datum as the devices and blank panels. */
export function rackMountingModel(layout:ReturnType<typeof rackDeviceLayout>,blanking:RackBlankingLayout,detailed:boolean):{parts:ModelPart[];state?:RackMountingState}{
 const profile=layout.frame.mounting;if(!profile)return {parts:[]};
 const devices=layout.devices.filter(d=>!['blank','reserved'].includes(d.slot.category)).map(d=>({slotU:d.slot.uStart,units:d.slot.units,kind:d.kind,mounting:d.mounting!}));
 const state:RackMountingState={schema:profile.schema,profile,devices,failures:devices.filter(d=>!d.mounting.fits).length+(profile.fits?0:1)};
 if(!profile.fits)return {parts:[],state};
 const buckets=new Map<string,THREE.BufferGeometry[]>(),parts:ModelPart[]=[],holes=Array.from({length:profile.units},(_,i)=>profile.holeOffsetsM.map(offset=>profile.unitBaseM+i*profile.pitchM+offset)).flat();
 const put=(key:string,g:THREE.BufferGeometry)=>{const list=buckets.get(key)??[];list.push(g);buckets.set(key,list);};
 const box=(key:string,w:number,h:number,d:number,x:number,y:number,z:number)=>{const g=new THREE.BoxGeometry(w,h,d);g.translate(x,y,z);put(key,g);};
 const low=profile.railMinM,high=profile.railMaxM,center=(low+high)/2,height=high-low;
 const nuts=new Map<string,{side:number;rear:boolean;y:number}>();
 const nut=(side:number,rear:boolean,y:number)=>nuts.set(JSON.stringify([side,rear,Number(y.toFixed(9))]),{side,rear,y});
 for(const d of layout.devices.filter(d=>!['blank','reserved'].includes(d.slot.category)&&d.mounting?.fits))for(const side of [-1,1]){
  for(const y of d.mounting!.boltYs)nut(side,false,d.centerM+y);
  nut(side,true,d.baseM+profile.pitchM/2);
 }
 for(const p of blanking.panels)if(p.mounting)for(const side of [-1,1])nut(side,false,p.centerM);
 for(const rear of [false,true])for(const side of [-1,1]){
  const direction=rear?-1:1,depth=rear?profile.rearM:profile.frontM,x=side*profile.railCenterX;
  const apertures=holes.map(y=>({x:direction*(side*profile.holeSpacingM/2-x),z:y-center,widthM:profile.squareHoleM,heightM:profile.squareHoleM}));
  const g=rackFrontPanelGeometry(profile.railWidthM,height,apertures);if(rear)g.rotateY(Math.PI);g.translate(x,center,-depth-direction*.003);put('rail',g);
  const railReturn=EIA_RENDER_INTERFACE.railReturnM;
  box('rail-return',railReturn,height,.024,side*(profile.openingM/2+profile.railWidthM+railReturn/2),center,-depth+direction*.011);
  // The tabs stay inside the roof-skin edge, leaving the side cable gutters open.
  for(const y of [low+.001,high-.001])box('rail-tab',.022,.002,.024,side*(profile.railCenterX+EIA_RENDER_INTERFACE.railTabOffsetM),y,-depth+direction*.009);
  for(let u=0;u<=profile.units;u++)box('unit-mark',.004,.00035,.0002,side*(profile.openingM/2+profile.railWidthM-.0025),profile.unitBaseM+u*profile.pitchM,-depth-direction*.0032);
 }
 for(const {side,rear,y}of nuts.values()){
  const depth=rear?profile.rearM:profile.frontM,direction=rear?-1:1,g=mountingPlate(.0105,.0105,[{x:0,y:0,width:.0062,height:.0062}],.004);
  if(rear)g.rotateY(Math.PI);g.translate(side*profile.holeSpacingM/2,y,-depth-direction*.0005);put('cage-nut',g);
  for(const dx of [-.0047,.0047])box('cage-clip',.0008,.010,.002,side*profile.holeSpacingM/2+dx,y,-depth-direction*.0011);
 }
 for(const [key,geometries]of buckets){
  const prepared=geometries.map(g=>g.index?g.toNonIndexed():g),geometry=mergeGeometries(prepared,false);new Set([...geometries,...prepared]).forEach(g=>g.dispose());if(!geometry)continue;
  if(detailed)metricSurfaceUV(geometry);geometry.userData.component='mounting-'+key;geometry.userData.aidcRackMounting={...state,component:key,holesPerU:3,holeCount:holes.length*4,nutCount:nuts.size};
  const color=key==='unit-mark'?'#c1c1bd':key.startsWith('cage')?'#a9a9a4':'#797976';
  parts.push({geometry,material:detailed?industrialMaterial('brushed',color,.65):new THREE.MeshStandardMaterial({color,metalness:.65,roughness:.55}),tint:false,castShadow:key!=='unit-mark'});
 }
 const texture=unitAtlas(profile.units);
 if(texture){
  const labels=[];for(const rear of [false,true])for(const side of [-1,1]){const direction=rear?-1:1,g=new THREE.PlaneGeometry(.005,profile.units*profile.pitchM);if(!rear)g.rotateY(Math.PI);g.translate(side*(profile.openingM/2+profile.railWidthM-.0025),profile.unitBaseM+profile.units*profile.pitchM/2,-(rear?profile.rearM:profile.frontM)-direction*.0033);labels.push(g);}
  const geometry=mergeGeometries(labels,false);labels.forEach(g=>g.dispose());if(geometry){geometry.userData.component='mounting-unit-labels';parts.push({geometry,material:new THREE.MeshBasicMaterial({map:texture,transparent:true,depthWrite:false,toneMapped:false}),tint:false,castShadow:false});}
 }
 return {parts,state};
}
