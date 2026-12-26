import {useEffect,useMemo,useRef} from 'react';
import {useFrame} from '@react-three/fiber';
import * as THREE from 'three';
import {pipeOdM,type HydraulicPipeStatus,type HydraulicResult,type Prim} from '@aidc/core';
import {disposeParts,hydraulicRackParts,mergeParts} from './geometry/primMeshes.ts';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {pipeTubeParts} from './geometry/pipeTubes.ts';
import {HYDRAULIC_COLOR_MODES,useHydraulics,type HydraulicColorMode} from '../app/hydraulics.ts';
import {useT} from '../i18n/index.ts';
import {planToThree} from './coords.ts';
import {valueColor,valueGradientCss} from './colormap.ts';

const OFFLINE_CDU_COLOR='#bf84ef';
const STATUS_COLORS: Record<HydraulicPipeStatus, string> = {
 normal: '#3ee5a6',
 check: '#ffae38',
 'offline-cdu': '#a29abf',
 'no-flow': '#f76979',
 unverified: '#8997a7',
};
const UNITS = {temperature:'°C',flow:'L/min',pressure:'kPa'} as const;

export function hydraulicSegments(result:HydraulicResult){
 // A physical edge may belong to overlapping route records. Render it once.
 const seen=new Set<string>();
 return result.pipes.flatMap(pipe=>pipe.segments.flatMap(segment=>{
  const a=JSON.stringify(segment.a),b=JSON.stringify(segment.b);
  const separate=pipe.medium==='hose'?pipe.runId:undefined;
  const key=JSON.stringify([pipe.system,separate,...[a,b].sort()]);
  if(seen.has(key))return [];
  seen.add(key);
  return [{...segment,circuit:pipe.system,separate}];
 }));
}
const reading=(segment:ReturnType<typeof hydraulicSegments>[number],mode:HydraulicColorMode)=>mode==='flow'?segment.flowLpm:mode==='pressure'?segment.relativePressureKPa:segment.temperatureC;
export function hydraulicRange(result:HydraulicResult,mode:HydraulicColorMode):[number,number]{
 const values=hydraulicSegments(result).flatMap(segment=>{const v=reading(segment,mode);return v===null||!Number.isFinite(v)||segment.flowLpm<1e-4?[]:[v];});
 if(!values.length)return [0,1];
 const lo=mode==='flow'?0:Math.min(...values),hi=Math.max(...values);return [lo,Math.max(lo+1,hi)];
}

type Segment = ReturnType<typeof hydraulicSegments>[number];

/** Lay out directional markers in world space, leaving elbows clear. Old snapshots
 * without signed edge results have no direction information. */
export function flowMarkers(segments:Segment[],limit=2048){
 const up=new THREE.Vector3(0,1,0);
 const markers=[];
 for(const s of segments){
  if(!s.flowDirection || s.offlineCduConnection || s.status==='unverified'||s.status==='no-flow'||
     s.flowLpm<1e-4 || !Number.isFinite(s.velocityMs)||s.velocityMs<=0)continue;
  const a=planToThree(s.a.x,s.a.y,s.a.z), b=planToThree(s.b.x,s.b.y,s.b.z);
  const start=s.flowDirection>0?a:b, end=s.flowDirection>0?b:a;
  const dir=end.clone().sub(start),radius=pipeOdM(s.dnMM)/2;
  const distance=dir.length()-radius*5;
  if(distance<radius*2)continue;
  dir.normalize();
  start.addScaledVector(dir,radius*2.5);
  const rotation=new THREE.Quaternion().setFromUnitVectors(up,dir);
  const count=Math.min(24,Math.max(1,Math.round(distance/Math.max(.8,radius*24))));
  const spacing=distance/count;
  const matrix=new THREE.Matrix4().makeRotationFromQuaternion(rotation).scale(new THREE.Vector3(radius,radius,radius));
  const speed=Math.min(1.25,s.velocityMs*.45/spacing);
  for(let i=0;i<count;i++){
   markers.push({start:start.clone().addScaledVector(dir,i*spacing),vector:dir.clone().multiplyScalar(spacing),speed,matrix:matrix.clone()});
   if(markers.length>=limit)return markers;
  }
 }
 return markers;
}

// A pair of contrasting chevrons wrapped around the pipe stays visible at any camera angle.
function flowChevron(){
 const positions:number[]=[], colors:number[]=[];
 for(let i=0;i<32;i++){
  for(const [offset,shade] of [[-.48,.025],[0,.96]]){
   for(const [k,y] of [[i,0],[i+1,0],[i+1,.48],[i,0],[i+1,.48],[i,.48]]){
    const angle=k*Math.PI/16;
    positions.push(1.07*Math.sin(angle),.55-Math.abs(k%8-4)*.29+offset+y,1.07*Math.cos(angle));
    colors.push(shade,shade,shade);
   }
  }
 }
 const g=new THREE.BufferGeometry();
 g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
 g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
 return g;
}

function FlowArrows({markers}:{markers:ReturnType<typeof flowMarkers>}){
 const mesh=useRef<THREE.InstancedMesh>(null);
 const time=useRef(0);
 const running=useHydraulics(s=>s.animateFlow);
 const geometry=useMemo(flowChevron,[]);
 const scratch=useMemo(()=>new THREE.Vector3(),[]);
 useEffect(()=>()=>geometry.dispose(),[geometry]);
 const dirty=useRef(true);
 useEffect(()=>{dirty.current=true;time.current=0;},[markers]);
 useFrame((_,delta)=>{
  if(!mesh.current||(!running&&!dirty.current))return;
  if(running)time.current+=Math.min(.1,delta);
  markers.forEach(({start,vector,speed,matrix},i)=>{
   const progress=(.5+time.current*speed)%1;
   mesh.current!.setMatrixAt(i,matrix.setPosition(scratch.copy(start).addScaledVector(vector,progress)));
  });
  mesh.current.instanceMatrix.needsUpdate=true;
  dirty.current=false;
 });
 return <instancedMesh ref={mesh} args={[geometry,undefined,markers.length]} frustumCulled={false}
   name="hydraulic-flow-direction" raycast={()=>null}>
   <meshBasicMaterial vertexColors toneMapped={false} side={THREE.DoubleSide}/>
 </instancedMesh>;
}

/** A continuous mesh over solved edges. Each edge retains its own reading. */
export function HydraulicOverlay({result,mode,prims}:{result:HydraulicResult;mode:HydraulicColorMode;prims:readonly Prim[]}){
 const focusRunId=useHydraulics(s=>s.focusRunId);
 const range=useMemo(()=>mode==='status'?[0,1]:hydraulicRange(result,mode),[result,mode]);
 const pipes=useMemo(()=>focusRunId?result.pipes.filter(pipe=>pipe.runId===focusRunId):result.pipes,[result,focusRunId]);
 const segments=useMemo(()=>hydraulicSegments({...result,pipes}),[result,pipes]);
 // The tray layer is normally off during a study. Keep the rack connections
 // visible here, in metal, outside the colour scale and arrow animation.
 const joints=useMemo(()=>{
  const parts=hydraulicRackParts(prims,pipes);
  const merged=mergeParts(parts);
  disposeParts(parts);
  return merged;
 },[prims,pipes]);
 useEffect(()=>()=>joints?.dispose(),[joints]);
 const markers=useMemo(()=>result.converged?flowMarkers(segments):[],[result,segments]);
 const geometry=useMemo(()=>{
  const parts=pipeTubeParts(segments.map(segment=>({
   reading:segment,circuit:segment.circuit,separate:segment.separate,
   a:planToThree(segment.a.x,segment.a.y,segment.a.z),
   b:planToThree(segment.b.x,segment.b.y,segment.b.z),radius:pipeOdM(segment.dnMM)/2,
  })));
  for(const part of parts){
   const segment=part.span.reading,value=reading(segment,mode);
   const color=mode==='status'?new THREE.Color(STATUS_COLORS[segment.status]):
    segment.offlineCduConnection?new THREE.Color(OFFLINE_CDU_COLOR):
    value===null||!Number.isFinite(value)||segment.flowLpm<1e-4
      ?new THREE.Color('#69737e'):valueColor((value-range[0])/(range[1]-range[0]));
   const colors=new Float32Array(part.geometry.attributes.position.count*3);
   for(let i=0;i<colors.length;i+=3)color.toArray(colors,i);
   part.geometry.setAttribute('color',new THREE.BufferAttribute(colors,3));
  }
  const merged=parts.length?mergeGeometries(parts.map(part=>part.geometry)):null;
  for(const part of parts)part.geometry.dispose();
  return merged;
 },[segments,range,mode]);
 useEffect(()=>()=>geometry?.dispose(),[geometry]);
 if(!geometry)return null;
 return <><mesh geometry={geometry} name="hydraulic-pipe-results" raycast={()=>null} userData={{hydraulicModel:result.model,colorMode:mode}}>
  <meshBasicMaterial vertexColors toneMapped={false}/>
 </mesh>
 {joints&&<mesh geometry={joints} name="hydraulic-rack-connections" raycast={()=>null}>
   <meshStandardMaterial color="#adb8c3" metalness={.55} roughness={.4} side={THREE.DoubleSide}/>
 </mesh>}
 {markers.length>0&&<FlowArrows markers={markers}/>}</>;
}

export function HydraulicLegend({result,mode}:{result:HydraulicResult;mode:HydraulicColorMode}){
 const animate=useHydraulics(s=>s.animateFlow);
 const origin=useHydraulics(s=>s.origin);
 const focusRunId=useHydraulics(s=>s.focusRunId);
 const t=useT();
 const range=useMemo(()=>mode==='status'?[0,1]:hydraulicRange(result,mode),[result,mode]);
 const visibleSegments=useMemo(()=>hydraulicSegments(focusRunId?{...result,pipes:result.pipes.filter(pipe=>pipe.runId===focusRunId)}:result),[result,focusRunId]);
 const hasReadings=mode!=='status'&&visibleSegments.some(segment=>segment.flowLpm>=1e-4&&reading(segment,mode)!==null);
 const hasOfflineConnections=visibleSegments.some(segment=>segment.offlineCduConnection);
 const arrows=useMemo(()=>result.converged&&flowMarkers(visibleSegments,1).length>0,[result,visibleSegments]);
 return <aside className="hydraulic-legend" data-hydraulics-legend aria-label={t('hydraulics.legend')}>
  <div className="row" style={{justifyContent:'space-between',gap:12}}><strong>{t('hydraulics.legend')}</strong><button className="btn ghost sm" onClick={()=>useHydraulics.getState().hide()}>{t('hydraulics.hide')}</button></div>
  <label className="row" style={{gap:10,margin:'8px 0'}}>{t('hydraulics.color')}<select value={mode} onChange={e=>useHydraulics.setState({colorMode:e.target.value as HydraulicColorMode})}>{HYDRAULIC_COLOR_MODES.map(value=><option key={value} value={value}>{t(`hydraulics.color.${value}`)}{value!=='status'&&` (${UNITS[value]})`}</option>)}</select></label>
  {mode==='status'?Object.entries(STATUS_COLORS)
    .filter(([status])=>status!=='unverified'||visibleSegments.some(segment=>segment.status==='unverified'))
    .map(([status,color])=><small key={status}><span aria-hidden style={{color}}>● </span>{t(`hydraulics.pipeStatus.${status}`)}</small>):<>
    {hasReadings?<><div style={{height:10,background:valueGradientCss(),borderRadius:3}}/>
      <div className="row" style={{justifyContent:'space-between',margin:'4px 0'}}>{range.map((v,i)=><span key={i}>{v.toFixed(1)} {UNITS[mode]}</span>)}</div></>:<p>{t('hydraulics.noReadings')}</p>}
    <small>{t('hydraulics.autoRange')}</small>
    {hasOfflineConnections&&<small><span aria-hidden style={{color:OFFLINE_CDU_COLOR}}>● </span>{t('hydraulics.offlineCduPipe')}</small>}
    <small>{t('hydraulics.missing')}</small>
  </>}
  {arrows&&<small>{t('replay.arrows')}</small>}
  <div className="row" style={{gap:8,flexWrap:'wrap',marginBlock:6}}>
   {arrows&&<button className="btn sm" data-flow-play onClick={()=>useHydraulics.setState({animateFlow:!animate})}>
    {t(animate?'replay.flowPause':'replay.flowPlay')}</button>}
   {focusRunId&&<button className="btn ghost sm" onClick={()=>useHydraulics.setState({focusRunId:undefined})}>{t('hydraulics.allPipes')}</button>}
  </div>
  {origin&&<small>{t('energy.selectedOrigin',origin)}</small>}
  <small>{t('hydraulics.cduPorts')}</small>
  {mode==='pressure'&&<small>{t('hydraulics.pressureDatum')}</small>}
 </aside>;
}
