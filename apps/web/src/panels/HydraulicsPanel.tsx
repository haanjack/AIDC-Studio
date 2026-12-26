import {StudyLayout} from '../ui/StudyLayout.tsx';
import {createTextSearch} from '../app/textSearch.ts';
import {openSimulation} from '../app/simulationNav.ts';
import {openCoolingPlacement} from '../app/coolingNav.ts';
import {useMemo,useRef,useState} from 'react';
import {DEFAULT_HYDRAULIC_SETTINGS,findCatalogItem,findStandard,HYDRAULIC_REFERENCE_IDS,type HydraulicResult,type HydraulicSettings} from '@aidc/core';
import {isDesignOf,useApp} from '../store/appStore.ts';
import {HYDRAULIC_COLOR_MODES,hydraulicOutcome,useHydraulics,type HydraulicColorMode} from '../app/hydraulics.ts';
import {useT} from '../i18n/index.ts';
import {DataTable,SearchField,NumberField,Section,SelectField,Stat,StatusLabel} from '../ui/controls.tsx';
import {downloadText} from '../app/api.ts';
import {useReadOnly} from '../ui/Collab.tsx';
export function HydraulicsPanel(){
 const project=useApp((s)=>s.project);
 const [query,setQuery]=useState('');
 const hallId=useApp((s)=>s.hallId);
 const libraryVersion=useApp((s)=>s.libraryVersion);
 const update=useApp((s)=>s.update);
 const study=useHydraulics(),t=useT();
 const readOnly=useReadOnly();
 const [page,setPage]=useState(0),[onlyProblems,setOnlyProblems]=useState(false);
 const [previous,setPrevious]=useState<{projectId:string;result:HydraulicResult}|null>(null);
 const settings={...DEFAULT_HYDRAULIC_SETTINGS,...project.cooling.hydraulics};
 const result=study.status==='done'&&isDesignOf(project,study.source)&&study.sourceHallId===hallId?study.result:null;
 const cdus=useMemo(()=>project.equipment.filter(e=>e.hallId===hallId&&findCatalogItem(e.catalogId)?.category==='cdu'),[project,hallId,libraryVersion]);
 const hallEquipmentIds=new Set(project.equipment.filter(e=>e.hallId===hallId).map(e=>e.id));
 const stoppedCdus=cdus.filter(c=>settings.offlineCduIds.includes(c.id));
 const closedRackCount=settings.closedRackIds.filter(id=>hallEquipmentIds.has(id)).length;
 const unserved=result?Math.max(0,result.heatKW-result.loops.reduce((sum,loop)=>sum+loop.heatKW-loop.uncooledHeatKW,0)):0;
 const patch=(value:HydraulicSettings)=>{
  if(result&&!study.origin)setPrevious({projectId:project.id,result});
  return update(d=>{d.cooling.hydraulics={...d.cooling.hydraulics,...value};});
 };
 const rerun=(value:HydraulicSettings)=>{if(patch(value)){setPage(0);study.run();}};
 const search=createTextSearch(query);
 const heat=useApp(s=>s.analysisPending?undefined:s.analysis?.cooling.perHall?.find(h=>h.hallId===hallId)?.liquidKW);
 const rows=(result?.racks??[]).filter(r=>(!onlyProblems||r.status!=='ok')&&search.matches(r.tag,r.equipmentId)),pages=Math.max(1,Math.ceil(rows.length/40)),current=Math.min(page,pages-1);
 const number=(value:number|null|undefined,digits=1)=>value==null?'—':value.toLocaleString(undefined,{maximumFractionDigits:digits});
 const prior=previous?.projectId===project.id&&previous.result.hallId===hallId&&!study.origin?previous.result:null;
 const priorPipes=new Map(prior?.pipes.map(p=>[p.runId,p]));
 const pipeDetails=useRef<HTMLDetailsElement>(null);
 const flagged=new Set(result?.warnings.find(w=>w.code==='velocity')?.equipmentIds);
 const pipes=(result?.pipes??[]).filter(p=>flagged.has(p.runId)||(priorPipes.get(p.runId)?.velocityMs??0)>2.4);
 const lowFlow=result?.warnings.some(w=>['low-flow','closed','isolated'].includes(w.code));
 const openPipeChecks=()=>{
  const details=pipeDetails.current;
  if(!details)return;
  details.open=true;
  details.querySelector('summary')?.focus({preventScroll:true});
  details.scrollIntoView({block:'center'});
 };
 return <section data-hydraulics>
  <Section title={t('hydraulics.title')} actions={<span className="badge">{t('hydraulics.model')}</span>}>
   <p className="task-help">{t('hydraulics.intro')}</p>
   <StudyLayout hasResult={!!result} actions={<>
    <button className="btn" onClick={()=>openSimulation('energy')}>{t('energy.open')}</button>
    {study.status==='running'&&<button className="btn" onClick={study.cancel}>{t('hydraulics.cancel')}</button>}
    {result&&<><button className="btn" data-hydraulics-3d onClick={()=>study.show()}>{t('hydraulics.show3d')}</button><button className="btn" onClick={()=>downloadText(JSON.stringify({projectId:project.id,projectUpdatedAt:project.updatedAt,references:HYDRAULIC_REFERENCE_IDS,result},null,2),`${project.id}-${hallId}-hydraulics.json`,'application/json')}>{t('hydraulics.export')}</button></>}
    <button className="btn workflow-primary" data-hydraulics-run disabled={!cdus.length||study.status==='running'} onClick={()=>{setPage(0);study.run();}}>{t(study.status==='running'?'hydraulics.running':'hydraulics.run')}</button>
   </>} inputs={<>
   <details className="hydraulic-inputs" open><summary>{t('hydraulics.inputs')}</summary>
    <div className="fields-2">
     <SelectField label={t('hydraulics.fluid')} value={settings.fluid} options={[{value:'treated-water',label:t('hydraulics.water')},{value:'pg25',label:'PG25'}]} onChange={value=>patch({fluid:value as HydraulicSettings['fluid'],viscosityMPaS:value==='pg25'?2.3:.8})}/>
     <NumberField label={t('hydraulics.speed')} unit="%" value={settings.pumpSpeedPct} min={0} max={120} onChange={value=>patch({pumpSpeedPct:value})}/>
     <NumberField label={t('hydraulics.headerDn')} unit="DN mm" value={settings.headerDnMM} min={0} max={600} onChange={value=>patch({headerDnMM:value})}/>
     <NumberField label={t('hydraulics.branchDn')} unit="DN mm" value={settings.branchDnMM} min={0} max={600} onChange={value=>patch({branchDnMM:value})}/>
    </div>
    <p className="hint">{t('hydraulics.dnHint')}</p>
   </details>
   <details className="hydraulic-inputs"><summary>{t('hydraulics.scenario',{n:stoppedCdus.length,closed:closedRackCount})}</summary>
    <p className="hint">{t('hydraulics.scenarioHint')}</p>
    <div className="row wrap"><button className="btn sm" data-hydraulics-restore onClick={()=>patch({offlineCduIds:settings.offlineCduIds.filter(id=>!hallEquipmentIds.has(id)),closedRackIds:settings.closedRackIds.filter(id=>!hallEquipmentIds.has(id))})}>{t('hydraulics.restore')}</button><button className="btn sm" data-hydraulics-stop-all onClick={()=>patch({offlineCduIds:[...new Set([...settings.offlineCduIds,...cdus.map(c=>c.id)])]})}>{t('hydraulics.stopAll')}</button></div>
    <div className="hydraulic-cdu-list">{cdus.map(c=><label className="check" key={c.id}><input type="checkbox" data-hydraulic-cdu={c.id} checked={!settings.offlineCduIds.includes(c.id)} onChange={event=>patch({offlineCduIds:event.target.checked?settings.offlineCduIds.filter(id=>id!==c.id):[...settings.offlineCduIds,c.id]})}/>{c.tag}</label>)}</div>
   </details>
   <details className="hydraulic-inputs"><summary>{t('shell.study.advanced')}</summary>
    <div className="fields-2">
     <NumberField label={t('hydraulics.viscosity')} unit="mPa·s" value={settings.viscosityMPaS} min={.1} max={100} step={.1} onChange={value=>patch({viscosityMPaS:value})}/>
     <NumberField label={t('hydraulics.rackDp')} unit="kPa" value={settings.rackDpKPa} min={.1} max={5000} onChange={value=>patch({rackDpKPa:value})} hint={t('hydraulics.rackDpHint')}/>
     <NumberField label={t('hydraulics.roughness')} unit="mm" value={settings.roughnessMM} min={0} max={5} step={.005} onChange={value=>patch({roughnessMM:value})}/>
     <NumberField label={t('hydraulics.minorK')} value={settings.minorLossK} min={0} max={100} step={.5} onChange={value=>patch({minorLossK:value})}/>
     <NumberField label={t('hydraulics.shutoff')} value={settings.shutoffRatio} min={1.01} max={3} step={.01} onChange={value=>patch({shutoffRatio:value})}/>
     <NumberField label={t('hydraulics.efficiency')} value={settings.pumpEfficiency} min={.05} max={1} step={.05} onChange={value=>patch({pumpEfficiency:value})}/>
    </div>
    <p className="hint">{t('hydraulics.assumptions')}</p>
   </details>
   <details className="hydraulic-inputs" data-hydraulics-references><summary>{t('hydraulics.references')}</summary><p className="hint">{t('hydraulics.referenceScope')}</p><ul>{HYDRAULIC_REFERENCE_IDS.map(id=>{const reference=findStandard(id)!;return <li key={id}><a href={reference.url} target="_blank" rel="noreferrer">{reference.title}</a><p className="hint">{t(`hydraulics.reference.${id.split('@')[0]}`)}</p></li>;})}</ul></details>
   </>}>
   {!cdus.length&&<p className="hint">{t('hydraulics.noCdu')}</p>}
   {study.status==='stale'&&<p role="status" data-hydraulics-stale>{t('hydraulics.stale')}</p>}
   {study.status==='error'&&<p role="alert">{study.error}</p>}
   {!result&&cdus.length>0&&<section className="study-preview" data-hydraulics-preview>
    <h3>{t('shell.study.scope')} · {project.halls.find(h=>h.id===hallId)?.name}</h3>
    <dl>
      <div><dt>{t('shell.study.online')}</dt><dd>{cdus.length-stoppedCdus.length} / {cdus.length}</dd></div>
      <div><dt>{t('hydraulics.speed')}</dt><dd>{number(settings.pumpSpeedPct)}%</dd></div>
      <div><dt>{t('hydraulics.heat')}</dt><dd>{heat==null?'—':number(heat,1)+' kW'}</dd></div>
    </dl>
    <DataTable rows={cdus} rowKey={c=>c.id} maxHeight={330} columns={[
      {key:'cdu',header:'CDU',render:c=>c.tag,sortValue:c=>c.tag},
      {key:'model',header:t('catalog.col.model'),render:c=>findCatalogItem(c.catalogId)?.name??c.catalogId},
      {key:'state',header:t('hydraulics.state'),render:c=>t(settings.offlineCduIds.includes(c.id)?'shell.study.off':'shell.study.on')},
    ]}/>
   </section>}
   {result&&<div data-hydraulics-results>
    {study.origin&&<p className="hint">{t('energy.selectedOrigin',study.origin)}</p>}
    <h3 data-hydraulic-outcome>{t(hydraulicOutcome(result,unserved))}</h3>
    <div className="grid-4 hydraulic-stats">
     <Stat label={t('hydraulics.totalFlow')} value={`${number(result.totalFlowLpm,0)} L/min`}/>
     <Stat label={t('hydraulics.heat')} value={`${number(result.heatKW,0)} kW`}/>
     <Stat label={t('hydraulics.power')} value={`${number(result.estimatedPumpKW,2)} kW`}/>
     <Stat label={t('hydraulics.unserved')} value={`${number(unserved,0)} kW`}/>
    </div>
    {result.warnings.length>0&&<ul className="hydraulic-warnings" data-hydraulics-warnings>
     {result.warnings.map(w=><li key={w.code}>
      {t(`hydraulics.warning.${w.code}`,{n:w.count})}{' '}
      {w.code==='velocity'&&pipes.length>0&&<button type="button" className="btn sm" data-ro-allow
        data-show-pipe-checks onClick={openPipeChecks}>{t('hydraulics.showPipeChecks')}</button>}
     </li>)}
    </ul>}
    {result.warnings.some(w=>w.code!=='velocity')&&<div className="hydraulic-remedies">
      {!study.origin&&(stoppedCdus.length>0||closedRackCount>0)?<div className="row wrap">
        {stoppedCdus.length>0&&<button className="btn" data-hydraulics-restart-cdus disabled={readOnly} onClick={()=>rerun({offlineCduIds:settings.offlineCduIds.filter(id=>!hallEquipmentIds.has(id))})}>{t('hydraulics.restartCdus',{n:stoppedCdus.length})}</button>}
        {closedRackCount>0&&<button className="btn" disabled={readOnly} onClick={()=>rerun({closedRackIds:settings.closedRackIds.filter(id=>!hallEquipmentIds.has(id))})}>{t('hydraulics.reopenValves',{n:closedRackCount})}</button>}
      </div>:<>{lowFlow&&<p>{t('workflow.hydraulics.diagnosis')}</p>}<button className="btn" data-ro-allow onClick={openCoolingPlacement}>{t('workflow.hydraulics.fix')}</button></>}
    </div>}
    <details className="hydraulic-inputs"><summary>{t('hydraulics.calculationDetails')}</summary><p className="hint">{t(result.converged?'hydraulics.converged':'hydraulics.notConverged')} · {t('hydraulics.residual',{n:result.iterations,residual:number(result.maxMassResidualLpm,5),ms:number(study.elapsedMs,0)})}</p></details>
    {result.pumps.length>0&&<details className="hydraulic-inputs" data-hydraulic-pump-results>
      <summary>{t('hydraulics.pumpResults')}</summary>
      <p className="hint">{t('hydraulics.pumpResultBasis',{speed:result.settings.pumpSpeedPct,head:result.settings.shutoffRatio,dp:result.settings.rackDpKPa})}</p>
      <DataTable rows={result.pumps} rowKey={pump=>pump.equipmentId} maxHeight={320} columns={[
        {key:'cdu',header:'CDU',render:pump=>pump.tag},
        {key:'flow',header:t('hydraulics.pumpFlow'),num:true,render:pump=>number(pump.flowLpm)},
        {key:'dp',header:t('hydraulics.pumpDp'),num:true,render:pump=>number(pump.externalDpKPa)},
        {key:'power',header:t('hydraulics.pumpPower'),num:true,render:pump=>number(pump.estimatedInputKW,2)},
      ]}/>
    </details>}
    {!!pipes.length&&<details ref={pipeDetails} className="hydraulic-inputs" data-hydraulic-pipe-results>
     <summary>{t('hydraulics.pipeWarnings',{n:pipes.length})}</summary>
     <DataTable rows={pipes} rowKey={p=>p.runId} maxHeight={300} columns={[
      {key:'run',header:t('hydraulics.pipeRun'),render:p=><button className="btn ghost sm" data-ro-allow onClick={()=>study.show('flow',p.runId)}>{p.runId}</button>},
      {key:'diameter',header:'DN',num:true,render:p=>p.dnMM},
      {key:'velocity',header:'m/s',num:true,sortValue:p=>p.velocityMs,render:p=>`${priorPipes.has(p.runId)?`${number(priorPipes.get(p.runId)!.velocityMs,2)} → `:''}${number(p.velocityMs,2)}`},
      {key:'flow',header:'L/min',num:true,render:p=>`${priorPipes.has(p.runId)?`${number(priorPipes.get(p.runId)!.flowLpm)} → `:''}${number(p.flowLpm)}`},
      {key:'loss',header:'ΔP kPa',num:true,render:p=>`${priorPipes.has(p.runId)?`${number(priorPipes.get(p.runId)!.frictionDpKPa)} → `:''}${number(p.frictionDpKPa)}`},
     ]}/>
    </details>}
    <div className="row wrap" data-ro-allow style={{margin:'14px 0'}}><SelectField label={t('hydraulics.color')} value={study.colorMode} options={HYDRAULIC_COLOR_MODES.map(value=>({value,label:t(`hydraulics.color.${value}`)}))} onChange={value=>useHydraulics.setState({colorMode:value as HydraulicColorMode})}/><label className="check"><input type="checkbox" checked={onlyProblems} onChange={event=>{setOnlyProblems(event.target.checked);setPage(0);}}/>{t('hydraulics.onlyProblems')}</label>
      <SearchField label={t('shell.study.rackSearch')} placeholder={t('shell.study.rackPlaceholder')} value={query} onChange={q=>{setQuery(q);setPage(0);}}/>
    </div>
    {!rows.length&&<p role="status">{t('shell.study.rackEmpty')}</p>}
    <DataTable rows={rows.slice(current*40,(current+1)*40)} rowKey={r=>r.equipmentId} maxHeight={380} columns={[
     {key:'tag',header:t('hydraulics.rack'),render:r=><button className="btn ghost sm" data-ro-allow onClick={()=>{study.show();useApp.getState().openAnalysis3D({focus:{equipmentId:r.equipmentId}});}}>{r.tag}</button>},
     {key:'flow',header:'L/min',num:true,render:r=>`${number(r.flowLpm)} / ${number(r.requiredFlowLpm)}`},
     {key:'dp',header:'ΔP kPa',num:true,render:r=>number(r.dpKPa)},
     {key:'supply-temperature',header:t('hydraulics.supplyLimit'),num:true,render:r=><StatusLabel severity={r.supplyC!==null&&r.maxSupplyC!==undefined&&r.supplyC>r.maxSupplyC?'error':'info'}>{number(r.supplyC)} / {number(r.maxSupplyC)} °C</StatusLabel>},
     {key:'return-temperature',header:t('hydraulics.returnLimit'),num:true,render:r=><StatusLabel severity={r.returnC!==null&&r.maxReturnC!==undefined&&r.returnC>r.maxReturnC?'error':'info'}>{number(r.returnC)} / {number(r.maxReturnC)} °C</StatusLabel>},
     {key:'status',header:t('hydraulics.state'),render:r=>t(`hydraulics.status.${r.status}`)},
     {key:'valve',header:t('hydraulics.valve'),render:r=><input aria-label={t('hydraulics.closeRack',{name:r.tag})} type="checkbox" checked={settings.closedRackIds.includes(r.equipmentId)} onChange={event=>patch({closedRackIds:event.target.checked?[...settings.closedRackIds,r.equipmentId]:settings.closedRackIds.filter(id=>id!==r.equipmentId)})}/>},
    ]}/>
    <p className="hint">{t('hydraulics.flowLegend')} {t('hydraulics.temperatureLimitsHint')}</p>
    {pages>1&&<div className="row" data-ro-allow><button className="btn sm" disabled={current===0} onClick={()=>setPage(current-1)}>←</button><span>{current+1} / {pages}</span><button className="btn sm" disabled={current===pages-1} onClick={()=>setPage(current+1)}>→</button></div>}
    <details className="hydraulic-inputs"><summary>{t('hydraulics.loopResults')}</summary><DataTable rows={result.loops} rowKey={r=>r.id} maxHeight={280} columns={[
     {key:'id',header:t('hydraulics.loop'),render:r=>r.id},{key:'heat',header:'kW',num:true,render:r=>`${number(r.heatKW,0)} / ${number(r.capacityKW,0)}`},
     {key:'supply',header:t('hydraulics.loopTemperatures'),num:true,render:r=>`${number(r.supplyC)} / ${number(r.returnC)}`},{key:'status',header:t('hydraulics.state'),render:r=>t(`hydraulics.thermal.${r.thermalStatus}`)},
    ]}/></details>
   </div>}
   </StudyLayout>
  </Section>
 </section>;
}
