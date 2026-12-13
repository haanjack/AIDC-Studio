import { useEffect, useMemo, useRef, useState } from 'react';
import { operationsCsv, operationsInventory, simulateOperations, validateOperationsScenario, type CapacityEvent, type InfrastructureObservation, type OperationsResult, type OperationsRun, type OperationsRunSummary, type OperationsScenario } from '@aidc/core';
import { api, downloadText } from '../app/api.ts';
import { randomUuid } from '../app/session.ts';
import { useApp } from '../store/appStore.ts';
import { useI18n } from '../i18n/index.ts';
import { useReadOnly } from '../ui/Collab.tsx';
import { DataTable, NumberField, Stat, TextField } from '../ui/controls.tsx';
import {analyzeReadiness,planningMode} from '@aidc/core';

export function OperationsWorkspace() {
 const {t,num,date}=useI18n(),project=useApp(s=>s.project),analysis=useApp(s=>s.analysis),online=useApp(s=>s.serverOnline),readOnly=useReadOnly();
 const initial=():OperationsScenario=>{if(project.operationsScenarios?.[0])return structuredClone(project.operationsScenarios[0]);const it=analysis?.power.itDesignKW??0,overhead=Math.max(0,(analysis?.power.facilityKW??0)-it);return {name:t('operations.defaultName'),durationMin:180,requestedITKW:Math.round(it),overheadKW:Math.round(overhead),gridLimitKW:Math.ceil((it+overhead)*1.1),coolingLimitKW:Math.ceil(it*1.1),battery:{capacityKWh:0,maxChargeKW:0,maxDischargeKW:0,initialSoc:.8,reserveSoc:.2,efficiency:.95},events:[]};};
 const [scenario,setScenario]=useState<OperationsScenario>(initial),[result,setResult]=useState<OperationsResult|null>(null),[saved,setSaved]=useState<OperationsRun|null>(null),[runs,setRuns]=useState<OperationsRunSummary[]>([]);
 const [presetId,setPresetId]=useState(project.operationsScenarios?.[0]?.id??'');
 const [minute,setMinute]=useState(0),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
 const [observations,setObservations]=useState<(InfrastructureObservation&{receivedAt:string;provenance:'imported'})[]>([]),[assetQuery,setAssetQuery]=useState('');
 const lastProjectId=useRef(project.id);
 // sequence counter: every async continuation is tied to the project it was started for
 const requestSeq=useRef(0);
 const isCurrent=(seq:number)=>seq===requestSeq.current&&useApp.getState().project.id===project.id;
 useEffect(()=>{
  if(lastProjectId.current===project.id)return;
  lastProjectId.current=project.id;
  requestSeq.current++;
  setBusy(false);
  setScenario(initial());setPresetId(project.operationsScenarios?.[0]?.id??'');
  setResult(null);setSaved(null);setRuns([]);setObservations([]);setMinute(0);setError('');setMessage('');setAssetQuery('');
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[project.id]);
 const observationFile=useRef<HTMLInputElement>(null),inventory=useMemo(()=>analysis?operationsInventory(project,analysis):null,[project,analysis]);
 const refresh=async()=>{if(!online)return;const seq=requestSeq.current;const [a,b]=await Promise.all([api.operationsRuns(project.id),api.operationsObservations(project.id)]);if(!isCurrent(seq))return;setRuns(a.runs);setObservations(b.observations);};
 useEffect(()=>{let active=true;if(online)Promise.all([api.operationsRuns(project.id),api.operationsObservations(project.id)]).then(([a,b])=>{if(active){setRuns(a.runs);setObservations(b.observations);}}).catch(()=>{if(active)setError(t('operations.databaseUnavailable'));});return()=>{active=false;};},[project.id,online,t]);
 const patch=(v:Partial<OperationsScenario>)=>{setPresetId('');setScenario(s=>({...s,...v}));};
 const valid=useMemo(()=>{try{validateOperationsScenario(scenario);return true;}catch{return false;}},[scenario]);
 const run=async()=>{setBusy(true);setError('');setMessage('');const seq=++requestSeq.current;try{if(online&&!readOnly){const r=await api.operationsRun(project,scenario);if(!isCurrent(seq))return;setSaved(r);setResult(r.result);await refresh();}else{setResult(simulateOperations(scenario));setSaved(null);}setMinute(0);}catch{if(isCurrent(seq))setError(t('operations.runError'));}finally{if(useApp.getState().project.id===project.id)setBusy(false);}};
 const sample=result?.samples[Math.min(minute,result.samples.length-1)];
 const byAsset=useMemo(()=>new Map(inventory?.assets.map(a=>[a.id,a])),[inventory]);
 const filteredAssets=useMemo(()=>{
  if(!inventory)return [];
  const q=assetQuery.toLowerCase();
  if(!q)return inventory.assets;
  return inventory.assets.filter(a=>[a.id,a.name,a.kind].join(' ').toLowerCase().includes(q));
 },[inventory,assetQuery]);
 const event=(kind:CapacityEvent['kind'])=>patch({events:[...scenario.events,{id:randomUuid(),kind,startMin:Math.min(30,Math.max(0,scenario.durationMin-1)),endMin:Math.min(90,scenario.durationMin),valueKW:Math.round((kind==='grid-limit'?scenario.gridLimitKW:kind==='cooling-limit'?scenario.coolingLimitKW:scenario.requestedITKW)*.7)}]});
 return <div data-operations-workspace className="operations-workspace">
  <div className="cable-heading"><div><h2>{t('operations.title')}</h2><p className="hint">{t('operations.subtitle')}</p></div><div className="row wrap" data-ro-allow><button className="btn" disabled={busy} onClick={()=>{setScenario(initial());setPresetId(project.operationsScenarios?.[0]?.id??'');setError('');}}>{t('operations.reset')}</button><button className="btn primary" disabled={!valid||busy} onClick={()=>void run()}>{t(busy?'operations.running':'operations.run')}</button></div></div>
  <p className="operations-scope">{t('operations.scope')}</p>
  {planningMode(project)==='delivery'&&analysis&&<div className="row wrap" data-ro-allow><button className="btn sm" onClick={()=>{const r=analyzeReadiness(project,analysis),allGPUKW=r.racks.reduce((s,r)=>s+r.itKW,0),admittedGPUKW=r.racks.filter(r=>r.admitted).reduce((s,r)=>s+r.itKW,0);patch({gridLimitKW:r.supply.facilityLimitKW,coolingLimitKW:Math.max(0,analysis.power.itDesignKW-allGPUKW+admittedGPUKW)});}}>{t('planning.importLimits')}</button><span className="hint">{t('planning.importLimitsHint',{date:project.planning?.asOf??analysis.schedule.readyForServiceDate})}</span></div>}
  {error&&<p role="alert" className="error">{error}</p>}{message&&<p role="status">{message}</p>}
  {!!project.operationsScenarios?.length&&<label className="field" data-ro-allow>{t('showcase.scenario')}<select value={presetId} onChange={e=>{const s=project.operationsScenarios?.find(s=>s.id===e.target.value);if(s){setPresetId(s.id);setScenario(structuredClone(s));setError('');}}}><option value="">{t('showcase.chooseScenario')}</option>{project.operationsScenarios.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}
  <div className="operations-inputs" data-ro-allow><section><h3>{t('operations.envelope')}</h3><div className="fields-2"><TextField label={t('operations.name')} value={scenario.name} onChange={name=>patch({name})}/><NumberField label={t('operations.duration')} unit="min" min={1} max={1440} value={scenario.durationMin} onChange={durationMin=>patch({durationMin})}/>
   {(['requestedITKW','overheadKW','gridLimitKW','coolingLimitKW'] as const).map(k=><NumberField key={k} label={t(`operations.${k}`)} unit="kW" min={0} value={scenario[k]} onChange={v=>patch({[k]:v})}/>)}</div><p className="hint">{t('operations.overheadHint')}</p></section>
   <section><h3>{t('operations.battery')}</h3><div className="fields-2">{(['capacityKWh','maxChargeKW','maxDischargeKW'] as const).map(k=><NumberField key={k} label={t(`operations.${k}`)} unit={k==='capacityKWh'?'kWh':'kW'} min={0} value={scenario.battery[k]} onChange={v=>patch({battery:{...scenario.battery,[k]:v}})}/>)}
    {(['initialSoc','reserveSoc','efficiency'] as const).map(k=><NumberField key={k} label={t(`operations.${k}`)} unit="%" min={k==='efficiency'?1:0} max={100} value={Math.round(scenario.battery[k]*100)} onChange={v=>patch({battery:{...scenario.battery,[k]:v/100}})}/>)}</div><p className="hint">{t('operations.batteryHint')}</p></section></div>
  <section className="operations-events" data-ro-allow><div className="cable-heading"><h3>{t('operations.events')}</h3><div className="row wrap">{(['grid-limit','cooling-limit','it-demand'] as const).map(k=><button className="btn sm" key={k} disabled={scenario.events.length>=100} onClick={()=>event(k)}>{t(`operations.add.${k}`)}</button>)}</div></div>
   {!scenario.events.length?<p className="hint">{t('operations.noEvents')}</p>:<div className="table-wrap"><table className="operations-event-table"><thead><tr><th>{t('operations.eventType')}</th><th>{t('operations.start')}</th><th>{t('operations.end')}</th><th>kW</th><th/></tr></thead><tbody>{scenario.events.map(e=><tr key={e.id}><td>{t(`operations.event.${e.kind}`)}</td>{(['startMin','endMin','valueKW'] as const).map(k=><td key={k}><input aria-label={`${t(`operations.event.${e.kind}`)} ${t(`operations.${k}`)}`} type="number" min="0" value={e[k]} onChange={ev=>patch({events:scenario.events.map(x=>x.id===e.id?{...e,[k]:Number(ev.target.value)}:x)})}/></td>)}<td><button className="btn ghost sm" aria-label={t('operations.removeEvent')} onClick={()=>patch({events:scenario.events.filter(x=>x.id!==e.id)})}>×</button></td></tr>)}</tbody></table></div>}
   {!valid&&<p className="error" role="alert">{t('operations.invalid')}</p>}
  </section>
  {result&&sample&&<section className="operations-result" data-ro-allow><div className="cable-heading"><div><h3>{result.scenario.name}</h3><p className="hint">{t(saved?'operations.saved':'operations.local')} · {result.solverVersion}{saved?` · ${date(saved.createdAt)}`:''}</p>{saved&&<p className="hint">{t('operations.revision')}: <code>{saved.revisionHash.slice(0,12)}</code> · {t('operations.hash')}: <code>{saved.inputHash.slice(0,12)}</code></p>}</div><div className="row wrap"><button className="btn" onClick={()=>downloadText(operationsCsv(result),'simulation.csv','text/csv')}>{t('operations.csv')}</button><button className="btn" onClick={()=>downloadText(JSON.stringify(saved??{provenance:'simulated',project,result},null,2),'simulation.json','application/json')}>{t('operations.json')}</button></div></div>
   <div className="grid-4"><Stat label={t('operations.curtailed')} value={`${num(result.summary.curtailedITKWh,1)} kWh`}/><Stat label={t('operations.constrained')} value={`${num(result.summary.constrainedMinutes)} min`}/><Stat label={t('operations.gridEnergy')} value={`${num(result.summary.gridKWh,1)} kWh`}/><Stat label={t('operations.finalSoc')} value={`${num(result.summary.finalSoc*100,1)}%`}/></div>
   {result.summary.unservedFacilityKWh>1e-6&&<p className="error" role="status">{t('operations.unserved',{v:num(result.summary.unservedFacilityKWh,1)})}</p>}
   <OperationsChart result={result} minute={minute}/>
   <label className="operations-replay">{t('operations.replay')} · {sample.minute}–{sample.minute+1} min<input aria-label={t('operations.replay')} type="range" min="0" max={result.samples.length-1} value={minute} onChange={e=>setMinute(Number(e.target.value))}/></label>
   <div className="grid-4 operations-sample"><Stat label={t('operations.admittedIT')} value={`${num(sample.admittedITKW)} kW`} delta={`${t('operations.requestedITKW')} ${num(sample.requestedITKW)} kW`}/><Stat label={t('operations.grid')} value={`${num(sample.gridKW)} kW`} delta={`${t('operations.limit')} ${num(sample.gridLimitKW)} kW`}/><Stat label={t('operations.batteryFlow')} value={`${num(sample.batteryKW)} kW`} delta={t('operations.flowSign')}/><Stat label={t('operations.soc')} value={`${num(sample.soc*100,1)}%`} delta={`${num(sample.energyKWh,1)} kWh`}/></div>
  </section>}
  <section className="operations-history" data-ro-allow><h3>{t('operations.history')}</h3>{runs.length?<div className="row wrap"><label>{t('operations.loadRun')}<select value={saved?.id??''} disabled={busy} onChange={async e=>{if(!e.target.value)return;setBusy(true);const seq=++requestSeq.current;try{const r=await api.operationsLoad(project.id,e.target.value);if(!isCurrent(seq))return;setSaved(r);setResult(r.result);setMinute(0);}catch{if(isCurrent(seq))setError(t('operations.loadError'));}finally{if(useApp.getState().project.id===project.id)setBusy(false);}}}><option value="">{t('operations.chooseRun')}</option>{runs.map(r=><option key={r.id} value={r.id}>{date(r.createdAt)} · {r.name} · {r.inputHash.slice(0,8)}</option>)}</select></label><button className="btn" disabled={busy} onClick={()=>void refresh().catch(()=>setError(t('operations.loadError')))}>{t('operations.refresh')}</button></div>:<p className="hint">{t(online?'operations.emptyHistory':'operations.offlineHistory')}</p>}</section>
  {inventory&&<section className="operations-inventory" data-ro-allow><div className="cable-heading"><div><h3>{t('operations.assets')}</h3><p className="hint">{t('operations.inventoryCount',{assets:inventory.assets.length,relations:inventory.relationships.length})}</p></div><button className="btn" onClick={()=>downloadText(JSON.stringify({schema:'aidc.observations/1',inventory,observations:[],exampleObservation:{id:'replace-with-unique-id',assetId:inventory.assets[0].id,metric:'powerKW',value:0,unit:'kW',observedAt:new Date().toISOString(),source:'replace-with-source'}},null,2),'assets-and-observations.json','application/json')}>{t('operations.assetExport')}</button></div>
   <label className="field">{t('operations.assetSearch')}<input type="search" value={assetQuery} onChange={e=>setAssetQuery(e.target.value)}/></label>
   <DataTable columns={[{key:'name',header:t('operations.assetName'),render:a=><span>{a.name}<br/><code>{a.id}</code></span>},{key:'kind',header:t('operations.assetKind'),render:a=>a.kind},{key:'space',header:t('operations.assetSpace'),render:a=>a.spaceId?byAsset.get('space:'+a.spaceId)?.name??a.spaceId:'—'}]} rows={filteredAssets.slice(0,100)} rowKey={a=>a.id} maxHeight="280px"/><p className="hint">{t('operations.assetRows',{shown:Math.min(100,filteredAssets.length),total:filteredAssets.length})}</p>
  </section>}
  <section className="operations-observations" data-ro-allow><div className="cable-heading"><h3>{t('operations.observations')}</h3><button className="btn" disabled={readOnly||!online||busy} onClick={()=>observationFile.current?.click()}>{t('operations.importObservations')}</button></div><p className="hint">{t('operations.observationHint')}</p><input ref={observationFile} type="file" hidden accept=".json" onChange={async e=>{const f=e.target.files?.[0];e.target.value='';if(!f||readOnly)return;setBusy(true);setError('');const seq=++requestSeq.current;try{if(f.size>5_000_000)throw new Error();const value=JSON.parse(await f.text()),r=await api.operationsObserve(project,Array.isArray(value)?value:value.observations);if(!isCurrent(seq))return;await refresh();setMessage(t('operations.imported',{n:r.inserted,duplicates:r.duplicates}));}catch{if(isCurrent(seq))setError(t('operations.importError'));}finally{if(useApp.getState().project.id===project.id)setBusy(false);}}}/>
   {observations.length?<DataTable columns={[{key:'asset',header:t('operations.assetName'),render:o=>byAsset.get(o.assetId)?.name??o.assetId},{key:'metric',header:t('operations.metric'),render:o=>t(`operations.metric.${o.metric}`)},{key:'value',header:t('operations.value'),render:o=>`${num(o.value,2)} ${o.unit}`},{key:'time',header:t('operations.observedAt'),render:o=>date(o.observedAt)},{key:'source',header:t('operations.source'),render:o=>`${o.source} · ${t('operations.importedLabel')} · ${t(o.dataKind==='synthetic'?'monitor.kind.synthetic':'monitor.kind.unspecified')}`}]} rows={observations} rowKey={o=>o.id} maxHeight="300px"/>:<p className="hint">{t('operations.noObservations')}</p>}
  </section>
 </div>;
}
const OPERATIONS_SERIES = [
  { key: 'requestedITKW', color: 'var(--text-muted)', dash: '5 4', label: 'operations.requestedITKW' },
  { key: 'admittedITKW', color: 'var(--accent)', label: 'operations.admittedIT' },
  { key: 'gridKW', color: 'var(--series-3)', label: 'operations.grid' },
  { key: 'gridLimitKW', color: 'var(--series-2)', dash: '7 4', label: 'operations.gridLimitKW' },
  { key: 'coolingLimitKW', color: 'var(--series-7)', dash: '3 4', label: 'operations.coolingLimitKW' },
] as const;

function OperationsChart({result,minute}:{result:OperationsResult;minute:number}) {
 const {t,num}=useI18n(),root=useRef<HTMLDivElement>(null),[width,setWidth]=useState(1000);
 useEffect(()=>{const el=root.current;if(!el)return;const observer=new ResizeObserver(([e])=>setWidth(Math.max(320,Math.round(e.contentRect.width))));observer.observe(el);return()=>observer.disconnect();},[]);
 const samples=result.samples,w=width,h=260,left=width<600?62:85,right=36,top=15,bottom=32,cw=w-left-right,ch=h-top-bottom;
 const { max, polylines } = useMemo(() => {
  let m = 1;
  for (const s of samples) {
   if (s.gridKW > m) m = s.gridKW;
   if (s.gridLimitKW > m) m = s.gridLimitKW;
   if (s.coolingLimitKW > m) m = s.coolingLimitKW;
   if (s.requestedITKW > m) m = s.requestedITKW;
   if (s.admittedITKW > m) m = s.admittedITKW;
  }
  const denom = Math.max(1, samples.length - 1);
  const px = (min: number) => left + (min / denom) * cw;
  const py = (v: number) => top + ch - (v / m) * ch;
  return {
   max: m,
   polylines: OPERATIONS_SERIES.map((s) => ({
    ...s,
    points: samples.map((r) => `${px(r.minute)},${py(r[s.key])}`).join(' '),
   })),
  };
 }, [samples, left, cw, top, ch]);
 const x=(m:number)=>left+m/Math.max(1,samples.length-1)*cw,y=(v:number)=>top+ch-v/max*ch;
 return <div className="operations-chart" ref={root}><div className="row wrap operations-legend">{OPERATIONS_SERIES.map(s=><span key={s.key} style={{color:s.color}}>━ {t(s.label)}</span>)}</div><svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label={t('operations.chart')}>
  {[0,.25,.5,.75,1].map(f=><g key={f}><line x1={left} x2={w-right} y1={y(max*f)} y2={y(max*f)} stroke="var(--border)"/><text x={left-10} y={y(max*f)+4} textAnchor="end">{num(max*f)}</text></g>)}
  <text x="8" y="14">kW</text>{(width<600?[0,.5,1]:[0,.25,.5,.75,1]).map(f=><text key={f} x={x(f*(samples.length-1))} y={h-6} textAnchor="middle">{Math.round(f*(samples.length-1))} min</text>)}
  {polylines.map(s=><polyline key={s.key} points={s.points} stroke={s.color} strokeDasharray={'dash'in s?s.dash:undefined} fill="none" strokeWidth="2"/>)}
  <line x1={x(minute)} x2={x(minute)} y1={top} y2={h-bottom} stroke="var(--text-primary)" strokeWidth="1"/>
 </svg></div>;
}
