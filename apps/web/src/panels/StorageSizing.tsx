import {DEFAULT_STORAGE_REQUIREMENTS,findCatalogItem,sizeStorage,type Hall,type PodTemplate,type StorageRequirements} from '@aidc/core';
import {useEffect,useState} from 'react';
import {useI18n} from '../i18n/index.ts';
import {useApp} from '../store/appStore.ts';
import {NumberField} from '../ui/controls.tsx';

const fields:{key:keyof StorageRequirements;unit?:string;min:number;step?:number}[]=[
 {key:'datasetTB',unit:'TB',min:0,step:.1},
 {key:'checkpointTB',unit:'TB',min:0,step:.01},
 {key:'retainedCheckpoints',min:1},
 {key:'replicas',min:1},
 {key:'concurrentJobs',min:1},
 {key:'readGBpsPerJob',unit:'GB/s',min:0,step:.1},
 {key:'checkpointWindowS',unit:'s',min:1},
];

export function StorageSizing({hall,template,onUse}:{hall:Hall;template:PodTemplate;onUse:(racks:number)=>void}){
 const {t,num}=useI18n(),project=useApp(s=>s.project),update=useApp(s=>s.update);
 const [requirements,setRequirements]=useState(hall.storageRequirements??DEFAULT_STORAGE_REQUIREMENTS);
 useEffect(()=>{
  setRequirements(hall.storageRequirements??DEFAULT_STORAGE_REQUIREMENTS);
 },[project.id,hall.id,hall.storageRequirements]);
 const fabric=project.network.storage.enabled&&(findCatalogItem(template.gpuRackCatalogId)?.compute?.storagePorts??0)>0?'storage':'frontend';
 const plan=sizeStorage(requirements,template.storageRackCatalogId,fabric);
 const fabricEnabled=project.network[fabric].enabled;
 return <details className="energy-inputs" data-storage-sizing>
  <summary>{t('layout.storageSizing.title')}</summary>
  <div className="fields-3">{fields.map(({key,unit,min,step})=><NumberField key={key} label={t(`layout.storageSizing.${key}`)} unit={unit} min={min} step={step??1} value={requirements[key]} onChange={value=>setRequirements(r=>({...r,[key]:step?value:Math.round(value)}))}/>)}</div>
  {plan&&<p role="status">{t('layout.storageSizing.result',{racks:num(plan.racks),capacity:num(plan.usableTB,1),rate:num(plan.totalGBps,1),ports:num(plan.ports),fabric:t(`layout.storageSizing.${plan.fabric}`)})}</p>}
  {!fabricEnabled&&<p role="status">{t('layout.storageSizing.disabled')}</p>}
  <button className="btn sm" disabled={!plan||!fabricEnabled||plan.racks>400} onClick={()=>{
   if(!plan)return;
   update(d=>{const target=d.halls.find(h=>h.id===hall.id);if(target)target.storageRequirements={...requirements};});
   onUse(plan.racks);
  }}>{t('layout.storageSizing.use')}</button>
  <p className="hint">{t('layout.storageSizing.hint')}</p>
 </details>;
}
