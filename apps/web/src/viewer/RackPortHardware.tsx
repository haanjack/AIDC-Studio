import {useEffect,useLayoutEffect,useMemo,useRef} from 'react';
import type * as THREE from 'three';
import type {Project,ProjectAnalysis} from '@aidc/core';
import {buildRackPortHardware,disposePortHardware,type PortHardwareBatch} from './rackPortHardware.ts';
import {portHardwareMaterial} from './portHardwareMaterial.ts';

function HardwareBatch({batch}:{batch:PortHardwareBatch}) {
  const mesh=useRef<THREE.InstancedMesh>(null);
  const material=useMemo(()=>portHardwareMaterial(batch.kind,batch.color),[batch.kind,batch.color]);
  useEffect(()=>()=>material.dispose(),[material]);
  useLayoutEffect(()=>{
    if(!mesh.current)return;
    mesh.current.instanceMatrix.array.set(batch.matrices);
    mesh.current.instanceMatrix.needsUpdate=true;
  },[batch]);
  return <instancedMesh ref={mesh} name={`rack-port-${batch.kind}`} args={[batch.geometry,material,batch.count]} userData={{aidcPluggableExterior:batch.exterior}} frustumCulled={false} raycast={()=>null}/>;
}
/** Pluggables follow the cable overlay, using the same active cable plan as the connected leads. */
export function RackPortHardware({project,analysis,hallId,connectionKey,rackIds}:{project:Project;analysis:ProjectAnalysis;hallId:string;connectionKey?:string;rackIds?:string[]}) {
  const data=useMemo(()=>buildRackPortHardware(project,analysis,hallId,{connectionKey,rackIds}),[project,analysis,hallId,connectionKey,rackIds]);
  useEffect(()=>()=>disposePortHardware(data.batches),[data]);
  return <group name="aidc-rack-port-hardware" userData={{endpoints:data.endpoints,opticalModules:data.opticalModules}}>{data.batches.map((batch,index)=><HardwareBatch key={index} batch={batch}/>)}</group>;
}
