import { useMemo, useState } from 'react';
import { DGX_B300_XDR_SU, scalableUnitBom, validateVendorSuBom, reconcileVendorSuBom } from '@aidc/core';
import { downloadText } from '../app/api.ts';
import { useI18n } from '../i18n/index.ts';
import { useApp } from '../store/appStore.ts';
import { DataTable, SelectField } from '../ui/controls.tsx';

const csvCell = (value:string|number) => {
 const text=String(value);
 if(typeof value==='number')return text;
 return '"'+(/^[=+\-@\t\r]/.test(text)?"'":'')+text.replaceAll('"','""')+'"';
};
export function ScalableUnitReports(){
 const project=useApp((s)=>s.project);
 const analysis=useApp((s)=>s.analysis);
 const hallId=useApp((s)=>s.hallId);
 const {t,num}=useI18n(),[scope,setScope]=useState('');
 const report=useMemo(()=>analysis?scalableUnitBom(project,analysis,hallId):null,[project,analysis,hallId]);
 const definition=DGX_B300_XDR_SU;
 const vendorBoms=useMemo(()=>(project.scalableUnits??[]).flatMap(plan=>{
  if(plan.hallId!==hallId||!plan.vendorBom)return [];
  try{return [{plan,vendor:validateVendorSuBom(plan.vendorBom)}];}catch{return [];}
 }),[project.scalableUnits,hallId]);
 const scopeName=(value:string)=>value==='shared'?t('workflow.integration.su.shared'):value;
 if(!report)return null;
 const scopes=[...new Set(report.rows.map(row=>row.scope))];
 const activeScope=scopes.includes(scope)?scope:'';
 const rows=report.rows.filter(row=>!activeScope||row.scope===activeScope);
 const boundaries=report.boundaries.filter(row=>!activeScope||row.from===activeScope||row.to===activeScope);
 const vendorScope=rows.find(row=>row.unitId)?.unitId;
 const visibleVendorBoms=activeScope&&vendorScope?vendorBoms.filter(({plan})=>plan.id===vendorScope):vendorBoms;
 const csv=(values:(string|number)[][],name:string)=>downloadText(values.map(row=>row.map(csvCell).join(',')).join('\n'),name,'text/csv;charset=utf-8');
 return <section data-su-reports>
  <h3>{t('workflow.integration.su.reports')}</h3>
  <p className="hint">{t('workflow.integration.su.reportHint')}</p>
  <div data-ro-allow><SelectField label={t('workflow.integration.su.scope')} value={activeScope} options={[{value:'',label:t('workflow.all')},...scopes.map(value=>({value,label:scopeName(value)}))]} onChange={setScope}/></div>
  <div className="row wrap" data-ro-allow style={{margin:'8px 0'}}>
   <button className="btn" onClick={()=>csv([
    ['scope','kind','model','model_id','fabric','plane','role','quantity','source','reference'],
    ...rows.map(r=>[r.scope,r.kind,r.model,r.modelId??'',r.fabricKey??'',r.plane??'',r.role??'',r.qty,r.source,r.reference??'']),
   ],'su-bom.csv')}>BOM CSV</button>
   <button className="btn" onClick={()=>csv([['from','to','fabric','plane','tier','links'],...boundaries.map(r=>[r.from,r.to,r.fabric,r.plane,r.tier,r.links])],'su-boundaries.csv')}>{t('workflow.integration.su.boundaries')} CSV</button>
  </div>
  {visibleVendorBoms.map(({plan,vendor})=>{
   const reconciled=reconcileVendorSuBom({...plan,vendorBom:vendor},report.rows,(project.scalableUnits??[]).filter(unit=>unit.hallId===hallId).length===1,activeScope||undefined);
   return <details className="card" key={plan.id+activeScope} open={visibleVendorBoms.length===1}>
    <summary>{plan.name} · {vendor.title}</summary>
    <p>{/^https?:\/\//i.test(vendor.referenceUrl) ? <a href={vendor.referenceUrl} target="_blank" rel="noreferrer">{vendor.title}</a> : <span>{vendor.title}</span>} · {t('workflow.integration.su.vendorCount',{n:vendor.items.length,units:vendor.unitsInReference})}</p>
    <p className="hint">{t('workflow.integration.su.reconcileHint')}</p>
    {reconciled.some(r=>r.match?.kind==='switch'&&r.actual!==null&&r.actual!==r.expected)&&<p role="status">{t('workflow.integration.su.switchDifference')}</p>}
    <button className="btn sm" data-ro-allow onClick={()=>csv([
     ['sku','name','quantity','scope','fabric','reference_su_count','reference','matched_model_id','matched_fabric','matched_plane','matched_role','expected','installed','difference'],
     ...reconciled.map(r=>[r.sku,r.name,r.quantity,r.scope,r.fabric??'',vendor.unitsInReference,vendor.referenceUrl,
      r.match?.modelId??'',r.match?.fabricKey??'',r.match?.plane??'',r.match?.role??'',r.expected,r.actual??'',r.actual===null?'':r.actual-r.expected]),
    ],'vendor-su-bom.csv')}>SKU BOM CSV</button>
    <DataTable rows={reconciled} rowKey={(r)=>`${r.sku}\0${r.name}\0${r.scope}\0${r.fabric??''}\0${r.match?.modelId??''}\0${r.match?.plane??''}`} maxHeight={300} columns={[
     {key:'sku',header:'SKU',render:r=>r.sku},
     {key:'name',header:t('workflow.su.model'),render:r=>r.name},
     {key:'scope',header:t('workflow.integration.su.scope'),render:r=>t('workflow.integration.su.vendorScope.'+r.scope)},
     {key:'fabric',header:t('workflow.integration.su.fabric'),render:r=>r.fabric??'—'},
     {key:'qty',header:t('workflow.integration.su.quantity'),num:true,render:r=>num(r.quantity,0)},
     {key:'expected',header:t('workflow.integration.su.expected'),num:true,render:r=>num(r.expected,0)},
     {key:'actual',header:t('workflow.integration.su.installed'),num:true,render:r=>r.actual===null?'—':num(r.actual,0)},
     {key:'diff',header:t('workflow.integration.su.difference'),num:true,render:r=>r.actual===null?'—':num(r.actual-r.expected,0)},
    ]}/>
   </details>;
  })}
  <DataTable rows={rows} rowKey={(r)=>`${r.scope}\0${r.kind}\0${r.model}\0${r.modelId??''}\0${r.fabricKey??''}\0${r.plane??''}\0${r.role??''}\0${r.source}\0${r.reference??''}`} maxHeight={320} columns={[
   {key:'scope',header:t('workflow.integration.su.scope'),render:r=>scopeName(r.scope)},
   {key:'kind',header:t('workflow.integration.su.kind'),render:r=>t('workflow.integration.su.item.'+r.kind)},
   {key:'model',header:t('workflow.su.model'),render:r=>r.model},
   {key:'fabric',header:t('workflow.integration.su.fabric'),render:r=>r.fabricKey?`${r.fabricKey} · P${r.plane}`:'—'},
   {key:'qty',header:t('workflow.integration.su.quantity'),num:true,render:r=>num(r.qty,2)},
   {key:'ref',header:t('catalog.col.source'),render:r=>r.reference&&/^https?:\/\//.test(r.reference)?<a href={r.reference} target="_blank" rel="noreferrer">{t('catalog.source.'+r.source)}</a>:t('catalog.source.'+r.source)},
  ]}/>
  <h3>{t('workflow.integration.su.boundaries')}</h3>
  <DataTable rows={boundaries} rowKey={(r)=>`${r.from}\0${r.to}\0${r.fabric}\0${r.plane}\0${r.tier}`} maxHeight={300} columns={[
   {key:'from',header:t('workflow.integration.su.from'),render:r=>scopeName(r.from)},
   {key:'to',header:t('workflow.integration.su.to'),render:r=>scopeName(r.to)},
   {key:'fabric',header:t('workflow.integration.su.fabric'),render:r=>r.fabric},
   {key:'plane',header:'Plane',num:true,render:r=>r.plane},
   {key:'tier',header:'Tier',render:r=>r.tier},
   {key:'links',header:t('workflow.integration.su.links'),num:true,render:r=>num(r.links)},
  ]}/>
  <details className="card">
   <summary>{t('workflow.integration.su.vendor')}</summary>
   <p>{t('workflow.integration.su.dgx',definition)}</p>
   <ul>
    <li><a href={definition.architecture} target="_blank" rel="noreferrer">{t('workflow.integration.su.dgxArchitecture')}</a></li>
    <li><a href={definition.network} target="_blank" rel="noreferrer">{t('workflow.integration.su.dgxNetwork')}</a></li>
    <li><a href={definition.components} target="_blank" rel="noreferrer">{t('workflow.integration.su.dgxComponents')}</a></li>
   </ul>
  </details>
 </section>;
}
