import {createContext,useContext,useEffect,useState} from 'react';
import {useFrame} from '@react-three/fiber';
import type {ProjectAnalysis} from '@aidc/core';
import {useT} from '../i18n/index.ts';
import {fmtPower} from '../app/format.ts';

// One second of a 30× replay represents thirty seconds of simulated time.
// Use the same time coordinate for both traces, even if their sample rates differ.
function sampleAt<P extends {t:number}>(trace:readonly P[],t:number){
  let lo=0,hi=trace.length;
  while(lo<hi){
    const mid=(lo+hi)>>>1;
    if(trace[mid].t<=t)lo=mid+1;
    else hi=mid;
  }
  return trace[lo-1];
}

export function rackReplay(analysis:ProjectAnalysis|undefined|null,selectedId:string){
  const workload=analysis?.workloads.find(w=>w.workloadId===selectedId)??analysis?.workloads.find(w=>w.powerTrace.length);
  const traffic=analysis?.network.traffic;
  const network=traffic?.mode==='aggregate'||traffic?.workloadId===workload?.workloadId?traffic?.trafficTrace:undefined;
  const power=workload?.powerTrace??[];
  if(!power.length&&!network?.length)return;
  const duration=Math.max(power.at(-1)?.t??0,network?.at(-1)?.t??0)+1;
  function sample(time:number){
    const t=time%duration;
    const p=sampleAt(power,t),n=sampleAt(network??[],t);
    return {time:t,powerKW:p?.powerKW,compute:p?.trainingComputeFraction===null?0:p?.utilization,
      port:n?Math.max(n.leafUtilization,n.spineUtilization,n.coreUtilization,n.scaleUpUtilization):undefined};
  }
  return {sample,current:sample(0),paused:false,elapsed:0,workloadId:workload?.workloadId};
}

export type RackReplay=NonNullable<ReturnType<typeof rackReplay>>;
export const RackReplayContext=createContext<RackReplay|undefined>(undefined);
export function RackDemoClock(){
  const replay=useContext(RackReplayContext);
  useFrame((_,dt)=>{
    if(!replay||replay.paused)return;
    replay.elapsed+=Math.min(dt,.25);
    replay.current=replay.sample(replay.elapsed*30);
  },-1);
  return null;
}

export function RackDemoReadout({replay,name}:{replay:RackReplay;name?:string}){
  const t=useT();
  const [,render]=useState(0);
  useEffect(()=>{
    const timer=window.setInterval(()=>{if(!replay.paused)render(n=>n+1);},200);
    return ()=>window.clearInterval(timer);
  },[replay]);
  const {time,powerKW}=replay.current;
  const elapsed=[Math.floor(time/60),Math.floor(time%60)].map(n=>String(n).padStart(2,'0')).join(':');
  return <button type="button" className="btn sm" data-rack-replay=""
    style={{position:'absolute',bottom:16,left:'50%',transform:'translateX(-50%)',fontVariantNumeric:'tabular-nums',maxWidth:'92%',background:'#111921ed',color:'#edf5ff'}}
    aria-label={t(replay.paused?'replay.play':'replay.pause')} onClick={()=>{replay.paused=!replay.paused;render(n=>n+1);}}>
    <span aria-hidden>{replay.paused?'▶':'Ⅱ'}</span>
    <span style={{overflow:'hidden',whiteSpace:'nowrap',textOverflow:'ellipsis'}}>{name||t('shell.overlay.rackDemo')}</span>
    <span style={{whiteSpace:'nowrap'}}>{elapsed} · 30×{powerKW!==undefined?' · '+fmtPower(powerKW):''}</span>
  </button>;
}

export function indicatorGain(seconds:number,phase:number,activity?:number){
  const port=phase>=16,service=phase>=8&&!port;
  const load=activity==null||service?undefined:Math.min(1,Math.max(0,activity));
  const period=port?.8:service?3.2:1.75;
  const t=(seconds/period+(phase%8)/8)%1;
  // Traffic often runs at only a fraction of line rate. Compress the visual
  // range so a lightly loaded link still produces occasional visible flashes.
  const level=load===undefined?undefined:Math.sqrt(load);
  const width=level===undefined?.14:.045+.37*level;
  const fraction=Math.max(0,Math.min(1,(t-width)/.15));
  const pulse=1-fraction*fraction*(3-2*fraction);
  return (port?.28:.09)+(level===undefined?1.75:level===0?0:1+1.45*level)*pulse;
}
