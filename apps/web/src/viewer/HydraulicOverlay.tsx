import {useLayoutEffect,useMemo,useRef} from 'react';
import * as THREE from 'three';
import type {HydraulicResult} from '@aidc/core';
import {useHydraulics,type HydraulicColorMode} from '../app/hydraulics.ts';
import {useT} from '../i18n/index.ts';
import {planToThree} from './coords.ts';
import {valueColor,valueGradientCss} from './colormap.ts';

export function hydraulicSegments(result:HydraulicResult){
 // A physical edge may belong to overlapping route records. Render it once.
 const seen=new Set<string>();
 return result.pipes.flatMap(pipe=>pipe.segments.flatMap(segment=>{
  const a=JSON.stringify(segment.a),b=JSON.stringify(segment.b),key=[a,b].sort().join('|');
  if(seen.has(key))return [];seen.add(key);return [segment];
 }));
}
const reading=(segment:ReturnType<typeof hydraulicSegments>[number],mode:HydraulicColorMode)=>mode==='flow'?segment.flowLpm:mode==='pressure'?segment.relativePressureKPa:segment.temperatureC;
export function hydraulicRange(result:HydraulicResult,mode:HydraulicColorMode):[number,number]{
 const values=hydraulicSegments(result).flatMap(segment=>{const v=reading(segment,mode);return v===null||!Number.isFinite(v)||segment.flowLpm<1e-4?[]:[v];});
 if(!values.length)return [0,1];
 const lo=mode==='flow'?0:Math.min(...values),hi=Math.max(...values);return [lo,Math.max(lo+1,hi)];
}

/** Closed cylinders follow the exact solved pipe edges. No decorative or nearest-rack connections. */
export function HydraulicOverlay({result,mode}:{result:HydraulicResult;mode:HydraulicColorMode}){
 const ref=useRef<THREE.InstancedMesh>(null);
 const focusRunId=useHydraulics(s=>s.focusRunId);
 const segments=useMemo(()=>focusRunId?result.pipes.find(p=>p.runId===focusRunId)?.segments??[]:hydraulicSegments(result),[result,focusRunId]);
 const range=useMemo(()=>hydraulicRange(result,mode),[result,mode]);
 useLayoutEffect(()=>{
  const mesh=ref.current;if(!mesh)return;
  const up=new THREE.Vector3(0,1,0),matrix=new THREE.Matrix4();
  segments.forEach((segment,i)=>{
   const a=planToThree(segment.a.x,segment.a.y,segment.a.z),b=planToThree(segment.b.x,segment.b.y,segment.b.z),delta=b.clone().sub(a);
   const radius=Math.max(.025,segment.dnMM/2000);
   matrix.compose(a.clone().add(b).multiplyScalar(.5),new THREE.Quaternion().setFromUnitVectors(up,delta.clone().normalize()),new THREE.Vector3(radius,delta.length(),radius));
   mesh.setMatrixAt(i,matrix);const value=reading(segment,mode);
   mesh.setColorAt(i,value===null||!Number.isFinite(value)||segment.flowLpm<1e-4?new THREE.Color('#69737e'):valueColor((value-range[0])/(range[1]-range[0])));
  });
  mesh.instanceMatrix.needsUpdate=true;if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;mesh.computeBoundingSphere();
 },[segments,range,mode]);
 if(!segments.length)return null;
 return <instancedMesh ref={ref} args={[undefined,undefined,segments.length]} name="hydraulic-pipe-results" raycast={()=>null} userData={{hydraulicModel:result.model,colorMode:mode}}>
  <cylinderGeometry args={[1,1,1,12,1,false]}/><meshBasicMaterial color="white" toneMapped={false}/>
 </instancedMesh>;
}

export function HydraulicLegend({result,mode}:{result:HydraulicResult;mode:HydraulicColorMode}){
 const origin=useHydraulics(s=>s.origin);
 const focusRunId=useHydraulics(s=>s.focusRunId);
 const t=useT(),range=useMemo(()=>hydraulicRange(result,mode),[result,mode]),unit=mode==='temperature'?'°C':mode==='flow'?'L/min':'kPa';
 const hasReadings=useMemo(()=>hydraulicSegments(result).some(segment=>segment.flowLpm>=1e-4&&reading(segment,mode)!==null),[result,mode]);
 return <aside className="hydraulic-legend" data-hydraulics-legend aria-label={t('hydraulics.legend')}>
  <div className="row" style={{justifyContent:'space-between',gap:12}}><strong>{t('hydraulics.legend')}</strong><button className="btn ghost sm" onClick={()=>useHydraulics.getState().hide()}>{t('hydraulics.hide')}</button></div>
  <label className="row" style={{gap:10,margin:'8px 0'}}>{t('hydraulics.color')}<select value={mode} onChange={e=>useHydraulics.setState({colorMode:e.target.value as HydraulicColorMode})}>{(['temperature','flow','pressure'] as const).map(value=><option key={value} value={value}>{t(`hydraulics.color.${value}`)} ({value==='temperature'?'°C':value==='flow'?'L/min':'kPa'})</option>)}</select></label>
  {hasReadings?<><div style={{height:10,background:valueGradientCss(),borderRadius:3}}/>
  <div className="row" style={{justifyContent:'space-between',margin:'4px 0'}}>{range.map((v,i)=><span key={i}>{v.toFixed(1)} {unit}</span>)}</div></>:<p>{t('hydraulics.noReadings')}</p>}
  <small>{t('hydraulics.autoRange')}</small><small>{t('hydraulics.missing')}</small>
  {focusRunId&&<button className="btn ghost sm" onClick={()=>useHydraulics.setState({focusRunId:undefined})}>{t('hydraulics.allPipes')}</button>}
  {origin&&<small>{t('energy.selectedOrigin',origin)}</small>}
  <small>{t('hydraulics.cduPorts')}</small>
  {mode==='pressure'&&<small>{t('hydraulics.pressureDatum')}</small>}
 </aside>;
}
