import { Html } from '@react-three/drei';
import { findCatalogItem } from '@aidc/core';
// Cable bundles from the core geometry (`cableRunPaths`, finish v2 2차; r4 A1: bundles step around interior columns and shafts).
// Bundles are not scene prims (they need the network analysis and carry a 4 000-bundle budget per hall; spec A0 §6.3), but they read the
// same core function as the wall audit, so what the audit checks is what the viewer draws.
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { rackCableRoutePaths, type CableRun, type CableTray, type Containment, type EquipmentInstance, type Hall, type Vec3, type WallPenetration } from '@aidc/core';
import {roundedPath} from './cableGeometry.ts';
import {Line} from '@react-three/drei';
import {CABLE_APPEARANCE,cableVisualKind} from './cableAppearance.ts';
import { useGraphics } from '../app/graphics.ts';
import { jacketBundleGeometry } from './assets/industrialGeometry.ts';


/**
 * Cable bundles: rows along X or Y, the 4 000-bundle budget per hall, row-less CRAH / CDU endpoints via the main tray, inter-hall trunks
 * to their trunk sleeve and out along the site pathway, detours around columns / shafts.
 */
export function CableRuns({ hall, items, runs, trays, allEquipment, sleeves, containments,highlight=false,endLabels=[],lineMode=false,scaleOutFabric='' }: { hall: Hall; items: EquipmentInstance[]; runs: CableRun[]; trays?: CableTray[]; allEquipment?: EquipmentInstance[]; sleeves?: WallPenetration[]; containments?: Containment[];highlight?:boolean;lineMode?:boolean;scaleOutFabric?:string;endLabels?:{id:string;text:string}[] }) {
  const detailed = useGraphics(s => s.options.detailed);
  const meshes = useMemo(() => {
    const geo = rackCableRoutePaths(hall, items, runs, trays, { allEquipment, trunkSleeves: sleeves, containments });
    const byColor = new Map<string, THREE.BufferGeometry[]>();
    const P = (p: Vec3) => new THREE.Vector3(p.x, p.z, -p.y);
    for (const c of geo.paths) {
      // a 0.14 m fillet at every corner; column detours are short, so keep their corners tight (≤ a third of the shorter leg)
      const path = roundedPath(c.points.map(P), 0.14);
      const len = path.getLength();
      if (len < 0.05) continue;
      const steps=Math.min(260,Math.max(8,Math.ceil(len/.3)+c.points.length*2));
      let g:THREE.BufferGeometry;
      if(lineMode){
        const points=path.getPoints(steps),vertices:number[]=[];
        for(let i=1;i<points.length;i++)vertices.push(...points[i-1].toArray(),...points[i].toArray());
        g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
      }else{g=jacketBundleGeometry(path,highlight?Math.max(.006,Math.min(.012,c.radius)):c.radius,detailed);g.deleteAttribute('uv');}

      const run=runs.find(r=>r.id===c.runId);const color = CABLE_APPEARANCE[cableVisualKind(c.fabric,run?.fabricKey,scaleOutFabric)].color;
      const arr = byColor.get(color) ?? [];
      arr.push(g);
      byColor.set(color, arr);
    }
    const out: { color: string; geometry: THREE.BufferGeometry }[] = [];
    for (const [color, geoms] of byColor) {
      const merged = mergeGeometries(geoms, false);
      geoms.forEach((g) => g.dispose());
      if (merged) out.push({ color, geometry: merged });
    }
    return out;
  }, [hall, items, runs, trays, allEquipment, sleeves, containments,highlight,lineMode,scaleOutFabric,detailed]);

  useEffect(() => () => meshes.forEach((m) => m.geometry.dispose()), [meshes]);

  return (
    <group>
      {endLabels.map((label,i)=>{const e=items.find(e=>e.id===label.id);if(!e)return null;const height=findCatalogItem(e.catalogId)?.dims.h??2;return <Html key={label.id+i} position={[e.position.x,(e.elevation??0)+height+.3,-e.position.y]} center zIndexRange={[18,0]} style={{pointerEvents:'auto'}}><div title={label.text} aria-label={label.text} style={{background:'#101820',color:'#fff',border:`1px solid ${meshes[0]?.color??'#c8d1db'}`,padding:'5px 8px',borderRadius:3,fontSize:12,maxWidth:280,overflowWrap:'anywhere'}}>{label.text.split(' · ')[0]}</div></Html>;})}

      {meshes.map((m) => (
        lineMode?<Line key={m.color} points={Array.from({length:m.geometry.attributes.position.count},(_,i)=>[m.geometry.attributes.position.getX(i),m.geometry.attributes.position.getY(i),m.geometry.attributes.position.getZ(i)] as [number,number,number])} segments lineWidth={2.2} color={m.color} toneMapped={false} raycast={()=>null}/>:<mesh key={m.color} geometry={m.geometry} raycast={() => null}>
          <meshStandardMaterial color={m.color} roughness={.68} metalness={0} />
        </mesh>
      ))}
    </group>
  );
}
