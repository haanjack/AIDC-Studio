import {useEffect,useMemo,useRef,useState} from 'react';
import {rackDeviceKind,rackDeviceIdentity,type CatalogItem,type RackSlot,type RackSlotMap,type rackDeviceLayout} from '@aidc/core';
import {useI18n} from '../i18n/index.ts';
import {rackTreeRows,rackTreeAction} from './rackTree.ts';

type Layout=ReturnType<typeof rackDeviceLayout>;
export function RackDeviceTree({rackId,tag,slots,unit,selected,onSelect,layout,item}:{rackId:string;tag:string;slots:RackSlot[];unit:'U'|'OU';selected?:RackSlot;onSelect:(unit?:number)=>void;layout:Layout;item:CatalogItem}){
 const {t}=useI18n(),[expanded,setExpanded]=useState(()=>new Set(['rack','group:server','group:network',...(selected?['group:'+rackDeviceKind(selected)]:[])])),[focused,setFocused]=useState(selected?rackDeviceIdentity(rackId,selected).key:'rack');
 const refs=useRef(new Map<string,HTMLButtonElement>()),rows=useMemo(()=>rackTreeRows(rackId,slots,expanded),[rackId,slots,expanded]),selectedId=selected?rackDeviceIdentity(rackId,selected).key:'rack';
 const toggle=(id:string)=>setExpanded(before=>{const next=new Set(before);next.has(id)?next.delete(id):next.add(id);return next;});
 useEffect(()=>{if(!rows.some(row=>row.id===focused))setFocused(rows.some(r=>r.id===selectedId)?selectedId:'rack');},[rows,focused,selectedId]);
 const choose=(u?:number)=>{onSelect(u);if(u!==undefined){const slot=slots.find(s=>s.uStart===u);if(slot){setExpanded(before=>new Set([...before,'rack','group:'+rackDeviceKind(slot)]));setFocused(rackDeviceIdentity(rackId,slot).key);}}else setFocused('rack');};
 return <details className="rack-explorer" open><summary>{t('inspector.structure')} <span>{slots.length}</span></summary>
  <div className="rack-explorer-grid"><div className="rack-resource-tree" role="tree" aria-label={t('inspector.structure')}>
   {rows.map(row=><button type="button" role="treeitem" key={row.id} ref={node=>{if(node)refs.current.set(row.id,node);else refs.current.delete(row.id);}} aria-level={row.level} aria-posinset={row.position} aria-setsize={row.size} aria-expanded={row.kind==='device'?undefined:expanded.has(row.id)} aria-selected={row.kind==='group'?undefined:row.id===selectedId} tabIndex={row.id===focused?0:-1} style={{paddingLeft:6+(row.level-1)*12}} onFocus={()=>setFocused(row.id)} onClick={()=>{setFocused(row.id);row.kind==='group'?toggle(row.id):choose(row.slot?.uStart);}} onKeyDown={event=>{const action=rackTreeAction(rows,row.id,event.key,expanded);if(!action)return;event.preventDefault();event.stopPropagation();if(action.toggle!==undefined)toggle(action.toggle);if('select'in action)choose(action.select??undefined);if(action.focus!==undefined){setFocused(action.focus);refs.current.get(action.focus)?.focus();}}}>
    <span className="rack-tree-branch" aria-hidden>{row.kind==='device'?'└':expanded.has(row.id)?'▾':'▸'}</span><span>{row.kind==='rack'?tag:row.kind==='group'?t(`inspector.group.${row.group}`):row.slot?.label}{row.slot&&<small>{row.slot.uStart}–{row.slot.uEnd} {unit}</small>}</span>
   </button>)}
  </div><RackDeviceElevation layout={layout} item={item} selected={selected} onSelect={choose} unit={unit}/></div>
  <p className="hint">{t('inspector.treeHint')}</p>
 </details>;
}
export function RackDeviceElevation({layout,item,selected,onSelect,unit}:{layout:Layout;item:CatalogItem;selected?:RackSlot;onSelect:(unit?:number)=>void;unit:'U'|'OU'}){
 const {t}=useI18n(),h=260,top=12,bottom=16,scale=(h-top-bottom)/item.dims.h,x=26,w=86;
 const available=new Set(layout.devices.filter(d=>!['blank','reserved','stiffener','cable-manager'].includes(d.slot.category)).map(d=>d.slot.uStart));
 return <svg className="rack-device-elevation" viewBox="0 0 140 260" role="group" aria-label={t('inspector.elevation')}>
  <rect x={x-4} y={top} width={w+8} height={item.dims.h*scale} fill="var(--bg-page)" stroke="var(--border-strong)"/>
  {layout.devices.map(device=>{const s=device.slot,y=top+(item.dims.h-device.baseM-device.heightM)*scale,height=Math.max(1,device.heightM*scale-1),active=s===selected,selectable=available.has(s.uStart);return <g key={device.key} role={selectable?'button':undefined} aria-label={`${s.label} · ${s.uStart}–${s.uEnd} ${unit}`} aria-pressed={selectable?active:undefined} tabIndex={selectable?0:undefined} onClick={()=>{if(selectable)onSelect(s.uStart);}} onKeyDown={event=>{if(selectable&&(event.key==='Enter'||event.key===' ')){event.preventDefault();event.stopPropagation();onSelect(s.uStart);}}} data-selected={active||undefined} data-kind={device.kind}>
   <title>{`${s.model} · ${s.uStart}–${s.uEnd} ${unit}`}</title><rect x={x} y={y+.5} width={w} height={height} fill={active?'var(--accent-soft)':selectable?'var(--surface-2)':'var(--bg-page)'} stroke={active?'var(--accent)':'var(--border)'} strokeWidth={active?2:1}/>
   {height>=9&&<><text x={x-5} y={y+height/2+3} textAnchor="end">{s.uStart}</text><text x={x+5} y={y+height/2+3} fill="var(--text-secondary)">{s.label}</text></>}
   {selectable&&height>=12&&<path d={`M${x+w-10} ${y+3}v${Math.max(4,height-6)}`} stroke="var(--text-muted)"/>}
  </g>;})}<text x="70" y="257" textAnchor="middle">{layout.frame.fitsHeight?`${layout.frame.pitchM*1000} mm / ${unit}`:t('inspector.rackHeightInvalidShort')}</text>
 </svg>;
}
