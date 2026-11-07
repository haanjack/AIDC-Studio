import {useEffect,useMemo} from 'react';
import type {ElectricalCabinet} from '@aidc/core';
import {ELECTRICAL_CABINET_COLORS,electricalRoomEquipmentGeometry} from './electricalRoomEquipmentGeometry.ts';

export function ElectricalRoomEquipment({rooms}:{rooms:{side:'A'|'B';units:ElectricalCabinet[]}[]}) {
  const geometry=useMemo(()=>electricalRoomEquipmentGeometry(rooms),[rooms]);
  useEffect(()=>()=>geometry.forEach(p=>p.geometry.dispose()),[geometry]);
  return <group name="aidc-electrical-room-equipment">{geometry.map(part=><mesh key={part.kind} geometry={part.geometry} castShadow raycast={()=>null}>
    <meshStandardMaterial color={ELECTRICAL_CABINET_COLORS[part.kind]} metalness={part.kind==='door'?.5:.25} roughness={part.kind==='control'?.35:.65}/>
  </mesh>)}</group>;
}
