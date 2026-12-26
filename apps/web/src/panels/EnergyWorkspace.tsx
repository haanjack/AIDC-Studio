import {StudyLayout} from '../ui/StudyLayout.tsx';
import {useMemo,useRef,useState} from 'react';
import {ENERGY_REFERENCE_IDS,dryChwTemperatureLimit,energySuTarget,findCatalogItem,linkedThermalPlant,energyCsv,energyConditionAtHour,energySettings,findStandard,workloadPlatform,type EnergySettings,type EnergySnapshot} from '@aidc/core';
import {isDesignOf,useApp} from '../store/appStore.ts';
import {useEnergy} from '../app/energy.ts';
import {openHeatRejection} from '../app/coolingNav.ts';
import {useI18n} from '../i18n/index.ts';
import {DataTable,NumberField,SelectField,Stat,StatusIcon} from '../ui/controls.tsx';
import {LineChart,BarChart} from '../ui/charts.tsx';
import {downloadText} from '../app/api.ts';

const PARAMETERS:{key:keyof Omit<EnergySettings,'points'|'loadSource'|'workloadStarts'|'workloadTargets'>;unit?:string;min:number;max:number;step?:number}[]=[
 {key:'primaryLengthM',unit:'m',min:0,max:10000},{key:'primaryDnMM',unit:'DN mm',min:0,max:1000},{key:'primaryBranchDnMM',unit:'DN mm',min:0,max:1000},
 {key:'primaryPumpSpeedPct',unit:'%',min:0,max:120},{key:'primaryPumpDpKPa',unit:'kPa',min:1,max:2000},{key:'primaryEfficiency',min:.05,max:1,step:.01},
 {key:'hxDpKPa',unit:'kPa',min:.1,max:5000},{key:'primaryMinorK',min:0,max:500},{key:'dryCoolerUnits',min:0,max:10000},{key:'chillerUnits',min:0,max:10000},
 {key:'dryCoolerOutageUnits',min:0,max:10000},{key:'chillerOutageUnits',min:0,max:10000},
 {key:'dryApproachK',unit:'K',min:1,max:30},{key:'dryRatedOutdoorC',unit:'°C',min:-30,max:50},{key:'dryRatedSupplyC',unit:'°C',min:0,max:80},{key:'dryRatedReturnC',unit:'°C',min:1,max:95},
 {key:'chwSupplyC',unit:'°C',min:2,max:25},{key:'chillerCop',min:1,max:12,step:.1},{key:'chillerDeratePctPerK',unit:'%/K',min:0,max:5,step:.1},{key:'chillerCopPenaltyPctPerK',unit:'%/K',min:0,max:10,step:.1},
 {key:'minFanPct',unit:'%',min:0,max:100},{key:'upsEfficiency',min:.5,max:1,step:.005},{key:'distributionLossPct',unit:'%',min:0,max:10,step:.1},{key:'transformerLossPct',unit:'%',min:0,max:10,step:.1},{key:'auxiliaryKW',unit:'kW',min:0,max:1e6},{key:'electricalRoomCop',min:1,max:12,step:.1},
];
export function EnergyWorkspace(){
 const project=useApp((s)=>s.project);
 const analysis=useApp((s)=>s.analysis);
 const analysisPending=useApp((s)=>s.analysisPending);
 const libraryVersion=useApp((s)=>s.libraryVersion);
 const update=useApp((s)=>s.update);
 const study=useEnergy(),{t,num}=useI18n(),[invalid,setInvalid]=useState('');
 const assumptions=useRef<HTMLDetailsElement>(null);
 const replay=useRef<HTMLInputElement>(null);
 const { settings, invalidStored } = useMemo(() => {
  try { return { settings: energySettings(project), invalidStored: false }; }
  catch { return { settings: energySettings(project, {}), invalidStored: true }; }
 }, [project, libraryVersion]);
 const linkedPlant = useMemo(() => linkedThermalPlant(project), [project, libraryVersion]);
 const linkedChillers = linkedPlant.filter(plant => plant.connection.kind === 'chw').length;
 const designChillerUnits = analysisPending ? undefined : analysis?.cooling.chillers.units;
 const showChillerCounts = project.cooling.heatRejection !== 'dry-cooler' && designChillerUnits !== undefined
  && settings.chillerUnits !== designChillerUnits && linkedChillers === 0;
 const targets = useMemo(() => {
  const map = new Map<string, { label: string; hallId: string; platform: string; fabricId: unknown }>();
  const suById = new Map((project.scalableUnits ?? []).map((u) => [u.id, u]));
  const hallById = new Map(project.halls.map((h) => [h.id, h]));
  for (const e of project.equipment) {
   const target = energySuTarget(e);
   if (!target || map.has(target) || findCatalogItem(e.catalogId)?.category !== 'gpu-rack' || typeof e.meta?.computeSlot === 'string') continue;
   const unit = typeof e.meta?.suDefinitionId === 'string' ? suById.get(e.meta.suDefinitionId) : undefined;
   const hall = hallById.get(e.hallId);
   map.set(target, {
    label: `${hall?.name ?? e.hallId} · ${unit?.name ?? e.meta?.suDefinitionId} #${e.meta?.suInstance}`,
    hallId: e.hallId, platform: workloadPlatform(e.catalogId), fabricId: e.meta?.suFabricId,
   });
  }
  return map;
 }, [project, libraryVersion]);
 const skippedJobs=analysis?.workloads.filter(w=>!w.computeRackCatalogId||w.gpus<=0||w.memoryInfeasible||w.memoryOverBudget)??[];
 const wiringJobs=analysis?.workloads.filter(w=>w.gpus>0&&w.networkReadiness).length??0;
 const result=study.status==='done'&&isDesignOf(project,study.source)?study.result:null,sample=result?.samples[study.index];
 const [fullScale,setFullScale]=useState(false);
 // A site-wide supply limit can dwarf one hall's hourly load. Keep the
 // limit visible, and always draw the reference line near or over capacity.
 const limit=sample?.gridLimitKW;
 const focusLoad=limit!=null && result && result.summary.peakKW>0 && limit>2*result.summary.peakKW;
 const pueUnavailable=result?.summary.pue===null&&result.summary.itKWh>0;
 const failedSamples=pueUnavailable?result.samples.filter(row=>row.pue===null):[];
 const dryChwHour=failedSamples.find(row=>row.warnings.includes('dry-chw-approach'));
 const chwLimit=dryChwHour&&result?dryChwTemperatureLimit(dryChwHour.outdoorC,result.settings):undefined;
 const noActiveChiller=failedSamples.some(row=>row.warnings.includes('no-active-chiller'));
 const totalChillers = linkedChillers || settings.chillerUnits;
 const offlineChillers = settings.chillerOutageUnits ?? 0;
 const chillerField = totalChillers === 0 ? 'chillerUnits' : 'chillerOutageUnits';
 const needsChillers = project.cooling.heatRejection !== 'dry-cooler' && (noActiveChiller || (analysis?.cooling.chillers.requiredKW ?? 0) > 0);
 const chillerError = !invalidStored && needsChillers && offlineChillers >= totalChillers
  ? t(`energy.fieldError.${chillerField}`, { total: totalChillers, offline: offlineChillers })
  : undefined;
 const pueIssueMessage = chwLimit && dryChwHour
  ? t('energy.pueDryChw', {
   hour: dryChwHour.hour, outdoor: num(chwLimit.outdoorC, 2), minimum: num(chwLimit.minSupplyC, 2), target: num(chwLimit.targetC, 2),
  })
  : noActiveChiller ? chillerError ?? t('energy.warning.no-active-chiller') : t('energy.invalidPue');
 const patch=(value:Partial<EnergySettings>)=>{
  const overrides={...(invalidStored?{}:project.power.energyStudy),...value};
  try{
   energySettings(project,overrides);
   setInvalid('');
   update(p=>{p.power.energyStudy=overrides;});
  }catch{setInvalid(t('energy.invalid'));}
 };
 const openChillerField = () => {
  const details = assumptions.current;
  if (!details) return;
  details.open = true;
  const input = details.querySelector<HTMLInputElement>(`#energy-${chillerField}`);
  input?.closest('.field')?.scrollIntoView({ block: 'center' });
  (input && !input.disabled ? input : details.querySelector('summary'))?.focus({ preventScroll: true });
 };
 const fmt=(n:number|null|undefined,d=1)=>n==null?'—':num(n,d);
 const kw=(n:number|null|undefined)=>`${fmt(n)} kW`;
 const preset=(kind:'daily'|'idle'|'summer')=>patch({durationHours:24,points:kind==='idle'?[{hour:0,loadPct:0,outdoorC:20}]:kind==='summer'?[{hour:0,loadPct:60,outdoorC:28},{hour:8,loadPct:90,outdoorC:34},{hour:13,loadPct:100,outdoorC:40},{hour:20,loadPct:60,outdoorC:32}]:[{hour:0,loadPct:30,outdoorC:18},{hour:8,loadPct:80,outdoorC:25},{hour:13,loadPct:100,outdoorC:32},{hour:20,loadPct:50,outdoorC:24}]});
 const exportJson=()=>result&&downloadText(JSON.stringify({provenance:'simulated',projectId:project.id,projectUpdatedAt:project.updatedAt,result},null,2),`${project.id}-energy-heat.json`,'application/json');
 return <div className="energy-workspace" data-energy-study>
  <div className="cable-heading"><div><h3>{t('energy.title')}</h3><p className="task-help">{t('energy.intro')}</p></div><span className="badge">{t('energy.model')}</span></div>
  {!!linkedPlant.length&&<p data-linked-plant>{t('workflow.integration.energy.plant',{n:linkedPlant.length})}</p>}
  <StudyLayout hasResult={!!result} actions={<>
   <button className="btn primary" data-energy-run disabled={invalidStored||!analysis||analysisPending||study.status==='running'} onClick={()=>study.run()}>{t(study.status==='running'?'energy.running':'energy.run')}{study.status==='running'?` ${Math.round(study.progress*100)}%`:''}</button>
   {study.status==='running'&&<button className="btn" onClick={()=>study.cancel()}>{t('energy.cancel')}</button>}
   {result&&<><button className="btn" data-energy-export onClick={exportJson}>{t('energy.export')}</button><button className="btn" onClick={()=>downloadText(energyCsv(result),`${project.id}-energy.csv`,'text/csv')}>CSV</button></>}
  </>} inputs={<>
  <details className="energy-inputs" open><summary>{t('energy.scenario')}</summary>
   <p className="hint">{t('energy.scenarioHint')}</p>
   <p className="energy-assumptions-notice" data-energy-scope>{t(settings.loadSource==='workloads'?'workflow.integration.energy.workloadScope':'workflow.energy.scope')}</p>
   <SelectField label={t('workflow.integration.energy.source')} value={settings.loadSource??'manual'} options={[{value:'manual',label:t('workflow.integration.energy.manual')},{value:'workloads',label:t('workflow.integration.energy.workloads')}]} onChange={value=>patch({loadSource:value==='workloads'?'workloads':'manual'})}/>
   {settings.loadSource==='workloads'&&<div className="fields-2" data-energy-workload-starts>
    {project.workloads.map(w=>{
     const scope=analysis?.workloads.find(row=>row.workloadId===w.id);
     const platform=scope?.computeRackCatalogId&&workloadPlatform(scope.computeRackCatalogId);
     const options=[...targets].filter(([,target])=>platform===target.platform
      &&(!scope?.computeHallIds||scope.computeHallIds.includes(target.hallId))
      &&(!scope?.computeFabricId||scope.computeFabricId===target.fabricId));
     const selected=settings.workloadTargets?.[w.id]??'';
     return <div className="card" key={w.id}>
      <NumberField label={w.name+' · '+t('energy.start')} unit="h" min={0} max={168} step={.25} value={settings.workloadStarts?.[w.id]??0} onChange={value=>patch({workloadStarts:{...settings.workloadStarts,[w.id]:value}})}/>
      <SelectField label={t('workflow.integration.energy.target')} value={selected} disabled={analysisPending} options={[
       {value:'',label:t('workflow.integration.energy.anyTarget')},
       ...options.map(([value,{label}])=>({value,label})),
       ...(selected&&!options.some(([value])=>value===selected)?[{value:selected,label:t('workflow.integration.energy.staleTarget')}]:[]),
      ]} onChange={value=>patch({workloadTargets:{...settings.workloadTargets,[w.id]:value}})}/>
     </div>;
    })}
    {!project.workloads.length&&<p>{t('workflow.integration.energy.noJobs')}</p>}
    {wiringJobs > 0 && <p className="hint">{t('workload.wiring.energy',{n:wiringJobs})}</p>}
    {!!skippedJobs.length&&<p>{t('workflow.integration.energy.skipped',{n:skippedJobs.length})}</p>}
   </div>}
   {settings.loadSource==='workloads'&&<p className="hint">{t('workflow.integration.energy.supportLoad')}</p>}
   <div className="row wrap"><span>{t('energy.example')}</span>{(['daily','idle','summer'] as const).map(kind=><button key={kind} className="btn sm" data-energy-preset={kind} onClick={()=>preset(kind)}>{t(`energy.preset.${kind}`)}</button>)}</div>
   <div className="energy-trace" data-energy-trace>
    <div className="energy-trace-head" aria-hidden="true">
     <span>{t('energy.start')}</span><span>{t('energy.load')}</span><span>{t('energy.outdoor')}</span>
    </div>
    {settings.points.map((p,i)=><div className="energy-trace-row" key={p.hour} role="group" aria-label={`${p.hour}:00`}>
     {i===0?<strong>0:00</strong>:<NumberField label={t('energy.start')} unit="h" min={1} max={settings.durationHours-1} value={p.hour}
       onChange={value=>patch({points:settings.points.map((row,j)=>i===j?{...row,hour:value}:row)})}/>}
     <NumberField label={t('energy.load')} unit="%" min={0} max={100} value={p.loadPct}
       onChange={value=>patch({points:settings.points.map((row,j)=>i===j?{...row,loadPct:value}:row)})}/>
     <NumberField label={t('energy.outdoor')} unit="°C" min={-40} max={55} value={p.outdoorC}
       onChange={value=>patch({points:settings.points.map((row,j)=>i===j?{...row,outdoorC:value}:row)})}/>
     <button className="btn ghost sm" aria-label={t('energy.removeHour',{hour:p.hour})} disabled={i===0}
       onClick={()=>patch({points:settings.points.filter((_,j)=>i!==j)})}>×</button>
    </div>)}
   </div>
   <button className="btn sm" disabled={settings.points.length>=settings.durationHours} onClick={()=>{const hour=Array.from({length:settings.durationHours},(_,i)=>i).find(h=>!settings.points.some(p=>p.hour===h));if(hour!==undefined){const prior=energyConditionAtHour(settings,hour);patch({points:[...settings.points,{...prior,hour}]});}}}>{t('energy.addHour')}</button>
   <SelectField label={t('energy.duration')} value={settings.durationHours} options={[24,48,168].map(n=>({value:n,label:`${n} h`}))} onChange={v=>patch({durationHours:Number(v)})}/>
  </details>
   <details ref={assumptions} className="energy-inputs" data-energy-assumptions>
    <summary>{t('energy.inputs')}{showChillerCounts&&<small className="hint"> · {t('energy.chillerCounts',{study:settings.chillerUnits,design:designChillerUnits})}</small>}</summary>
    <p className="hint">{t('energy.inputHint')}</p>
    <p className="hint">{t('energy.scope')}</p>
    <button className="btn sm" onClick={()=>{setInvalid('');update(p=>{p.power.energyStudy={};});}}>{t('energy.reset')}</button>
     <div className="fields-3">{PARAMETERS.map(p=><NumberField key={p.key} id={`energy-${p.key}`} label={t(`energy.parameter.${p.key}`)}
      value={settings[p.key]??0} unit={p.unit} min={p.min} max={p.max} step={p.step??1}
      error={p.key===chillerField?chillerError:undefined} onChange={value=>patch({[p.key]:value})}/>)}</div>
   </details>
  <details className="energy-inputs" data-energy-references><summary>{t('energy.references')}</summary><p className="hint">{t('energy.referenceScope')}</p><ul>{ENERGY_REFERENCE_IDS.map(id=>{const r=findStandard(id);return r?<li key={id}><a href={r.url} target="_blank" rel="noreferrer">{r.title}</a><p className="hint">{t(`energy.reference.${id.split('@')[0]}`)}</p></li>:null;})}</ul><p>{t('energy.notValidated')}</p></details>
  </>}>
  {study.status==='stale'&&<p role="status" data-energy-stale>{t('energy.stale')}</p>}{study.status==='error'&&<p role="alert">{t('energy.error')} <code>{study.error}</code></p>}{(invalid||invalidStored)&&<p role="alert">{invalid||t('energy.invalid')}</p>}
   {!result&&!invalidStored&&<EnergyPreview settings={settings}/>}
   {result&&sample&&<section className="energy-results" data-energy-results data-ro-allow>
    <div className="grid-4 energy-summary"><Stat label={t('energy.totalEnergy')} value={`${fmt(result.summary.facilityKWh,0)} kWh`}/><Stat label={t('energy.peak')} value={kw(result.summary.peakKW)}/><Stat label={t('energy.pue')} value={pueUnavailable?t('energy.pueUnavailable'):fmt(result.summary.pue,3)}/><Stat label={t('energy.pendingHeat')} value={`${fmt(result.summary.unremovedKWh,0)} kWh`} delta={t('energy.issueHours',{n:result.summary.thermalIssueHours})}/></div>
    {pueUnavailable&&<div className="issue error energy-pue-issue">
     <StatusIcon severity="error"/>
     <div>
       <div className="msg" role="status">{pueIssueMessage}</div>
      {chwLimit?<button type="button" className="btn sm" onClick={openHeatRejection}>{t('energy.openHeatRejection')}</button>
        :noActiveChiller?<button type="button" className="btn sm" onClick={openChillerField}>{t('energy.openField',{field:t(`energy.parameter.${chillerField}`)})}</button>
       :failedSamples.length>0&&<button type="button" className="btn sm" onClick={()=>{study.select(failedSamples[0].hour);replay.current?.focus();}}>{t('energy.openFailedHour')}</button>}
     </div>
    </div>}
    <p className="hint">{t('energy.accounting',{electrical:fmt(result.summary.maxElectricalResidualKW,7),heat:fmt(result.summary.maxHeatResidualKW,7),ms:fmt(study.elapsedMs,0)})}</p>
   <LineChart title={t('energy.powerChart')} height={200} step cursorX={sample.hour}
    actions={focusLoad&&<><span className="hint">{t('energy.supplyLimit')} · {kw(limit)}</span>
      <button type="button" className="btn ghost sm" aria-pressed={fullScale} onClick={()=>setFullScale(!fullScale)}>
       {t(fullScale?'replay.zoom':'replay.full')}
      </button></>}
    onSeek={hour=>study.select(result.samples.findIndex(s=>s.hour===hour))} series={[
    {key:'facility',name:t('energy.facility'),points:result.samples.map(s=>({x:s.hour,y:s.facilityKW}))},
    {key:'it',name:'IT',points:result.samples.map(s=>({x:s.hour,y:s.itKW}))},
    {key:'cooling',name:t('energy.cooling'),points:result.samples.map(s=>({x:s.hour,y:s.tcsPumpKW+s.primaryPumpKW+s.crahFanKW+s.electricalRoomCoolingKW+s.dryFanKW+s.chillerKW}))},
   ]} xFormat={x=>`${x}:00`} yFormat={v=>`${num(v,0)} kW`} refLines={limit==null||(focusLoad&&!fullScale)?[]:[{y:limit,label:t('energy.supplyLimit')}]}/>
    <div className="energy-hour"><label>{t('energy.replay')} <strong>{sample.hour}:00–{sample.hour+1}:00</strong><input ref={replay} aria-label={t('energy.replay')} data-energy-hour type="range" min={0} max={result.samples.length-1} value={study.index} onChange={e=>study.select(Number(e.target.value))}/></label><span>{t(sample.workloadInput?'workflow.integration.energy.supportCondition':'energy.condition',{load:sample.loadPct,outdoor:sample.outdoorC})}</span><button className="btn" data-energy-3d disabled={study.selecting} onClick={()=>study.show3D()}>{t(study.selecting?'energy.selecting':'energy.show3d')}</button></div>
   <div className="grid-4 energy-sample-stats"><Stat label={t('energy.facility')} value={kw(sample.facilityKW)} delta={t('energy.overBudget',{v:fmt(sample.overBudgetKW)})}/><Stat label={t('energy.fwsTemp')} value={`${fmt(sample.fwsSupplyC)} / ${fmt(sample.fwsReturnC)} °C`}/><Stat label={t('energy.tcsTemp')} value={`${fmt(sample.tcsSupplyMaxC)} / ${fmt(sample.tcsReturnMaxC)} °C`}/><Stat label={t('energy.externalHeat')} value={kw(sample.externalHeatKW)} delta={`${t('energy.unremoved')} ${kw(sample.unremovedKW)}`}/></div>
   {sample.workloadInput&&<p data-energy-workload-result>{t('workflow.integration.energy.actual',{jobs:sample.workloadInput.activeIds.length,kw:fmt(sample.workloadInput.computeKW),unserved:fmt(sample.workloadInput.unservedKW)})}</p>}
   {!!sample.workloadInput?.byUnit?.length&&<details data-energy-su-results>
    <summary>{t('workflow.integration.energy.byUnit')}</summary>
    <DataTable rows={sample.workloadInput.byUnit} rowKey={r=>r.target} maxHeight={280} columns={[
      {key:'su',header:'SU',render:r=>targets.get(r.target)?.label??t('workflow.integration.su.shared')},
      {key:'kw',header:'kW',num:true,render:r=>num(r.kw,2)},
    ]}/>
   </details>}
   {sample.warnings.length>0&&<ul className="energy-alert" data-energy-warnings>{sample.warnings.map(w=><li key={w}>{t(w==='workload-power-cap'?'workflow.integration.energy.cap':`energy.warning.${w}`)}</li>)}</ul>}
   <div className="energy-columns"><div><h3>{t('energy.flowTitle')}</h3><p className="hint">{t('energy.flowHint')}</p><EnergyFlow sample={sample}/></div><div><BarChart title={t('energy.breakdown')} data={[
    {label:t('energy.compute'),values:{power:sample.itKW-sample.networkKW}}, {label:t('energy.network'),values:{power:sample.networkKW}},
    {label:t('energy.tcsPump'),values:{power:sample.tcsPumpKW}},{label:t('energy.primaryPump'),values:{power:sample.primaryPumpKW}},
    {label:t('energy.crah'),values:{power:sample.crahFanKW}},{label:t('energy.electricalRoom'),values:{power:sample.electricalRoomCoolingKW}},{label:t('energy.outdoorPlant'),values:{power:sample.dryFanKW+sample.chillerKW}},
    {label:t('energy.losses'),values:{power:sample.upsLossKW+sample.distributionLossKW+sample.transformerLossKW}},{label:t('energy.auxiliary'),values:{power:sample.auxiliaryKW}},
   ]} series={[{key:'power',name:'kW'}]} format={v=>kw(v)}/></div></div>
   <details className="energy-inputs" data-energy-circuits><summary>{t('energy.circuits')}</summary><p className="hint">{t('energy.circuitsHint')}</p><DataTable rows={result.circuits} rowKey={r=>r.id} maxHeight={320} columns={[
    {key:'kind',header:t('energy.circuit'),render:r=>`${project.halls.find(h=>h.id===r.hallId)?.name??r.hallId} · ${r.kind.toUpperCase()}${r.group?` ${r.group}`:''}`},
    {key:'route',header:t('workflow.integration.energy.route'),render:r=>r.disconnectedAssetId?t('energy.disconnectedPlant',{asset:r.disconnectedAssetId}):r.siteRoute?`${num(r.siteRoute.roundTripM,1)} m · ${project.facilityEquipment?.find(e=>'facility:'+e.id===r.siteRoute?.assetId)?.name??r.siteRoute.assetId}`:'—'},
    {key:'branches',header:t('energy.branches'),num:true,render:r=>r.branches.length},{key:'flow',header:'L/min',num:true,render:r=>fmt(r.flowLpm,0)},
    {key:'dp',header:'ΔP kPa',num:true,render:r=>fmt(r.dpKPa)},{key:'pump',header:t('energy.pumpInput'),num:true,render:r=>kw(r.pumpKW)},
    {key:'residual',header:t('energy.massResidual'),num:true,render:r=>fmt(r.solution.maxMassResidualLpm,5)},
   ]}/></details>
   <details className="energy-inputs" data-energy-roles><summary>{t('energy.roles')}</summary><DataTable rows={[
    {id:'ups',power:sample.upsLossKW},{id:'transformer',power:sample.transformerLossKW},{id:'distribution',power:sample.distributionLossKW},
    {id:'tcsPump',power:sample.tcsPumpKW},{id:'primaryPump',power:sample.primaryPumpKW},{id:'crah',power:sample.crahFanKW},{id:'electricalRoom',power:sample.electricalRoomCoolingKW},{id:'dryCooler',power:sample.dryFanKW},{id:'chiller',power:sample.chillerKW},
   ]} rowKey={r=>r.id} maxHeight={360} columns={[{key:'role',header:t('energy.equipment'),render:r=>t(`energy.role.${r.id}`)},{key:'purpose',header:t('energy.purpose'),render:r=>t(`energy.purpose.${r.id}`)},{key:'power',header:t('energy.consumption'),num:true,render:r=>kw(r.power)}]}/><p className="hint">{t('energy.ratedVsDraw')}</p></details>
   <details className="energy-inputs"><summary>{t('energy.hourTable')}</summary><DataTable rows={result.samples} rowKey={r=>String(r.hour)} maxHeight={350} columns={[
    {key:'hour',header:'h',render:r=>r.hour},{key:'load',header:'%',num:true,render:r=>r.loadPct},{key:'weather',header:t('energy.outdoor'),num:true,render:r=>r.outdoorC},
    {key:'power',header:'kW',num:true,render:r=>fmt(r.facilityKW)},{key:'heat',header:t('energy.externalHeat'),num:true,render:r=>fmt(r.externalHeatKW)},
    {key:'unremoved',header:t('energy.unremoved'),num:true,render:r=>fmt(r.unremovedKW)},{key:'fws',header:'FWS °C',num:true,render:r=>fmt(r.fwsSupplyC)},{key:'tcs',header:'TCS °C',num:true,render:r=>fmt(r.tcsSupplyMaxC)},
   ]}/></details>
  </section>}
  </StudyLayout>
 </div>;
}
function EnergyFlow({sample:s}:{sample:EnergySnapshot}){
 const {t,num}=useI18n(),value=(v:number)=>`${num(v,0)} kW`;
 return <div className="energy-flow" data-energy-flow>
  <div className="energy-flow-row"><span>{t('energy.liquidIT')}<strong>{value(s.liquidITKW)}</strong></span><b aria-hidden>→</b><span>CDU · TCS<strong>{value(s.liquidCollectedKW)}</strong><small>{t('energy.captured')}</small></span><b aria-hidden>→</b><span>FWS<strong>{value(s.liquidCoolingDemandKW)}</strong></span></div>
  <div className="energy-flow-row"><span>{t('energy.airAndLoss')}<strong>{value(s.airITKW+s.distributionLossKW+s.auxiliaryKW+Math.max(0,s.tcsPumpKW-s.tcsHydraulicKW))}</strong></span><b aria-hidden>→</b><span>CRAH<strong>{value(s.airCollectedKW)}</strong><small>{t('energy.captured')}</small></span><b aria-hidden>→</b><span>CHW<strong>{value(s.airCoolingDemandKW)}</strong></span></div>
  {/* the UPS and the transformers are in the electrical rooms: their heat is taken out there, and goes outdoors with the power of that cooling */}
  <div className="energy-flow-row" data-energy-electrical-rooms><span>{t('energy.electricalRooms')}<strong>{value(s.upsLossKW+s.transformerLossKW)}</strong></span><b aria-hidden>→</b><span>{t('energy.roomCooling')}<strong>{value(s.electricalRoomCoolingKW)}</strong></span><b aria-hidden>→</b><span>{t('energy.outdoors')}<strong>{value(s.upsLossKW+s.transformerLossKW+s.electricalRoomCoolingKW)}</strong></span></div>
  <p className="hint">{t('energy.toPlant')}</p><div className="energy-flow-out"><span>{t('energy.outdoorPlant')}<strong>{value(s.plantHeatKW)}</strong></span><b aria-hidden>→</b><span>{t('energy.externalHeat')}<strong>{value(s.externalHeatKW)}</strong><small>{t('energy.outdoorMotorHeat',{v:num(s.directHeatKW,1)})}</small></span></div>
  <p className={s.unremovedKW>1e-4?'energy-alert':'hint'}>{t('energy.balanceLine',{power:num(s.facilityKW,1),out:num(s.externalHeatKW,1),pending:num(s.unremovedKW,1),residual:num(s.heatResidualKW,6)})}</p>
 </div>;
}

// An input preview only. Keep it separate from the solver's power and heat results.
function EnergyPreview({settings}:{settings:EnergySettings}) {
 const {t}=useI18n();
 const points=Array.from({length:settings.durationHours},(_,hour)=>energyConditionAtHour(settings,hour));
 const chart=(key:'loadPct'|'outdoorC',title:string,unit:string)=>
   <LineChart title={title} height={180} step series={[{key,name:title,points:points.map((p,x)=>({x,y:p[key]}))}]}
     xFormat={x=>`${x}:00`} yFormat={v=>`${v}${unit}`}/>;
 return <section className="study-preview" data-energy-preview>
   <h3>{t('shell.study.preview')} · {settings.durationHours} h</h3>
   {settings.loadSource==='workloads'&&<p className="hint">{t('workflow.integration.energy.supportLoad')}</p>}
   {chart('loadPct',t(settings.loadSource==='workloads'?'shell.study.support':'shell.study.profile'),'%')}
   {chart('outdoorC',t('energy.outdoor'),' °C')}
 </section>;
}
