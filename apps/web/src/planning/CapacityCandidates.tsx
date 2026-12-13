import {useEffect,useRef,useState} from 'react';
import type {CapacityCandidate,Project} from '@aidc/core';
import {useApp,libraryCache} from '../store/appStore.ts';
import {useT} from '../i18n/index.ts';
import {useReadOnly} from '../ui/Collab.tsx';
import {DataTable,Section,StatusLabel} from '../ui/controls.tsx';
import {fmtInt,fmtMoney,fmtPower} from '../app/format.ts';

type Candidate=CapacityCandidate;
export function CapacityCandidates() {
  const project=useApp(s=>s.project),analysis=useApp(s=>s.analysis),libraryVersion=useApp(s=>s.libraryVersion),locale=useApp(s=>s.uiLocale),update=useApp(s=>s.update),setSelection=useApp(s=>s.setSelection),t=useT(),readOnly=useReadOnly();
  const [result,setResult]=useState<{project:Project;libraryVersion:number;candidates:Candidate[]}|null>(null),[selected,setSelected]=useState('current'),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [progress,setProgress]=useState(0);
  const worker=useRef<Worker|null>(null);
  const [candidatesProjectId,setCandidatesProjectId]=useState(project.id);
  if(candidatesProjectId!==project.id){setCandidatesProjectId(project.id);setResult(null);setSelected('current');setError('');setProgress(0);}
  useEffect(()=>{
    worker.current?.terminate();worker.current=null;setBusy(false);
    return ()=>{worker.current?.terminate();worker.current=null;};
  },[project.id,libraryVersion]);
  const stale=!!result&&(result.project!==project||result.libraryVersion!==libraryVersion),candidate=result?.candidates.find(c=>c.id===selected);
  const run=()=>{
    worker.current?.terminate();worker.current=null;setBusy(true);setError('');setProgress(0);
    const snapProject=project,snapLib=libraryVersion;
    try{
      const next=new Worker(new URL('../workers/planning.worker.ts',import.meta.url),{type:'module'});worker.current=next;
      const fail=()=>{if(worker.current!==next)return;worker.current=null;next.terminate();setBusy(false);setError(t('planning.compareError'));};
      next.onmessage=event=>{
        if(worker.current!==next)return;
        if(event.data.progress!==undefined){setProgress(event.data.progress);return;}
        worker.current=null;next.terminate();setBusy(false);
        if(event.data.error)setError(t('planning.compareError'));
        else{setResult({project:snapProject,libraryVersion:snapLib,candidates:event.data.candidates});setSelected('current');}
      };
      next.onerror=fail;
      next.onmessageerror=fail;
      next.postMessage({project:snapProject,library:libraryCache});
    }catch{
      worker.current?.terminate();worker.current=null;setBusy(false);setError(t('planning.compareError'));
    }
  };
  return <Section title={t('planning.compare')} actions={<div className="row" data-ro-allow>{busy&&<button className="btn ghost sm" onClick={()=>{worker.current?.terminate();worker.current=null;setBusy(false);}}>{t('planning.cancelCalculation')}</button>}<button className="btn sm" disabled={busy} onClick={run}>{busy?t('planning.comparingCount',{n:progress}):t('planning.calculateCandidates')}</button></div>}>
    <p className="hint">{t('planning.candidateScope')}</p>
    {error&&<p role="alert" className="error">{error}</p>}
    {stale&&<p role="status" className="warning">{t('planning.stale')}</p>}
    {result&&<>
      <DataTable rows={result.candidates} rowKey={c=>c.id} selectedKeys={[selected]} onRowClick={c=>setSelected(c.id)} columns={[
        {key:'name',header:t('planning.candidate'),render:(c:Candidate)=>t(c.id==='current'?'planning.current':c.id==='supply-fit'?'planning.supplyFit':'planning.density',{n:c.nodesPerRack??0})},
        {key:'racks',header:t('planning.racks'),num:true,render:c=>fmtInt(c.gpuRacks)},
        {key:'gpus',header:'GPU',num:true,render:c=>fmtInt(c.gpus)},
        {key:'power',header:t('planning.facilityPower'),num:true,render:c=>fmtPower(c.facilityKW)},
        {key:'cost',header:'CAPEX',num:true,render:c=>fmtMoney(c.capexUSD,project.pricing)},
        {key:'performance',header:'tok/s',num:true,render:c=>fmtInt(c.tokensPerSec)},
        ...(project.planning?.mode==='delivery'?[{key:'ready',header:t('planning.serviceable'),num:true,render:(c:Candidate)=>fmtInt(c.serviceableGPUs??0)}]:[]),
        {key:'state',header:t('planning.check'),render:c=><StatusLabel severity={c.feasible?'good':'warning'}>{t(c.feasible?'planning.feasible':'planning.needsReview')}</StatusLabel>},
      ]}/>
      {candidate&&<div className="planning-candidate-detail">
        <p className="hint">{candidate.availableGPUs===null?t('planning.referenceCandidate',{mva:candidate.requiredMVA.toFixed(2)}):t('planning.candidateCapacity',{n:fmtInt(candidate.availableGPUs),date:candidate.readyForServiceDate})}</p>
        {!!candidate.findings.length&&<details data-ro-allow><summary>{t('planning.findings',{n:candidate.findings.length})}</summary><ul>{candidate.findings.map(f=><li key={f.id}>{locale==='ko'?f.message:f.messageEn??f.message}</li>)}</ul></details>}
        {!candidate.feasible&&project.planning?.mode!=='delivery'&&<p className="hint">{t('planning.reviewApplication')}</p>}
        {!!candidate.resourceDelta.length&&<details data-ro-allow><summary>{t('planning.resourceDelta')}</summary><DataTable rows={candidate.resourceDelta} rowKey={r=>r.itemId} columns={[
          {key:'name',header:t('planning.resource'),render:r=>r.name},{key:'before',header:t('planning.before'),num:true,render:r=>`${fmtInt(r.before)} ${r.unit}`},{key:'after',header:t('planning.after'),num:true,render:r=>`${fmtInt(r.after)} ${r.unit}`},
        ]}/></details>}
        <button className="btn primary" disabled={readOnly||busy||stale||candidate.id==='current'||(!candidate.feasible&&project.planning?.mode==='delivery')} onClick={()=>{
          const cur=useApp.getState();
          if(cur.project!==result.project||cur.libraryVersion!==result.libraryVersion)return;
          update(d=>{d.equipment=structuredClone(candidate.project.equipment);d.catalogExtensions=structuredClone(candidate.project.catalogExtensions);});setSelection([]);
        }}>{t(candidate.feasible?'planning.applyCandidate':'planning.applyForReview')}</button>
      </div>}
    </>}
  </Section>;
}
