import {useMemo,useState,useId,useEffect,useRef} from 'react';
import {buildFacilityView,projectFacilityPoint,regionOutline,type Project} from '@aidc/core';
import {useI18n} from '../i18n/index.ts';
import type {FacilityPlanGlyph} from './FacilityAssetPlan.tsx';
import {planStateColor} from './FacilityAssetPlan.tsx';

/** Interactive orthographic massing drawing. The stored placement envelope remains authoritative. */
export function FacilityVolumePlan({project,spaceId,focus,selectedAsset,glyphs,onSelect,angle:fixedAngle}:{project:Project;spaceId:string;focus:boolean;selectedAsset:string;glyphs:FacilityPlanGlyph[];onSelect:(id:string)=>void;angle?:number}){
 const {t}=useI18n(),id=useId(),[angle,setAngle]=useState(fixedAngle??35),[tilt,setTilt]=useState(30);
 const ref=useRef<SVGSVGElement>(null),[width,setWidth]=useState(1000);
 useEffect(()=>{if(!ref.current)return;const observer=new ResizeObserver(([e])=>setWidth(e.contentRect.width));observer.observe(ref.current);return()=>observer.disconnect();},[]);
 const scene=useMemo(()=>buildFacilityView(project,spaceId,focus),[project,spaceId,focus]);
 const geometry=useMemo(()=>{
  const at=(x:number,y:number,z=0)=>projectFacilityPoint(x,y,z,angle,tilt),poly=(ps:{x:number;y:number}[])=>ps.map(p=>`${p.x},${p.y}`).join(' ');
  const floor=scene.floors.map(f=>({spaceId:f.spaceId,points:poly([at(f.rect.x,f.rect.y),at(f.rect.x+f.rect.w,f.rect.y),at(f.rect.x+f.rect.w,f.rect.y+f.rect.d),at(f.rect.x,f.rect.y+f.rect.d)])}));
  const a=angle*Math.PI/180;
  const faces=scene.objects.flatMap(o=>{
   const r=o.rect,pts=[at(r.x,r.y,o.elevation),at(r.x+r.w,r.y,o.elevation),at(r.x+r.w,r.y+r.d,o.elevation),at(r.x,r.y+r.d,o.elevation),at(r.x,r.y,o.elevation+o.height),at(r.x+r.w,r.y,o.elevation+o.height),at(r.x+r.w,r.y+r.d,o.elevation+o.height),at(r.x,r.y+r.d,o.elevation+o.height)];
   const indices=[[4,5,6,7],Math.sin(a)>=0?[1,2,6,5]:[0,4,7,3],Math.cos(a)>=0?[3,7,6,2]:[0,1,5,4]];
   return indices.map((face,i)=>({object:o,points:poly(face.map(n=>pts[n])),depth:face.reduce((n,j)=>n+pts[j].depth,0)/4,shade:i}));
  }).sort((a,b)=>a.depth-b.depth);
  const bounds=scene.spaces.flatMap(s=>regionOutline(s).flatMap(p=>[at(p.x+s.origin.x,p.y+s.origin.y),at(p.x+s.origin.x,p.y+s.origin.y,s.clearHeight)]));
  const x=bounds.length?Math.min(...bounds.map(p=>p.x)):0,y=bounds.length?Math.min(...bounds.map(p=>p.y)):0,x1=bounds.length?Math.max(...bounds.map(p=>p.x)):40,y1=bounds.length?Math.max(...bounds.map(p=>p.y)):30;
  const pad=Math.max(x1-x,y1-y)*.04+.5;
  return {floor,faces,at,poly,x:x-pad,y:y-pad,w:x1-x+2*pad,d:y1-y+2*pad,vb:`${x-pad} ${y-pad} ${x1-x+2*pad} ${y1-y+2*pad}`};
 },[scene,angle,tilt]);
 const scale=Math.max(.01,Math.min(width/geometry.w,440/geometry.d));
 const glyphById=new Map(glyphs.map(g=>[g.assetId,g]));
 const turn=(by:number)=>setAngle(a=>(a+by+360)%360);
 return <div className="facility-volume-plan">
  <div className="row wrap facility-volume-controls" data-ro-allow>
   <button className="btn sm" onClick={()=>turn(-15)} aria-label={t('facility.volume.left')}>↶ 15°</button><button className="btn sm" onClick={()=>turn(15)} aria-label={t('facility.volume.right')}>↷ 15°</button>
   <label>{t('facility.volume.elevation')}<select value={tilt} onChange={e=>setTilt(Number(e.target.value))}>{[15,30,45,60].map(n=><option key={n} value={n}>{n}°</option>)}</select></label>
   <button className="btn sm" onClick={()=>{setAngle(35);setTilt(30);}}>{t('facility.volume.reset')}</button>
  </div>
  <p className="hint">{t('facility.volume.summary',{name:scene.spaces.find(s=>s.id===spaceId)?.name??'',height:scene.spaces.find(s=>s.id===spaceId)?.clearHeight??0,n:scene.objects.length})}</p>
  <svg ref={ref} width="100%" height="440" className="facility-volume-canvas" viewBox={geometry.vb} role="img" data-keyscope="facility-volume" aria-label={t('facility.volume.label')} aria-describedby={id} tabIndex={0} onKeyDown={e=>{if(e.ctrlKey||e.metaKey||e.altKey)return;if(['r','f'].includes(e.key.toLowerCase()))e.stopPropagation();if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();turn(e.key==='ArrowLeft'?-15:15);}if(e.key==='ArrowUp'||e.key==='ArrowDown'){e.preventDefault();setTilt(v=>Math.max(15,Math.min(60,v+(e.key==='ArrowUp'?15:-15))));}}}>
   <rect x={geometry.x+geometry.w/2-width/(2*scale)} y={geometry.y+geometry.d/2-440/(2*scale)} width={width/scale} height={440/scale} fill="var(--bg-page)"/>
   {geometry.floor.map((f,i)=><polygon key={i} points={f.points} fill={f.spaceId===spaceId?'var(--surface-2)':'var(--surface-1)'} stroke="var(--border-strong)" strokeWidth={1/scale}/>)}
   {geometry.faces.map((f,i)=>{const glyph=glyphById.get(f.object.id),selected=f.object.id===selectedAsset,color=f.object.invalid||glyph?.invalid?'var(--serious)':selected?'var(--accent)':glyph?planStateColor(glyph.state):'var(--text-muted)';return <polygon key={i} points={f.points} fill={selected?'var(--accent-soft)':['var(--surface-3)','var(--surface-2)','var(--bg-panel)'][f.shade]} stroke={color} strokeWidth={(selected?2:1)/scale} strokeDasharray={f.object.kind==='envelope'?`${5/scale} ${3/scale}`:undefined} onClick={()=>onSelect(f.object.id)} style={{cursor:'pointer'}}><title>{`${glyph?.name??f.object.name} · ${f.object.height} m · ${glyph?.status??''}`}</title></polygon>;})}
   {scene.spaces.map(s=>{const ring=regionOutline(s),bottom=ring.map(p=>geometry.at(p.x+s.origin.x,p.y+s.origin.y)),top=ring.map(p=>geometry.at(p.x+s.origin.x,p.y+s.origin.y,s.clearHeight)),label=geometry.at(s.origin.x+s.width/2,s.origin.y+s.depth/2,s.clearHeight),color=s.id===spaceId?'var(--accent)':'var(--border-strong)';return <g key={s.id} data-volume-space={s.id} fill="none" stroke={color} strokeWidth={1/scale}><title>{`${s.name} · ${s.clearHeight} m`}</title><polygon points={geometry.poly(top)} strokeDasharray={`${5/scale} ${4/scale}`}/>{top.map((p,i)=><line key={i} x1={bottom[i].x} y1={bottom[i].y} x2={p.x} y2={p.y}/>)}<text x={label.x} y={label.y} textAnchor="middle" fill="var(--text-primary)" stroke="var(--bg-page)" strokeWidth={3/scale} paintOrder="stroke" fontSize={12/scale}>{s.name}</text></g>;})}
   {scene.spaces.filter(s=>s.id===spaceId).map(s=>{const p=geometry.at(s.origin.x,s.origin.y),q=geometry.at(s.origin.x,s.origin.y,s.clearHeight);return <line key={s.id} x1={p.x} y1={p.y} x2={q.x} y2={q.y} stroke="var(--accent)" strokeWidth={1/scale} strokeDasharray={`${4/scale} ${4/scale}`}><title>{`${s.name} · ${s.clearHeight} m`}</title></line>;})}
  </svg>
  <p className="hint" id={id}>{t('facility.volume.hint')}{scene.skipped>0?` · ${t('facility.volume.skipped',{n:scene.skipped})}`:''}</p>
 </div>;
}
