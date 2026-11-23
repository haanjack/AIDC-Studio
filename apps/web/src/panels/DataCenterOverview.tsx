import {useState} from 'react';
import {findCatalogItem,projectSpaces,storageDemandGaps,summarizeStorage} from '@aidc/core';
import {useApp,type PageId} from '../store/appStore.ts';
import {useI18n} from '../i18n/index.ts';
import {openSimulation} from '../app/simulationNav.ts';
import {useEnergy} from '../app/energy.ts';
import {useWorkloadNav} from '../app/workloadNav.ts';
import {WorkloadPanel} from './WorkloadPanel.tsx';
export function DataCenterOverview(){
 const [whatif,setWhatif]=useState(false);
 const {project,analysis,setPage}=useApp(),{t,num}=useI18n();
 const energy=useEnergy(s=>s.status==='done'&&s.source===project?s.result?.samples[s.index]:undefined);
 if(!analysis)return null;
 const spaces=projectSpaces(project),units=project.scalableUnits??[],storage=summarizeStorage(project),storageGaps=storageDemandGaps(project),limit=project.halls.reduce((n,h)=>n+(h.facilityPowerBudgetKW??0),0);
 const action=(page:PageId)=>()=>{setPage(page);useApp.getState().setPanelWide(true);};
 const inference=analysis.workloads.flatMap(result=>{
  const job=project.workloads.find(w=>w.id===result.workloadId);
  if(!job?.inference||result.tpotMs==null)return [];
  return [{job,result,ratio:result.tpotMs/Math.max(1,job.inference.tpotSloMs)}];
 }).sort((a,b)=>b.ratio-a.ratio)[0];
 const rows=[
  {id:'su',value:units.length?units.map(s=>`${s.name} ${s.count} × ${s.computeRacks} ${t('workflow.su.computeTotal')}`).join(' · '):t('workflow.overview.suMissing'),page:'architecture' as PageId},
  {id:'space',value:t('workflow.overview.spaceValue',{halls:project.halls.length,rooms:spaces.filter(s=>!s.hallId).length,area:num(analysis.space.reduce((n,s)=>n+s.areaM2,0),0)}),page:'site' as PageId},
  {id:'compute',value:t('workflow.overview.computeValue',{racks:analysis.summary.racks,gpus:analysis.summary.gpus,cdus:analysis.cooling.cdus.units}),page:'layout' as PageId},
  {id:'network',value:t('workflow.overview.networkValue',{topology:project.network.scaleOut.topology,missing:analysis.network.unconnectedLinks??0}),page:'network' as PageId},
  {id:'power',value:t(limit?'workflow.overview.powerValue':'workflow.overview.powerUnset',{limit:num(limit/1000,2),utility:num(analysis.power.utilityAvailableMVA,2),design:num(analysis.summary.facilityMW,2)}),page:'power' as PageId},
  {id:'cooling',value:t('workflow.overview.coolingValue',{cdu:findCatalogItem(project.cooling.cduCatalogId)?.name??project.cooling.cduCatalogId,crah:findCatalogItem(project.cooling.crahCatalogId)?.name??project.cooling.crahCatalogId}),page:'cooling' as PageId},
  {id:'workload',value:t('workflow.overview.workloadValue',{n:project.workloads.length}),page:'workload' as PageId},
 ];
 return <section className="dc-overview" data-dc-overview>
  <h2>{t('workflow.overview.title')}</h2>
  <p className="task-help">{t('workflow.overview.intro')}</p>
  <table role="table">
   <thead><tr>
    <th scope="col">{t('workflow.overview.domain')}</th>
    <th scope="col">{t('workflow.overview.current')}</th>
    <th scope="col">{t('workflow.overview.action')}</th>
   </tr></thead>
   <tbody role="rowgroup">{rows.map(r => <tr key={r.id} role="row">
    <th scope="row" role="rowheader">{t(`workflow.overview.${r.id}`)}</th>
    <td role="cell">{r.value}{r.id === 'compute' && <small>{t('workflow.su.storage')} {storage.racks} · {num(storage.usableTB, 0)} TB</small>}</td>
    <td role="cell"><button className="btn sm" data-ro-allow onClick={action(r.page)}>
     {t(r.id === 'compute' ? 'workflow.overview.placement' : 'workflow.overview.configuration')}
    </button></td>
   </tr>)}</tbody>
  </table>
  {(inference||energy||storageGaps.length>0)&&<div className="dc-whatif" data-dc-operating-results>
   <h3>{t('workflow.overview.operatingResults')}</h3>
   {inference&&<p><button className="btn sm" data-ro-allow onClick={()=>{useWorkloadNav.getState().choose(project.id,inference.job.id);openSimulation('workload');}}>{inference.job.name}</button>{' '}
    {t('workflow.overview.inferenceResult',{tpot:num(inference.result.tpotMs!,1),target:num(inference.job.inference!.tpotSloMs,1),served:num(inference.result.servedRequestsPerSec??0,2),demand:num(inference.job.inference!.requestsPerSec,2)})}</p>}
   {energy&&<p><button className="btn sm" data-ro-allow onClick={()=>openSimulation('energy')}>{t('workflow.sim.energy')}</button>{' '}
    {t('workflow.overview.energyResult',{hour:energy.hour,draw:num(energy.facilityKW,0),limit:energy.gridLimitKW==null?'—':num(energy.gridLimitKW,0),unremoved:num(energy.unremovedKW,0)})}</p>}
   {storageGaps.map(gap=><p key={gap.hallId}><button className="btn sm" data-ro-allow onClick={()=>{useApp.getState().setHall(gap.hallId);action('layout')();}}>{project.halls.find(h=>h.id===gap.hallId)?.name}</button>{' '}
    {t('workflow.overview.storageGap',{capacity:num(gap.capacityShortTB,1),bandwidth:num(gap.bandwidthShortGBps,1)})}</p>)}
  </div>}
  <div className="row wrap" style={{marginTop:14}}>{(['workload','energy','network','hydraulics','cfd'] as const).map(kind=><button key={kind} className="btn sm" data-ro-allow onClick={()=>openSimulation(kind)}>{t(`workflow.sim.${kind}`)}</button>)}</div>
  <details data-ro-allow className="dc-whatif" onToggle={e=>setWhatif(e.currentTarget.open)}><summary>{t('workflow.overview.whatif')}</summary>{whatif&&<WorkloadPanel mode="planning"/>}</details>
 </section>;
}
