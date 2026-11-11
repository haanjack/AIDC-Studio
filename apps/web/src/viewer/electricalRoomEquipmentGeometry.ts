import * as THREE from 'three';
import {mergeGeometries} from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {POWER_SIDE_COLORS} from './geometry/primMeshes.ts';
import type {ElectricalCabinet,ElectricalRoomZone,ElectricalRoomLink,Rect} from '@aidc/core';

export const ELECTRICAL_CABINET_COLORS:Record<string,string>={switchboard:'#8d969e',ups:'#737f8b',battery:'#4f5964','door-switchboard':'#a6adb3','door-ups':'#607b8a','door-battery':'#46515b',floor:'#bac1c7',work:'#b39961',access:'#73818a',dc:'#c69261',trim:'#333d46',control:'#121a20',vent:'#26313a',...POWER_SIDE_COLORS};
/** Original closed-front cabinet relief; no invented meter readings or switching states. */
export interface ElectricalRoomGeometryInput {side:'A'|'B';units:ElectricalCabinet[];rect?:Rect;zones?:ElectricalRoomZone[];links?:ElectricalRoomLink[]}
export function electricalRoomEquipmentGeometry(rooms:ElectricalRoomGeometryInput[]) {
  const buckets=new Map<string,THREE.BufferGeometry[]>();
  for(const room of rooms)for(const unit of room.units){
    const {w,d,h}=unit.dims,angle=unit.rotationDeg*Math.PI/180;
    const box=(kind:string,width:number,height:number,depth:number,x:number,y:number,z:number)=>{
      const geometry=new THREE.BoxGeometry(width,height,depth);geometry.translate(x,y,z);geometry.rotateY(angle);geometry.translate(unit.position.x,0,-unit.position.y);
      const list=buckets.get(kind)??[];list.push(geometry);buckets.set(kind,list);
    };
    box(unit.kind,w-.008,h-.05,d-.008,0,h/2+.025,0);
    box('trim',w-.025,.055,d-.025,0,.028,0);
    const doors=unit.kind==='ups'?Math.max(1,Math.ceil(w/.85)):1,doorW=(w-.035)/doors;
    for(let i=0;i<doors;i++){
      const x=-w/2+.0175+doorW*(i+.5);
      box('door-'+unit.kind,doorW-.005,h-.14,.008,x,h/2+.03,-d/2-.002);
      box('trim',.012,.15,.017,x+doorW*.35,h*.52,-d/2-.012);
      if(unit.kind!=='switchboard')for(let line=0;line<5;line++)box('vent',doorW*.68,.008,.004,x,.20+line*.027,-d/2-.008);
    }
    box(room.side,w*.8,.022,.006,0,h-.08,-d/2-.008);
    if(unit.kind==='switchboard'){
      const feeders=unit.section==='outgoing'?4:1;
      for(let i=0;i<feeders;i++){
        const y=feeders===1?h*.55:h-.55-i*.36;
        box('control',w*.34,feeders===1?.26:.13,.022,-w*.08,y,-d/2-.018);
        box('trim',w*.12,.025,.029,-w*.08,y,-d/2-.030);
      }
      if(unit.section!=='outgoing')box('control',w*.21,.12,.014,-w*.12,h*.80,-d/2-.012);
    } else if(unit.kind==='ups')box('control',Math.min(.18,w*.18),.10,.012,-w*.26,h*.77,-d/2-.012);
  }
  const add=(kind:string,geometry:THREE.BufferGeometry)=>{const list=buckets.get(kind)??[];list.push(geometry);buckets.set(kind,list);};
  for(const room of rooms){
    if(room.rect&&room.units.length){
      const r=room.rect,g=new THREE.BoxGeometry(r.w,.08,r.d);
      g.translate(r.x+r.w/2,-.04,-r.y-r.d/2);add('floor',g);
    }
    // Floor outlines identify protected work/access space; they are not new assets.
    for(const zone of room.zones??[]){
      const r=zone.rect,kind=zone.kind==='working'?'work':'access',cx=r.x+r.w/2,cz=-(r.y+r.d/2);
      for(const [w,d,x,z] of [[r.w,.018,cx,-r.y],[r.w,.018,cx,-r.y-r.d],[.018,r.d,r.x,cz],[.018,r.d,r.x+r.w,cz]]){
        const g=new THREE.BoxGeometry(w,.012,d);g.translate(x,.018,z);add(kind,g);
      }
      // End access stays visually distinct from a cabinet footprint.
      if(zone.kind==='working')for(let x=.18;x<r.w;x+=.45){const g=new THREE.BoxGeometry(.12,.01,.04);g.translate(r.x+x,.02,cz);add(kind,g);}
    }
    // Dashed conceptual links deliberately avoid the appearance of engineered conductors.
    for(const link of room.links??[])for(let i=1;i<link.points.length;i++){
      const a=link.points[i-1],b=link.points[i],start=new THREE.Vector3(a.x,a.z,-a.y),end=new THREE.Vector3(b.x,b.z,-b.y),delta=end.clone().sub(start),length=delta.length();
      if(length<1e-6)continue;
      const direction=delta.clone().normalize(),rotation=new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),direction);
      for(let t=0;t<length;t+=.26){const size=Math.min(.14,length-t),g=new THREE.BoxGeometry(.022,size,.022);g.applyQuaternion(rotation);g.translate(...start.clone().addScaledVector(direction,t+size/2).toArray() as [number,number,number]);add(link.kind==='battery-dc'?'dc':room.side,g);}
    }
  }
  const result:{kind:string;geometry:THREE.BufferGeometry}[]=[];
  for(const [kind,parts] of buckets){const geometry=mergeGeometries(parts,false);parts.forEach(p=>p.dispose());if(geometry)result.push({kind,geometry});}
  return result;
}
