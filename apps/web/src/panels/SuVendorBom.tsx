import { useRef, useState } from 'react';
import { DGX_B300_PUBLIC_ONE_SU, validateVendorSuBom, type VendorSuBom } from '@aidc/core';
import { downloadText } from '../app/api.ts';
import { useI18n } from '../i18n/index.ts';

export function SuVendorBom({value,onChange,platformId}:{value?:VendorSuBom;platformId:string;onChange:(value?:VendorSuBom)=>void}){
 const {t}=useI18n(),file=useRef<HTMLInputElement>(null),[error,setError]=useState(false);
 const importFile=async(source:File|undefined)=>{
  if(!source)return;
  try{
   if(source.size>2_000_000)throw Error();
   onChange(validateVendorSuBom(JSON.parse(await source.text())));
   setError(false);
  }catch{setError(true);}
 };
 return <details className="card" data-su-vendor-bom>
  <summary>{t('workflow.integration.su.vendorFile')}</summary>
  <p className="hint">{t('workflow.integration.su.vendorFileHint')}</p>
  <div className="row wrap">
   <button className="btn sm" data-ro-allow onClick={()=>downloadText(JSON.stringify(DGX_B300_PUBLIC_ONE_SU,null,2),'dgx-b300-public-su-bom-example.json','application/json')}>{t('workflow.integration.su.vendorExample')}</button>
   {platformId==='nvidia-dgx-b300-4x'&&<button className="btn sm" onClick={()=>onChange(validateVendorSuBom(DGX_B300_PUBLIC_ONE_SU))}>{t('workflow.integration.su.useReference')}</button>}
   <button className="btn sm" onClick={()=>file.current?.click()}>{t('workflow.integration.su.vendorImport')}</button>
   <input type="file" ref={file} hidden accept="application/json,.json" onChange={e=>{void importFile(e.target.files?.[0]);e.target.value='';}}/>
   {value&&<button className="btn sm" onClick={()=>{onChange(undefined);setError(false);}}>{t('workflow.integration.su.vendorRemove')}</button>}
  </div>
  {error&&<p role="alert">{t('workflow.integration.su.vendorInvalid')}</p>}
  {value&&<p>{/^https?:\/\//.test(value.referenceUrl)?<a href={value.referenceUrl} target="_blank" rel="noreferrer">{value.title}</a>:value.title} · {t('workflow.integration.su.vendorCount',{n:value.items?.length??0,units:value.unitsInReference})}</p>}
 </details>;
}
