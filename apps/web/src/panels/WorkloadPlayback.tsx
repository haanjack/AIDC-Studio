import { useEffect, useMemo, useState } from 'react';
import type { WorkloadAnalysis } from '@aidc/core';
import { fmt2, fmtPct, fmtPower } from '../app/format.ts';
import { useI18n } from '../i18n/index.ts';
import { LineChart } from '../ui/charts.tsx';
import './workloadPlayback.css';

const elapsed = (s:number) => [Math.floor(s/60), Math.floor(s%60)].map(v=>String(v).padStart(2,'0')).join(':');

/** Replay the model's one-second samples, including power smoothing and ramp limits. */
export function WorkloadPlayback({ trace, designKW }: { trace: WorkloadAnalysis['powerTrace']; designKW?: number }) {
  const {t,locale}=useI18n();
  const [index,setIndex]=useState(0);
  const [rate,setRate]=useState(30);
  const [playing,setPlaying]=useState(false);
  const [fullScale,setFullScale]=useState(false);
  const last=trace.length-1;
  const sample=trace[Math.min(index,last)];
  const peak=useMemo(()=>trace.reduce((best,p,i)=>p.powerKW>trace[best].powerKW?i:best,0),[trace]);
  const minimum=useMemo(()=>trace.reduce((min,p)=>Math.min(min,p.powerKW),Infinity),[trace]);
  const checkpoint=useMemo(()=>trace.findIndex(p=>p.trainingComputeFraction===null),[trace]);
  const series=useMemo(()=>[{key:'p',name:t('workload.res.itPower'),points:trace.map(p=>({x:p.t,y:p.powerKW}))}],[trace,locale,t]);
  useEffect(()=>{
    if(!playing)return;
    const timer=window.setInterval(()=>setIndex(i=>Math.min(last,i+rate/10)),100);
    return ()=>window.clearInterval(timer);
  },[playing,last,rate]);
  useEffect(()=>{if(index>=last)setPlaying(false);},[index,last]);
  const seek=(i:number)=>{setPlaying(false);setIndex(i);};
  const play=()=>{
    if(index>=last)setIndex(0);
    setPlaying(!playing);
  };
  const max=trace[peak].powerKW, spread=max-minimum;
  const canZoom=spread>.01&&minimum>max*.45;
  const zoom=canZoom&&!fullScale;
  const lo=zoom?Math.max(0,minimum-Math.max(.05,spread*.14)):0;
  const hi=zoom?max+Math.max(.05,spread*.2):Math.max(1,max,designKW??0)*1.14;
  const designVisible=designKW!=null&&designKW>lo&&designKW<hi;
  const power=zoom&&spread<20?(kw:number)=>fmt2(kw)+' kW':fmtPower;
  const share=sample.trainingComputeFraction;
  return <section className="workload-playback" data-trace data-ro-allow aria-label={t('replay.trace')}>
    <LineChart title={t('replay.trace')} height={182} area={!zoom} series={series} xFormat={elapsed} yFormat={power}
      actions={canZoom&&<button type="button" className="btn ghost sm" aria-pressed={zoom}
        onClick={()=>setFullScale(!fullScale)}>{t(zoom?'replay.full':'replay.zoom')}</button>}
      yMin={lo} yMax={hi}
      xRefLines={checkpoint>=0?[{x:trace[checkpoint].t,label:t('replay.checkpoint')}]:undefined}
      cursorX={sample.t} onSeek={time=>seek(trace.findIndex(p=>p.t===time))}
      refLines={designVisible?[{y:designKW,label:t('workload.res.itDesign',{p:fmtPower(designKW)})}]:undefined}/>
    <div className="trace-controls">
      <button className="btn sm" type="button" onClick={play} data-trace-play>{t(playing?'replay.pause':index===last?'replay.again':'replay.play')}</button>
      <span className="trace-time">{elapsed(sample.t)} / {elapsed(trace[last].t)}</span>
      <input type="range" min={0} max={last} step={1} value={index} onChange={e=>seek(Number(e.target.value))}
        aria-label={t('replay.time')} aria-valuetext={elapsed(sample.t)}/>
      <select value={rate} onChange={e=>setRate(Number(e.target.value))} aria-label={t('replay.rate')}>
        {[10,30,60].map(v=><option key={v} value={v}>{v}×</option>)}
      </select>
      <button className="btn sm" type="button" onClick={()=>seek(peak)}>{t('replay.peak')} · {elapsed(trace[peak].t)}</button>
      {checkpoint>=0&&<button className="btn sm" type="button" onClick={()=>seek(checkpoint)}>{t('replay.checkpoint')} · {elapsed(trace[checkpoint].t)}</button>}
    </div>
    <div className="trace-readings">
      <span>{t('workload.res.itPower')} <strong>{power(sample.powerKW)}</strong></span>
      <span>{t('replay.util')} <strong>{fmtPct(sample.utilization,1)}</strong>
        <span aria-hidden className="trace-meter"><i style={{width:fmtPct(Math.min(1,Math.max(0,sample.utilization)),1)}}/></span>
      </span>
      {share!==undefined&&(share===null?<strong>{t('replay.writing')}</strong>:<span>
        {t('workload.res.compute')} {fmtPct(share)}
        <span aria-hidden className="trace-meter phase"><i style={{width:fmtPct(share)}}/></span>
        {t('workload.res.comm')} {fmtPct(1-share)}
      </span>)}
      <span>{t('workload.res.peak',{p:power(max)})}</span>
      {!designVisible&&designKW!=null&&<span>{t('workload.res.itDesign',{p:fmtPower(designKW)})}</span>}
    </div>
  </section>;
}
