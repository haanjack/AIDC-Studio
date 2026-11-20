import type {ReactNode} from 'react';
import type {Project} from '@aidc/core';
import {useApp} from '../store/appStore.ts';
import {findCatalogItem} from '@aidc/core';
import {useT} from '../i18n/index.ts';
import {useHallDialog} from '../ui/HallMenu.tsx';
import {useReadOnly} from '../ui/Collab.tsx';
import {useIssueText} from '../i18n/index.ts';

export type LayoutReviewSection = 'compute'|'capacity'|'geometry'|'cooling'|'network'|'budget';
export interface LayoutReviewRow {id:LayoutReviewSection;label:string;value:string;detail?:string}

/** The draft is reviewed as data. A scene is shown only through an explicit preview action. */
export function LayoutReview({hall,rows,proposal,previewing,busy,onEdit,onCalculate,onPrepare,onPreview,onApply,onDiscard,children}: {
  hall:Project['halls'][number];rows:LayoutReviewRow[];proposal?:Project;previewing:boolean;busy:boolean;
  onEdit:(section:LayoutReviewSection)=>void;onCalculate:()=>void;onPrepare:()=>void;onPreview:()=>void;onApply:()=>void;onDiscard:()=>void;children?:ReactNode;
}) {
  const t=useT();
  const openHallDialog=useHallDialog(s=>s.open);
  const readOnly=useReadOnly();
  const current=useApp(s=>s.project);
  const analysis=useApp(s=>s.analysis),issueText=useIssueText();
  const aisleChecks=analysis?.issues.filter(i=>i.id.startsWith('layout-aisle-')&&i.refs?.includes(hall.id))??[];
  const installed=current.equipment.filter(e=>e.hallId===hall.id);
  const compute=installed.filter(e=>typeof e.meta?.computeSlot!=='string'&&(findCatalogItem(e.catalogId)?.compute?.gpus??0)>0);
  const accelerators=installed.filter(e=>typeof e.meta?.computeSlot==='string');
  const chips=accelerators.reduce((sum,e)=>sum+(findCatalogItem(e.catalogId)?.compute?.gpus??0),0);
  const gpus=compute.reduce((sum,e)=>sum+(findCatalogItem(e.catalogId)?.compute?.gpus??0),0);
  const next=proposal?.halls.find(h=>h.id===hall.id);
  return <section className="layout-review" data-layout-review>
    <header className="layout-review-header">
      <div><h2>{t('layout.review.title')}</h2><div className="layout-review-identity"><span>{t('halls.field.name')}</span><strong data-layout-hall-name>{hall.name}</strong></div></div>
      <button type="button" className="btn sm" data-layout-hall-rename disabled={readOnly || previewing || busy} onClick={()=>openHallDialog({kind:'rename',hallId:hall.id})}>{t('halls.rename.title')}</button>
    </header>
    <section className="layout-installed" data-layout-installed>
      <h3>{t('layout.review.installed')}</h3>
      <p>{t('layout.review.actual',{racks:compute.length,gpus:gpus.toLocaleString(),equipment:installed.length,width:hall.width,depth:hall.depth})}</p>
      {accelerators.length>0&&<p className="hint" data-layout-accelerators>{t('workflow.su.companionCount',{racks:accelerators.length,chips:chips.toLocaleString()})}</p>}
      {!installed.length&&<p className="hint">{t('layout.review.empty')}</p>}
    </section>
    {aisleChecks.length>0&&<ul className="energy-alert" data-layout-aisle-checks>{aisleChecks.map(i=><li key={i.id}>{issueText.msg(i)}</li>)}</ul>}
    <div className="row wrap" style={{justifyContent:'space-between',marginTop:20}}><h3>{t('layout.review.draft')}</h3><button className="btn sm" data-layout-preset onClick={()=>onEdit('compute')}>{t('layout.review.preset')}</button></div>
    <p className="hint">{t('layout.review.hint')}</p>
    <table className="layout-review-table"><thead><tr><th>{t('layout.review.section')}</th><th>{t('layout.review.configuration')}</th><th>{t('layout.review.edit')}</th></tr></thead><tbody>
      {rows.map(row=><tr key={row.id}><th scope="row">{row.label}</th><td>{row.value}{row.detail&&<small>{row.detail}</small>}</td><td><button className="btn ghost sm" onClick={()=>onEdit(row.id)} aria-label={t('layout.review.editSection',{section:row.label})}>{t('layout.review.edit')}</button></td></tr>)}
    </tbody></table>
    {next&&<section data-layout-proposal className="layout-proposal">
      <h3>{t('layout.review.ready')}</h3>
      <p>{t('layout.review.delta',{before:`${hall.width} × ${hall.depth}`,after:`${next.width} × ${next.depth}`,n:proposal!.equipment.filter(e=>e.hallId===hall.id).length})}</p>
      {children}
      <div className="row wrap"><button className="btn" onClick={onPreview} data-layout-proposal-preview>{t(previewing?'layout.review.closePreview':'layout.review.preview')}</button><button className="btn primary" onClick={onApply} data-layout-proposal-apply>{t('layout.review.apply')}</button><button className="btn ghost" onClick={onDiscard}>{t('layout.review.discard')}</button></div>
    </section>}
    <div className="row wrap" style={{marginTop:16}}><button className="btn primary" disabled={busy} onClick={onCalculate} data-layout-review-calculate>{t(busy?'layout.review.calculating':'layout.review.calculate')}</button><button className="btn" disabled={busy} onClick={onPrepare} data-layout-prepare>{t('layout.review.prepare')}</button><span className="hint">{t('layout.review.unsaved')}</span></div>
  </section>;
}

export const LAYOUT_REVIEW_CSS=`
.layout-workspace-header{position:sticky;top:-12px;z-index:26;isolation:isolate;background:var(--bg-panel);padding:12px 0 8px;margin-top:-12px;border-bottom:1px solid var(--border);margin-bottom:16px}.layout-workspace-header>.tabs[role=tablist]{display:flex;flex-wrap:wrap;margin:0}.layout-workspace-nav{background:var(--bg-panel)}
.layout-workspace-nav:empty{display:none}
.layout-workspace-nav .tabs,.layout-section-nav{display:flex;flex-wrap:wrap;gap:4px}
.layout-section-nav{padding-top:8px}
.layout-review{max-width:1100px;margin:0 auto}.layout-review h2{margin:0 0 10px}.layout-review-header{display:flex;align-items:center;justify-content:space-between;gap:16px;margin:12px 0}.layout-review-header>div{min-width:0}.layout-review-identity{display:flex;align-items:baseline;gap:12px;overflow-wrap:anywhere}.layout-review-identity>span{color:var(--text-muted);font-size:12px;flex-shrink:0}.layout-review-identity>strong{font-weight:600;min-width:0}.layout-review-header>button{flex-shrink:0}.layout-review-table{width:100%;border-collapse:collapse;table-layout:fixed;margin:20px 0}
.layout-review-table th,.layout-review-table td{padding:12px;text-align:left;border-bottom:1px solid var(--surface-3,#30373c);vertical-align:top;overflow-wrap:anywhere}
.layout-review-table th:first-child{width:22%}.layout-review-table th:last-child{width:80px}.layout-review-table small{display:block;color:var(--text-muted);margin-top:5px}
.layout-proposal{border-top:2px solid var(--accent,#3987e5);padding:12px 0;margin-top:20px}
[data-layout-anchor],[data-layout-selected],[data-layout-add]{scroll-margin-top:125px}
.layout-workspace [hidden]{display:none!important}
@media(max-width:700px){
.layout-review-header{align-items:flex-start;flex-wrap:wrap}.layout-review-identity{flex-wrap:wrap;gap:4px 12px}.layout-workspace-header{position:static}
.layout-review-table,.layout-review-table tbody{display:block}.layout-review-table thead{display:none}
.layout-review-table tbody tr{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px 12px;border-bottom:1px solid var(--surface-3);padding:12px 0}
.layout-review-table tbody th,.layout-review-table tbody td{border:0;padding:0;width:auto!important}.layout-review-table tbody th{grid-column:1;grid-row:1;align-self:center}.layout-review-table td:nth-child(2){grid-column:1/-1;grid-row:2}.layout-review-table td:last-child{grid-column:2;grid-row:1}
.layout-review-header>button,.layout-review-table .btn{min-height:44px}
}
`;
