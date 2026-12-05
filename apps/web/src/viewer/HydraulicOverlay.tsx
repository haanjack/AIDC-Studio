import {useEffect,useMemo} from 'react';
import * as THREE from 'three';
import {pipeOdM,type HydraulicPipeStatus,type HydraulicResult} from '@aidc/core';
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

/** A continuous mesh over solved edges. Each edge retains its own reading. */
export function HydraulicOverlay({result,mode}:{result:HydraulicResult;mode:HydraulicColorMode}){
 const focusRunId=useHydraulics(s=>s.focusRunId);
 const range=useMemo(()=>mode==='status'?[0,1]:hydraulicRange(result,mode),[result,mode]);
 const geometry=useMemo(()=>{
  const pipes=focusRunId?result.pipes.filter(pipe=>pipe.runId===focusRunId):result.pipes;
  const segments=hydraulicSegments({...result,pipes});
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
 },[result,focusRunId,range,mode]);
 useEffect(()=>()=>geometry?.dispose(),[geometry]);
 if(!geometry)return null;
 return <mesh geometry={geometry} name="hydraulic-pipe-results" raycast={()=>null} userData={{hydraulicModel:result.model,colorMode:mode}}>
  <meshBasicMaterial vertexColors toneMapped={false}/>
 </mesh>;
}

export function HydraulicLegend({result,mode}:{result:HydraulicResult;mode:HydraulicColorMode}){
 const origin=useHydraulics(s=>s.origin);
 const focusRunId=useHydraulics(s=>s.focusRunId);
 const t=useT();
 const range=useMemo(()=>mode==='status'?[0,1]:hydraulicRange(result,mode),[result,mode]);
 const visibleSegments=useMemo(()=>hydraulicSegments(focusRunId?{...result,pipes:result.pipes.filter(pipe=>pipe.runId===focusRunId)}:result),[result,focusRunId]);
 const hasReadings=mode!=='status'&&visibleSegments.some(segment=>segment.flowLpm>=1e-4&&reading(segment,mode)!==null);
 const hasOfflineConnections=visibleSegments.some(segment=>segment.offlineCduConnection);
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
  {focusRunId&&<button className="btn ghost sm" onClick={()=>useHydraulics.setState({focusRunId:undefined})}>{t('hydraulics.allPipes')}</button>}
  {origin&&<small>{t('energy.selectedOrigin',origin)}</small>}
  <small>{t('hydraulics.cduPorts')}</small>
  {mode==='pressure'&&<small>{t('hydraulics.pressureDatum')}</small>}
 </aside>;
}
