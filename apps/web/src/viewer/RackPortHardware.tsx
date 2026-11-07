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
/** Installed pluggables remain visible without selection and when routing lines are hidden. */
export function RackPortHardware({project,analysis,hallId}:{project:Project;analysis:ProjectAnalysis;hallId:string}) {
  const data=useMemo(()=>buildRackPortHardware(project,analysis,hallId),[project,analysis,hallId]);
  useEffect(()=>()=>disposePortHardware(data.batches),[data]);
  return <group>{data.batches.map((batch,index)=><HardwareBatch key={index} batch={batch}/>)}</group>;
}
