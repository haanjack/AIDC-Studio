import {useMemo,useEffect,useLayoutEffect,useRef} from 'react';
import {Color,InstancedMesh,Matrix4} from 'three';
import {Line,Html} from '@react-three/drei';
import {type Project,type ProjectAnalysis,type Hall} from '@aidc/core';
import {cableAppearance,cableVisualKind,type CableVisualKind} from './cableAppearance.ts';
import {buildRackCableGeometry} from './rackCableGeometry.ts';
import {portHardwareMaterial,PORT_HARDWARE_COLORS,type PortHardwareKind} from './portHardwareMaterial.ts';
import {industrialMaterial,cableJacketMaterial} from './assets/surfaceMaps.ts';
import {useT} from '../i18n/index.ts';
import {useDetailedGraphics} from './GraphicsDetail.tsx';
import {cableRadialSegments,cableTubeGeometry} from './cableGeometry.ts';
import type {connectedRackCable} from './connectedRackCable.ts';
export interface RackCableSummary {groups:number;unknown:number;omitted:number;unrouted?:number;roles?:CableVisualKind[]}
function PortPositionMarkers({markers}:{markers:ReturnType<typeof buildRackCableGeometry>['markers']}) {
 const mesh=useRef<InstancedMesh>(null);
 useLayoutEffect(()=>{
  if(!mesh.current)return;
  const translate=new Matrix4(),planned=new Color('#e2b76b'),sourced=new Color('#8ed6bb');
  markers.forEach((m,i)=>{
   mesh.current!.setMatrixAt(i,translate.makeTranslation(m.position.x,m.position.z,-m.position.y));
   mesh.current!.setColorAt(i,m.status==='source-mapped'?sourced:planned);
  });
  mesh.current.instanceMatrix.needsUpdate=true;
  if(mesh.current.instanceColor)mesh.current.instanceColor.needsUpdate=true;
  mesh.current.computeBoundingSphere();
 },[markers]);
 return markers.length ? <instancedMesh ref={mesh} args={[undefined,undefined,markers.length]} userData={{aidcPortPositions:markers}} raycast={()=>null}>
   <octahedronGeometry args={[.014]}/><meshBasicMaterial/>
 </instancedMesh> : null;
}
/** Overview uses light lines; physical inspection keeps a continuous jacket per
 * visible cage through the manager. Installed plugs live in RackPortHardware. */
export function RackCableDrops({project,analysis,connectionKey,rackIds,hall,onSummary,physicalOverview=false,connected}:{project:Project;analysis:ProjectAnalysis;connectionKey?:string;rackIds:string[];hall:Hall;onSummary:(summary:RackCableSummary)=>void;physicalOverview?:boolean;connected?:NonNullable<ReturnType<typeof connectedRackCable>> & {key:string;kind:CableVisualKind}}){
 const t=useT();
 const detailed=useDetailedGraphics();
 const palette=useMemo(()=>cableAppearance(project,hall.id),[project.cableColorCodes,project.halls,hall.id]);
 const data=useMemo(()=>buildRackCableGeometry(project,analysis,hall.id,rackIds,connectionKey,{includePortHardware:false,physicalOverview,detailed,connectedJackets:connected?.jacketKeys}),[project,analysis,connectionKey,rackIds,hall.id,physicalOverview,detailed,connected]);
 const connectedMesh=useMemo(()=>{
  if(!connected)return;
  const material=cableJacketMaterial(palette[connected.kind].color,true);
  material.emissiveIntensity=.95;
  return {geometry:cableTubeGeometry(connected.path,connected.radiusM,cableRadialSegments(detailed)),material};
 },[connected,detailed,palette]);
 useEffect(()=>()=>{connectedMesh?.geometry.dispose();connectedMesh?.material.dispose();},[connectedMesh]);
 const materials=useMemo(()=>new Map((Object.keys(palette) as CableVisualKind[]).map(kind=>[kind,{tube:cableJacketMaterial(palette[kind].color,!physicalOverview),boot:cableJacketMaterial(palette[kind].color)}])),[palette,physicalOverview]);
 useEffect(()=>()=>{for(const pair of materials.values()){pair.tube.dispose();pair.boot.dispose();}},[materials]);
 const hardwareMaterials=useMemo(()=>Object.fromEntries(Object.entries(PORT_HARDWARE_COLORS).map(([kind,color])=>[kind,portHardwareMaterial(kind as PortHardwareKind,color)])),[]);
 const supportMaterials=useMemo(()=>({band:industrialMaterial('powder','#263238',0),anchor:industrialMaterial('powder','#3b474e',.15),fastener:industrialMaterial('brushed','#8c989f',.75)}),[]);
 useEffect(()=>()=>Object.values(supportMaterials).forEach(material=>material.dispose()),[supportMaterials]);
 useEffect(()=>()=>Object.values(hardwareMaterials).forEach(material=>material.dispose()),[hardwareMaterials]);
 useEffect(()=>()=>{for(const b of data.buckets){b.tubes?.dispose();b.boots?.dispose();}data.sockets?.dispose();data.collars?.dispose();data.optics?.dispose();data.copper?.dispose();data.contacts?.dispose();data.supports?.parts.forEach(p=>p.geometry.dispose());},[data]);
 useEffect(()=>onSummary({groups:data.groups.length,unknown:data.unlocatedEndpoints.length,omitted:data.omitted,unrouted:data.groups.filter(g=>!g.connectedToRoute).length,roles:[...new Set(data.buckets.map(b=>b.kind))]}),[data,onSummary]);
 return <group name="rack-patching-coverage" userData={{aidcCableCoverage:{schema:'aidc.cable-coverage/1',hallId:hall.id,groups:data.groups.length,unknown:data.unknown,unknownEndpoints:data.unknownEndpoints,unlocatedEndpoints:data.unlocatedEndpoints,omitted:data.omitted,scope:'Management planning and sourced coordinate markers carry their basis; unresolved endpoints have no position.'}}}>
  {data.sockets&&<mesh geometry={data.sockets} material={hardwareMaterials.dark} raycast={()=>null}/>}
  {data.collars&&<mesh geometry={data.collars} material={hardwareMaterials.metal} raycast={()=>null}/>}
  {data.optics&&<mesh geometry={data.optics} material={hardwareMaterials.optic} raycast={()=>null}/>}
  {data.copper&&<mesh geometry={data.copper} material={hardwareMaterials.copper} raycast={()=>null}/>}
  {data.contacts&&<mesh geometry={data.contacts} material={hardwareMaterials.contact} raycast={()=>null}/>}
  {data.supports&&<group name="rack-cable-supports" userData={{aidcCableSupports:data.supports.record}}>{data.supports.parts.map(p=><mesh key={`${p.rackId}-${p.kind}`} name={`cable-support-${p.rackId}-${p.kind}`} geometry={p.geometry} material={supportMaterials[p.kind]} castShadow receiveShadow raycast={()=>null}/>)}</group>}
  {connectionKey&&data.groups.map((g,i)=><Html key={i} position={[g.points[0].x,g.points[0].z+.04,-g.points[0].y]} zIndexRange={[19,0]} style={{pointerEvents:'none'}}><div className="cable-port-label" style={{borderColor:palette[cableVisualKind(g.fabric,g.fabricKey,project.network.scaleOut.fabric)].color}}>{g.label} · {g.port} · {g.termination.form.toUpperCase()} / {g.termination.attachment.toUpperCase()}{g.termination.logicalLanes>1&&<small>{t('cabling.visual.sharedCage',{n:g.termination.logicalLanes})}</small>}</div></Html>)}
  <PortPositionMarkers markers={data.markers}/>
  {connected&&connectedMesh&&<mesh name="connected-port-to-port-cable" {...connectedMesh} raycast={()=>null} userData={{aidcCableRole:connected.kind,aidcConnectedCable:{connectionKey:connected.key,trayIds:connected.trayIds,lengthM:connected.lengthM,basis:'planned-port-to-port'}}}/>}
  {data.buckets.map(b=><group key={b.id}>
   {b.lines.length>0&&<Line points={b.lines} segments lineWidth={1.35} color={palette[b.kind].color} toneMapped={false} raycast={()=>null}/>}
   {b.trunks.length>0&&<Line points={b.trunks} segments lineWidth={2.2} color={palette[b.kind].color} toneMapped={false} raycast={()=>null}/>}
   {b.tubes&&<mesh name={b.rackId?`rack-patching-${b.rackId}-${b.kind}`:undefined} geometry={b.tubes} material={materials.get(b.kind)!.tube} raycast={()=>null} userData={{aidcCableRole:b.kind,aidcCableTessellation:{schema:'aidc.cable-tessellation/1',radialSegments:cableRadialSegments(detailed)},...(b.physical?{aidcCableGeometry:b.physical}:{})}} castShadow={physicalOverview}/>}
   {b.boots&&<mesh geometry={b.boots} material={materials.get(b.kind)!.boot} raycast={()=>null} userData={{aidcCableRole:b.kind}}/>}
  </group>)}
 </group>;
}
