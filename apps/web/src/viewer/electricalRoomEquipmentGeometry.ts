import * as THREE from 'three';
import {mergeGeometries} from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type {ElectricalCabinet} from '@aidc/core';

export const ELECTRICAL_CABINET_COLORS:Record<string,string>={switchboard:'#8d969e',ups:'#737f8b',battery:'#4f5964',door:'#a6adb3',trim:'#333d46',control:'#121a20',vent:'#26313a',A:'#3987e5',B:'#d95926'};
/** Original closed-front cabinet relief; no invented meter readings or switching states. */
export function electricalRoomEquipmentGeometry(rooms:{side:'A'|'B';units:ElectricalCabinet[]}[]) {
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
      box('door',doorW-.005,h-.14,.008,x,h/2+.03,-d/2-.002);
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
  const result:{kind:string;geometry:THREE.BufferGeometry}[]=[];
  for(const [kind,parts] of buckets){const geometry=mergeGeometries(parts,false);parts.forEach(p=>p.dispose());if(geometry)result.push({kind,geometry});}
  return result;
}
