import {useEffect,useMemo,useRef,useState} from 'react';
import {FABRIC_SWITCH,buildCableSchedule,buildSwitchUnits,buildExperimentGraph,testExperimentPath,type ExperimentGraph,type FabricTech,type Project,type ProjectAnalysis,type ScaleOutNetwork} from '@aidc/core';
import {libraryCache,useApp} from '../store/appStore.ts';
import {useIssueText,useT} from '../i18n/index.ts';
import {openReports} from '../app/reportsNav.ts';
import {useCableFocus} from '../app/cablingNav.ts';
import {catalogOptions} from '../app/derived.ts';
import {NumberField,SelectField,Section,DataTable} from '../ui/controls.tsx';
import {PanelTabs} from '../ui/PanelTabs.tsx';
import {FabricTopology} from '../ui/diagrams.tsx';

type Study={project:Project;source:Project;signature:string;analysis:ProjectAnalysis};

export function NetworkStudy({active=true}:{active?:boolean}) {
  const t=useT(),issueText=useIssueText(),project=useApp(s=>s.project),currentAnalysis=useApp(s=>s.analysis),libraryVersion=useApp(s=>s.libraryVersion);
  const hallId=useApp(s=>s.hallId);
  const direct=project.network.directCompute?.hallId===hallId?project.network.directCompute:undefined;
  const [draft,setDraft]=useState<ScaleOutNetwork>(()=>structuredClone(project.network.scaleOut));
  const [projectId,setProjectId]=useState(project.id);
  if(projectId!==project.id){setProjectId(project.id);setDraft(structuredClone(project.network.scaleOut));}
  const [study,setStudy]=useState<Study|null>(null),[running,setRunning]=useState(false),[tab,setTab]=useState('topology');
  const [fabric,setFabric]=useState('scale-out'),[from,setFrom]=useState(''),[to,setTo]=useState(''),[failedLink,setFailedLink]=useState(''),[failedNode,setFailedNode]=useState('');
  const [result,setResult]=useState<ReturnType<typeof testExperimentPath>|null>(null);
  const signature=JSON.stringify([draft,libraryVersion]),signatureRef=useRef(signature);signatureRef.current=signature;
  const worker=useRef<Worker|null>(null);
  useEffect(()=>{
    worker.current?.terminate();worker.current=null;setRunning(false);setStudy(null);setResult(null);
    return ()=>{worker.current?.terminate();worker.current=null;};
  },[project.id]);
  useEffect(()=>{setResult(null);},[from,to,failedLink,failedNode,study,fabric]);
  useEffect(()=>{setFrom('');setTo('');setFailedLink('');setFailedNode('');},[study,fabric]);
  useEffect(()=>{if(active)useApp.getState().setPanelWide(true);},[active]);
  const valid=study?.source===project&&study?.signature===signature;
  const set=(patch:Partial<ScaleOutNetwork>)=>setDraft(d=>({...d,...patch}));
  const calculate=()=>{
    worker.current?.terminate();worker.current=null;setRunning(true);setResult(null);
    const probe=structuredClone(project);probe.network.scaleOut=structuredClone(draft);
    const source=project,expected=signature;
    try{
      const w=new Worker(new URL('../workers/networkStudy.worker.ts',import.meta.url),{type:'module'});worker.current=w;
      const fail=(msg:string)=>{if(worker.current!==w)return;w.terminate();worker.current=null;setRunning(false);useApp.getState().notify(msg||'Network study worker failed','error');};
      w.onmessage=({data}:{data:{analysis?:ProjectAnalysis;error?:string}})=>{
        if(worker.current!==w)return;w.terminate();worker.current=null;setRunning(false);
        if(data.error){useApp.getState().notify(data.error,'error');return;}
        if(source!==useApp.getState().project||expected!==signatureRef.current){useApp.getState().notify(t('network.study.stale'),'info');return;}
        setStudy({project:probe,source,signature:expected,analysis:data.analysis!});
      };
      w.onerror=event=>fail(event.message||'Network study worker failed');
      w.onmessageerror=()=>fail('Network study worker message decode failed');
      w.postMessage({project:probe,library:{items:libraryCache.items,cables:libraryCache.cables}});
    }catch(err){
      worker.current?.terminate();worker.current=null;setRunning(false);
      useApp.getState().notify(err instanceof Error?err.message:String(err),'error');
    }
  };
  const graph=useMemo(()=>{
    if(!active||!valid||!study)return {nodes:[],links:[],unresolved:0} as ExperimentGraph;
    return buildExperimentGraph(buildCableSchedule(study.project,study.analysis).filter(r=>r.fabricKey===fabric),buildSwitchUnits(study.project,study.analysis),study.project.equipment);
  },[study,valid,fabric,active]);
  const source=graph.nodes.some(n=>n.id===from)?from:(graph.nodes.find(n=>n.role==='endpoint'&&n.hallId===hallId)??graph.nodes.find(n=>n.role==='endpoint'))?.id??graph.nodes[0]?.id??'';
  const target=graph.nodes.some(n=>n.id===to)?to:[...graph.nodes].reverse().find(n=>n.role==='endpoint'&&n.id!==source&&n.hallId===graph.nodes.find(x=>x.id===source)?.hallId)?.id??graph.nodes.at(-1)?.id??'';
  const view=valid?study!.analysis:currentAnalysis,network=view?.network;
  const apply=(layout=false)=>{
    if(!study||!valid||study.source!==useApp.getState().project||study.signature!==signatureRef.current){useApp.getState().notify(t('network.study.stale'),'error');return;}
    if(!useApp.getState().update(d=>{d.network.scaleOut=structuredClone(draft);}))return;
    setStudy(null);setResult(null);useApp.getState().notify(t('network.study.applied'),'ok');
    if(layout){useApp.getState().setSelection([]);useApp.getState().setPage('layout');}
  };
  const reset=()=>{worker.current?.terminate();worker.current=null;setRunning(false);setDraft(structuredClone(project.network.scaleOut));setStudy(null);setResult(null);};
  const issues=valid?study!.analysis.issues.filter(i=>i.domain==='network'):[];
  const nodes=new Map(graph.nodes.map(n=>[n.id,n]));
  const canInspect=JSON.stringify(draft)===JSON.stringify(project.network.scaleOut);
  if(!active)return null;
  const applyButton = !direct && <button className={valid ? 'btn primary' : 'btn'} disabled={!valid||running} onClick={()=>apply()} data-network-study-apply>{t('network.study.apply')}</button>;

  return <div data-network-study>
    <h2>{t('network.study.title')}</h2><p className="hint">{t('network.study.hint')}</p>
    <div className="section-actions" style={{ marginBottom: 16 }}>
      {/* read-only mode keeps the view controls of this exemption usable: the draft is local. Applying it writes the project
          ("layout" writes the settings and then opens the layout), so those buttons stay outside it. */}
      <span data-ro-allow style={{ display: 'contents' }}>
      {!direct && <button className="btn ghost" onClick={reset}>{t('network.study.reset')}</button>}
      </span>
      {!direct && <button className="btn" disabled={!valid||running} onClick={()=>apply(true)}>{t('network.study.layout')}</button>}
      {!valid && applyButton}
      <span data-ro-allow style={{ display: 'contents' }}>
      <button className={valid && !direct ? 'btn' : 'btn primary'} disabled={running} onClick={calculate} data-network-study-run>{t(running?'network.study.running':'network.study.calculate')}</button></span>
      {valid && applyButton}
    </div>
    <p className="caption" role="status">{t(valid?'network.study.current':'network.study.pending')}</p>
    <PanelTabs label={t('network.study.navigation')} value={tab} options={(direct?['topology','test']:['topology','placement','test']).map(value=>({value,label:t(`network.study.tab.${value}`)}))} onChange={setTab}>
      {tab==='topology'&&<div className="fields-2">
        <Section title={t('network.study.draft')}>{direct?<p data-direct-compute>{/^https?:\/\//i.test(direct.reference ?? '') ? <a href={direct.reference} target="_blank" rel="noreferrer">{direct.name}</a> : <span>{direct.name}</span>}</p>:<><SelectField label={t('network.fabric.fabric')} value={draft.fabric} options={Object.keys(FABRIC_SWITCH).map(value=>({value,label:t(`network.fabricName.${value}`)}))} onChange={value=>set({fabric:value as FabricTech,switchCatalogId:FABRIC_SWITCH[value as FabricTech],loadBalancing:undefined})}/>
          <SelectField label={t('network.fabric.switch')} value={draft.switchCatalogId} options={catalogOptions(['switch'])} onChange={switchCatalogId=>set({switchCatalogId})}/>
          <SelectField label={t('network.fabric.topology')} value={draft.topology} options={['rail-optimized','fat-tree','leaf-spine'].map(value=>({value,label:value}))} onChange={value=>set({topology:value as ScaleOutNetwork['topology']})}/>
          <SelectField label={t('network.fabric.tiers')} value={String(draft.tiers)} options={['auto','2','3'].map(value=>({value,label:value}))} onChange={value=>set({tiers:value==='auto'?'auto':Number(value) as 2|3})}/>
          <NumberField label={t('network.fabric.oversub')} value={draft.oversubscription} min={0.1} step={.01} onChange={oversubscription=>set({oversubscription})}/></>}
        </Section>
        <Section title={t(valid?'network.study.proposedTopology':'network.study.savedTopology')}>{network?.fabrics.filter(f=>f.name.startsWith('Scale-out')).map((f,i)=><div key={i}><h3>{f.name}</h3>{f.direct?<p>{t('network.study.directLinks',{n:f.links??0})} · {f.linkGbps} Gb/s</p>:<FabricTopology fabric={f}/>}</div>)}</Section>
      </div>}
      {!direct&&tab==='placement'&&<>
        <p className="hint">{t('network.study.placementHint')}</p><div className="fields-2"><SelectField label={t('network.fabric.leafPlacement')} value={draft.leafPlacement??'end-of-row'} options={['end-of-row','mid-row','tor'].map(value=>({value,label:value}))} onChange={value=>set({leafPlacement:value as ScaleOutNetwork['leafPlacement']})}/><SelectField label={t('network.fabric.spinePlacement')} value={draft.spinePlacement??'central-end'} options={['central-end','central-center','distributed','separate-room'].map(value=>({value,label:t(`network.spinePlacement.${value}`)}))} onChange={value=>set({spinePlacement:value as ScaleOutNetwork['spinePlacement'],separateRoom:value==='separate-room'})}/></div>
        {network?.rackLoads&&<DataTable columns={[{key:'rack',header:t('network.study.rack'),render:r=>project.equipment.find(e=>e.id===r.rackId)?.tag??r.rackId},{key:'ru',header:'RU',render:r=>`${r.ru} / ${r.ruCapacity}`},{key:'power',header:'kW',render:r=>`${r.kw.toFixed(1)} / ${r.kwCapacity}`},{key:'switches',header:t('network.study.switches'),render:r=>r.switches.map(s=>`${s.role} × ${s.count}`).join(' · ')}]} rows={network.rackLoads} rowKey={r=>r.rackId}/>}
      </>}
      {tab==='test'&&<div data-ro-allow>
        <p className="hint">{t('network.study.testScope')}</p>
        {!valid?<p>{t('network.study.testFirst')}</p>:<>
          <SelectField label={t('network.study.fabric')} value={fabric} options={['scale-out','frontend','storage','oob'].map(value=>({value,label:value}))} onChange={setFabric}/>
          <p>{t('network.study.graphCount',{nodes:graph.nodes.length,links:graph.links.length,unknown:graph.unresolved})}</p>
          <ExperimentDiagram graph={graph} path={result?.surviving?.links??[]} selectedNodes={[source,target,failedNode].filter(Boolean)} onSelect={setTo}/>
          <div className="fields-2"><SelectField label={t('network.study.from')} value={source} options={graph.nodes.map(n=>({value:n.id,label:n.label}))} onChange={setFrom}/><SelectField label={t('network.study.to')} value={target} options={graph.nodes.map(n=>({value:n.id,label:n.label}))} onChange={setTo}/>
            <SelectField label={t('network.study.failedLink')} value={failedLink} options={[{value:'',label:t('network.study.none')},...graph.links.map(l=>({value:l.id,label:`${nodes.get(l.from)?.label} → ${nodes.get(l.to)?.label} · ${l.fromPort}`}))]} onChange={setFailedLink}/>
            <SelectField label={t('network.study.failedNode')} value={failedNode} options={[{value:'',label:t('network.study.none')},...graph.nodes.map(n=>({value:n.id,label:n.label}))]} onChange={setFailedNode}/></div>
          <button className="btn primary" disabled={!source||!target||source===target} onClick={()=>setResult(testExperimentPath(graph,source,target,failedLink?[failedLink]:[],failedNode?[failedNode]:[]))} data-network-path-test>{t('network.study.runTest')}</button>
          {result&&<div data-network-path-result role="status"><h3>{t(!result.valid?'network.study.invalidTest':result.surviving?'network.study.reachable':'network.study.disconnected')}</h3><p>{t(result.baseline?'network.study.baselineConnected':'network.study.baselineDisconnected')}</p>{result.surviving&&<ol>{result.surviving.nodes.map(id=><li key={id}>{nodes.get(id)?.label}</li>)}</ol>}{result.surviving?.links.map(id=><button className="btn sm" key={id} disabled={!canInspect} title={!canInspect?t('network.study.inspectAfterApply'):undefined} onClick={()=>{useCableFocus.getState().focus(project.id,id);openReports('cables');}}>{t('network.study.inspectLink')}</button>)}</div>}
        </>}
      </div>}
    </PanelTabs>
    {valid&&<section><h3>{t('network.study.checks')}</h3><p>{t('network.study.capacity',{switches:network?.fabrics.reduce((n,f)=>n+f.totalSwitches,0)??0,unplaced:network?.unplacedSwitches?.reduce((n,s)=>n+s.count,0)??0,unconnected:network?.unconnectedLinks??0})}</p>{network?.traffic&&<div><h4>{t('network.study.traffic')}</h4><p className="caption">{t('network.study.trafficScope')}</p><DataTable columns={[{key:'tier',header:t('network.study.tier'),render:r=>t(`network.tier.${r.tier}`)},{key:'capacity',header:'GB/s',render:r=>String(Math.round(r.capacityGBps??0))},{key:'util',header:t('network.study.util'),render:r=>`${(r.utilization*100).toFixed(1)}%`}]} rows={network.traffic.perTier} rowKey={r=>r.tier}/></div>}{issues.length?<ul>{issues.map(i=><li key={i.id}>{issueText.msg(i)}</li>)}</ul>:<p>{t('network.study.noIssues')}</p>}</section>}
  </div>;
}

function ExperimentDiagram({graph,path,selectedNodes,onSelect}:{graph:ExperimentGraph;path:string[];selectedNodes:string[];onSelect:(id:string)=>void}) {
  const t=useT(),roles=['core','spine','leaf','endpoint'].filter(role=>graph.nodes.some(n=>n.role===role));
  const direct=graph.nodes.length>0&&graph.nodes.every(n=>n.forwards);
  const highlight=new Set(path),priority=new Set([...selectedNodes,...graph.links.filter(l=>highlight.has(l.id)).flatMap(l=>[l.from,l.to])]);
  const points=new Map<string,{x:number;y:number}>();
  if(direct){
    const racks=[...new Set(graph.nodes.map(n=>n.rackId))];
    racks.forEach((rack,column)=>graph.nodes.filter(n=>n.rackId===rack).forEach((n,row)=>{
      points.set(n.id,{x:(column+.5)*1000/racks.length,y:45+row*84});
    }));
  }else{
    roles.forEach((role,row)=>graph.nodes.filter(n=>n.role===role).sort((a,b)=>Number(priority.has(b.id))-Number(priority.has(a.id))).slice(0,8).forEach((n,i,all)=>points.set(n.id,{x:95+(i+.5)*895/all.length,y:row*90+38})));
  }
  const shown=graph.nodes.filter(n=>points.has(n.id));
  const ordered=graph.links.filter(l=>points.has(l.from)&&points.has(l.to)).sort((a,b)=>Number(highlight.has(b.id))-Number(highlight.has(a.id)));
  const pairs=new Set<string>();
  const lines=(direct?ordered.filter(l=>{
    const pair=JSON.stringify([l.from,l.to].sort());
    if(pairs.has(pair))return false;
    pairs.add(pair);return true;
  }):ordered).slice(0,160);
  const height=direct?Math.max(...shown.map(n=>points.get(n.id)!.y))+45:roles.length*90+12;
  return <div><style>{'.network-experiment-node:focus-visible>rect{stroke:var(--accent);stroke-width:3}'}</style><svg viewBox={`0 0 1000 ${height}`} role="group" aria-label={t('network.study.graphAria')} style={{width:'100%',maxHeight:350,background:'var(--surface-2)'}}>
    {!direct&&roles.map((role,row)=><text key={role} x={9} y={row*90+42} fill="var(--text-secondary)" fontSize={12}>{role==='endpoint'?t('network.study.host'):role}</text>)}
    {lines.map(l=><line key={l.id} x1={points.get(l.from)!.x} y1={points.get(l.from)!.y} x2={points.get(l.to)!.x} y2={points.get(l.to)!.y} stroke={highlight.has(l.id)?'var(--accent,#3987e5)':'var(--text-muted,#7c8b96)'} strokeWidth={highlight.has(l.id)?3:1} opacity={highlight.has(l.id)?1:.16}/>)}
    {shown.map(n=>{const p=points.get(n.id)!,[rack,address]=n.label.split(' · ');return <g key={n.id} className="network-experiment-node" role="button" tabIndex={0} aria-label={t('network.study.chooseTarget',{node:n.label})} onClick={()=>onSelect(n.id)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();onSelect(n.id);}}} style={{cursor:'pointer'}}><title>{n.label}</title><rect x={p.x-48} y={p.y-18} width={96} height={36} rx={3} fill="var(--surface-1)" stroke={priority.has(n.id)?'var(--accent,#3987e5)':'var(--border,#45515b)'}/><text x={p.x} y={p.y-3} textAnchor="middle" fill="var(--text-primary)" fontSize={10}>{rack.length>16?rack.slice(-16):rack}</text><text x={p.x} y={p.y+11} textAnchor="middle" fill="var(--text-secondary)" fontSize={10}>{address}</text></g>;})}
  </svg><p className="caption">{t('network.study.diagramLimit',{shown:shown.length,total:graph.nodes.length})}</p></div>;
}
