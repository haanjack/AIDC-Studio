import {useEffect,useMemo,useRef,useState} from 'react';
import {compareHeliosCduLayouts,hasHeliosCduEnclosure,heliosCduLayoutFor,resolveCatalog,withCatalog,withHeliosCduLayout,type CduRouteObjective,type HeliosCduLayout,type Project} from '@aidc/core';
import {libraryCache,useApp} from '../store/appStore.ts';
import {useT} from '../i18n/index.ts';
import {useReadOnly} from '../ui/Collab.tsx';
import {DataTable,Section,StatusLabel} from '../ui/controls.tsx';

type Comparison=ReturnType<typeof compareHeliosCduLayouts>;

export function HeliosCduLayouts({hallId}:{hallId:string}){
 const project=useApp(s=>s.project),libraryVersion=useApp(s=>s.libraryVersion),update=useApp(s=>s.update),t=useT(),readOnly=useReadOnly();
 const catalog=useMemo(()=>resolveCatalog(project,libraryCache),[project,libraryVersion]);
 const mode=useMemo(()=>withCatalog(catalog,()=>heliosCduLayoutFor(project,hallId)),[catalog,project,hallId]);
 const hasEnclosure=useMemo(()=>withCatalog(catalog,()=>hasHeliosCduEnclosure(project,hallId)),[catalog,project,hallId]);
 const worker=useRef<Worker|null>(null);
 const [result,setResult]=useState<{project:Project;hallId:string;libraryVersion:number;rows:Comparison}>();
 const [target,setTarget]=useState<HeliosCduLayout|null>(null);
 const [objective,setObjective]=useState<CduRouteObjective>('aisle');
 const [error,setError]=useState('');
 const [busy,setBusy]=useState(false);
 useEffect(()=>{
  setTarget(null);
 },[project.id,hallId]);
 useEffect(()=>{
  worker.current?.terminate();worker.current=null;setBusy(false);setError('');
  return ()=>{worker.current?.terminate();worker.current=null;};
 },[project,hallId,libraryVersion]);
 if(!mode)return null;
 const rows=result?.project===project&&result.hallId===hallId&&result.libraryVersion===libraryVersion?result.rows:undefined;
 const needsEnclosure=mode==='partitioned'&&!hasEnclosure;
 const selected=target??(mode==='partitioned'&&!needsEnclosure?'central':'partitioned');
 const chosen=rows?.find(row=>row.mode===selected);
 const valid=chosen?.verifies;
 const currentRoute=project.halls.find(hall=>hall.id===hallId)?.tcsZoneRouting;
 const nextRoute=chosen?.route;
 const elevationByZone=(route:typeof nextRoute)=>JSON.stringify(Object.entries(route?.zoneElevations??{}).sort(([a],[b])=>a.localeCompare(b)));
 const hasChange=selected!==mode||needsEnclosure||nextRoute?.trunk!==currentRoute?.trunk
   ||nextRoute?.feedProfile!==currentRoute?.feedProfile||nextRoute?.rackSupplyTier!==currentRoute?.rackSupplyTier
   ||nextRoute?.feed!==currentRoute?.feed||nextRoute?.alignFeed!==currentRoute?.alignFeed||nextRoute?.rackReturnTier!==currentRoute?.rackReturnTier||nextRoute?.straightFeed!==currentRoute?.straightFeed||nextRoute?.elevation!==currentRoute?.elevation
   ||elevationByZone(nextRoute)!==elevationByZone(currentRoute)
   ||JSON.stringify(nextRoute?.zones)!==JSON.stringify(currentRoute?.zones);
 const canApply=!busy&&!!valid&&hasChange&&!readOnly;
 const calculate=()=>{
  worker.current?.terminate();worker.current=null;
  setBusy(true);setError('');
  const snapProject=project,snapHallId=hallId,snapLib=libraryVersion;
  const accept=(data:{comparison?:Comparison;error?:string})=>{
   setBusy(false);
   if(data.comparison)setResult({project:snapProject,hallId:snapHallId,libraryVersion:snapLib,rows:data.comparison});
   else setError(data.error??t('cooling.cduLayout.failed'));
  };
  try{
   if(typeof Worker==='undefined'){
    accept({comparison:withCatalog(catalog,()=>compareHeliosCduLayouts(snapProject,snapHallId,true,objective))});
    return;
   }
   const job=new Worker(new URL('../workers/heliosCduComparison.worker.ts',import.meta.url),{type:'module'});
   worker.current=job;
   const fail=()=>{if(worker.current!==job)return;job.terminate();worker.current=null;accept({error:t('cooling.cduLayout.failed')});};
   job.onmessage=event=>{if(worker.current!==job)return;job.terminate();worker.current=null;accept(event.data);};
   job.onerror=fail;
   job.onmessageerror=fail;
   job.postMessage({project:snapProject,hallId:snapHallId,library:libraryCache,objective});
  }catch(err){worker.current?.terminate();worker.current=null;setBusy(false);setError(err instanceof Error?err.message:String(err));}
 };
 const apply=()=>{
  if(!valid||readOnly||!hasChange||project!==useApp.getState().project||hallId!==useApp.getState().hallId||libraryVersion!==useApp.getState().libraryVersion)return;
  try{
   const next=withCatalog(catalog,()=>withHeliosCduLayout(project,hallId,selected));
   const hall=next.halls.find(h=>h.id===hallId);
   if(!hall)return;
   if(chosen?.route)hall.tcsZoneRouting=chosen.route;
   else delete hall.tcsZoneRouting;
   if(update(draft=>{
    draft.equipment=next.equipment;
    draft.halls=next.halls;
    if(next.reservations)draft.reservations=next.reservations;
    else delete draft.reservations;
   })){
    setResult({project:useApp.getState().project,hallId,libraryVersion:useApp.getState().libraryVersion,rows:rows!});
    setTarget(null);
   }
  }catch(err){setError(err instanceof Error?err.message:String(err));}
 };
 const number=(value:number|null)=>value===null?'—':value.toFixed(1);
 return <Section title={t('cooling.cduLayout.title')}>
  <div className="card" data-helios-cdu-layout>
   <p>{t('cooling.cduLayout.current',{mode:t(`cooling.cduLayout.${mode}`)})}</p>
   <p className="hint">{t('cooling.cduLayout.basis')}</p>
   {needsEnclosure&&<p className="hint">{t('cooling.cduLayout.upgradeEnclosure')}</p>}
   <div className="section-actions" style={{gap:10}}>
    <select data-ro-allow data-cdu-route-objective aria-label={t('cooling.cduLayout.objective')} value={objective}
      disabled={busy} style={{width:'auto'}} onChange={event=>{setObjective(event.target.value as CduRouteObjective);setResult(undefined);}}>
      <option value="aisle">{t('cooling.cduLayout.serviceAisle')}</option>
      <option value="bends">{t('cooling.cduLayout.minBends')}</option>
      <option value="length">{t('cooling.cduLayout.minLength')}</option>
    </select>
    <select data-ro-allow style={{width:'auto',maxWidth:'100%'}} aria-label={t('cooling.cduLayout.title')} value={selected} onChange={event=>setTarget(event.target.value as HeliosCduLayout)}>
     <option value="central">{t('cooling.cduLayout.central')}</option>
     {(mode==='perimeter'||project.equipment.some(unit=>unit.hallId===hallId&&unit.meta?.headerRouting==='zone-tree'))&&
       <option value="perimeter">{t('cooling.cduLayout.perimeter')}</option>}
     <option value="compact">{t('cooling.cduLayout.compact')}</option>
     <option value="partitioned">{t('cooling.cduLayout.partitioned')}</option>
    </select>
    <button className={canApply?'btn':'btn workflow-primary'} data-ro-allow data-compare-cdu-layouts onClick={calculate} disabled={busy}>
     {t(busy?'cooling.cduLayout.running':'cooling.cduLayout.compare')}
    </button>
    <button className="btn workflow-primary" data-apply-cdu-layout disabled={!canApply} onClick={apply}>{t('cooling.cduLayout.apply')}</button>
   </div>
   <p className="hint">{t('cooling.cduLayout.routeHint')}</p>
   {error&&<p role="alert">{error}</p>}
   {rows&&rows.length>0&&<div data-cdu-comparison-results style={{marginTop:12}}>
    <DataTable rows={rows} rowKey={row=>row.mode} columns={[
     {key:'mode',header:t('cooling.cduLayout.title'),render:row=>t(`cooling.cduLayout.${row.mode}`)},
     {key:'route',header:t('cooling.cduLayout.route'),render:row=>row.pipeM===null?'—':
       row.route?.feed==='near'?t('cooling.cduLayout.routeNear'):
       row.route?.feed==='far'?t('cooling.cduLayout.routeFar'):
       row.route?t('cooling.cduLayout.routeOffset'):t('cooling.cduLayout.routeOriginal')},
     {key:'length',header:t('cooling.cduLayout.pipe'),num:true,render:row=>row.pipeM===null?'—':row.baselinePipeM!==null&&row.baselinePipeM>row.pipeM+0.05?
       `${number(row.baselinePipeM)} → ${number(row.pipeM)} m`:`${number(row.pipeM)} m`},
     {key:'access',header:t('cooling.cduLayout.access'),num:true,render:row=>row.access?
       <StatusLabel severity={row.access.blocked.length?'warning':'good'}>
        {t('cooling.cduLayout.blocked',{n:row.access.blocked.length,total:row.access.total})}
       </StatusLabel>:'—'},
     {key:'service-aisle',header:t('cooling.cduLayout.aisleFeeds'),num:true,render:row=>row.feedHeights?row.aisleFeeds:'—'},
     {key:'bends',header:t('cooling.cduLayout.bends'),num:true,render:row=>row.feedHeights?row.feedBends:'—'},
     {key:'inclined',header:t('cooling.cduLayout.inclinedFeeds'),num:true,render:row=>row.route?.feedProfile?row.inclinedFeeds:'—'},
     {key:'height',header:t('cooling.cduLayout.feedHeight'),num:true,render:row=>row.feedHeights?
       `${row.feedHeights.supply.toFixed(2)} / ${row.feedHeights.return.toFixed(2)} m`:'—'},
     {key:'area',header:t('cooling.cduLayout.area'),num:true,render:row=>row.totalM2===null?'—':`${number(row.itM2)} / ${number(row.totalM2)} m²`},
     {key:'dp',header:t('cooling.cduLayout.farthest'),render:row=>`${row.farthestRack??'—'} · ${number(row.farthestRackDpKPa)} kPa`},
     {key:'clearance',header:t('cooling.cduLayout.clearance'),num:true,render:row=>row.minClearanceMm===null?'—':`${number(row.minClearanceMm)} mm`},
     {key:'flow',header:t('cooling.cduLayout.failover'),num:true,render:row=>`${number(row.minimumFailoverLpm)} L/min`},
     {key:'status',header:t('hydraulics.state'),render:row=><>
      <StatusLabel severity={row.verifies?'good':'error'}>
       {t(row.verifies?'cooling.cduLayout.verified':'profileUnavailable' in row&&row.profileUnavailable?
         'cooling.cduLayout.profileUnavailable':'cooling.cduLayout.failed')}</StatusLabel>
      {'error' in row&&row.error&&<small style={{display:'block'}}>{row.error}</small>}
     </>},
    ]}/>
    <p className="hint">{t('cooling.cduLayout.resultBasis',{n:rows[0].failoverCount,flow:number(rows[0].requiredFlowLpm)})}</p>
    {rows.some(row=>row.access)&&<p className="hint">{t('cooling.cduLayout.accessHint')}</p>}
    {!!chosen?.access?.blocked.length&&<details data-cdu-access-details>
      <summary>{t('cooling.cduLayout.blockedDetails',{mode:t(`cooling.cduLayout.${selected}`)})}</summary>
      <ul style={{maxHeight:'12rem',overflow:'auto'}}>
       {chosen.access.blocked.map(({zone,system,at,blocker},index)=><li key={index}>
        {zone} · {t(system==='tcs-supply'?'cooling.cfd.col.supply':'cooling.cfd.col.return')} · {t(`cooling.cduLayout.blocked.${blocker}`)}
        {' · X '}{at.x.toFixed(2)} / Y {at.y.toFixed(2)} / Z {at.z.toFixed(2)} m
       </li>)}
      </ul>
    </details>}
   </div>}
  </div>
 </Section>;
}
