import {SwitchPicker} from './SwitchPicker.tsx';
import {useEffect,useMemo,useState} from 'react';
import {
  catalogItems,findCatalogItem,replacementFit,workloadCapacity,workloadFrame,workloadLinks,
  type ExperimentGraph,type ExperimentLink,type ExperimentNode,type FabricTech,type Project,type ProjectAnalysis,
} from '@aidc/core';
import {libraryCache,useApp} from '../store/appStore.ts';
import {fmtInt,fmtPct,fmtPower,fmtNum} from '../app/format.ts';
import {useT} from '../i18n/index.ts';
import {Select} from '../ui/controls.tsx';

export type Swap = {node:string;model:string;stage:'plan'|'removed'|'installed'};
type Replay = ReturnType<typeof useNetworkReplay>;
export type LiveTraffic = NonNullable<Replay['live']>;

// Keep the simulation clock independent of the diagram's level, selection and service state.
export function useNetworkReplay(project:Project, analysis:ProjectAnalysis|undefined, graph:ExperimentGraph,
  offline:Set<string>, enabled:boolean) {
  const scenarios=project.workloads.filter(w=>w.training||w.inference);
  const [id,setId]=useState(analysis?.network.traffic?.workloadId??scenarios[0]?.id??'');
  const [response,setResponse]=useState<{source:Project;id:string;analysis?:ProjectAnalysis}>();
  const [time,setTime]=useState(0), [speed,setSpeed]=useState(1), [playing,play]=useState(false);
  const cached=analysis?.network.traffic?.workloadId===id;
  const resolved=cached?analysis:response?.id===id && response.source===project?response.analysis:undefined;
  const report=resolved?.network.traffic;
  const workload=resolved?.workloads.find(w=>w.workloadId===id);
  const trace=report?.workloadId===id?report.trafficTrace:undefined;
  const pool=resolved?.network.workloadPools?.find(p=>p.id===workload?.computePoolId);
  const scope=useMemo(()=>workloadLinks(graph,pool?.rackIds??[]),[graph,pool]);
  const capacity=useMemo(()=>workloadCapacity(graph,scope,offline),[graph,scope,offline]);
  useEffect(()=>{
    if (!enabled||!id||cached) return;
    const worker=new Worker(new URL('../workers/analysis.worker.ts',import.meta.url),{type:'module'});
    let active=true;
    function finish(result?:ProjectAnalysis) {
      if(active)setResponse({source:project,id,analysis:result});
      worker.terminate();
    }
    worker.onmessage=e=>finish(e.data.analysis);
    worker.onerror=worker.onmessageerror=()=>finish();
    worker.postMessage({project:{...project,network:{...project.network,trafficWorkloadId:id}},
      library:libraryCache,revision:0,benchmarkBaseline:useApp.getState().benchmarkBaseline});
    return ()=>{active=false;worker.terminate();};
  },[project,enabled,id,cached]);
  const duration=trace?.length??0;
  useEffect(()=>{
    if(!playing||!enabled||!duration)return;
    const start=performance.now(), initial=time;
    const ticker=window.setInterval(()=>setTime((initial+Math.floor((performance.now()-start)*speed/1000))%duration),100);
    return ()=>window.clearInterval(ticker);
  },[playing,speed,duration,enabled]);
  const point=trace?.[time];
  const live=enabled&&point?{scope,frame:workloadFrame(point,capacity),playing,point}:undefined;
  const loading=!!id&&!cached&&!(response?.id===id&&response.source===project);
  const power=workload?.powerTrace[time]?.powerKW;
  return {id,scenarios,choose:(v:string)=>{setId(v);setTime(0);play(false);},power,live,loading,capacity,
    report,workload,trace,time,speed,setSpeed,playing,play,seek:(n:number)=>{play(false);setTime(n);}};
}

function clock(n:number) {
  return [Math.floor(n/60),n%60].map(x=>String(x).padStart(2,'0')).join(':');
}

export function ReplayBar({replay:r}:{replay:Replay}) {
  const t=useT();
  const series=useMemo(()=>{
    const trace=r.trace??[];
    const peak=Math.max(.00001,...trace.map(p=>p.leafGBps+p.spineGBps+p.coreGBps));
    return trace.map((p,i)=>[i,28-26*(p.leafGBps+p.spineGBps+p.coreGBps)/peak].join(',')).join(' ');
  },[r.trace]);
  return <div className="net-player">
    <Select ariaLabel={t('network.traffic.scenario')} value={r.id}
      options={r.scenarios.map(w=>({value:w.id,label:w.name}))} onChange={r.choose}/>
    {r.live && r.trace ? <>
      <span>{fmtInt(r.report?.allocatedGpus)} GPU</span>
      <button type="button" className="btn" data-net-play onClick={()=>r.play(!r.playing)}>{t(r.playing?'replay.pause':'replay.play')}</button>
      <span>{clock(r.time)} / {clock(r.trace.length)}</span>
      <div className="net-timeline">
        <svg viewBox={`0 0 ${r.trace.length} 30`} preserveAspectRatio="none" aria-hidden>
          <polyline points={series} fill="none" stroke="currentColor" strokeWidth="1.4"/>
        </svg>
        <input aria-label={t('network.map.time')} type="range" min={0} max={r.trace.length-1} value={r.time} onChange={e=>r.seek(Number(e.target.value))}/>
      </div>
      <Select ariaLabel={t('network.map.speed')} value={String(r.speed)} options={[1,2,5,10,30].map(n=>({value:String(n),label:n+'×'}))} onChange={s=>r.setSpeed(Number(s))}/>
      <strong>{fmtPower(r.power)}</strong>
    </>:<span>{t(r.loading?'network.study.running':'network.traffic.empty')}</span>}
  </div>;
}

export function LoadSummary({replay:r}:{replay:Replay}) {
  const t=useT();
  if(!r.live)return null;
  const {point,frame}=r.live;
  return <div className="net-demand" data-net-sample={r.time}>
    <span>{t('network.map.demand')}</span>
    <span>{t('network.tier.scale-up')} <b>{fmtNum(point.scaleUpGBps)} GB/s</b></span>
    {(['leaf','spine','core'] as const).filter(k=>r.capacity[k].count || frame[k].demand).map(k=>{
      const f=frame[k];
      return <span key={k}>{t(`network.map.${k}`)} <b>{fmtNum(f.demand)} GB/s</b> · {fmtPct(f.utilization,2)}
        {r.capacity[k].count!==r.capacity[k].active && <em> → {fmtPct(f.projected,2)}</em>}
      </span>;
    })}
  </div>;
}

export function SwitchService({node,links,swap,setSwap,amd,fabric}:{node:ExperimentNode;links:ExperimentLink[];amd:boolean;fabric?:FabricTech;
  swap?:Swap;setSwap:(swap?:Swap)=>void}) {
  const t=useT();
  const unit=node.unit;
  const item=unit&&findCatalogItem(unit.catalogId);
  if(!unit||!item?.switch)return null;
  const original=item.switch;
  if(!swap)return <button type="button" data-net-swap className="btn" onClick={()=>setSwap({node:node.id,model:item.id,stage:'plan'})}>{t('network.map.swap')}</button>;
  // Match the installed transport family and occupied space. No rewiring, optics or software changes assumed.
  const network=fabric&&original.alternateFabrics?.includes(fabric)?fabric:original.fabric;
  const family=(f:FabricTech)=>f.startsWith('roce-')||f.startsWith('spectrumx-')?'roce':f;
  const options=catalogItems().filter(c=>{
    if(c.id===item.id)return true;
    const sw=c.switch;
    if(!sw||c.category!=='switch'||sw.portGbps!==original.portGbps)return false;
    if(sw.role!=='any'&&sw.role!==unit.role)return false;
    if(original.fabricPorts||original.netPorts||original.uplinkPorts||sw.fabricPorts||sw.netPorts||sw.uplinkPorts)return false;
    return [sw.fabric,...sw.alternateFabrics??[]].some(f=>family(f)===family(network))
      &&sw.rackUnits<=original.rackUnits&&c.dims.d<=item.dims.d&&c.dims.w<=item.dims.w;
  });
  const model=options.find(c=>c.id===swap.model);
  const fits=model && replacementFit(node,links,model);
  return <div className="net-service">
    <div className="net-bar"><strong>{t(`network.map.${swap.stage}`)}</strong><span>{node.label}</span>
      <button type="button" className="btn sm" onClick={()=>setSwap()}>{t('network.map.reset')}</button></div>
    <span>{item.name}</span>
    {swap.stage==='plan'?<SwitchPicker label={t('network.map.model')} value={swap.model} models={options} amd={amd} original={item.id} fabric={network}
      onChange={model=>setSwap({...swap,model})}/>:<strong>→ {model?.name}</strong>}
    <div>{original.ports} → {model?.switch?.ports} × {unit.portGbps} Gb/s · {fmtPower(item.power?.typicalKW)} → {fmtPower(model?.power?.typicalKW)}</div>
    {!fits?<em>{t('network.map.mismatch')}</em>:swap.stage!=='installed'&&
      <button type="button" className="btn primary" data-net-stage onClick={()=>setSwap({...swap,stage:swap.stage==='plan'?'removed':'installed'})}>
        {t(swap.stage==='plan'?'network.map.remove':'network.map.install')}</button>}
    <small>{t('network.map.fitScope')}</small>
  </div>;
}
