import {useEffect,useMemo,useRef} from 'react';
import {useFrame} from '@react-three/fiber';
import * as T from 'three';
import {RectAreaLightUniformsLib} from 'three/examples/jsm/lights/RectAreaLightUniformsLib.js';
import {resolveCatalog,type EquipmentInstance,type Project} from '@aidc/core';
import {equipmentMatrix} from './coords.ts';

// Two narrow softboxes per cabinet, independent of hall lighting and status LEDs.
// Only light nodes are added, outside the exported model. There is no luminous
// card to occlude a socket, catch a pointer or show up in a reflection probe.
const PAIRS=2;
export function rackLightFaces(item:EquipmentInstance,dims:{w:number;h:number;d:number}){
  const world=equipmentMatrix(item.position.x,item.position.y,item.rotationDeg,item.elevation);
  const point=(x:number,y:number,z:number)=>new T.Vector3(x,y,z).applyMatrix4(world);
  return [-1,1].map(face=>{
    const center=point(0,dims.h*.51,face*dims.d/2);
    const normal=new T.Vector3(0,0,face).transformDirection(world);
    const strips=[-1,1].map(side=>{
      const source=point(side*dims.w*.43,dims.h*.51,face*(dims.d/2+.09));
      const aim=point(-side*dims.w*.08,dims.h*.50,face*(dims.d/2-.17));
      const rotation=new T.Quaternion().setFromRotationMatrix(new T.Matrix4().lookAt(source,aim,new T.Vector3(0,1,0)));
      return {source,rotation,width:Math.min(.115,dims.w*.128),height:dims.h*.83};
    });
    return {center,normal,strips,id:item.id,score:0};
  });
}
type Face=ReturnType<typeof rackLightFaces>[number];

export function RackLighting({items,project}:{items:EquipmentInstance[];project:Project}){
  const faces=useMemo(()=>{
    const catalog=resolveCatalog(project);
    return items.flatMap(e=>{
      const item=catalog.items.get(e.catalogId);
      return item?.category.endsWith('-rack')?rackLightFaces(e,item.dims):[];
    });
  },[items,project]);
  const slots=useMemo(()=>{
    RectAreaLightUniformsLib.init();
    return Array.from({length:PAIRS},()=>({
      face:undefined as Face|undefined,fade:0,
      lights:['#fff7ed','#d7e9ff'].map((color,i)=>{
        const light=new T.RectAreaLight(color,0);
        light.name=i?'rack-rim':'rack-key';
        return light;
      })
    }));
  },[]);
  useEffect(()=>()=>slots.forEach(slot=>slot.lights.forEach(light=>light.dispose())),[slots]);
  const next=useRef(0);
  const visible=useRef<Face[]>([]);
  const vectors=useMemo(()=>({dir:new T.Vector3(),delta:new T.Vector3()}),[]);
  useFrame(({camera,clock},dt)=>{
    if(clock.elapsedTime>=next.current){
      next.current=clock.elapsedTime+.08;
      const {dir,delta}=vectors;
      camera.getWorldDirection(dir);
      const best:Face[]=[];
      for(const face of faces){
        delta.subVectors(face.center,camera.position);
        const distance=delta.length();
        if(distance>7||distance<.02||delta.dot(face.normal)>-.01)continue;
        const facing=dir.dot(delta)/distance;
        if(facing<.4)continue;
        const held=slots.some(s=>s.face===face);
        face.score=(1-T.MathUtils.smoothstep(distance,3.8,7))*(.15+.85*Math.max(0,facing)**4)/(1+distance)*(held?1.12:1);
        if(face.score>0){best.push(face);best.sort((a,b)=>b.score-a.score);if(best.length>PAIRS)best.pop();}
      }
      visible.current=best;
    }
    for(const slot of slots){
      if(slot.face&&!visible.current.includes(slot.face)&&slot.fade<.015)slot.face=undefined;
      if(!slot.face){
        slot.face=visible.current.find(f=>!slots.some(s=>s.face===f));
        slot.face?.strips.forEach((strip,i)=>{
          const light=slot.lights[i];
          light.position.copy(strip.source);light.quaternion.copy(strip.rotation);
          light.width=strip.width;light.height=strip.height;
        });
      }
      const target=slot.face&&visible.current.includes(slot.face)
        ?1-T.MathUtils.smoothstep(camera.position.distanceTo(slot.face.center),3.8,7):0;
      slot.fade=T.MathUtils.damp(slot.fade,target,17,dt);
      slot.lights[0].intensity=slot.fade*3.25;
      slot.lights[1].intensity=slot.fade*2.4;
    }
  });
  return <group name="rack-inspection-lights">{slots.flatMap(s=>s.lights.map(light=><primitive key={light.uuid} object={light}/>))}</group>;
}
