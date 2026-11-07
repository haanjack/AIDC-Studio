import {useMemo,useEffect} from 'react';
import {Line,Html} from '@react-three/drei';
import {type Project,type ProjectAnalysis,type Hall} from '@aidc/core';
import {CABLE_APPEARANCE,cableVisualKind,type CableVisualKind} from './cableAppearance.ts';
import {buildRackCableGeometry} from './rackCableGeometry.ts';
import {useT} from '../i18n/index.ts';
export interface RackCableSummary {groups:number;unknown:number;omitted:number;unrouted?:number;roles?:CableVisualKind[]}
/** Every port stays visible in overview; shared risers are bundled. Selected racks add solid plugs and tubes. */
export function RackCableDrops({project,analysis,connectionKey,rackIds,hall,onSummary}:{project:Project;analysis:ProjectAnalysis;connectionKey?:string;rackIds:string[];hall:Hall;onSummary:(summary:RackCableSummary)=>void}){
 const t=useT();
 const data=useMemo(()=>buildRackCableGeometry(project,analysis,hall.id,rackIds,connectionKey),[project,analysis,connectionKey,rackIds,hall.id]);
 useEffect(()=>()=>{for(const b of data.buckets){b.tubes?.dispose();b.boots?.dispose();}data.sockets?.dispose();data.collars?.dispose();data.optics?.dispose();data.copper?.dispose();},[data]);
 useEffect(()=>onSummary({groups:data.groups.length,unknown:data.unknown,omitted:data.omitted,unrouted:data.groups.filter(g=>!g.connectedToRoute).length,roles:data.buckets.map(b=>b.kind)}),[data,onSummary]);
 return <group>
  {data.sockets&&<mesh geometry={data.sockets} raycast={()=>null}><meshBasicMaterial color="#111820" toneMapped={false}/></mesh>}
  {data.collars&&<mesh geometry={data.collars} raycast={()=>null}><meshStandardMaterial color="#c4cdd5" roughness={.25} metalness={.65}/></mesh>}
  {data.optics&&<mesh geometry={data.optics} raycast={()=>null}><meshStandardMaterial color="#4387b6" roughness={.45} metalness={.05}/></mesh>}
  {data.copper&&<mesh geometry={data.copper} raycast={()=>null}><meshStandardMaterial color="#dce6eb" roughness={.20} transparent opacity={.82}/></mesh>}
  {data.connectorLines.length>0&&<Line points={data.connectorLines} segments lineWidth={2} color="#c4cdd5" toneMapped={false} raycast={()=>null}/>}
  {connectionKey&&data.groups.map((g,i)=><Html key={i} position={[g.points[0].x,g.points[0].z+.04,-g.points[0].y]} zIndexRange={[19,0]} style={{pointerEvents:'none'}}><div className="cable-port-label" style={{borderColor:CABLE_APPEARANCE[cableVisualKind(g.fabric,g.fabricKey,project.network.scaleOut.fabric)].color}}>{g.label} · {g.port} · {g.termination.form.toUpperCase()} / {g.termination.attachment.toUpperCase()}{g.termination.logicalLanes>1&&<small>{t('cabling.visual.sharedCage',{n:g.termination.logicalLanes})}</small>}</div></Html>)}
  {data.buckets.map(b=><group key={b.kind}>
   {b.lines.length>0&&<Line points={b.lines} segments lineWidth={1.35} color={CABLE_APPEARANCE[b.kind].color} toneMapped={false} raycast={()=>null}/>}
   {b.trunks.length>0&&<Line points={b.trunks} segments lineWidth={2.2} color={CABLE_APPEARANCE[b.kind].color} toneMapped={false} raycast={()=>null}/>}
   {b.tubes&&<mesh geometry={b.tubes} raycast={()=>null}><meshStandardMaterial color={CABLE_APPEARANCE[b.kind].color} roughness={.56} metalness={.05} emissive={CABLE_APPEARANCE[b.kind].color} emissiveIntensity={.08}/></mesh>}
   {b.boots&&<mesh geometry={b.boots} raycast={()=>null}><meshStandardMaterial color={CABLE_APPEARANCE[b.kind].color} roughness={.35} metalness={.15}/></mesh>}
  </group>)}
 </group>;
}
