import {useEffect,useRef,type ReactNode} from 'react';
import type {AccessPlacementImpact, Project} from '@aidc/core';
import {useApp} from '../store/appStore.ts';
import {findCatalogItem} from '@aidc/core';
import {useT} from '../i18n/index.ts';
import {Stat} from '../ui/controls.tsx';
import {useReadOnly} from '../ui/Collab.tsx';
import {useIssueText} from '../i18n/index.ts';
import { fmtNum } from '../app/format.ts';

export type LayoutReviewSection = 'compute'|'capacity'|'geometry'|'cooling'|'network'|'budget';
export interface LayoutReviewRow {id:LayoutReviewSection;label:string;value:string;detail?:string}

/** The draft is reviewed as data. A scene is shown only through an explicit preview action. */
export function LayoutReview({hall,rows,proposal,accessImpacts,applyBlocked,previewing,busy,onEdit,onCalculate,onPreview,onApply,onDiscard,children}: {
  hall:Project['halls'][number];rows:LayoutReviewRow[];proposal?:Project;previewing:boolean;busy:boolean;
  accessImpacts?: AccessPlacementImpact[];applyBlocked?:string;
  onEdit:(section:LayoutReviewSection)=>void;onCalculate:()=>void;onPreview:()=>void;onApply:()=>void;onDiscard:()=>void;children?:ReactNode;
}) {
  const t=useT();
  const readOnly=useReadOnly();
  const proposalHeading=useRef<HTMLHeadingElement>(null);
  useEffect(()=>{
    if(!proposal)return;
    proposalHeading.current?.focus({preventScroll:true});
    proposalHeading.current?.scrollIntoView({block:'start'});
  },[proposal]);
  const current=useApp(s=>s.project);
  const analysis=useApp(s=>s.analysis),issueText=useIssueText();
  const aisleChecks=analysis?.issues.filter(i=>i.id.startsWith('layout-aisle-')&&i.refs?.includes(hall.id))??[];
  const next=proposal?.halls.find(h=>h.id===hall.id);
  return <section className="layout-review" data-layout-review>
    <LayoutInstalledSummary hall={hall} />
    {aisleChecks.length>0&&<ul className="energy-alert" data-layout-aisle-checks>{aisleChecks.map(i=><li key={i.id}>{issueText.msg(i)}</li>)}</ul>}
    <div className="row wrap layout-review-actions">
      <h3 className="section-heading">{t('layout.review.draft')}</h3>
      <button className="btn sm" data-layout-preset onClick={()=>onEdit('compute')}>{t('layout.review.preset')}</button>
      {!next && <button className="btn workflow-primary" disabled={busy} onClick={onCalculate} data-layout-review-calculate>{t(busy?'layout.review.calculating':'layout.review.calculate')}</button>}
    </div>
    <div className="table-wrap"><table className="data layout-review-table"><thead><tr><th>{t('layout.review.section')}</th><th>{t('layout.review.configuration')}</th><th>{t('layout.review.edit')}</th></tr></thead><tbody>
      {rows.map(row=><tr key={row.id}><th scope="row">{row.label}</th><td>{row.value}{row.detail&&<small>{row.detail}</small>}</td><td><button className="btn ghost sm" onClick={()=>onEdit(row.id)} aria-label={t('layout.review.editSection',{section:row.label})}>{t('layout.review.edit')}</button></td></tr>)}
    </tbody></table></div>
    {next&&<section data-layout-proposal className="layout-proposal">
      <h3 ref={proposalHeading} tabIndex={-1}>{t('layout.review.ready')}</h3>
      <p>{t('layout.review.delta',{before:`${hall.width} × ${hall.depth}`,after:`${next.width} × ${next.depth}`,n:proposal!.equipment.filter(e=>e.hallId===hall.id).length})}</p>
      {applyBlocked&&<p className="energy-alert" role="alert">{applyBlocked}</p>}
      {!!accessImpacts?.length && <div className="energy-alert" role="alert" data-layout-access-impact>
        <strong>{t('layout.review.accessBlocked')}</strong>
        <ul>{accessImpacts.map(impact => <li key={impact.hallId}>{t('layout.review.accessImpact', {
          hall: current.halls.find(existing => existing.id === impact.hallId)?.name ?? impact.hallId,
          links: impact.lostLinks, groups: impact.newUnplacedGroups, runs: impact.newUnreachableRuns,
        })}</li>)}</ul>
      </div>}
      {children}
      <div className="section-actions" style={{ marginBlock: '7pt' }}>
        <button className="btn ghost" onClick={onDiscard}>{t('layout.review.discard')}</button>
        <button className="btn" onClick={onPreview} data-layout-proposal-preview>{t(previewing?'layout.review.closePreview':'layout.review.preview')}</button>
        <button className="btn primary" onClick={onApply} disabled={readOnly||busy||!!applyBlocked||!!accessImpacts?.length} data-layout-proposal-apply>{t('layout.review.apply')}</button>
      </div>
      {!applyBlocked&&!accessImpacts?.length&&!readOnly&&<p className="hint">{t('layout.review.unsaved')}</p>}
    </section>}

  </section>;
}

export function LayoutInstalledSummary({ hall }: { hall: Project['halls'][number] }) {
  const t = useT();
  const current = useApp(s => s.project);
  const installed=current.equipment.filter(e=>e.hallId===hall.id);
  const compute=installed.filter(e=>typeof e.meta?.computeSlot!=='string'&&(findCatalogItem(e.catalogId)?.compute?.gpus??0)>0);
  const accelerators=installed.filter(e=>typeof e.meta?.computeSlot==='string');
  const chips=accelerators.reduce((sum,e)=>sum+(findCatalogItem(e.catalogId)?.compute?.gpus??0),0);
  const gpus=compute.reduce((sum,e)=>sum+(findCatalogItem(e.catalogId)?.compute?.gpus??0),0);
  return <section className="workspace-summary" data-layout-installed>
    <h3>{t('layout.review.installed')}</h3>
    <div className="grid-4">
      <Stat label={t('layout.review.installedRacks')} value={fmtNum(compute.length)} />
      <Stat label="GPU" value={fmtNum(gpus)} />
      <Stat label={t('layout.review.installedEquipment')} value={fmtNum(installed.length)} />
      <Stat label={t('layout.review.installedArea')} value={`${hall.width} × ${hall.depth} m`} />
    </div>
    {accelerators.length>0&&<p className="hint" data-layout-accelerators>{t('workflow.su.companionCount',{racks:accelerators.length,chips:fmtNum(chips)})}</p>}
    {!installed.length&&<p className="hint">{t('layout.review.empty')}</p>}
  </section>;
}

export const LAYOUT_REVIEW_CSS=`
.layout-workspace-header{position:sticky;top:-12px;z-index:26;isolation:isolate;background:var(--bg-panel);padding:12px 0 8px;margin-top:-12px;border-bottom:1px solid var(--border);margin-bottom:16px}.layout-workspace-header>.tabs[role=tablist]{display:flex;flex-wrap:wrap;margin:0}.layout-workspace-nav{background:var(--bg-panel)}
.layout-workspace-nav:empty{display:none}
.layout-workspace-nav .tabs,.layout-section-nav{display:flex;flex-wrap:wrap;gap:4px}
.layout-section-nav{padding-top:8px}
.layout-review{max-width:1100px;margin:0 auto}.layout-review-table{table-layout:fixed}
.layout-review-table th,.layout-review-table td{overflow-wrap:anywhere}
.layout-review-table :is(th,td):last-child{text-align:end}
.layout-review-table th:first-child{width:22%}.layout-review-table th:last-child{width:80px}.layout-review-table small{display:block;color:var(--text-muted);margin-top:5px}
.layout-proposal{border-top:2px solid var(--accent,#3987e5);padding:12px 0;margin-top:20px}
.layout-proposal>h3,[data-layout-anchor],[data-layout-selected],[data-layout-add]{scroll-margin-top:125px}
.layout-workspace [hidden]{display:none!important}
@media(max-width:700px){
.layout-workspace-header{position:static}.layout-proposal>h3{scroll-margin-top:0}
.layout-review-table,.layout-review-table tbody{display:block}.layout-review-table thead{position:absolute;inline-size:1px;block-size:1px;overflow:hidden;clip-path:inset(50%)}
.layout-review-table tbody tr{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:var(--heading-space) var(--card-space);border-bottom:1px solid var(--border);padding:var(--table-header-block) var(--table-cell-inline)}
.layout-review-table tbody th,.layout-review-table tbody td{border:0;padding:0;width:auto!important}.layout-review-table tbody th{grid-column:1;grid-row:1;align-self:center}.layout-review-table td:nth-child(2){grid-column:1/-1;grid-row:2}.layout-review-table td:last-child{grid-column:2;grid-row:1}
}
`;
