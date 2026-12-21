import { useDetailedGraphics } from './GraphicsDetail.tsx';
// Representative bundles follow registered tray corridors where available.
// Cabinet collectors/remote breakouts stay unbound; unresolved backbone routes
// retain their schematic paths and explicit source diagnostics.
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { cableJacket, type Prim, type PipeNetwork, type CableType, type CableRun, type CableTray, type Containment, type EquipmentInstance, type Hall, type WallPenetration } from '@aidc/core';
import {Line} from '@react-three/drei';
import {cableVisualKind,type CableVisualKind,type CablePalette} from './cableAppearance.ts';
import { trayJacketSampleGeometry } from './assets/industrialGeometry.ts';
import { cableRadialSegments } from './cableGeometry.ts';
import {cableJacketMaterial} from './assets/surfaceMaps.ts';
import {trayCableRoutePaths,trayRunCurve} from './trayCableRouting.ts';


/**
 * Cable bundles: rows along X or Y, the 4 000-bundle budget per hall, row-less CRAH / CDU endpoints via the main tray, inter-hall trunks
 * to their trunk sleeve and out along the site pathway, detours around columns / shafts.
 */
export function CableRuns({ hall, items, runs, trays, pipes, prims, allEquipment, sleeves, containments, onBlocked, lineMode=false, scaleOutFabric='', cables, highlightedRole, purposeColors }: {
  hall: Hall; items: EquipmentInstance[]; runs: CableRun[]; trays?: CableTray[]; pipes?: PipeNetwork; prims?: readonly Prim[]; allEquipment?: EquipmentInstance[];
  onBlocked?:(count:number)=>void; sleeves?: WallPenetration[]; containments?: Containment[]; lineMode?: boolean; scaleOutFabric?: string;
  cables: ReadonlyMap<string, CableType>; highlightedRole?: CableVisualKind; purposeColors?: CablePalette;
}) {
  const detailed = useDetailedGraphics();
  const prepared = useMemo(() => {
    const geo = trayCableRoutePaths(hall, items, runs, trays, { allEquipment, trunkSleeves: sleeves, containments },pipes,prims);
    const byRun = new Map(runs.map(run => [run.id, run]));
    const batches = new Map<string, { role: CableVisualKind; jacket: ReturnType<typeof cableJacket>; geometries: THREE.BufferGeometry[] }>();
    let sampledStrands=0;
    // Keep total sampled jackets across a large hall within GPU memory budget while preserving dense samples on smaller halls.
    const maxStrands = Math.max(1, Math.min(detailed ? 32 : 8, Math.floor(2400 / Math.max(1, geo.paths.length))));
    const radialSegments = geo.paths.length > 250 ? cableRadialSegments(false) : undefined;
    for (const c of geo.paths) {
      if(c.blocked)continue;
      const path = trayRunCurve(c.points,c.registered,c.envelopeM);
      const len = path.getLength();
      if (len < 0.05) continue;
      let g:THREE.BufferGeometry;
      if(lineMode){
        const points=path.curves.flatMap(curve=>curve.getPoints(curve instanceof THREE.LineCurve3?1:12)),vertices:number[]=[];
        for(let i=1;i<points.length;i++)vertices.push(...points[i-1].toArray(),...points[i].toArray());
        g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
      }else{g=trayJacketSampleGeometry(path,c.jacketRadiusM,c.count,detailed,maxStrands,radialSegments);sampledStrands+=g.userData.aidcTraySample.sampled;}

      const run = byRun.get(c.runId);
      const role = cableVisualKind(c.fabric, run?.fabricKey, scaleOutFabric);
      const jacket = cableJacket(run && cables.get(run.cableTypeId));
      const key = JSON.stringify([role, jacket]);
      const batch = batches.get(key) ?? { role, jacket, geometries: [] };
      batch.geometries.push(g);
      batches.set(key, batch);
    }
    const out = [...batches].flatMap(([key, {role, jacket, geometries}]) => {
      const geometry = mergeGeometries(geometries, false);
      geometries.forEach(g => g.dispose());
      if (!geometry) return [];
      const position = geometry.attributes.position;
      const lines = lineMode ? Array.from({length:position.count},(_,i)=>
        [position.getX(i),position.getY(i),position.getZ(i)] as [number,number,number]) : [];
      return [{key, role, jacket, geometry, lines}];
    });
    return {meshes:out,record:{...geo.record,blockedPaths:geo.paths.filter(p=>p.blocked).length,sampledStrands,display:lineMode?'planning-lines':'sampled-jackets'}};
  }, [hall, items, runs, trays, pipes, prims, allEquipment, sleeves, containments,lineMode,scaleOutFabric,detailed,cables]);
  const {meshes}=prepared;
  useEffect(()=>{onBlocked?.(prepared.record.blockedPaths);return ()=>onBlocked?.(0);},[onBlocked,prepared]);

  const materials = useMemo(() => new Map(lineMode ? [] : meshes.map(m => [
    m.key, cableJacketMaterial(purposeColors?.[m.role].color ?? m.jacket.color),
  ])), [meshes,lineMode,purposeColors]);
  useEffect(() => () => meshes.forEach(m => m.geometry.dispose()), [meshes]);
  useEffect(() => () => materials.forEach(material => material.dispose()), [materials]);

  return (
    <group name="representative-tray-cabling" userData={{aidcTrayRouting:prepared.record}}>
      {meshes.map(m => {
        const visible = !highlightedRole || m.role === highlightedRole;
        const userData = { aidcCableRole: m.role, aidcCableJacket: m.jacket };
        return lineMode ? <Line key={m.key} visible={visible} userData={userData}
          points={m.lines}
          segments lineWidth={highlightedRole ? 3.6 : 2.2} color={purposeColors?.[m.role].color ?? m.jacket.color} toneMapped={false} raycast={()=>null}/>
          : <mesh key={m.key} visible={visible} geometry={m.geometry} material={materials.get(m.key)} userData={userData} raycast={()=>null} castShadow={detailed} receiveShadow/>;
      })}
    </group>
  );
}
