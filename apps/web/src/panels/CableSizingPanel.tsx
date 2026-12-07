import {useEffect,useMemo,useState} from 'react';
import {csvFile,defaultCablePlanning,estimateCableInstallation,resolveCablePlanning,validCablePlanning,type Project,type ProjectAnalysis} from '@aidc/core';
import {useApp} from '../store/appStore.ts';
import {useI18n} from '../i18n/index.ts';
import {useReadOnly} from '../ui/Collab.tsx';
import {DataTable,Stat} from '../ui/controls.tsx';
import {downloadText} from '../app/api.ts';
import {cableSizingRoutes} from '../viewer/cableSizingReview.ts';
import {CablePhysicalMapPanel} from './CablePhysicalMapPanel.tsx';

export function CableSizingPanel({project,analysis}:{project:Project;analysis:ProjectAnalysis}) {
  const {t,num}=useI18n(),requestedHall=useApp(s=>s.hallId),readOnly=useReadOnly(),preview=useApp(s=>!!s.previewProject);
  const hallId=project.halls.some(h=>h.id===requestedHall)?requestedHall:project.halls[0].id;
  const [draft,setDraft]=useState(()=>resolveCablePlanning(project.cablePlanning));
  useEffect(()=>setDraft(resolveCablePlanning(project.cablePlanning)),[project.id,project.cablePlanning]);
  const routes=useMemo(()=>cableSizingRoutes(project,analysis,hallId),[project,analysis,hallId]);
  const valid=validCablePlanning(draft);
  const changed=JSON.stringify(draft)!==JSON.stringify(resolveCablePlanning(project.cablePlanning));
  const baseline=useMemo(()=>estimateCableInstallation(project,analysis,hallId,routes),[project,analysis,hallId,routes]);
  const result=useMemo(()=>valid?(changed?estimateCableInstallation(project,analysis,hallId,routes,draft):baseline):null,[project,analysis,hallId,routes,draft,valid,changed,baseline]);
  const label=(key:string)=>t('cabling.sizing.'+key),pct=(v:number|null)=>v===null?'—':(v*100).toFixed(2)+'%';
  const numeric=(value:number)=>Number.isFinite(value)?value:'';
  const field=(key:'trayDepthMm'|'trayWallAllowanceMm'|'targetFillRatio'|'growthReserveRatio'|'harnessSpareRatio',name:string,scale=1,min=0,max=1000)=><label style={{display:'flex',flexDirection:'column',gap:6,minWidth:0,padding:'8px 0'}} key={key}><span>{label(name)}</span><input style={{width:'100%',minWidth:0}} type="number" data-sizing-field={key} min={min} max={max} step={scale===100?1:.1} value={numeric(draft[key]*scale)} onChange={e=>{const value=e.currentTarget.valueAsNumber/scale;setDraft(d=>({...d,[key]:value}));}}/></label>;
  const dimension=(id:string,key:'innerWidthMm'|'innerDepthMm',value:number)=><input type="number" style={{width:86}} min={1} max={key==='innerWidthMm'?10000:1000} step={1} aria-label={`${id} ${label(key)}`} data-sizing-tray={id} data-sizing-dimension={key} value={numeric(value)} onChange={e=>{const n=e.currentTarget.valueAsNumber;setDraft(d=>({...d,trayOverrides:{...d.trayOverrides,[id]:{...d.trayOverrides[id],[key]:n}}}));}}/>;
  return <section data-cable-sizing style={{margin:'16px 0',padding:16,border:'1px solid var(--border)',borderRadius:'var(--radius)',scrollMarginTop:150}}>
    <h3>{label('title')} · {project.halls.find(h=>h.id===hallId)?.name}</h3><p className="hint">{label('hint')}</p>
    <CablePhysicalMapPanel key={project.id} project={project} analysis={analysis} hallId={hallId} readOnly={readOnly || preview}/>
    <div className="grid-4" data-sizing-summary>
      <Stat label={label('assemblies')} value={result?num(result.summary.assemblies):'—'} delta={result?`${label('fanouts')} ${num(result.summary.fanouts)}`:undefined}/>
      <Stat label={label('spares')} value={result?num(result.summary.spares):'—'}/>
      <Stat label={label('order')} value={result?num(result.summary.plannedOrder):'—'}/>
      <Stat label={label('overTarget')} value={result?num(result.summary.overTargetTrays):'—'} delta={result?`${label('maximum')} ${pct(result.summary.maximumDesignFillRatio)}`:undefined}/>
    </div>
    {result&&<p className="hint" data-sizing-coverage>{label('coverage')} {num(result.summary.registeredLegs)} / {num(result.summary.scheduledLegs)} · {label('local')} {num(result.summary.localLegs)} · {label('unassigned')} {num(result.summary.unassignedLegs)}</p>}
    {result&&(result.summary.invalidSectionTrays>0||result.summary.unknownDiameterLegs>0)&&<p role="alert">{label('incomplete')} · {label('badSections')} {result.summary.invalidSectionTrays} · {label('missingDiameter')} {result.summary.unknownDiameterLegs}</p>}
    <details><summary>{label('settings')}</summary><fieldset disabled={readOnly||preview} data-sizing-settings style={{border:0,padding:0}}>
      <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(160px,1fr))',gap:12}}>
        {field('trayDepthMm','depth',1,1)}{field('trayWallAllowanceMm','wall',1,0,500)}{field('targetFillRatio','target',100,1,100)}{field('growthReserveRatio','growth',100,0,500)}{field('harnessSpareRatio','spareRatio',100,0,100)}
      </div>
      <p className="hint">{label('assumptions')}</p>
      <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(220px,1fr))',gap:12}}>{(result??baseline).diameterProfiles.map(profile=><label style={{display:'flex',flexDirection:'column',gap:6,minWidth:0,padding:'8px 0'}} key={profile.cableTypeId}><span>{profile.cableTypeId} · {label('diameter')}</span><input style={{width:'100%',minWidth:0}} type="number" min={.1} max={100} step={.1} data-sizing-diameter={profile.cableTypeId} value={numeric(draft.diameterMmByType[profile.cableTypeId]??profile.diameterMm??NaN)} onChange={e=>{const value=e.currentTarget.valueAsNumber;setDraft(d=>({...d,diameterMmByType:{...d.diameterMmByType,[profile.cableTypeId]:value}}));}}/></label>)}</div>
      <details><summary>{label('sections')}</summary><DataTable maxHeight={300} rows={(project.trays??[]).filter(tray=>tray.hallId===hallId)} rowKey={r=>r.id} columns={[
        {key:'id',header:label('tray'),render:r=>r.id},
        {key:'width',header:label('innerWidthMm'),render:r=>dimension(r.id,'innerWidthMm',draft.trayOverrides[r.id]?.innerWidthMm??r.widthM*1000-draft.trayWallAllowanceMm)},
        {key:'depth',header:label('innerDepthMm'),render:r=>dimension(r.id,'innerDepthMm',draft.trayOverrides[r.id]?.innerDepthMm??draft.trayDepthMm)},
      ]}/></details>
      {!valid&&<p role="alert">{label('invalid')}</p>}
      <div className="section-actions">
        <small className="section-action-context">{changed ? label('preview') : label('saved')}</small>
        <button className="btn ghost" data-sizing-reset onClick={()=>{setDraft(defaultCablePlanning());if(project.cablePlanning!==undefined)useApp.getState().update(d=>{delete d.cablePlanning;});}}>{label('reset')}</button>
        <button className="btn primary" data-sizing-apply disabled={!valid||!changed} onClick={()=>useApp.getState().update(d=>{d.cablePlanning=structuredClone(draft);})}>{label('apply')}</button>
      </div>
    </fieldset></details>
    {result&&<>
      <p className="hint">{label('stockHint')}</p>
      <DataTable rows={result.quantities} rowKey={r=>`${r.cableTypeId}/${r.kind}/${r.fanout}`} columns={[
        {key:'type',header:label('type'),render:r=>r.cableTypeId},
        {key:'form',header:label('form'),render:r=>r.kind==='unresolved'?label('unresolved'):`1:${r.fanout}`},
        {key:'qty',header:label('assemblies'),render:r=>num(r.assemblies)},
        {key:'spares',header:label('spares'),render:r=>num(r.spares)},
        {key:'order',header:label('order'),render:r=>num(r.plannedOrder)},
      ]}/>
      <h4>{label('trays')}</h4><p className="hint">{label('fillHint')}</p>
      <DataTable rows={result.trayLoads} rowKey={r=>r.id} maxHeight={360} columns={[
        {key:'id',header:label('tray'),render:r=>r.id},
        {key:'section',header:label('section'),render:r=>`${r.innerWidthMm} × ${r.innerDepthMm}`},
        {key:'peak',header:label('peak'),render:r=><span data-sizing-fill={r.id} data-value={r.fillRatio}>{pct(r.fillRatio)}</span>},
        {key:'design',header:label('design'),render:r=><span data-sizing-design={r.id} data-value={r.designFillRatio} style={r.overTarget?{color:'var(--warning-text)'}:undefined}>{pct(r.designFillRatio)} / {pct(r.targetFillRatio)}</span>},
        {key:'width',header:label('requiredWidth'),render:r=>r.requiredNominalWidthMm===null?'—':`${r.requiredNominalWidthMm} / ${r.proposedNominalWidthMm}`},
      ]}/>
      <div className="row wrap"><button className="btn sm" data-ro-allow onClick={()=>downloadText(csvFile(result.quantities,['cableTypeId','kind','fanout','assemblies','legs','spares','plannedOrder','maximumLegLengthM']),'harness-plan.csv','text/csv;charset=utf-8')}>{label('harnessCsv')}</button>
        <button className="btn sm" data-ro-allow onClick={()=>downloadText(csvFile(result.trayLoads,['id','innerWidthMm','innerDepthMm','peakAreaMm2','legsAtPeak','fillRatio','designFillRatio','targetFillRatio','requiredNominalWidthMm','proposedNominalWidthMm','unassignedStressFillRatio','status']),'tray-capacity.csv','text/csv;charset=utf-8')}>{label('trayCsv')}</button></div>
    </>}
  </section>;
}
