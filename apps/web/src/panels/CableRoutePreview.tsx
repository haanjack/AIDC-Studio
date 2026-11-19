import {RackCableDetail} from './RackCableDetail.tsx';
import {useMemo,useState,useRef,useEffect} from 'react';
import {cableConnectionView,instanceRect,findCatalogItem,projectFacilityPoint,resolveCatalog,type Project,type ProjectAnalysis,type CablePlanRow} from '@aidc/core';
import {useI18n} from '../i18n/index.ts';
export function CableRoutePreview({project,analysis,row,onShowPath}:{project:Project;analysis:ProjectAnalysis;row:CablePlanRow;onShowPath?:()=>void}){
 const {t,num}=useI18n(),[volume,setVolume]=useState(true);
 const ref=useRef<SVGSVGElement>(null),[width,setWidth]=useState(1000);
 useEffect(()=>{if(!ref.current)return;const observer=new ResizeObserver(([e])=>setWidth(e.contentRect.width));observer.observe(ref.current);return()=>observer.disconnect();},[]);
 const route=useMemo(()=>cableConnectionView(project,analysis,row),[project,analysis,row]);
 const at=(p:{x:number;y:number;z:number})=>volume?projectFacilityPoint(p.x,p.y,p.z,35,30):{x:p.x,y:p.y};
 const halls=project.halls.filter(h=>route.endpoints.some(e=>e.hall?.id===h.id));
 const corners=halls.flatMap(h=>[{x:h.origin.x,y:h.origin.y,z:0},{x:h.origin.x+h.width,y:h.origin.y,z:0},{x:h.origin.x+h.width,y:h.origin.y+h.depth,z:0},{x:h.origin.x,y:h.origin.y+h.depth,z:0}]);
 const all=[...corners,...route.segments.flatMap(s=>s.points)].map(at),x=all.length?Math.min(...all.map(p=>p.x)):0,y=all.length?Math.min(...all.map(p=>p.y)):0,w=all.length?Math.max(...all.map(p=>p.x))-x:40,d=all.length?Math.max(...all.map(p=>p.y))-y:20,pad=Math.max(w,d)*.04+1,scale=Math.max(.01,Math.min(width/(w+2*pad),340/(d+2*pad)));
 const pts=(ps:{x:number;y:number;z:number}[])=>ps.map(p=>{const q=at(p);return `${q.x},${q.y}`;}).join(' ');
 const type=resolveCatalog(project).cables.get(row.cableTypeId);
 return <section data-keyscope="cable-review" className="optical-route-preview" aria-label={t('cabling.optical.preview')}>
  <div className="cable-heading"><div><h3>{row.cableId}</h3><p className="hint">{type?.name??row.cableTypeId} · {row.speedGbps??type?.gbps??0} Gb/s · {num(row.lengthM,1)} m</p></div><div className="row wrap">{onShowPath&&<button className="btn primary sm" data-ro-allow onClick={onShowPath}>{t('cabling.showPath')}</button>}<button className="btn sm" data-ro-allow aria-pressed={volume} onClick={()=>setVolume(v=>!v)}>{t(volume?'facility.volume.plan':'facility.volume.volume')}</button></div></div>
  <svg ref={ref} width="100%" height="340" viewBox={`${x-pad} ${y-pad} ${w+2*pad} ${d+2*pad}`} role="img" aria-label={t('cabling.optical.preview')}>
   <rect x={x+w/2-width/(2*scale)} y={y+d/2-340/(2*scale)} width={width/scale} height={340/scale} fill="var(--bg-page)"/>
   {halls.map(h=><polygon key={h.id} points={pts([{x:h.origin.x,y:h.origin.y,z:0},{x:h.origin.x+h.width,y:h.origin.y,z:0},{x:h.origin.x+h.width,y:h.origin.y+h.depth,z:0},{x:h.origin.x,y:h.origin.y+h.depth,z:0}])} fill="var(--surface-2)" stroke="var(--border-strong)" strokeWidth={1/scale}/>)}
   {route.endpoints.map(({e,hall},i)=>{if(!e||!hall)return null;const item=findCatalogItem(e.catalogId);if(!item)return null;const r=instanceRect(e,item),x=r.x+hall.origin.x,y=r.y+hall.origin.y,z=e.elevation??0,h=item.dims.h,ps=[{x,y,z},{x:x+r.w,y,z},{x:x+r.w,y:y+r.d,z},{x,y:y+r.d,z},{x,y,z:z+h},{x:x+r.w,y,z:z+h},{x:x+r.w,y:y+r.d,z:z+h},{x,y:y+r.d,z:z+h}];return <g key={i}>{(volume?[[4,5,6,7],[1,2,6,5],[3,7,6,2]]:[[4,5,6,7]]).map((face,j)=><polygon key={j} points={pts(face.map(k=>ps[k]))} fill={['var(--surface-3)','var(--surface-1)','var(--bg-panel)'][j]} stroke="var(--text-muted)" strokeWidth={1/scale}/>)}</g>;})}
   {route.segments.map((s,i)=><polyline key={i} points={pts(s.points)} fill="none" stroke="var(--good)" strokeWidth={3/scale} strokeLinejoin="round" strokeLinecap="round" strokeDasharray={s.kind==='site'?`${6/scale} ${3/scale}`:undefined}/>)}
   {route.endpoints.map(({e,hall},i)=>{if(!e||!hall)return null;const item=findCatalogItem(e.catalogId),q=at({x:e.position.x+hall.origin.x,y:e.position.y+hall.origin.y,z:(e.elevation??0)+(item?.dims.h??2)});return <g key={i}><circle cx={q.x} cy={q.y} r={7/scale} fill="var(--accent)"/><text x={q.x} y={q.y} textAnchor="middle" dominantBaseline="central" fontSize={10/scale} fill="#fff">{i?'B':'A'}</text></g>;})}
  </svg>
  <div className="cable-route-ends">{route.endpoints.map(({endpoint,e,hall},i)=><div key={i}><strong>{i?'B':'A'} · {e?.tag??endpoint.equipmentId}</strong><span>{hall?.name??'—'} · {e?.meta?.suInstance?`SU ${e.meta.suInstance}`:t('workflow.layout.unassigned')} · {e?.networkRole??row.tier}</span><code>{endpoint.port}</code></div>)}</div>
  {route.skipped.length>0&&<p role="status" className="hint">{t('cabling.optical.incomplete')} ({route.skipped.join(', ')})</p>}
  <RackCableDetail key={row.connectionKey} project={project} analysis={analysis} row={row}/>
  <p className="hint">{t('cabling.optical.scope')}</p>
 </section>;
}
