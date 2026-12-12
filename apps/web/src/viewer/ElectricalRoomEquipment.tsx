import {useEffect,useMemo,useRef,type ReactNode} from 'react';
import {useFrame} from '@react-three/fiber';
import {Vector3} from 'three';
import {Html} from '@react-three/drei';
import type {ElectricalRoomGroup} from '@aidc/core';
import {useT} from '../i18n/index.ts';
import {ELECTRICAL_CABINET_COLORS,electricalRoomEquipmentGeometry,type ElectricalRoomGeometryInput} from './electricalRoomEquipmentGeometry.ts';

/** Keep annotations readable without allowing them to grow over nearby cabinets. */
export function ElectricalRoomLabel({position,accent,children,compact=false}:{position:[number,number,number];accent:string;children:ReactNode;compact?:boolean}) {
  const ref=useRef<HTMLDivElement>(null),anchor=useMemo(()=>new Vector3(...position),position);
  const last=useRef({scale:'',opacity:''});
  useFrame(({camera})=>{
    if(!ref.current)return;
    const distance=camera.position.distanceTo(anchor),scale=Math.min(1,Math.max(.55,18/Math.max(1,distance)));
    const nextScale=`scale(${scale.toFixed(3)})`,nextOpacity=distance<2?'0':'1';
    if(last.current.scale!==nextScale){ref.current.style.transform=nextScale;last.current.scale=nextScale;}
    if(last.current.opacity!==nextOpacity){ref.current.style.opacity=nextOpacity;last.current.opacity=nextOpacity;}
  });
  return <Html position={position} center zIndexRange={[compact?15:20,0]} style={{pointerEvents:'none'}}>
    <div ref={ref} style={{whiteSpace:'nowrap',font:'11px/1.3 system-ui',color:'var(--text-primary)',background:'var(--floating-bg)',borderLeft:`2px solid ${accent}`,padding:compact?'2px 5px':'3px 6px'}}>{children}</div>
  </Html>;
}

type Room=ElectricalRoomGeometryInput&{groups?:ElectricalRoomGroup[]};
export function ElectricalRoomEquipment({rooms,showLabels=true}:{rooms:Room[];showLabels?:boolean}) {
  const t=useT();
  const geometry=useMemo(()=>electricalRoomEquipmentGeometry(rooms),[rooms]);
  useEffect(()=>()=>geometry.forEach(p=>p.geometry.dispose()),[geometry]);
  return <group name="aidc-electrical-room-equipment">
    {geometry.map(part=><mesh key={part.kind} geometry={part.geometry} receiveShadow={part.kind==='floor'} castShadow={!['floor','work','access','dc','A','B'].includes(part.kind)} raycast={()=>null}>
      <meshStandardMaterial color={ELECTRICAL_CABINET_COLORS[part.kind]} metalness={part.kind==='floor'?0:part.kind.startsWith('door-')?.5:.25} roughness={part.kind==='control'?.35:.65}/>
    </mesh>)}
    {showLabels&&rooms.flatMap(room=>(room.groups??[]).flatMap(group=>{
      const members=room.units.filter(u=>u.groupId===group.id);
      if(!members.length)return [];
      const height=Math.max(...members.map(u=>u.dims.h));
      return [<ElectricalRoomLabel key={group.id} position={[group.rect.x+group.rect.w/2,height+.14,-group.rect.y-group.rect.d/2]} accent={ELECTRICAL_CABINET_COLORS[room.side]} compact>
        {group.kind==='switchboard'?`SWBD ${room.side}-${group.index}`:t('power.room.group',{side:room.side,index:group.index,batteries:members.filter(u=>u.kind==='battery').length})}
      </ElectricalRoomLabel>];
    }))}
  </group>;
}
