import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { regionContainsPoint, regionOutline, type FacilitySpace, type Rect, type Vec2 } from '@aidc/core';

export type PlanState = 'exception' | 'stale' | 'fresh' | 'within' | 'missing';
export interface FacilityPlanGlyph {
  assetId: string; spaceId: string; name: string; shortName: string; rect: Rect;
  state: PlanState; status: string; planning: boolean; invalid?: boolean; draft?: boolean;
}
export interface FacilityPlanTarget { spaceId: string; point: Vec2 }
export const planStateColor = (state: PlanState) => ({ exception: 'var(--serious)', stale: 'var(--warning)', fresh: 'var(--accent)', within: 'var(--good)', missing: 'var(--text-muted)' })[state];

/** Shared plan rendering: persisted design envelopes, real hall rack footprints and explicitly selected observations. */
export function FacilityAssetPlan({ spaces, glyphs, selectedSpace, selectedAsset, focus, label, editing, onSpace, onAsset, onLocate, onHover, onDrop, onKeyDown, width: fixedWidth }: {
  spaces: FacilitySpace[]; glyphs: FacilityPlanGlyph[]; selectedSpace: string; selectedAsset: string; focus: boolean;
  label: string; editing: boolean; onSpace?: (id: string) => void; onAsset?: (id: string) => void; onLocate?: (point: Vec2, spaceId: string) => void; width?: number;
  onHover?: (target: FacilityPlanTarget | null) => void; onDrop?: (payload: string, target: FacilityPlanTarget) => void; onKeyDown?: (e: KeyboardEvent<SVGSVGElement>) => void;
}) {
  const ref = useRef<SVGSVGElement>(null), id = useId().replace(/:/g, ''), [width, setWidth] = useState(fixedWidth ?? 1000), [height, setHeight] = useState(440);
  useEffect(() => { if (fixedWidth || !ref.current) return; const observer = new ResizeObserver(([e]) => { setWidth(Math.max(260, e.contentRect.width)); setHeight(Math.max(200, e.contentRect.height)); }); observer.observe(ref.current); return () => observer.disconnect(); }, [fixedWidth]);
  useEffect(() => { if (editing) ref.current?.focus(); }, [editing]);
  const room = spaces.find(s => s.id === selectedSpace), floor = spaces.filter(s => s.building === room?.building && s.level === room?.level), frame = focus && room ? [room] : floor;
  const minX = frame.length ? Math.min(...frame.map(s => s.origin.x)) : 0, minY = frame.length ? Math.min(...frame.map(s => s.origin.y)) : 0;
  const maxX = frame.length ? Math.max(...frame.map(s => s.origin.x + s.width)) : 40, maxY = frame.length ? Math.max(...frame.map(s => s.origin.y + s.depth)) : 30;
  const pad = Math.max(maxX - minX, maxY - minY) * .04 + 1, w = maxX - minX + 2 * pad, d = maxY - minY + 2 * pad;
  const scale = Math.max(.01, Math.min(width / w, height / d));
  const background={x:(minX+maxX)/2-width/(2*scale),y:(minY+maxY)/2-height/(2*scale),width:width/scale,height:height/scale};
  const visibleGlyphs=glyphs.filter(g=>frame.some(s=>s.id===g.spaceId)&&Object.values(g.rect).every(Number.isFinite));
  const focusAsset=visibleGlyphs.some(g=>g.assetId===selectedAsset)?selectedAsset:visibleGlyphs[0]?.assetId;
  const targetAt=(clientX:number,clientY:number):FacilityPlanTarget|null=>{
    const svg=ref.current,matrix=svg?.getScreenCTM();if(!svg||!matrix||!room)return null;
    const pt=svg.createSVGPoint();pt.x=clientX;pt.y=clientY;const p=pt.matrixTransform(matrix.inverse());
    const hit=frame.find(s=>regionContainsPoint(s,{x:p.x-s.origin.x,y:p.y-s.origin.y}))??room;
    return {spaceId:hit.id,point:{x:Math.round((p.x-hit.origin.x)*10)/10,y:Math.round((p.y-hit.origin.y)*10)/10}};
  };
  return <svg ref={ref} className={`facility-asset-plan ${editing ? 'locating' : ''}`} width="100%" height={height} viewBox={`${minX - pad} ${minY - pad} ${w} ${d}`} role="group" aria-label={label} tabIndex={editing?0:-1}
    onPointerMove={e=>{if(editing)onHover?.(targetAt(e.clientX,e.clientY));}} onPointerLeave={()=>onHover?.(null)} onKeyDown={onKeyDown}
    onDragOver={e=>{if(!onDrop||!e.dataTransfer.types.includes('application/x-aidc-equipment'))return;e.preventDefault();e.dataTransfer.dropEffect='copy';onHover?.(targetAt(e.clientX,e.clientY));}}
    onDrop={e=>{if(!onDrop||!e.dataTransfer.types.includes('application/x-aidc-equipment'))return;e.preventDefault();const target=targetAt(e.clientX,e.clientY);if(target)onDrop(e.dataTransfer.getData('application/x-aidc-equipment'),target);}}
    onClick={e=>{if(!editing)return;const target=targetAt(e.clientX,e.clientY);if(target){e.currentTarget.focus();onLocate?.(target.point,target.spaceId);}}}>
    <defs><pattern id={`${id}-grid`} width="1" height="1" patternUnits="userSpaceOnUse"><path d="M 1 0 L 0 0 0 1" fill="none" stroke="var(--grid)" strokeWidth={.5 / scale} /></pattern></defs>
    <rect {...background} fill="var(--bg-page)" />
    <rect {...background} fill={`url(#${id}-grid)`} />
    {frame.map(s => <g key={s.id} transform={`translate(${s.origin.x},${s.origin.y})`}>
      <path d={[regionOutline(s), ...(s.holes ?? [])].map(r => `M ${r.map(p => `${p.x} ${p.y}`).join(' L ')} Z`).join(' ')} fillRule="evenodd" fill={s.hallId ? 'var(--surface-1)' : 'var(--surface-2)'} stroke={s.id === selectedSpace ? 'var(--accent)' : 'var(--border-strong)'} strokeWidth={(s.id === selectedSpace ? 2 : 1) / scale} onClick={e => { if (!editing) { e.stopPropagation(); onSpace?.(s.id); } }} />
      <text x={.2} y={-6 / scale} fontSize={11 / scale} fill="var(--text-secondary)" pointerEvents="none">{s.name.length > Math.max(10, s.width * scale / 6) ? s.name.slice(0, Math.max(8, Math.floor(s.width * scale / 6) - 2)) + '…' : s.name}</text>
    </g>)}
    {visibleGlyphs.map((g,index) => {
      const s = frame.find(s => s.id === g.spaceId); if (!s || !Object.values(g.rect).every(Number.isFinite)) return null;
      const selected = g.assetId === selectedAsset, color = g.invalid ? 'var(--serious)' : planStateColor(g.state), columns = Math.floor((g.rect.w * scale - 8) / 6);
      const short = g.shortName.length <= columns ? g.shortName : columns > 3 ? g.shortName.slice(0, columns - 1) + '…' : '';
      return <g key={g.assetId} data-facility-glyph opacity={g.draft ? .7 : 1} transform={`translate(${s.origin.x + g.rect.x},${s.origin.y + g.rect.y})`} role="button" tabIndex={editing || g.assetId!==focusAsset ? -1 : 0} aria-pressed={selected} aria-label={`${g.name} · ${g.status}`} onClick={e => { if (!editing) { e.stopPropagation(); onAsset?.(g.assetId); } }} onKeyDown={e => {
        if(editing)return;
        if(e.key==='Enter'||e.key===' '){e.preventDefault();onAsset?.(g.assetId);return;}
        let next=index;
        if(e.key==='ArrowRight'||e.key==='ArrowDown')next=(index+1)%visibleGlyphs.length;
        else if(e.key==='ArrowLeft'||e.key==='ArrowUp')next=(index+visibleGlyphs.length-1)%visibleGlyphs.length;
        else if(e.key==='Home')next=0;else if(e.key==='End')next=visibleGlyphs.length-1;else return;
        e.preventDefault();e.stopPropagation();onAsset?.(visibleGlyphs[next].assetId);e.currentTarget.ownerSVGElement?.querySelectorAll<SVGGElement>('[data-facility-glyph]')[next]?.focus();
      }} style={{ cursor: editing ? 'crosshair' : 'pointer' }}>
        <title>{`${g.name} · ${g.status}`}</title>
        <rect width={g.rect.w} height={g.rect.d} rx={.07} fill={selected || g.draft ? 'var(--accent-soft)' : 'var(--bg-panel)'} stroke={selected ? 'var(--accent)' : color} strokeWidth={(selected ? 2.5 : 1.3) / scale} strokeDasharray={g.planning ? `${5 / scale} ${2 / scale}` : undefined} />
        <rect width={Math.min(g.rect.w, 4 / scale)} height={g.rect.d} fill={color} pointerEvents="none" />
        {short && g.rect.d * scale > 18 && <text x={g.rect.w / 2} y={g.rect.d / 2} dominantBaseline="middle" textAnchor="middle" fontSize={11 / scale} fill="var(--text-primary)" pointerEvents="none">{short}</text>}
      </g>;
    })}
    <text x={minX - pad + 8 / scale} y={maxY + pad - 10 / scale} fill="var(--text-muted)" fontSize={11 / scale}>1 m</text>
    <path d={`M ${minX - pad + 8 / scale} ${maxY + pad - 18 / scale} h 1`} stroke="var(--text-muted)" strokeWidth={2 / scale} />
  </svg>;
}
