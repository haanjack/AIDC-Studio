import * as THREE from 'three';
import {mergeGeometries} from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {rackCableGroups,type Project,type ProjectAnalysis} from '@aidc/core';
import {cableVisualKind,type CableVisualKind} from './cableAppearance.ts';
import {rackPatchPath,rackPatchLead,roundedPath} from './cableGeometry.ts';
import {cablePlugGeometry} from './cablePlugGeometry.ts';
export function buildRackCableGeometry(project:Project,analysis:ProjectAnalysis,hallId:string,rackIds:string[],connectionKey?:string,options:{includePortHardware?:boolean}={}){
 const detail=!!connectionKey||rackIds.length>0;
  // Overview preserves every addressed port. Only the common risers are bundled, never the NIC faces.
  const view=rackCableGroups(project,analysis,hallId,{connectionKey,rackIds,detail:true,limit:detail?1024:65536}),buckets=new Map<CableVisualKind,{lines:[number,number,number][];trunks:[number,number,number][];tubes:THREE.BufferGeometry[];boots:THREE.BufferGeometry[]}>(),sockets:THREE.BufferGeometry[]=[],collars:THREE.BufferGeometry[]=[],optics:THREE.BufferGeometry[]=[],copper:THREE.BufferGeometry[]=[];
  const plugged=new Set<string>(),fans=new Set<string>();
  const risers=new Map<string,{kind:CableVisualKind;points:THREE.Vector3[]}>(),connectorLines:[number,number,number][]=[];
  const sample=(curve:THREE.Curve<THREE.Vector3>,steps:number,out:[number,number,number][])=>{const p=curve.getPoints(steps);for(let i=1;i<p.length;i++)out.push(p[i-1].toArray() as [number,number,number],p[i].toArray() as [number,number,number]);};
  for(const group of view.groups){
   const kind=cableVisualKind(group.fabric,group.fabricKey,project.network.scaleOut.fabric),bucket=buckets.get(kind)??{lines:[],trunks:[],tubes:[],boots:[]};buckets.set(kind,bucket);
   const points=group.points.map(p=>new THREE.Vector3(p.x,p.z,-p.y));
   if(detail){
    const curve=rackPatchPath(points);
    const steps=Math.min(192,Math.max(40,Math.ceil(curve.getLength()/.035)));
    bucket.tubes.push(new THREE.TubeGeometry(curve,steps,group.termination.radiusM,6,false));
    const plugKey=JSON.stringify([group.socketPoint,group.termination.form]);if(options.includePortHardware!==false&&!plugged.has(plugKey)){
     plugged.add(plugKey);const plug=cablePlugGeometry(group);sockets.push(...plug.dark);collars.push(...plug.metal);optics.push(...plug.optic);copper.push(...plug.copper);bucket.boots.push(...plug.boot);
    }
   }else{
    const fanKey=JSON.stringify([group.socketPoint,points[0].toArray(),kind]);
    if(!fans.has(fanKey)){
     fans.add(fanKey);sample(rackPatchLead(points),12,bucket.lines);
     if(options.includePortHardware!==false)connectorLines.push([group.socketPoint.x,group.socketPoint.z,-group.socketPoint.y],points[0].toArray() as [number,number,number]);
    }
    const tail=points.slice(3);
    if(group.routing==='local')sample(roundedPath(tail,.14),8,bucket.trunks);
    else{
     // Same rack/role/manager lane/route anchor: retain the lowest entry instead of repeating a vertical line for every server.
     const key=JSON.stringify([group.rackId,kind,tail.map((p,i)=>i===0?[p.x,p.z]:p.toArray())]),prior=risers.get(key);
     if(!prior)risers.set(key,{kind,points:tail});else prior.points[0].y=Math.min(prior.points[0].y,tail[0].y);
    }
   }
  }
  for(const {kind,points} of risers.values()){const curve=roundedPath(points,.14);sample(curve,Math.min(64,Math.max(12,Math.ceil(curve.getLength()/.10))),buckets.get(kind)!.trunks);}
  const merge=(parts:THREE.BufferGeometry[])=>{if(!parts.length)return null;const g=mergeGeometries(parts,false);parts.forEach(p=>p.dispose());return g;};
  return {...view,buckets:[...buckets].map(([kind,bucket])=>({kind,lines:bucket.lines,trunks:bucket.trunks,tubes:merge(bucket.tubes),boots:merge(bucket.boots)})),connectorLines,fanCount:fans.size,riserCount:risers.size,sockets:merge(sockets),collars:merge(collars),optics:merge(optics),copper:merge(copper)};

}
