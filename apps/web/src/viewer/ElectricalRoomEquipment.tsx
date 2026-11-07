import {useEffect,useMemo} from 'react';
import {Html} from '@react-three/drei';
import type {ElectricalRoomGroup} from '@aidc/core';
import {useT} from '../i18n/index.ts';
import {ELECTRICAL_CABINET_COLORS,electricalRoomEquipmentGeometry,type ElectricalRoomGeometryInput} from './electricalRoomEquipmentGeometry.ts';

type Room=ElectricalRoomGeometryInput&{groups?:ElectricalRoomGroup[]};
export function ElectricalRoomEquipment({rooms}:{rooms:Room[]}) {
  const t=useT();
  const geometry=useMemo(()=>electricalRoomEquipmentGeometry(rooms),[rooms]);
  useEffect(()=>()=>geometry.forEach(p=>p.geometry.dispose()),[geometry]);
  return <group name="aidc-electrical-room-equipment">
    {geometry.map(part=><mesh key={part.kind} geometry={part.geometry} castShadow={!['work','access','dc','A','B'].includes(part.kind)} raycast={()=>null}>
      <meshStandardMaterial color={ELECTRICAL_CABINET_COLORS[part.kind]} metalness={part.kind.startsWith('door-')?.5:.25} roughness={part.kind==='control'?.35:.65}/>
    </mesh>)}
    {rooms.flatMap(room=>(room.groups??[]).map(group=>{
      const members=room.units.filter(u=>u.groupId===group.id),height=Math.max(...members.map(u=>u.dims.h));
      return <Html key={group.id} position={[group.rect.x+group.rect.w/2,height+.14,-group.rect.y-group.rect.d/2]} center distanceFactor={16} zIndexRange={[15,0]} style={{pointerEvents:'none'}}>
        <div style={{whiteSpace:'nowrap',font:'11px/1.3 system-ui',color:'#e1e8ec',background:'rgba(10,14,18,.88)',borderLeft:`2px solid ${ELECTRICAL_CABINET_COLORS[room.side]}`,padding:'2px 5px'}}>
          {group.kind==='switchboard'?`SWBD ${room.side}-${group.index}`:t('power.room.group',{side:room.side,index:group.index,batteries:members.filter(u=>u.kind==='battery').length})}
        </div>
      </Html>;
    }))}
  </group>;
}
