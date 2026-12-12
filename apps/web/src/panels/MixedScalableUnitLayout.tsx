import { useEffect, useRef, useState } from 'react';
import type { Project } from '@aidc/core';
import { useI18n } from '../i18n/index.ts';
import { libraryCache, useApp } from '../store/appStore.ts';
import { replaceProject } from '../ui/IssueFixes.tsx';
import type { MixedLayoutResponse } from '../workers/mixed-layout.worker.ts';

export function MixedScalableUnitLayout({hallId}:{hallId:string}){
 const project=useApp(s=>s.project),libraryVersion=useApp(s=>s.libraryVersion),update=useApp(s=>s.update),{t,num}=useI18n();
 const [state,setState]=useState<{source:Project;hallId:string;libraryVersion:number;result?:Extract<MixedLayoutResponse,{result:unknown}>['result'];error?:string}|null>(null);
 const worker=useRef<Worker|null>(null);
 useEffect(()=>{
  setState(null);
  return ()=>{worker.current?.terminate();worker.current=null;};
 },[project,hallId,libraryVersion]);
 const current=state?.source===project&&state.hallId===hallId&&state.libraryVersion===libraryVersion?state:null;
 const result=current?.result;
 const hall=result?.project.halls.find(h=>h.id===hallId);
 const errors=result?.analysis.issues.filter(issue=>issue.severity==='error')??[];
 const blocking=errors.filter(issue=>issue.domain==='space'||issue.domain==='network');
 const start=()=>{
  worker.current?.terminate();worker.current=null;
  setState({source:project,hallId,libraryVersion});
  try{
   const task=new Worker(new URL('../workers/mixed-layout.worker.ts',import.meta.url),{type:'module'});
   worker.current=task;
   const fail=()=>{
    task.terminate();
    if(worker.current!==task)return;
    worker.current=null;
    setState({source:project,hallId,libraryVersion,error:'mixed-section'});
   };
   task.onmessage=({data}:MessageEvent<MixedLayoutResponse>)=>{
    if(worker.current!==task)return;
    task.terminate();
    worker.current=null;
    setState({source:project,hallId,libraryVersion,...data});
   };
   task.onerror=fail;
   task.onmessageerror=fail;
   task.postMessage({project,hallId,library:libraryCache});
  }catch{
   worker.current?.terminate();worker.current=null;
   setState({source:project,hallId,libraryVersion,error:'mixed-section'});
  }
 };
 const apply=()=>{
  if(!result||blocking.length||useApp.getState().project!==project||useApp.getState().libraryVersion!==libraryVersion)return;
  if(update(draft=>replaceProject(draft,result.project))){
   setState(null);useApp.getState().setPage('layout');
  }
 };
 return <section className="card" data-mixed-su-layout>
  <h3>{t('workflow.integration.su.mixed')}</h3>
  <p className="hint">{t('workflow.integration.su.mixedHint')}</p>
  <div className="section-actions">
   <button className={result?'btn':'btn workflow-primary'} onClick={start} disabled={!!current&&!result&&!current.error}>{t(!current||result||current.error?'workflow.integration.su.preview':'workflow.integration.su.preparing')}</button>
   {result&&<button className="btn workflow-primary" disabled={!!blocking.length} onClick={apply}>{t('workflow.integration.su.apply')}</button>}
  </div>
  {current?.error&&<p role="alert">{t((['su-rack-fit','su-helios-pod'].includes(current.error)?'workflow.su.error.':'workflow.integration.su.error.')+current.error)}</p>}
  {result&&hall&&<p role="status">{t('workflow.integration.su.previewResult',{racks:num(result.analysis.summary.gpuRacks,0),gpus:num(result.analysis.summary.gpus,0),w:num(hall.width,1),d:num(hall.depth,1),errors:errors.length})}</p>}
  {result&&<ul data-mixed-zones>{result.zones.map(zone=><li key={zone.name}>{zone.name} · {num(zone.rect.w,1)} × {num(zone.rect.d,1)} m · X {num(zone.rect.x,1)} / Y {num(zone.rect.y,1)} m</li>)}</ul>}
  {!!errors.length&&<ul>{errors.slice(0,12).map(i=><li key={i.id}>{project.locale==='ko'?i.message:i.messageEn??i.message}</li>)}</ul>}
 </section>;
}
