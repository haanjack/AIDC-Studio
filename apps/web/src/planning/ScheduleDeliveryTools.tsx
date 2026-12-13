import {useState} from 'react';
import {captureScheduleBaseline,planningMode,scheduleChanges,validateScheduleAdjustments,type ScheduleAdjustment} from '@aidc/core';
import {useApp} from '../store/appStore.ts';
import {useT} from '../i18n/index.ts';
import {DataTable,NumberField,Section,SelectField,TextField} from '../ui/controls.tsx';
import {PlanningContext} from './PlanningContext.tsx';
import {RackReadiness} from './RackReadiness.tsx';
import {randomUuid} from '../app/session.ts';

export function ScheduleDeliveryTools() {
  const project=useApp(s=>s.project),analysis=useApp(s=>s.analysis),update=useApp(s=>s.update),t=useT();
  const [taskId,setTaskId]=useState(''),[kind,setKind]=useState<ScheduleAdjustment['kind']>('delivery'),[delayDays,setDelayDays]=useState(0),[notBefore,setNotBefore]=useState(''),[duration,setDuration]=useState(''),[actualStart,setActualStart]=useState(''),[actualEnd,setActualEnd]=useState(''),[reason,setReason]=useState(''),[source,setSource]=useState(''),[error,setError]=useState('');
  const schedule=analysis?.schedule,baseline=project.schedule.baseline,tasks=schedule?.tasks??[],selectedId=tasks.some(task=>task.id===taskId)?taskId:tasks[0]?.id??'';
  const changes=project.schedule.adjustments??[],orphan=changes.some(a=>!tasks.some(task=>task.id===a.taskId));
  const save=()=>{
    const adjustment:ScheduleAdjustment={id:randomUuid(),taskId:selectedId,kind,
      ...(delayDays?{delayDays}:{}),...(notBefore?{notBefore}:{}),...(duration!==''?{durationDays:Number(duration)}:{}),
      ...(actualStart?{actualStart}:{}),...(actualEnd?{actualEnd}:{}),reason:reason.trim(),source:source.trim(),recordedAt:new Date().toISOString()};
    try{validateScheduleAdjustments([...changes,adjustment]);update(d=>{d.schedule.adjustments=[...(d.schedule.adjustments??[]),adjustment];});setReason('');setDelayDays(0);setNotBefore('');setDuration('');setActualStart('');setActualEnd('');setError('');}catch{setError(t('planning.invalidChange'));}
  };
  return <div className="schedule-delivery-tools" style={{gridColumn:'1 / -1'}}>
    <PlanningContext compact/>
    {planningMode(project)==='reference'&&<p className="hint">{t('planning.schedule.reference')}</p>}
    <Section title={t('planning.baseline')} actions={<button className="btn sm" disabled={!schedule} onClick={()=>{if(schedule)update(d=>{d.schedule.baseline=captureScheduleBaseline(schedule,new Date().toISOString());});}}>{t('planning.captureBaseline')}</button>}>
      {baseline&&<p className="hint">{t('planning.baselineCaptured',{date:baseline.capturedAt.slice(0,10)})}</p>}
    </Section>
    <details className="planning-editor"><summary>{t('planning.changeTitle')}</summary>
      <p className="hint">{t('planning.changeHint')}</p>
      <div className="fields-2">
        <SelectField label={t('planning.affectedTask')} value={selectedId} options={tasks.map(task=>({value:task.id,label:task.name}))} onChange={setTaskId}/>
        <SelectField label={t('planning.kind')} value={kind} options={['utility','delivery','permit','installation','maintenance','manual','other'].map(value=>({value,label:t(`planning.kind.${value}`)}))} onChange={value=>setKind(value as ScheduleAdjustment['kind'])}/>
        <NumberField label={t('planning.delayDays')} min={0} max={3650} value={delayDays} onChange={value=>setDelayDays(Math.round(value))}/>
        <TextField label={t('planning.notBefore')} type="date" value={notBefore} onChange={setNotBefore}/>
        <label className="field">{t('planning.duration')}<input type="number" min={0} max={3650} step={1} value={duration} onChange={e=>setDuration(e.target.value)}/></label>
        <TextField label={t('planning.actualStart')} type="date" value={actualStart} onChange={setActualStart}/>
        <TextField label={t('planning.actualEnd')} type="date" value={actualEnd} onChange={setActualEnd}/>
        <TextField label={t('planning.reason')} value={reason} onChange={setReason}/>
        <TextField label={t('planning.source')} value={source} onChange={setSource}/>
      </div>
      {error&&<p className="error" role="alert">{error}</p>}
      <button className="btn primary" disabled={!selectedId||!reason.trim()||!source.trim()} onClick={save}>{t('planning.addChange')}</button>
      {orphan&&<p role="alert" className="warning">{t('planning.orphanChange')}</p>}
      {!!changes.length&&<DataTable rows={changes} rowKey={a=>a.id} columns={[
        {key:'task',header:t('planning.affectedTask'),render:a=>tasks.find(task=>task.id===a.taskId)?.name??a.taskId},
        {key:'why',header:t('planning.reason'),render:a=>a.reason},
        {key:'source',header:t('planning.source'),render:a=>a.source},
        {key:'when',header:t('planning.changes'),render:a=>[a.recordedAt.slice(0,10),a.notBefore,a.delayDays?`+${a.delayDays} d`:undefined,a.actualEnd].filter(Boolean).join(' · ')},
        {key:'remove',header:'',render:a=><button className="btn ghost sm" onClick={()=>update(d=>{d.schedule.adjustments=d.schedule.adjustments?.filter(row=>row.id!==a.id);})}>{t('planning.remove')}</button>},
      ]}/>}
    </details>
    {planningMode(project)==='delivery'&&<details className="planning-editor"><summary>{t('planning.feedRoutes')}</summary>
      <p className="hint">{t('planning.feedRoutesHint')}</p>
      {project.schedule.waves.map(w=><fieldset key={w.id}><legend>{w.name}</legend>
        <label className="planning-check"><input type="checkbox" checked={w.utilityFeedIds===undefined} onChange={e=>update(d=>{const wave=d.schedule.waves.find(row=>row.id===w.id)!;if(e.target.checked)delete wave.utilityFeedIds;else wave.utilityFeedIds=[];})}/>{t('planning.allFeeds')}</label>
        {project.site.utility.map(feed=><label className="planning-check" key={feed.id}><input type="checkbox" checked={w.utilityFeedIds?.includes(feed.id)??true} onChange={e=>update(d=>{const wave=d.schedule.waves.find(row=>row.id===w.id)!,ids=wave.utilityFeedIds??d.site.utility.map(f=>f.id);wave.utilityFeedIds=e.target.checked?[...new Set([...ids,feed.id])]:ids.filter(id=>id!==feed.id);})}/>{feed.name} · {t('planning.status.'+(feed.status??'assumed'))}</label>)}
      </fieldset>)}
    </details>}
    {schedule&&(baseline||changes.length>0)&&<details className="planning-editor" data-ro-allow><summary>{t('planning.forecast')} / {t('planning.baseline')}</summary>
      <DataTable rows={scheduleChanges(project,schedule)} rowKey={r=>r.task.id} columns={[
        {key:'name',header:t('planning.affectedTask'),render:r=>r.task.name},
        {key:'before',header:t('planning.baselineEnd'),render:r=>r.baseline?.end??'—'},
        {key:'after',header:t('planning.forecast'),render:r=>r.task.end},
        {key:'actual',header:t('planning.actualEnd'),render:r=>r.task.actualEnd??'—'},
        {key:'delta',header:t('planning.deltaDays'),num:true,render:r=>r.deltaDays===undefined?'—':`${r.deltaDays>0?'+':''}${r.deltaDays}`},
        {key:'cause',header:t('planning.reason'),render:r=>r.adjustments.map(a=>a.reason).join(' · ')||'—'},
      ]}/>
    </details>}
    {!!schedule?.tasks.some(task=>(task.actualStart||task.actualEnd)&&task.dependsOn.some(id=>(tasks.find(t=>t.id===id)?.end??'')>(task.actualStart??task.actualEnd)!))&&<p className="warning" role="alert">{t('planning.actualConflict')}</p>}
    <RackReadiness/>
  </div>;
}
