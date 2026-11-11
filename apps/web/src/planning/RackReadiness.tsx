import {useMemo} from 'react';
import {analyzeReadiness} from '@aidc/core';
import {useApp} from '../store/appStore.ts';
import {useT} from '../i18n/index.ts';
import {DataTable,StatusLabel} from '../ui/controls.tsx';

export function RackReadiness() {
  const project=useApp(s=>s.project),analysis=useApp(s=>s.analysis),locale=useApp(s=>s.uiLocale),setSelection=useApp(s=>s.setSelection),t=useT();
  const report=useMemo(()=>analysis?analyzeReadiness(project,analysis):null,[project,analysis]);
  if(!report||report.mode==='reference')return null;
  return <details className="planning-rack-readiness" data-ro-allow><summary>{t('planning.rackReadiness')} · {report.date}</summary>
    <DataTable rows={report.racks} rowKey={r=>r.id} columns={[
      {key:'rack',header:t('planning.racks'),render:r=><button className="btn ghost sm" onClick={()=>setSelection([r.id])}>{r.tag}</button>},
      {key:'gpu',header:'GPU',num:true,render:r=>r.gpus},
      {key:'installed',header:t('planning.installed'),render:r=>t(r.installed?'planning.yes':'planning.no')},
      {key:'ready',header:t('planning.check'),render:r=><StatusLabel severity={r.serviceable?'good':'warning'}>{t(r.serviceable?'planning.ready':'planning.blocked')}</StatusLabel>},
      {key:'reason',header:t('planning.reason'),render:r=>[...new Set(r.blockers.map(b=>{
        const [kind,...parts]=b.split(':'),id=parts.join(':');
        if(kind==='design'){const issue=analysis?.issues.find(i=>i.id===id);if(issue)return locale==='ko'?issue.message:issue.messageEn??issue.message;}
        if(kind==='group')return `${t('planning.block.group')}: ${report.groups.find(g=>g.group.id===id)?.group.name??id}`;
        return t('planning.block.'+kind);
      }))].join(' · ')||'—'},
    ]}/>
  </details>;
}
