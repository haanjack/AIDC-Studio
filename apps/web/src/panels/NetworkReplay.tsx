import {displayTraffic,displayWindow} from './replayDisplay.ts';
import {SwitchPicker} from './SwitchPicker.tsx';
import {useEffect,useMemo,useState} from 'react';
import {
  defaultTrainingWorkload,trainingFaultHistory,faultActive,networkFaultTargets,toggleNetworkFault,workloadBottleneck,trainingFaultStep,replayPlacement,workloadComputeNodes,serverImpact,
  type FaultInterval,type NetworkFault,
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

function useReplayFaults(graph:ExperimentGraph,time:number,enabled:boolean,failedNode:string) {
  const [events,setEvents]=useState<FaultInterval[]>([]);
  useEffect(()=>{setEvents([]);},[graph]);
  const targets=useMemo(()=>enabled?networkFaultTargets(graph):undefined,[graph,enabled]);
  // Do not rebuild a multi-SU topology on every clock tick.
  const boundary=events.reduce((last,e)=>Math.max(last,e.start<=time?e.start:-1,
    e.end!==undefined&&e.end<=time?e.end:-1),-1);
  const state=useMemo(()=>{
    const active=enabled?events.filter(e=>faultActive(e,boundary)):[];
    const ids=new Set(active.map(e=>e.target.id));
    const cuts=new Set(active.flatMap(e=>e.target.links));
    const offline=new Set(cuts);
    if(enabled&&failedNode)for(const l of graph.links) {
      if(l.from===failedNode||l.to===failedNode)offline.add(l.id);
    }
    return {active,ids,cuts,offline,downHosts:new Set(active.map(e=>e.target.host))};
  },[graph,events,boundary,enabled,failedNode]);
  const toggle=(target:NetworkFault)=>setEvents(list=>toggleNetworkFault(list,target,time));
  return {...state,events,targets,toggle,clear:()=>setEvents([])};
}

// Keep the simulation clock independent of the diagram's level, selection and service state.
export function useNetworkReplay(project:Project, analysis:ProjectAnalysis|undefined, graph:ExperimentGraph,
  failedNode:string, enabled:boolean) {
  const example=useMemo(()=>{
    if(project.workloads.some(w=>w.training))return;
    let sampleId='network-training-preview';
    while(project.workloads.some(w=>w.id===sampleId))sampleId+='-1';
    const sample=defaultTrainingWorkload(sampleId);
    const source=project.workloads.find(w=>w.inference);
    return {...sample,clusterId:source?.clusterId,computePoolId:source?.computePoolId};
  },[project]);
  const scenarios=project.workloads.filter(w=>w.training||w.inference);
  if(example)scenarios.push(example);
  const [id,setId]=useState(()=>scenarios.find(w=>w.id===analysis?.network.traffic?.workloadId)?.id??scenarios[0]?.id??'');
  const preview=example?.id===id;
  const [response,setResponse]=useState<{source:Project;id:string;analysis?:ProjectAnalysis}>();
  const [time,setTime]=useState(0), [speed,setSpeed]=useState(1), [playing,play]=useState(false);
  const cached=analysis?.network.traffic?.workloadId===id;
  const resolved=cached?analysis:response?.id===id && response.source===project?response.analysis:undefined;
  const report=resolved?.network.traffic;
  const workload=resolved?.workloads.find(w=>w.workloadId===id);
  const trace=report?.workloadId===id?report.trafficTrace:undefined;
  const pool=resolved?.network.workloadPools?.find(p=>p.id===workload?.computePoolId);
  const plan=useMemo(()=>{
    const scenario=project.workloads.find(w=>w.id===id)??(preview?example:undefined);
    if(!enabled||!scenario||!resolved||!workload||!pool?.rackIds)return;
    const racks=new Set(pool.rackIds);
    return replayPlacement(workloadComputeNodes(project,resolved,scenario).filter(n=>racks.has(n.rackId)),workload);
  },[enabled,project,id,preview,example,resolved,workload,pool]);
  const scope=useMemo(()=>workloadLinks(graph,pool?.rackIds??[],plan?.participants),[graph,pool,plan]);
  const faults=useReplayFaults(graph,time,enabled,failedNode);
  const {offline,active}=faults;
  const impact=useMemo(()=>workload&&serverImpact(plan,workload,active),[plan,workload,active]);
  const inference=report?.mode==='inference'&&impact?.output!==undefined&&workload?.outputTokensPerSec
    ?{tokens:workload.outputTokensPerSec,throughput:impact.output/workload.outputTokensPerSec}:undefined;
  const capacity=useMemo(()=>workloadCapacity(graph,scope,offline),[graph,scope,offline]);
  const training=useMemo(()=>{
    if(!enabled||!report||report.mode!=='training'||!scope.links.size||!workload?.tokensPerSec)return;
    const remaining=workloadBottleneck(graph,scope,offline,capacity);
    const estimate=trainingFaultStep(report,remaining,scope,active);
    if(estimate)return {...estimate,tokens:workload.tokensPerSec,remaining};
  },[enabled,report,scope,offline,capacity,graph,workload,active]);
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
    worker.postMessage({project:{...project,workloads:preview?[example]:project.workloads,network:{...project.network,trafficWorkloadId:id}},
      library:libraryCache,revision:0,benchmarkBaseline:useApp.getState().benchmarkBaseline});
    return ()=>{active=false;worker.terminate();};
  },[project,enabled,id,cached,preview,example]);
  const duration=trace?.length??0;
  const history=useMemo(()=>{
    if(!enabled||!report||!duration||failedNode||!workload)return;
    if(!faults.events.length)return [{start:0,end:duration,throughput:1,lostSeconds:0}];
    return trainingFaultHistory(graph,scope,report,faults.events,duration,
      report.mode==='inference'?{plan,workload}:undefined);
  },[enabled,report,duration,scope,graph,faults.events,failedNode,plan,workload]);
  useEffect(()=>{
    if(!playing||!enabled||!duration)return;
    const start=performance.now(), initial=time;
    const ticker=window.setInterval(()=>setTime((initial+Math.floor((performance.now()-start)*speed/1000))%duration),100);
    return ()=>window.clearInterval(ticker);
  },[playing,speed,duration,enabled]);
  const {start,end}=displayWindow(time,speed,playing);
  const point=useMemo(()=>trace?.[end]&&displayTraffic(trace,start,end),[trace,start,end]);
  const live=enabled&&point?{scope,stalled:training?.step===null||inference?.throughput===0,frame:workloadFrame(point,capacity),playing,point}:undefined;
  const loading=!!id&&!cached&&!(response?.id===id&&response.source===project);
  const power=useMemo(()=>{
    const samples=workload?.powerTrace.slice(start,end+1);
    return samples?.length?samples.reduce((sum,p)=>sum+p.powerKW,0)/samples.length:undefined;
  },[workload,start,end]);
  const sampleCount=end-start+1;
  return {id,scenarios,example,preview,faults,training,inference,plan,impact,history,choose:(v:string)=>{faults.clear();setId(v);setTime(0);play(false);},power,live,loading,capacity,
    report,workload,trace,time,sampleCount,speed,setSpeed,playing,play,seek:(n:number)=>{play(false);setTime(n);}};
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
      options={r.scenarios.map(w=>({value:w.id,label:w===r.example?t('network.fault.example',{name:w.name}):w.name}))} onChange={r.choose}/>
    {r.live && r.trace ? <>
      <span>{t('network.fault.budget')} {fmtInt(r.report?.allocatedGpus)} GPU</span>
      <button type="button" className="btn" data-net-play onClick={()=>r.play(!r.playing)}>{t(r.playing?'replay.pause':'replay.play')}</button>
      <span>{clock(r.time)} / {clock(r.trace.length)}</span>
      <div className="net-timeline">
        <svg viewBox={`0 0 ${r.trace.length} 30`} preserveAspectRatio="none" aria-hidden>
          <polyline points={series} fill="none" stroke="currentColor" strokeWidth="1.4"/>
        </svg>
        {r.faults.events.map((e,i)=><i key={i} className="net-outage" style={{
          left:100*e.start/r.trace!.length+'%',width:100*((e.end??r.trace!.length)-e.start)/r.trace!.length+'%'}}/>)}
        <input aria-label={t('network.map.time')} type="range" min={0} max={r.trace.length-1} value={r.time} onChange={e=>r.seek(Number(e.target.value))}/>
      </div>
      <Select ariaLabel={t('network.map.speed')} value={String(r.speed)} options={[1,2,5,10,30].map(n=>({value:String(n),label:n+'×'}))} onChange={s=>r.setSpeed(Number(s))}/>
      <strong title={r.sampleCount>1?t('network.map.mean',{n:r.sampleCount}):undefined}>{fmtPower(r.power)}</strong>
    </>:<span>{t(r.loading?'network.study.running':'network.traffic.empty')}</span>}
  </div>;
}

export function ServerControl({replay:r,selected}:{replay:Replay;selected:string}) {
  const t=useT();
  const [choice,setChoice]=useState('');
  useEffect(()=>{if(r.plan?.participants.has(selected))setChoice(selected);},[selected,r.plan]);
  const servers=r.faults.targets?.servers;
  const options=useMemo(()=>Array.from(r.plan?.hosts??[]).flatMap(([id,host])=>{
    const target=servers?.get(id);
    const stages=r.plan?.prefillReplicas?[host.prefill.length?t('network.fault.prefill'):'',
      host.primary.length?t('network.fault.decode'):''].filter(Boolean).join(' + '):'';
    return target?[{value:id,label:[target.label,host.gpus+' GPU',stages].filter(Boolean).join(' · ')}]:[];
  }),[servers,r.plan,t]);
  const current=options.find(o=>o.value===choice)??options.find(o=>o.value===selected)??options[0];
  const target=current&&servers?.get(current.value);
  if(!r.live||!target||!r.impact||!r.plan)return null;
  const down=r.faults.ids.has(target.id);
  return <div className="net-bar net-server" data-net-server>
    <strong>{t('network.fault.server')}</strong>
    <Select ariaLabel={t('network.fault.server')} value={current.value} options={options} onChange={setChoice}/>
    <button type="button" data-net-fault="server" className="btn sm danger" aria-pressed={down}
      onClick={()=>r.faults.toggle(target)}>{t(down?'network.fault.serverRestore':'network.fault.serverFail')}</button>
    <span data-net-available>{t('network.fault.available')} <b>{r.plan.assigned-r.impact.lostGpus} / {r.plan.assigned} GPU</b></span>
    {r.inference&&<span>{r.plan.prefillReplicas>0&&<>{t('network.fault.prefill')} {r.impact.prefill}/{r.plan.prefillReplicas} · </>}
      {t('network.fault.decode')} {r.impact.primary}/{r.plan.replicas}</span>}
  </div>;
}

export function LoadSummary({replay:r}:{replay:Replay}) {
  const t=useT();
  if(!r.live)return null;
  const {point,frame}=r.live;
  return <div className="net-demand" data-net-sample={r.time}>
    <span>{t('network.map.demand')}{r.sampleCount>1&&<small>{t('network.map.mean',{n:r.sampleCount})}</small>}</span>
    <span><span>{t('network.tier.scale-up')}</span><b>{fmtNum(point.scaleUpGBps)} GB/s</b></span>
    {(['leaf','spine','core'] as const).filter(k=>r.capacity[k].count || r.report?.perTier.some(tier=>tier.tier===k&&tier.bytesPerStepGB>0)).map(k=>{
      const f=frame[k];
      return <span key={k}><span>{t(`network.map.${k}`)}</span><b>{fmtNum(f.demand)} GB/s</b><span>{fmtPct(f.utilization,2)}</span>
        {r.capacity[k].count!==r.capacity[k].active && <em> → {fmtPct(f.projected,2)}</em>}
      </span>;
    })}
  </div>;
}

export function FaultControls({replay:r,link}:{replay:Replay;link:ExperimentLink}) {
  const t=useT();
  const {targets,ids,toggle}=r.faults;
  if(!targets||!r.live)return null;
  const cards=targets.byLink.get(link.id)??[];
  return <section className="net-fault-actions">
    {[targets.cable(link),...cards].map(target=>{
      const down=ids.has(target.id);
      const name=target.kind==='nic'?t('network.fault.nic'):t('network.fault.cable');
      const suffix=(cards.length>1&&target.kind==='nic'?' '+target.label:'')+
        (target.links.length>1?' ×'+target.links.length:'');
      const restore=t('network.fault.restore',{name});
      const title=name+' · '+target.label+' · '+t('network.fault.links',{n:target.links.length});
      return <button key={target.id} type="button" data-net-fault={target.kind} aria-pressed={down}
        title={title} aria-label={down?t('network.fault.restore',{name:title}):t('network.fault.fail')+' · '+title}
        className={down?'btn sm danger':'btn sm'} onClick={()=>toggle(target)}>
        <span aria-hidden="true">{restore}{suffix}</span>
        <span>{down?restore:name}{suffix}</span>
      </button>;
    })}
  </section>;
}

function lossPct(loss:number) {
  if(loss<.000001)return '<0.0001%';
  return fmtPct(loss,loss<.0001?4:2);
}

export function FaultSummary({replay:r}:{replay:Replay}) {
  const t=useT();
  const {training:m,faults}=r;
  if(!r.live)return null;
  const affected=faults.active.some(e=>e.target.links.some(id=>r.live!.scope.links.has(id)));
  const changed=m&&m.throughput<1-1e-9;
  const smallDelta=m?.step&&fmtNum(m.step)===fmtNum(m.baseline)?(m.step-m.baseline)*1e6:0;
  return <>
    <div className="net-estimate" role="status" data-net-estimate>
      {m?<><strong>{t('network.fault.estimate')}</strong>
        <span>{t('network.fault.step')} <b>{fmtNum(m.baseline)} s</b>
          {changed&&<em>{smallDelta?' +'+fmtNum(smallDelta)+' µs':
            ' → '+(m.step===null?t('network.fault.stalled'):fmtNum(m.step)+' s')}</em>}</span>
        <span>{t('network.fault.throughput')} <b>{fmtInt(m.tokens)}</b>
          {changed&&<em> → {fmtInt(m.tokens*m.throughput)}</em>} tok/s</span>
        <strong className={changed?'net-error':'net-active'}>{changed?'−'+lossPct(1-m.throughput):t('network.fault.baseline')}</strong>
        {m.remaining.leaf!==1&&<span>{t('network.fault.host')} <b>{fmtPct(m.remaining.leaf,1)}</b></span>}
      </>:r.inference?<><strong>{t('network.fault.output')}</strong>
        <span>{fmtInt(r.inference.tokens)} → <b>{fmtInt(r.impact?.output)} tok/s</b></span>
        {r.inference.throughput<1&&<strong className="net-error">−{lossPct(1-r.inference.throughput)}</strong>}
      </>:<span>{t(r.report?.mode==='training'?'network.fault.unavailable':'network.fault.noTraining')}</span>}
      {!!faults.active.length&&!affected&&<span>{t('network.fault.outside')}</span>}
      {!!faults.events.length&&<button type="button" className="btn sm" data-net-clear onClick={faults.clear}>{t('network.fault.clear')}</button>}
    </div>
    <div className="net-events">
      {!faults.events.length&&<div className="net-events-empty">{t('network.fault.empty')}</div>}
      {faults.events.map(e=>{
        const active=faults.active.includes(e);
        return <div key={e.target.id+':'+e.start} data-active={active}>
          <button type="button" onClick={()=>r.seek(e.start)} title={t('network.fault.seek')}>{clock(e.start)} – {e.end===undefined?'…':clock(e.end)}</button>
          <strong>{t(e.target.kind==='server'?'network.fault.server':e.target.kind==='nic'?'network.fault.nic':'network.fault.cable')}</strong>
          <span>{e.target.label}</span><span>{t('network.fault.links',{n:e.target.links.length})}</span>
          {active?<button type="button" className="btn sm" data-net-repair onClick={()=>faults.toggle(e.target)}>{t('network.map.repair')}</button>:
            <span>{t(e.start>r.time?'network.fault.pending':'network.fault.restored')}</span>}
        </div>;
      })}
    </div>
  </>;
}

export function TrainingHistory({replay:r}:{replay:Replay}) {
  const t=useT();
  const {history,time,trace}=r;
  const performance=r.training??r.inference;
  const title=t(r.inference?'network.fault.outputHistory':'network.fault.history');
  if(!performance||!history||!trace)return null;
  const interval=history.find(s=>s.start<=time&&time<s.end);
  if(!interval)return null;
  const lost=Math.max(0,interval.lostSeconds+(time-interval.start)*(1-interval.throughput));
  const min=Math.min(...history.map(s=>s.throughput));
  const loss=1-min;
  const digits=loss>0&&loss<.01?(loss<.0001?3:2):0;
  const unit=digits?10**(-digits-2):.1;
  const floor=Math.max(0,1-Math.max(1,Math.ceil(loss/unit))*unit);
  const y=(value:number)=>4+44*(1-value)/(1-floor);
  const points=history.flatMap(s=>[s.start+','+y(s.throughput),s.end+','+y(s.throughput)]).join(' ');
  return <div className="net-training-history" data-net-history>
    <div><strong>{title}</strong>
      <span>{t('network.fault.low')} <b>{fmtPct(min,Math.max(2,digits+1))}</b></span>
      <span>{t('network.fault.loss',{time:clock(time)})} <b>{fmtInt(lost*performance.tokens)}</b></span>
    </div>
    <div className="net-history-plot">
      <div>100%<br/>{fmtPct(floor,digits)}</div>
      <svg viewBox={'0 0 '+trace.length+' 52'} preserveAspectRatio="none" aria-hidden>
        {history.map(s=>s.throughput<1-1e-9&&<rect key={s.start} x={s.start} width={s.end-s.start} y={4} height={44} fill="var(--error-text)" opacity=".12"/>)}
        <polyline points={points} fill="none" stroke="var(--info-text)" strokeWidth="2" vectorEffect="non-scaling-stroke"/>
        <path d={'M'+time+',0v52'} stroke="var(--text-primary)" strokeWidth="1.5" vectorEffect="non-scaling-stroke"/>
      </svg>
      <input aria-label={title} type="range" min="0" max={trace.length-1} value={time}
        onChange={e=>r.seek(Number(e.target.value))}/>
    </div>
    <div className="net-history-times"><span>00:00</span><span>{clock(trace.length/2)}</span><span>{clock(trace.length)}</span></div>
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
