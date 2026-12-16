import {SwitchPicker,SpinePicker,scaleOutModels,selectLeaf} from './SwitchPicker.tsx';
import {useEffect,useRef,useState} from 'react';
import {FABRIC_SWITCH,type FabricTech,type Project,type ProjectAnalysis,type ScaleOutNetwork} from '@aidc/core';
import {libraryCache,useApp} from '../store/appStore.ts';
import {useIssueText,useT} from '../i18n/index.ts';
import {NetworkTopology} from './ConnectivityStudy.tsx';
import {SCALE_OUT_FABRICS} from '../app/derived.ts';
import {NumberField,SelectField,DataTable} from '../ui/controls.tsx';
import {PanelTabs} from '../ui/PanelTabs.tsx';

type Study={project:Project;source:Project;signature:string;analysis:ProjectAnalysis};

export function NetworkStudy({active=true}:{active?:boolean}) {
  const t=useT(),issueText=useIssueText(),project=useApp(s=>s.project),currentAnalysis=useApp(s=>s.analysis),libraryVersion=useApp(s=>s.libraryVersion);
  const hallId=useApp(s=>s.hallId);
  const direct=project.network.directCompute?.hallId===hallId?project.network.directCompute:undefined;
  const [draft,setDraft]=useState<ScaleOutNetwork>(()=>structuredClone(project.network.scaleOut));
  const [projectId,setProjectId]=useState(project.id);
  if(projectId!==project.id){setProjectId(project.id);setDraft(structuredClone(project.network.scaleOut));}
  const [study,setStudy]=useState<Study|null>(null),[running,setRunning]=useState(false),[tab,setTab]=useState('topology');
  const signature=JSON.stringify([draft,libraryVersion]),signatureRef=useRef(signature);signatureRef.current=signature;
  const worker=useRef<Worker|null>(null);
  useEffect(()=>{
    worker.current?.terminate();worker.current=null;setRunning(false);setStudy(null);
    return ()=>{worker.current?.terminate();worker.current=null;};
  },[project.id]);
  useEffect(()=>{if(active)useApp.getState().setPanelWide(true);},[active]);
  const valid=study?.source===project&&study?.signature===signature;
  const set=(patch:Partial<ScaleOutNetwork>)=>setDraft(d=>({...d,...patch}));
  const calculate=()=>{
    worker.current?.terminate();worker.current=null;setRunning(true);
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
  const view=valid?study!.analysis:currentAnalysis,network=view?.network;
  const apply=(layout=false)=>{
    if(!study||!valid||study.source!==useApp.getState().project||study.signature!==signatureRef.current){useApp.getState().notify(t('network.study.stale'),'error');return;}
    if(!useApp.getState().update(d=>{d.network.scaleOut=structuredClone(draft);}))return;
    setStudy(null);useApp.getState().notify(t('network.study.applied'),'ok');
    if(layout){useApp.getState().setSelection([]);useApp.getState().setPage('layout');}
  };
  const reset=()=>{worker.current?.terminate();worker.current=null;setRunning(false);setDraft(structuredClone(project.network.scaleOut));setStudy(null);};
  const issues=valid?study!.analysis.issues.filter(i=>i.domain==='network'):[];
  const canInspect=JSON.stringify(draft)===JSON.stringify(project.network.scaleOut);
  if(!active)return null;
  const applyButton = !direct && <button className={valid ? 'btn primary' : 'btn'} disabled={!valid||running} onClick={()=>apply()} data-network-study-apply>{t('network.study.apply')}</button>;

  return <div data-network-study>
    <NetworkTopology project={valid?study!.project:project} analysis={view} hallId={hallId} draft={valid&&!canInspect}/>
    <h2>{t('network.study.draft')}</h2><p className="hint">{t('network.study.hint')}</p>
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
    <PanelTabs label={t('network.study.navigation')} value={tab} options={(direct?['topology']:['topology','placement']).map(value=>({value,label:t(`network.study.tab.${value}`)}))} onChange={setTab}>
      {tab==='topology'&&<div>
        <div className="fields-2">{direct?<p data-direct-compute>{/^https?:\/\//i.test(direct.reference ?? '') ? <a href={direct.reference} target="_blank" rel="noreferrer">{direct.name}</a> : <span>{direct.name}</span>}</p>:<><SelectField label={t('network.fabric.fabric')} value={draft.fabric} options={SCALE_OUT_FABRICS.map(value=>({value,label:t(`network.fabricName.${value}`)}))} onChange={value=>set({fabric:value as FabricTech,switchCatalogId:FABRIC_SWITCH[value as FabricTech],spineSwitchCatalogId:undefined,loadBalancing:undefined})}/>
          <SwitchPicker label={t('network.fabric.switch')} fabric={draft.fabric} value={draft.switchCatalogId} models={scaleOutModels('leaf',draft.fabric)}
            onChange={id=>set(selectLeaf(draft,id))}/>
          <SpinePicker network={draft} onChange={spineSwitchCatalogId=>set({spineSwitchCatalogId})}/>
          <SelectField label={t('network.fabric.topology')} value={draft.topology} options={['rail-optimized','fat-tree','leaf-spine'].map(value=>({value,label:value}))} onChange={value=>set({topology:value as ScaleOutNetwork['topology']})}/>
          <SelectField label={t('network.fabric.tiers')} value={String(draft.tiers)} options={['auto','2','3'].map(value=>({value,label:value}))} onChange={value=>set({tiers:value==='auto'?'auto':Number(value) as 2|3})}/>
          <NumberField label={t('network.fabric.oversub')} value={draft.oversubscription} min={0.1} step={.01} onChange={oversubscription=>set({oversubscription})}/></>}
        </div>
      </div>}
      {!direct&&tab==='placement'&&<>
        <p className="hint">{t('network.study.placementHint')}</p><div className="fields-2"><SelectField label={t('network.fabric.leafPlacement')} value={draft.leafPlacement??'end-of-row'} options={['end-of-row','mid-row','tor'].map(value=>({value,label:value}))} onChange={value=>set({leafPlacement:value as ScaleOutNetwork['leafPlacement']})}/><SelectField label={t('network.fabric.spinePlacement')} value={draft.spinePlacement??'central-end'} options={['central-end','central-center','distributed','separate-room'].map(value=>({value,label:t(`network.spinePlacement.${value}`)}))} onChange={value=>set({spinePlacement:value as ScaleOutNetwork['spinePlacement'],separateRoom:value==='separate-room'})}/></div>
        {network?.rackLoads&&<DataTable columns={[{key:'rack',header:t('network.study.rack'),render:r=>project.equipment.find(e=>e.id===r.rackId)?.tag??r.rackId},{key:'ru',header:'RU',render:r=>`${r.ru} / ${r.ruCapacity}`},{key:'power',header:'kW',render:r=>`${r.kw.toFixed(1)} / ${r.kwCapacity}`},{key:'switches',header:t('network.study.switches'),render:r=>r.switches.map(s=>`${s.role} × ${s.count}`).join(' · ')}]} rows={network.rackLoads} rowKey={r=>r.rackId}/>}
      </>}
    </PanelTabs>
    {valid&&<section><h3>{t('network.study.checks')}</h3><p>{t('network.study.capacity',{switches:network?.fabrics.reduce((n,f)=>n+f.totalSwitches,0)??0,unplaced:network?.unplacedSwitches?.reduce((n,s)=>n+s.count,0)??0,unconnected:network?.unconnectedLinks??0})}</p>{network?.traffic&&<div><h4>{t('network.study.traffic')}</h4><p className="caption">{t('network.study.trafficScope')}</p><DataTable columns={[{key:'tier',header:t('network.study.tier'),render:r=>t(`network.tier.${r.tier}`)},{key:'capacity',header:'GB/s',render:r=>String(Math.round(r.capacityGBps??0))},{key:'util',header:t('network.study.util'),render:r=>`${(r.utilization*100).toFixed(1)}%`}]} rows={network.traffic.perTier} rowKey={r=>r.tier}/></div>}{issues.length?<ul>{issues.map(i=><li key={i.id}>{issueText.msg(i)}</li>)}</ul>:<p>{t('network.study.noIssues')}</p>}</section>}
  </div>;
}
