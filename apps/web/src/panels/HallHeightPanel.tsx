import { useEffect, useState } from 'react';
import { buildHallPrims, hallHeightProfile, type Hall, type HallVerticals, type Project, type ProjectAnalysis } from '@aidc/core';
import { libraryCache, useApp } from '../store/appStore.ts';
import { useT } from '../i18n/index.ts';
import { NumberField } from '../ui/controls.tsx';

export function HallHeightPanel({ project, hall, analysis }: { project: Project; hall: Hall; analysis: ProjectAnalysis | null }) {
  const t = useT(), update = useApp(s => s.update), thermal = useApp(s => s.thermal);
  const pending=useApp(s=>s.analysisPending),libraryVersion=useApp(s=>s.libraryVersion);
  const [computed,setComputed]=useState<{project:Project;hall:Hall;analysis:ProjectAnalysis|null;libraryVersion:number;profile?:ReturnType<typeof hallHeightProfile>;error?:string}|null>(null);
  useEffect(()=>{
    if(pending)return;
    let active=true;
    if(typeof Worker==='undefined') {setComputed({project,hall,analysis,libraryVersion,profile:hallHeightProfile(hall,buildHallPrims(project,analysis,{hallId:hall.id}).prims)});return;}
    let task:Worker|null=null;
    try{
      task=new Worker(new URL('../workers/height.worker.ts',import.meta.url),{type:'module'});
      const fail=(msg:string)=>{if(active)setComputed({project,hall,analysis,libraryVersion,error:msg||'Height profile worker failed'});task?.terminate();};
      task.onmessage=event=>{if(active)setComputed({project,hall,analysis,libraryVersion,...event.data});task?.terminate();};
      task.onerror=event=>fail(event.message||'Height profile worker failed');
      task.onmessageerror=()=>fail('Height profile worker message decode failed');
      task.postMessage({project,hallId:hall.id,analysis,library:libraryCache});
    }catch(err){
      task?.terminate();
      if(active)setComputed({project,hall,analysis,libraryVersion,error:err instanceof Error?err.message:String(err)});
    }
    return()=>{active=false;task?.terminate();};
  },[project,hall,analysis,pending,libraryVersion]);
  const current=computed?.project===project&&computed.hall===hall&&computed.analysis===analysis&&computed.libraryVersion===libraryVersion&&!pending?computed:undefined;
  const profile=current?.profile;
  if(!profile)return <section className="card" data-hall-height role="status"><h3>{t('site.height.title')}</h3><p>{current?.error||t('shell.loading.analysis')}</p></section>;
  const set = (patch: Partial<HallVerticals>) => update(p => {
    const target = p.halls.find(h => h.id === hall.id);
    if (!target) return;
    target.verticals = { ...target.verticals,...patch };
  });
  const format = (n: number) => `${n.toFixed(2)} m`;
  const knownHeight = profile.structuralHeightM;
  const derivedClear = knownHeight === undefined ? undefined : knownHeight-profile.raisedFloorM-profile.plenumM-profile.upperSlabM;
  const top = Math.max(profile.deckUndersideM+profile.upperSlabM,profile.serviceTopM+profile.maintenanceM,profile.rackTopM+.2,(knownHeight ?? 0)+profile.slabTopM)+.2;
  const low = profile.slabBottomM-.15, y = (z: number) => 322-(z-low)/(top-low)*292;
  const box = (bottom: number,top: number) => ({y:y(top),height:Math.max(1,y(bottom)-y(top))});
  const horizontal = profile.services.filter(s => s.topM-s.bottomM < .5);
  const serviceBottom = horizontal.length ? Math.min(...horizontal.map(s => s.bottomM)) : profile.serviceTopM;
  const result = thermal.result?.options.hallId === hall.id ? thermal.result : null;
  return <section className="card" data-hall-height style={{marginTop:12}}>
    <h3>{t('site.height.title')}</h3>
    <p className="hint">{t('site.height.datum')}</p>
    <div style={{display:'grid',gridTemplateColumns:'minmax(220px, 300px) minmax(260px, 1fr)',gap:18}}>
      <svg viewBox="0 0 300 350" role="img" aria-label={t('site.height.diagram')} style={{width:'100%',maxHeight:360}}>
        <rect x="40" width="110" {...box(profile.slabBottomM,profile.slabTopM)} fill="#748291" />
        {profile.raisedFloorM>0 && <rect x="40" width="110" {...box(profile.slabTopM,0)} fill="#35a7b5" fillOpacity=".25" stroke="#35a7b5" />}
        <rect x="50" width="50" {...box(0,profile.rackTopM)} fill="#343e4a" stroke="#aab8c6" />
        {profile.rackTopM>0 && <text x="75" y={y(profile.rackTopM/2)} fill="#dbe5ef" textAnchor="middle" fontSize="11">{t('site.height.rack')}</text>}
        {profile.serviceTopM>0 && <rect x="40" width="110" {...box(serviceBottom,profile.serviceTopM)} fill={profile.serviceDeficitM>0?'#e1845e':'#d3b05c'} fillOpacity=".7" />}
        {profile.plenumM>0 && <rect x="40" width="110" {...box(profile.clearHeightM,profile.deckUndersideM)} fill="#5891c3" fillOpacity=".2" stroke="#5891c3" />}
        <rect x="40" width="110" {...box(profile.deckUndersideM,profile.deckUndersideM+profile.upperSlabM)} fill="#748291" />
        {[{z:0,label:'FFL 0.00 m'}, {z:profile.clearHeightM,label:format(profile.clearHeightM)}, {z:profile.deckUndersideM,label:format(profile.deckUndersideM)}].filter((v,i,a)=>!a.slice(0,i).some(p=>p.z===v.z)).map((v,i)=><g key={i}><line x1="28" x2="170" y1={y(v.z)} y2={y(v.z)} stroke="currentColor" strokeWidth=".8" /><text x="176" y={y(v.z)+4} fill="currentColor" fontSize="11">{v.label}</text></g>)}
        {knownHeight!==undefined && <line x1="22" x2="158" y1={y(profile.slabTopM+knownHeight)} y2={y(profile.slabTopM+knownHeight)} stroke="#ed8c69" strokeDasharray="5 3" />}
        <text x="40" y="344" fill="currentColor" fontSize="10">{t('site.height.diagramHint')}</text>
      </svg>
      <div>
        <label className="field"><span>{t('site.height.structural')}</span><input type="number" step="0.1" min="0.1" data-structural-height key={`${hall.id}:${knownHeight}`} defaultValue={knownHeight ?? ''} placeholder={t('site.height.unknown')} onBlur={e=>{ const raw=e.target.value.trim(); const v=Number(raw); if (!raw) set({structuralFloorToFloorM:undefined}); else if(Number.isFinite(v)&&v>0)set({structuralFloorToFloorM:v}); else e.target.value=knownHeight===undefined?'':String(knownHeight); }} /></label>
        <p className="hint">{t('site.height.structuralHint')}</p>
        <NumberField label={t('site.height.lowerSlab')} unit="m" step={.05} min={.01} value={profile.lowerSlabM} onChange={slabThicknessM=>set({slabThicknessM})} />
        <NumberField label={t('site.height.upperSlab')} unit="m" step={.05} min={.01} value={profile.upperSlabM} onChange={upperSlabThicknessM=>set({upperSlabThicknessM})} hint={profile.upperSlabEstimated?t('site.height.slabEstimate'):undefined} />
        <NumberField label={t('site.height.maintenance')} unit="m" step={.05} min={0} value={profile.maintenanceM} onChange={topClearanceM=>set({topClearanceM})} />
        <button className="btn sm" data-height-derive disabled={derivedClear===undefined || derivedClear<=0} onClick={()=>{if(derivedClear!==undefined && derivedClear>0)update(p=>{const target=p.halls.find(h=>h.id===hall.id);if(target)target.clearHeight=Number(derivedClear.toFixed(6));});}}>{t('site.height.derive')}</button>
      </div>
    </div>
    <div className="grid-4" style={{marginTop:12}}>
      {[['underfloor',profile.raisedFloorM],['clear',profile.clearHeightM],['plenum',profile.plenumM],['rackTop',profile.rackTopM],['serviceTop',profile.serviceTopM],['serviceGap',profile.serviceClearanceM],['required',profile.requiredStructuralHeightM]].map(([label,value])=><div key={label}><span className="caption">{t(`site.height.${label}`)}</span><div>{format(value as number)}</div></div>)}
    </div>
    {profile.structuralMarginM!==undefined && <p data-height-budget role={profile.structuralMarginM<-.001?'alert':undefined}>{t(profile.structuralMarginM<-.001?'site.height.budgetDeficit':'site.height.budgetSpare',{v:format(Math.abs(profile.structuralMarginM))})}</p>}
    {profile.equipmentDeficitM>.001 && <p role="alert" data-height-equipment>{t('site.height.equipmentDeficit',{v:format(profile.equipmentDeficitM)})}</p>}
    {profile.serviceDeficitM>.001 && <p role="alert" data-height-services>{t('site.height.serviceDeficit',{v:format(profile.serviceDeficitM)})}</p>}
    <p className="hint">{t('site.height.estimate')}</p>
    <p className="hint" data-height-cfd>{t('site.height.cfd',{v:format(thermal.options.includePlenum!==false?profile.withReturnPlenumDomainM:profile.roomAirDomainM)})}{result && ' '+t('site.height.grid',{v:format(result.grid.nz*result.grid.cellSize),cell:format(result.grid.cellSize)})}</p>
  </section>;
}
