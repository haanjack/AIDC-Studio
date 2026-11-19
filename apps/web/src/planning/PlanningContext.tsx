import {useMemo} from 'react';
import {analyzeReadiness,planningMode,type PlanningSettings} from '@aidc/core';
import {useApp} from '../store/appStore.ts';
import {useT} from '../i18n/index.ts';
import {NumberField,SelectField,Stat,TextField} from '../ui/controls.tsx';
import {fmtInt,fmtPower} from '../app/format.ts';

export function PlanningContext({compact=false}:{compact?:boolean}) {
  const project=useApp(s=>s.project),analysis=useApp(s=>s.analysis),update=useApp(s=>s.update),setPage=useApp(s=>s.setPage),t=useT();
  const mode=planningMode(project),readiness=useMemo(()=>analysis?analyzeReadiness(project,analysis):null,[project,analysis]);
  const supplyKW=project.halls.length&&project.halls.every(h=>(h.facilityPowerBudgetKW??0)>0)?project.halls.reduce((sum,h)=>sum+h.facilityPowerBudgetKW!,0):undefined;
  const patch=(values:Partial<PlanningSettings>)=>update(d=>{d.planning={mode:planningMode(d),...d.planning,...values};});
  return <section className="planning-context" data-planning-context>
    <div className="planning-context-heading"><SelectField label={t('planning.purpose')} value={mode} options={['reference','delivery'].map(value=>({value,label:t(`planning.mode.${value}`)}))} onChange={mode=>patch({mode:mode as PlanningSettings['mode'],...(mode==='delivery'&&!project.planning?.asOf?{asOf:analysis?.schedule.readyForServiceDate??project.schedule.projectStart}:{})})}/>
      <p className="hint">{t(`planning.hint.${mode}`)}</p></div>
    {mode==='delivery'&&<div className="fields-2">
      <TextField label={t('planning.asOf')} type="date" value={readiness?.date??project.schedule.projectStart} onChange={asOf=>{if(asOf)patch({asOf});}}/>
      <SelectField label={t('planning.supplyPolicy')} value={project.planning?.supplyPolicy??'n-1'} options={['normal','n-1'].map(value=>({value,label:t(`planning.policy.${value}`)}))} onChange={value=>patch({supplyPolicy:value as 'normal'|'n-1'})}/>
      <NumberField label={t('planning.reserve')} unit="%" min={0} max={50} value={project.planning?.reservePct??0} onChange={reservePct=>patch({reservePct})}/>
    </div>}
    {readiness&&analysis&&<div className="planning-stats">
      <Stat label={t('planning.planned')} value={fmtInt(readiness.plannedGPUs)}/>
      {supplyKW!==undefined&&<Stat label={t('planning.plannedSupply')} value={fmtPower(supplyKW)} delta={t('planning.supplyHeadroom',{power:fmtPower(supplyKW-analysis.power.facilityKW)})}/>}
      <Stat label={t('planning.required')} value={`${readiness.requiredMVA.toFixed(2)} MVA`} delta={fmtPower(analysis.power.facilityKW)}/>
      {mode==='delivery'&&<><Stat label={t('planning.confirmed')} value={fmtPower(readiness.supply.facilityLimitKW)} delta={`${readiness.supply.availableMVA.toFixed(2)} MVA`}/>
        <Stat label={t('planning.serviceable')} value={fmtInt(readiness.serviceableGPUs??0)} delta={t('planning.admissionCount',{n:fmtInt(readiness.admittedGPUs??0),installed:fmtInt(readiness.installedGPUs)})}/></>}
    </div>}
    {mode==='delivery'&&<p className="hint">{t('planning.scope')}</p>}
    {!compact&&<div className="row wrap" data-ro-allow>
      <button className="btn sm" onClick={()=>setPage('site')}>{t('planning.openSupply')}</button>
      <button className="btn sm" onClick={()=>setPage('layout')}>{t('planning.openLayout')}</button>
      <button className="btn sm" onClick={()=>setPage('schedule')}>{t('planning.openSchedule')}</button>
    </div>}
  </section>;
}
