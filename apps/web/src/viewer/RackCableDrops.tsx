import {useMemo,useEffect,useLayoutEffect,useRef} from 'react';
import {Color,InstancedMesh,Matrix4} from 'three';
import {Line} from '@react-three/drei';
import {type Project,type ProjectAnalysis,type Hall,type HallPrims} from '@aidc/core';
import {type CableVisualKind,type CablePalette} from './cableAppearance.ts';
import type {TrayPlan} from './trayCableRouting.ts';
import {buildRackCableGeometry} from './rackCableGeometry.ts';
import {portHardwareMaterial,PORT_HARDWARE_COLORS,type PortHardwareKind} from './portHardwareMaterial.ts';
import {industrialMaterial,cableJacketMaterial} from './assets/surfaceMaps.ts';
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
export function RackCableDrops({project,trayPlan,scene,analysis,connectionKey,rackIds,hall,onSummary,physicalOverview=false,connected,highlightedRole,purposeColors}:{project:Project;trayPlan?:TrayPlan;scene?:HallPrims|null;analysis:ProjectAnalysis;connectionKey?:string;rackIds:string[];hall:Hall;onSummary:(summary:RackCableSummary)=>void;physicalOverview?:boolean;connected?:NonNullable<ReturnType<typeof connectedRackCable>> & {key:string;kind:CableVisualKind;color:string};highlightedRole?:CableVisualKind;purposeColors?:CablePalette}){
 const detailed=useDetailedGraphics();
 const data=useMemo(()=>buildRackCableGeometry(project,analysis,hall.id,rackIds,connectionKey,{scene,trayPlan,includePortHardware:false,includeContext:true,physicalOverview,detailed,connectedJackets:connected?.jacketKeys}),[project,trayPlan,scene,analysis,connectionKey,rackIds,hall.id,physicalOverview,detailed,connected]);
 const connectedMesh=useMemo(()=>{
  if(!connected)return;
  const material=cableJacketMaterial(purposeColors?.[connected.kind].color??connected.color,true);
  material.emissiveIntensity=.95;
  return {geometry:cableTubeGeometry(connected.path,connected.radiusM,cableRadialSegments(detailed)),material};
 },[connected,detailed,purposeColors]);
 useEffect(()=>()=>{connectedMesh?.geometry.dispose();connectedMesh?.material.dispose();},[connectedMesh]);
 const materials=useMemo(()=>new Map([...new Set(data.buckets.map(bucket=>purposeColors?.[bucket.kind].color??bucket.color))].map(color=>{
  const finish=cableJacketMaterial(color);
  // Preserve the role hue but use a darker polymer under the inspection lights.
  // The individually selected lead keeps the full tracing colour.
  if(!highlightedRole){finish.color.multiplyScalar(.33);finish.vertexColors=true;}
  return [color,finish] as const;
 })),[data,purposeColors,highlightedRole]);
 useEffect(()=>()=>{for(const material of materials.values())material.dispose();},[materials]);
 const hardwareMaterials=useMemo(()=>Object.fromEntries(Object.entries(PORT_HARDWARE_COLORS).map(([kind,color])=>[kind,portHardwareMaterial(kind as PortHardwareKind,color)])),[]);
 const supportMaterials=useMemo(()=>({band:industrialMaterial('powder','#263238',0),anchor:industrialMaterial('powder','#3b474e',.15),fastener:industrialMaterial('brushed','#8c989f',.75)}),[]);
 useEffect(()=>()=>Object.values(supportMaterials).forEach(material=>material.dispose()),[supportMaterials]);
 useEffect(()=>()=>Object.values(hardwareMaterials).forEach(material=>material.dispose()),[hardwareMaterials]);
 useEffect(()=>()=>{for(const b of data.buckets){b.tubes?.dispose();b.boots?.dispose();}data.dropTies?.dispose();data.managerWraps?.dispose();data.sockets?.dispose();data.collars?.dispose();data.optics?.dispose();data.copper?.dispose();data.contacts?.dispose();data.supports?.parts.forEach(p=>p.geometry.dispose());},[data]);
 useEffect(()=>onSummary({groups:data.groups.length,unknown:data.unlocatedEndpoints.length,omitted:data.omitted,unrouted:data.unroutedCollectors+data.groups.filter(g=>!g.connectedToRoute&&!(g.localConnectionKey&&data.plannedLocal.has(g.localConnectionKey))).length,roles:[...new Set(data.buckets.map(b=>b.kind))]}),[data,onSummary]);
 return <group name="rack-patching-coverage" userData={{aidcCableCoverage:{schema:'aidc.cable-coverage/1',representativeIntakes:data.collectorCount,plannedMarkerPatches:data.plannedPatches,unroutedCollectors:data.unroutedCollectors,hallId:hall.id,groups:data.groups.length,unknown:data.unknown,unknownEndpoints:data.unknownEndpoints,unlocatedEndpoints:data.unlocatedEndpoints,omitted:data.omitted,scope:'Management planning and sourced coordinate markers carry their basis; unresolved endpoints have no position.'}}}>
  {data.sockets&&<mesh geometry={data.sockets} material={hardwareMaterials.dark} raycast={()=>null}/>}
  {data.collars&&<mesh geometry={data.collars} material={hardwareMaterials.metal} raycast={()=>null}/>}
  {data.optics&&<mesh geometry={data.optics} material={hardwareMaterials.optic} raycast={()=>null}/>}
  {data.copper&&<mesh geometry={data.copper} material={hardwareMaterials.copper} raycast={()=>null}/>}
  {data.contacts&&<mesh geometry={data.contacts} material={hardwareMaterials.contact} raycast={()=>null}/>}
  {data.managerWraps&&<mesh name="switch-cable-managers" geometry={data.managerWraps} material={supportMaterials.band} castShadow receiveShadow raycast={()=>null}/>}
  {data.dropTies&&!highlightedRole&&<mesh name="tray-drop-ties" userData={{bands:data.dropTieCount}} geometry={data.dropTies} material={supportMaterials.band} castShadow receiveShadow raycast={()=>null}/>}
  {data.supports&&<group name="rack-cable-supports" userData={{aidcCableSupports:data.supports.record}}>{data.supports.parts.map(p=><mesh key={`${p.rackId}-${p.kind}`} name={`cable-support-${p.rackId}-${p.kind}`} geometry={p.geometry} material={supportMaterials[p.kind]} castShadow receiveShadow raycast={()=>null}/>)}</group>}
  <PortPositionMarkers markers={data.markers}/>
  {connected&&connectedMesh&&<mesh name="connected-port-to-port-cable" {...connectedMesh} raycast={()=>null} userData={{aidcCableRole:connected.kind,aidcCableJacket:{color:connected.color},aidcConnectedCable:{connectionKey:connected.key,trayIds:connected.trayIds,lengthM:connected.lengthM,basis:'planned-port-to-port'}}}/>}
  {data.buckets.map(b=><group key={b.id} visible={!highlightedRole||b.kind===highlightedRole}>
   {b.lines.length>0&&<Line points={b.lines} segments lineWidth={highlightedRole?2.8:1.35} color={purposeColors?.[b.kind].color??b.color} toneMapped={false} raycast={()=>null}/>}
   {b.trunks.length>0&&<Line points={b.trunks} segments lineWidth={highlightedRole?3.6:2.2} color={purposeColors?.[b.kind].color??b.color} toneMapped={false} raycast={()=>null}/>}
   {b.tubes&&<mesh name={b.rackId?`rack-patching-${b.rackId}-${b.kind}-${b.color.slice(1)}`:undefined} geometry={b.tubes} material={materials.get(purposeColors?.[b.kind].color??b.color)} raycast={()=>null} userData={{aidcCableRole:b.kind,aidcCableJacket:{color:b.color},aidcCableTessellation:{schema:'aidc.cable-tessellation/1',radialSegments:cableRadialSegments(detailed)},...(b.physical?{aidcCableGeometry:b.physical}:{})}} castShadow={physicalOverview}/>}
   {b.boots&&<mesh geometry={b.boots} material={materials.get(purposeColors?.[b.kind].color??b.color)} raycast={()=>null} userData={{aidcCableRole:b.kind,aidcCableJacket:{color:b.color}}}/>}
  </group>)}
 </group>;
}
