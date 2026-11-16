import { useDetailedGraphics } from './GraphicsDetail.tsx';
import { Html } from '@react-three/drei';
import { findCatalogItem } from '@aidc/core';
// Representative bundles follow registered tray corridors where available.
// Cabinet collectors/remote breakouts stay unbound; unresolved backbone routes
// retain their schematic paths and explicit source diagnostics.
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { type CableRun, type CableTray, type Containment, type EquipmentInstance, type Hall, type WallPenetration } from '@aidc/core';
import {Line} from '@react-three/drei';
import {CABLE_APPEARANCE,cableVisualKind,type CablePalette,type CableVisualKind} from './cableAppearance.ts';
import { trayJacketSampleGeometry } from './assets/industrialGeometry.ts';
import {cableJacketMaterial} from './assets/surfaceMaps.ts';
import {trayCableRoutePaths,trayRunCurve} from './trayCableRouting.ts';


/**
 * Cable bundles: rows along X or Y, the 4 000-bundle budget per hall, row-less CRAH / CDU endpoints via the main tray, inter-hall trunks
 * to their trunk sleeve and out along the site pathway, detours around columns / shafts.
 */
export function CableRuns({ hall, items, runs, trays, allEquipment, sleeves, containments,highlight=false,endLabels=[],lineMode=false,scaleOutFabric='',palette=CABLE_APPEARANCE }: { hall: Hall; items: EquipmentInstance[]; runs: CableRun[]; trays?: CableTray[]; allEquipment?: EquipmentInstance[]; sleeves?: WallPenetration[]; containments?: Containment[];highlight?:boolean;lineMode?:boolean;scaleOutFabric?:string;palette?:CablePalette;endLabels?:{id:string;text:string}[] }) {
  const detailed = useDetailedGraphics();
  const prepared = useMemo(() => {
    const geo = trayCableRoutePaths(hall, items, runs, trays, { allEquipment, trunkSleeves: sleeves, containments });
    const byRole = new Map<CableVisualKind, THREE.BufferGeometry[]>();
    let sampledStrands=0;
    for (const c of geo.paths) {
      const path = trayRunCurve(c.points,c.registered,c.envelopeM);
      const len = path.getLength();
      if (len < 0.05) continue;
      const steps=Math.min(260,Math.max(8,Math.ceil(len/.3)+c.points.length*2));
      let g:THREE.BufferGeometry;
      if(lineMode){
        const points=path.getPoints(steps),vertices:number[]=[];
        for(let i=1;i<points.length;i++)vertices.push(...points[i-1].toArray(),...points[i].toArray());
        g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
      }else{g=trayJacketSampleGeometry(path,c.jacketRadiusM,c.count,detailed);sampledStrands+=g.userData.aidcTraySample.sampled;}

      const run=runs.find(r=>r.id===c.runId),kind = cableVisualKind(c.fabric,run?.fabricKey,scaleOutFabric);
      const arr = byRole.get(kind) ?? [];
      arr.push(g);
      byRole.set(kind, arr);
    }
    const out: { color: string; kind:CableVisualKind; geometry: THREE.BufferGeometry;material?:THREE.MeshStandardMaterial }[] = [];
    for (const [kind, geoms] of byRole) {
      const merged = mergeGeometries(geoms, false);
      geoms.forEach((g) => g.dispose());
      if (merged) out.push({ color:palette[kind].color, kind, geometry: merged,material:lineMode?undefined:cableJacketMaterial(palette[kind].color) });
    }
    return {meshes:out,record:{...geo.record,sampledStrands,display:lineMode?'planning-lines':'sampled-jackets'}};
  }, [hall, items, runs, trays, allEquipment, sleeves, containments,highlight,lineMode,scaleOutFabric,detailed,palette]);
  const {meshes}=prepared;

  useEffect(() => () => meshes.forEach((m) => {m.geometry.dispose();m.material?.dispose();}), [meshes]);

  return (
    <group name="representative-tray-cabling" userData={{aidcTrayRouting:prepared.record}}>
      {endLabels.map((label,i)=>{const e=items.find(e=>e.id===label.id);if(!e)return null;const height=findCatalogItem(e.catalogId)?.dims.h??2;return <Html key={label.id+i} position={[e.position.x,(e.elevation??0)+height+.3,-e.position.y]} center zIndexRange={[18,0]} style={{pointerEvents:'auto'}}><div title={label.text} aria-label={label.text} style={{background:'#101820',color:'#fff',border:`1px solid ${meshes[0]?.color??'#c8d1db'}`,padding:'5px 8px',borderRadius:3,fontSize:12,maxWidth:280,overflowWrap:'anywhere'}}>{label.text.split(' · ')[0]}</div></Html>;})}

      {meshes.map((m) => (
        lineMode?<Line key={m.kind} userData={{aidcCableRole:m.kind}} points={Array.from({length:m.geometry.attributes.position.count},(_,i)=>[m.geometry.attributes.position.getX(i),m.geometry.attributes.position.getY(i),m.geometry.attributes.position.getZ(i)] as [number,number,number])} segments lineWidth={2.2} color={m.color} toneMapped={false} raycast={()=>null}/>:<mesh key={m.kind} geometry={m.geometry} material={m.material} raycast={() => null} userData={{aidcCableRole:m.kind}} castShadow={detailed} receiveShadow/>
      ))}
    </group>
  );
}
