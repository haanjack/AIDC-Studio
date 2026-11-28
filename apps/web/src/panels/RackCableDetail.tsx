import {useMemo} from 'react';
import {rackCableEnds,type CablePlanRow,type Project,type ProjectAnalysis} from '@aidc/core';
import {useI18n} from '../i18n/index.ts';
export function RackCableDetail({project,analysis,row}:{project:Project;analysis:ProjectAnalysis;row:CablePlanRow}){
 const {t}=useI18n(),ends=useMemo(()=>rackCableEnds(project,analysis,row),[project,analysis,row]);
 return <details className="rack-cable-detail"><summary>{t('cabling.rack.title')}</summary>
  <div className="rack-cable-pair">{ends.map(end=>{
   const total=end.map?.totalU??48,unit=end.map?.unit??'U',x=55,y=24,w=230,h=420,at=(u:number)=>y+h-(u-1)/total*h,selected=end.slot;
   const py=selected?at(selected.uStart+selected.units/2):undefined;
   return <div key={end.side}><strong>{end.side} · {end.rack?.tag??end.endpoint.equipmentId}</strong>
    {end.map&&<svg width="100%" height="470" viewBox="0 0 360 470" role="img" aria-label={`${end.side} · ${t('cabling.rack.title')} · ${end.endpoint.port}`}>
     <rect width="360" height="470" fill="var(--bg-panel)"/>
     <rect x={x} y={y} width={w} height={h} fill="var(--bg-page)" stroke="var(--border-strong)"/>
     {end.map?.slots.map((slot,i)=>{const top=at(slot.uEnd+1),height=slot.units/total*h,active=selected===slot;return <g key={i}><title>{`${slot.label} · ${slot.model} · ${slot.uStart}–${slot.uEnd} ${unit} · ${t(`catalog.source.${slot.source}`)}`}</title>
      <rect x={x+5} y={top+1} width={w-10} height={Math.max(1,height-2)} fill={active?'var(--accent-soft)':slot.category==='blank'?'var(--bg-page)':'var(--surface-2)'} stroke={active?'var(--accent)':'var(--border)'} strokeWidth={active?2:1}/>
      {height>=16&&<text x={x+12} y={top+height/2} dominantBaseline="middle" fontSize="11" fill="var(--text-secondary)">{slot.label} · {slot.uStart}{slot.uEnd!==slot.uStart?`–${slot.uEnd}`:''} {unit}</text>}
     </g>;})}
     {[1,...Array.from({length:Math.floor(total/8)},(_,i)=>(i+1)*8)].map(u=><text key={u} x="48" y={at(u)-4} textAnchor="end" fontSize="10" fill="var(--text-muted)">{u}</text>)}
     {py!==undefined&&<><polyline points={`${x+w-12},${py} ${x+w+30},${py} ${x+w+30},10`} fill="none" stroke="var(--good)" strokeWidth="3" strokeLinejoin="round"/><circle cx={x+w-12} cy={py} r="5" fill="var(--good)"/><path d={`M ${x+w+24} 16 l 6 -6 6 6`} fill="none" stroke="var(--good)" strokeWidth="2"/></>}
    </svg>}
    <code>{end.endpoint.port}</code><p className="hint">{selected?`${selected.label} · ${selected.model} · ${selected.uStart}–${selected.uEnd} ${unit} · ${t(`catalog.source.${selected.source}`)}`:end.marker?end.endpoint.port:t('cabling.rack.unknown')}</p>
    {end.marker&&<p>{t('cabling.map.'+end.marker.status)} · {Object.values(end.marker.position).map(n=>n.toFixed(3)).join(', ')} m {end.marker.source}</p>}
    {end.binding&&<p>{end.binding.record.cage} · {end.binding.record.partNumber} · {end.binding.branch}/{end.binding.record.branchCount} · {end.binding.record.source}</p>}
   </div>;
  })}</div><p className="hint">{t('cabling.rack.scope')}</p>
 </details>;
}
