import {useEffect,useLayoutEffect,useMemo,useRef} from 'react';
import type * as THREE from 'three';
import type {Project,ProjectAnalysis} from '@aidc/core';
import {buildRackPortHardware,disposePortHardware,type PortHardwareBatch} from './rackPortHardware.ts';

function HardwareBatch({batch}:{batch:PortHardwareBatch}) {
  const mesh=useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(()=>{
    if(!mesh.current)return;
    mesh.current.instanceMatrix.array.set(batch.matrices);
    mesh.current.instanceMatrix.needsUpdate=true;
  },[batch]);
  return <instancedMesh ref={mesh} args={[batch.geometry,undefined,batch.count]} frustumCulled={false} raycast={()=>null}>
    {batch.kind==='dark'?<meshBasicMaterial color={batch.color} toneMapped={false}/>:<meshStandardMaterial color={batch.color} roughness={batch.kind==='metal'?.25:.45} metalness={batch.kind==='metal'?.65:.05} transparent={batch.kind==='copper'} opacity={batch.kind==='copper'?.82:1}/>}
  </instancedMesh>;
}
/** Pluggables follow the cable overlay, using the same active cable plan as the connected leads. */
export function RackPortHardware({project,analysis,hallId,connectionKey,rackIds}:{project:Project;analysis:ProjectAnalysis;hallId:string;connectionKey?:string;rackIds?:string[]}) {
  const data=useMemo(()=>buildRackPortHardware(project,analysis,hallId,{connectionKey,rackIds}),[project,analysis,hallId,connectionKey,rackIds]);
  useEffect(()=>()=>disposePortHardware(data.batches),[data]);
  return <group name="aidc-rack-port-hardware" userData={{endpoints:data.endpoints,opticalModules:data.opticalModules}}>{data.batches.map((batch,index)=><HardwareBatch key={index} batch={batch}/>)}</group>;
}
