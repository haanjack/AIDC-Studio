import {SwitchPicker,scaleOutModels} from './SwitchPicker.tsx';
import {SuVendorBom} from './SuVendorBom.tsx';
import {MixedScalableUnitLayout} from './MixedScalableUnitLayout.tsx';
import {openCatalogItem} from '../app/catalogNav.ts';
import {activeSuDraft,editSuPlan as setPlan,useSuDraft} from '../app/suDraft.ts';
import {useEffect,useMemo,useState} from 'react';
import {catalogItems,findCatalogItem,findGpuReferenceForRack,findLayoutTemplate,isRackScale,saveScalableUnit,scalableUnitDraft,scalableUnitLayout,SU_LIMITS,validSuQuantity,serviceRackCount,validateVendorSuBom,type ScalableUnitPlan} from '@aidc/core';
import {computePlacementTemplate,computePlacementTemplates} from '../app/computePlatforms.ts';
import {useApp} from '../store/appStore.ts';
import {useI18n} from '../i18n/index.ts';
import {randomUuid} from '../app/session.ts';
import {NumberField,Seg,Select,SelectField,TextField,Stat} from '../ui/controls.tsx';
import {RackBlueprint} from '../ui/RackBlueprint.tsx';
import {ComputePlatformPicker} from '../ui/ComputePlatformPicker.tsx';

const serviceRoles = ['storage', 'cpu', 'management'] as const;
const serviceCategories = {storage: 'storage-rack', cpu: 'cpu-rack', management: 'mgmt-rack'};
type ServiceRole = typeof serviceRoles[number];

function SuQuantity({label, value, limits, onChange}: {
 label: string; value: number; limits: {min: number; max: number}; onChange: (value: number) => void;
}){
 const {t}=useI18n();
 return <NumberField label={label} value={value} {...limits} commitOnInput onChange={onChange}
  validate={n=>validSuQuantity(n,limits)} validationMessage={t('workflow.su.range',limits)}/>;
}

export function ScalableUnitWorkspace(){
 const project=useApp((s)=>s.project);
 const hallId=useApp((s)=>s.hallId);
 const update=useApp((s)=>s.update);
 const setPage=useApp((s)=>s.setPage);
 const setPendingGeneratorSetup=useApp((s)=>s.setPendingGeneratorSetup);
 const libraryVersion=useApp((s)=>s.libraryVersion);
 const {t,num}=useI18n();void libraryVersion;
 useEffect(()=>{useApp.getState().setPanelWide(true);},[]);
 const plans=project.scalableUnits?.filter(unit=>unit.hallId===hallId)??[];
 const draft=activeSuDraft(useApp.getState(),useSuDraft(s=>s.draft));
 const plan=useMemo(()=>draft?.plan??scalableUnitDraft(project,hallId),[draft,project,hallId,libraryVersion]);
 const saved=draft?.saved;
 const [previewRole,setPreviewRole]=useState('compute');
 useEffect(()=>{setPreviewRole('compute');},[project.id,hallId]);
 const patch=(p:Partial<ScalableUnitPlan>)=>{setPlan(s=>({...s,...p}));};
 const platform=findCatalogItem(plan.platformId),templates=computePlacementTemplates(plan.platformId,project);
 const networkReference=project.network.scaleOut.accessPlacement==='reference'?findGpuReferenceForRack(plan.platformId):undefined;
 const rackSummaryKey=platform&&isRackScale(platform)?'workflow.su.traySummary':'workflow.su.rackSummary';
 const templateOptions=templates.map(({id,name})=>({value:id,label:name}));
 if (!templateOptions.some(option=>option.value===plan.templateId)) {
  templateOptions.unshift({value:plan.templateId,label:findLayoutTemplate(plan.templateId)?.name??plan.templateId});
 }
 // The vendor BOM is checked here too: saveScalableUnit refuses one that does not validate, and it runs inside the store's
 // update(), which has no handler for the exception. Both actions stay disabled while this message shows.
 let layout:ReturnType<typeof scalableUnitLayout>|null=null,error='';
 try{const built=scalableUnitLayout(project,plan);if(plan.vendorBom)validateVendorSuBom(plan.vendorBom);layout=built;}catch(e){error=t(`workflow.su.error.${String((e as Error).message)}`);}
 const selectPlatform = (id: string) => {
  if (id === plan.platformId) return;
  const template=computePlacementTemplate(id,plan.templateId,project);
  const preferAmd=findCatalogItem(id)?.compute?.accelerator?.vendor==='AMD'&&findCatalogItem(plan.network.switchCatalogId)?.vendor==='NVIDIA';
  const reference=project.network.scaleOut.accessPlacement==='reference'||preferAmd?findGpuReferenceForRack(id):undefined;
  if (template) patch({platformId:id,templateId:template.id,vendorBom:undefined,
   ...(reference?{network:{switchCatalogId:reference.scaleOutSwitchId,topology:'rail-optimized'}}:
     preferAmd?{network:{...plan.network,switchCatalogId:'generic-roce-400'}}:{})});
 };
 const choosePlan=(next:ScalableUnitPlan)=>{
  setPlan(structuredClone(next));
  setPreviewRole('compute');
 };
 const duplicatePlan=()=>{
  const sequence=plans.length+1;
  choosePlan({...plan,id:`su-${hallId}-${randomUuid()}`,name:`SU ${sequence}`,count:1,services:{
   storage:{...plan.services.storage,shared:0},
   cpu:{...plan.services.cpu,shared:0},
   management:{...plan.services.management,shared:0},
  }});
 };
 const duplicateName=plans.some(other=>other.id!==plan.id&&other.name.trim()===plan.name.trim());
 const draftAdded=plans.length>0&&!plans.some(other=>other.id===plan.id);
 const mixed=plans.length>1||draftAdded;
 const persist=(handoff:boolean)=>{if(!layout||duplicateName||!plan.name.trim())return;if(!update(p=>saveScalableUnit(p,plan)))return;setPlan(plan,true);if(handoff){setPendingGeneratorSetup({templateId:plan.templateId,platformId:plan.platformId,pods:layout.pods,template:layout.template,services:layout.services,scaleOutTopology:layout.scaleOutTopology});setPage('layout');}};
 const categoryOptions=(category:string)=>catalogItems().filter(i=>i.category===category).map(i=>({value:i.id,label:i.name}));
 const pending=useApp(s=>s.pendingArchitectureRackId);
 useEffect(()=>{if(pending){selectPlatform(pending);useApp.getState().setPendingArchitectureRackId(null);}},[pending]);
 const installed=project.equipment.filter(e=>e.hallId===hallId&&typeof e.meta?.computeSlot!=='string'&&findCatalogItem(e.catalogId)?.category==='gpu-rack');
 const setService=(role: ServiceRole, change: Partial<ScalableUnitPlan['services'][ServiceRole]>)=>{
  setPlan(current=>({...current,services:{...current.services,[role]:{...current.services[role],...change}}}));
 };
 const previewLabel=(role:string,count:number)=>t('workflow.su.previewCount',{role,count:num(count,0)});
 const previews=[
  {value:'compute',label:previewLabel(t('workflow.su.previewCompute'),plan.computeRacks*plan.count),item:platform},
  ...serviceRoles.map(role=>({
   value:role,label:previewLabel(t(`workflow.su.preview.${role}`),serviceRackCount(plan,role)),item:findCatalogItem(plan.services[role].catalogId),
  })),
  ...(layout?.template.accelerators??[]).map(acc=>({
   value:acc.slotId,label:t('workflow.su.previewCount',{role:findCatalogItem(acc.catalogId)?.model??acc.slotId,count:num(acc.racksPerDu*(layout?.pods??0),0)}),
   item:findCatalogItem(acc.catalogId),
  })),
 ];
 const preview=previews.find(option=>option.value===previewRole)??previews[0];
 return <div className="su-workspace" data-su-workspace>
  <h2>{t('workflow.su.title')}</h2><p className="task-help">{t('workflow.su.intro')}</p>
  <p className="hint">{t('workflow.su.current',{racks:installed.length,gpus:installed.reduce((n,e)=>n+(findCatalogItem(e.catalogId)?.compute?.gpus??0),0)})}</p>
  <div className="row wrap" data-su-type-list style={{margin:'12px 0'}}>
   {plans.map(unit=><button className={`btn sm ${unit.id===plan.id?'active':''}`} data-ro-allow aria-pressed={unit.id===plan.id} key={unit.id} onClick={()=>choosePlan(unit)}>{unit.name}</button>)}
   {!!plans.length&&<button className="btn sm" onClick={duplicatePlan}>{t('workflow.integration.su.addType')}</button>}
   {plans.length>1&&plans.some(other=>other.id===plan.id)&&<button className="btn sm" onClick={()=>{if(update(p=>{p.scalableUnits=p.scalableUnits?.filter(unit=>unit.id!==plan.id);}))choosePlan(plans.find(other=>other.id!==plan.id)!);}}>{t('workflow.integration.su.remove')}</button>}
  </div>
  {plans.length>1&&<MixedScalableUnitLayout hallId={hallId}/>}
  <div className="su-main"><div className="su-platform">
   <h3>{t('workflow.su.server')}</h3>
   <ComputePlatformPicker items={catalogItems()} value={plan.platformId} onChange={selectPlatform} scaleOut={project.network.scaleOut}/>
   <SelectField label={t('workflow.su.interface')} value={plan.templateId} options={templateOptions} onChange={templateId=>patch({templateId})}/>
   {platform&&<div className="su-server-spec"><p>{t(rackSummaryKey,{nodes:platform.compute?.nodesPerRack??'—',perNode:platform.compute?.gpusPerNode??'—',gpus:platform.compute?.gpus??0,power:platform.power?.nameplateKW??0})}</p><div className="row wrap"><button className="btn sm" data-ro-allow onClick={()=>openCatalogItem(platform.id)}>{t('workflow.su.catalog')}</button></div></div>}
  </div><aside className="su-preview" data-su-preview>
   <h3>{t('workflow.su.rackPreview')}</h3>
   <Seg wrap value={preview.value} options={previews} onChange={setPreviewRole}/>
   {preview.item&&<RackBlueprint key={preview.item.id} item={preview.item}/>}
  </aside><div className="su-edit">
   <h3>{t('workflow.su.unit')}</h3>
   <div className="field-row su-definition" data-su-definition>
    <TextField label={t('workflow.su.name')} value={plan.name} onChange={name=>patch({name})}/>
    <SuQuantity label={t('workflow.su.racks')} limits={SU_LIMITS.computeRacks} value={plan.computeRacks} onChange={computeRacks=>patch({computeRacks})}/>
    <SuQuantity label={t('workflow.su.count')} limits={SU_LIMITS.count} value={plan.count} onChange={count=>patch({count})}/>
   </div>
   {typeof platform?.meta?.node === 'string' && !!platform.compute?.nodesPerRack && <p data-su-server-count>
    {t('workflow.su.serversPerUnit', {
     racks: num(plan.computeRacks, 0), serversPerRack: num(platform.compute.nodesPerRack, 0),
     servers: num(plan.computeRacks * platform.compute.nodesPerRack, 0), gpus: num(plan.computeRacks * platform.compute.gpus, 0),
    })}
   </p>}
   <p className="hint">{t('workflow.su.userBasis')}</p>
   {layout?.networkPodRacks&&plan.computeRacks>=layout.networkPodRacks&&<p className="hint">{t('workflow.su.heliosPods',{racks:layout.networkPodRacks,pods:layout.blocksPerUnit})}</p>}
   <h3>{t('workflow.su.components')}</h3>
   <p className="hint">{t('workflow.su.sharedHint',{count:num(plan.count,0)})}</p>
   <div className="table-wrap su-services">
    <table className="control-table" aria-label={t('workflow.su.components')}>
     <colgroup><col className="su-role"/><col/><col className="quantity" span={2}/><col className="su-sum"/></colgroup>
     <thead><tr>{['rackType','model','perUnit','shared','rackTotal'].map(key=>
      <th scope="col" key={key}>{t(`workflow.su.${key}`)}</th>)}</tr></thead>
     <tbody>{serviceRoles.map(role=>{
      const service=plan.services[role],name=t(`workflow.su.${role}`);
      const options=categoryOptions(serviceCategories[role]);
      const basis=service.perUnit ? (service.shared?'both':'dedicated') : (service.shared?'sharedOnly':'none');
      return <tr key={role} data-su-service={role}>
       <th scope="row">{name}<small>{t(`workflow.su.basis.${basis}`)}</small></th>
       <td>{options.length===1 && options[0].value===service.catalogId ? options[0].label :
        <Select ariaLabel={`${name} · ${t('workflow.su.model')}`} value={service.catalogId}
        options={options} onChange={catalogId=>setService(role,{catalogId})}/>}</td>
       {(['perUnit','shared'] as const).map(key=><td key={key}>
        <SuQuantity label={`${name} · ${t(`workflow.su.${key}`)}`} limits={SU_LIMITS.serviceRacks}
         value={service[key]} onChange={value=>setService(role,{[key]:value})}/>
       </td>)}
       <td><output aria-label={`${name} · ${t('workflow.su.rackTotal')}`}>{num(serviceRackCount(plan,role),0)}</output></td>
      </tr>;
     })}</tbody>
    </table>
   </div>
   <h3>{t('workflow.su.networkCooling')}</h3>
   <SwitchPicker key={plan.platformId} label={t('workflow.su.switch')} fabric={project.network.scaleOut.fabric} value={plan.network.switchCatalogId} amd={platform?.compute?.accelerator?.vendor==='AMD'} models={scaleOutModels('leaf')} onChange={switchCatalogId=>patch({network:{...plan.network,switchCatalogId}})}/>
   {networkReference && <p className="hint"><a href={networkReference.reference.url} target="_blank" rel="noreferrer">{networkReference.reference.title}</a></p>}
   <SelectField label={t('workflow.su.topology')} value={plan.network.topology} options={['rail-optimized','fat-tree','leaf-spine'].map(value=>({value,label:value}))} onChange={topology=>patch({network:{...plan.network,topology:topology as ScalableUnitPlan['network']['topology']}})}/>
   {layout?.liquidKWPerUnit===0&&plan.cooling.unitsPerSU==='auto'&&layout.totalCdus===0
    ? <p className="hint" data-su-air-only>{t('workflow.su.airOnly')}</p> : <>
   <SelectField label="CDU" value={plan.cooling.catalogId} options={categoryOptions('cdu')} onChange={catalogId=>patch({cooling:{...plan.cooling,catalogId}})}/>
   <SelectField label={t('workflow.su.cduCount')} value={plan.cooling.unitsPerSU==='auto'?'auto':'manual'} options={[{value:'auto',label:t('workflow.auto')},{value:'manual',label:t('workflow.manual')}]} onChange={v=>patch({cooling:{...plan.cooling,unitsPerSU:v==='auto'?'auto':layout?.cdusPerUnit??0}})}/>
   {plan.cooling.unitsPerSU!=='auto'&&<SuQuantity label={t('workflow.su.cdus')} limits={SU_LIMITS.cdus} value={plan.cooling.unitsPerSU} onChange={n=>patch({cooling:{...plan.cooling,unitsPerSU:n}})}/>}
   {layout&&layout.liquidKWPerUnit>0&&layout.totalCdus===0&&<p role="alert">{t('workflow.su.noCdu')}</p>}
   </>}
  </div></div>
  {(error||duplicateName)&&<p role="alert">{error||t('workflow.integration.su.duplicate')}</p>}
  {layout&&platform&&<section className="su-total">
   <h3>{t('workflow.su.total')}</h3>
   <div className="su-totals">
    <Stat label={t('workflow.su.computeTotal')} value={num(plan.count*plan.computeRacks,0)} delta={`${num(plan.count*plan.computeRacks*(platform.compute?.gpus??0),0)} GPU`}/>
    {serviceRoles.map(role=><Stat key={role} label={t(`workflow.su.${role}`)} value={num(serviceRackCount(plan,role),0)}/>)}
    <Stat label="CDU" value={layout.totalCdus} delta={t('workflow.su.cduEstimate')}/>
   </div>
   <p className="hint">{t('workflow.su.networkScope',{racks:layout.networkRacksPerUnit*plan.count})}</p>
  </section>}
  <SuVendorBom platformId={plan.platformId} key={plan.id} value={plan.vendorBom} onChange={vendorBom=>{setPlan(current=>current.id===plan.id?{...current,vendorBom}:current);}}/>
  <div className="workflow-actions section-actions">
   <div className="section-action-context">
    {saved && <span role="status">{t('workflow.su.saved')} </span>}
    <span className="hint">{t('workflow.su.saveHint')}</span>
   </div>
   <button className={mixed ? 'btn primary' : 'btn'} data-su-save disabled={!layout||duplicateName||!plan.name.trim()} onClick={()=>persist(false)}>{t('workflow.su.save')}</button>
   {!mixed && <button className="btn primary" data-su-layout disabled={!layout||!plan.name.trim()} onClick={()=>persist(true)}>{t('workflow.su.layout')}</button>}
  </div>
 </div>;
}
