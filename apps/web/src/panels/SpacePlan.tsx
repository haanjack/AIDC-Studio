import { useEffect, useId, useRef, useState, type DragEvent, type KeyboardEvent } from 'react';
import { closeSpaceSketch, regionArea, regionOutline, type FacilitySpace, type Vec2 } from '@aidc/core';

export interface SpacePlanProps {
  plot?:{x:number;y:number;widthM:number;depthM:number};
  spaces: FacilitySpace[]; selected: string; focus: boolean; label: string;
  drawing?: boolean; placing?: boolean; cursor?: Vec2 | null; ghost?: FacilitySpace | null; ghostInvalid?: boolean;
  snap?: number; width?: number; placementPadding?: number;
  onPoint?: (p: Vec2) => void; onCursor?: (p: Vec2 | null) => void; onSelect?: (id: string) => void;
  onDrop?: (kind: string, p: Vec2) => void; onKeyDown?: (e: KeyboardEvent<SVGSVGElement>) => void;
}
const ringPath = (s: FacilitySpace) => [regionOutline(s), ...(s.holes ?? [])].map(r => `M ${r.map(p => `${p.x} ${p.y}`).join(' L ')} Z`).join(' ');
/** The visible drawing guide and click handler use the same site coordinate contract. */
export function SpacePlan({ spaces, selected, focus, label, drawing, placing, cursor, ghost, ghostInvalid, snap = .5, width: fixedWidth, placementPadding = 20, onPoint, onCursor, onSelect, onDrop, onKeyDown,plot }: SpacePlanProps) {
  const ref = useRef<SVGSVGElement>(null), id = useId().replace(/:/g, ''), [size, setSize] = useState({ width: fixedWidth ?? 1000, height: 440 });
  useEffect(() => { if (fixedWidth || !ref.current) return; const observer = new ResizeObserver(([e]) => setSize({ width: e.contentRect.width, height: e.contentRect.height })); observer.observe(ref.current); return () => observer.disconnect(); }, [fixedWidth]);
  useEffect(() => { if (drawing || placing) ref.current?.focus(); }, [drawing, placing]);
  const room = spaces.find(s => s.id === selected), floor = spaces.filter(s => s.building === room?.building && s.level === room?.level), frame = focus && room && !placing ? [room] : floor;
  const bounds = plot&&!focus?{x:plot.x,y:plot.y,x1:plot.x+plot.widthM,y1:plot.y+plot.depthM}:frame.length ? { x: Math.min(...frame.map(s => s.origin.x)), y: Math.min(...frame.map(s => s.origin.y)), x1: Math.max(...frame.map(s => s.origin.x + s.width)), y1: Math.max(...frame.map(s => s.origin.y + s.depth)) } : { x: 0, y: 0, x1: 40, y1: 30 };
  const pad = placing ? placementPadding : Math.max(bounds.x1 - bounds.x, bounds.y1 - bounds.y) * .05 + 1;
  const vb = { x: bounds.x - pad, y: bounds.y - pad, w: bounds.x1 - bounds.x + pad * 2, d: bounds.y1 - bounds.y + pad * 2 };
  const scale = Math.max(.01, Math.min(size.width / vb.w, size.height / vb.d)), background = { x: (bounds.x + bounds.x1) / 2 - size.width / (2 * scale), y: (bounds.y + bounds.y1) / 2 - size.height / (2 * scale), width: size.width / scale, height: size.height / scale };
  const sitePoint = (clientX: number, clientY: number) => { const svg = ref.current, matrix = svg?.getScreenCTM(); if (!svg || !matrix) return null; const pt = svg.createSVGPoint(); pt.x = clientX; pt.y = clientY; const p = pt.matrixTransform(matrix.inverse()); return { x: p.x, y: p.y }; };
  const dragPoint = (e: DragEvent<SVGSVGElement>) => { if (!onDrop || !e.dataTransfer.types.includes('application/x-aidc-space')) return null; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; return sitePoint(e.clientX, e.clientY); };
  const ring = room?.outline ?? [], last = ring.at(-1), local = cursor && room ? { x: cursor.x - room.origin.x, y: cursor.y - room.origin.y } : null;
  const preview = drawing && local ? closeSpaceSketch([...ring, local]) : [];
  const first=ring[0],closing=local&&first?[local,...(local.x!==first.x&&local.y!==first.y?[{x:first.x,y:local.y}]:[]),first]:[];
  const dimension=local?(last?`${Math.hypot(last.x-local.x,last.y-local.y).toFixed(1)} m`:`${local.x.toFixed(1)}, ${local.y.toFixed(1)} m`):'';
  return <svg ref={ref} className={`space-canvas ${drawing || placing ? 'drawing' : ''}`} viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.d}`} role="group" aria-label={label} tabIndex={0}
    onPointerMove={e => { if (drawing || placing) onCursor?.(sitePoint(e.clientX, e.clientY)); }} onPointerLeave={() => onCursor?.(null)}
    onClick={e => { const p = sitePoint(e.clientX, e.clientY); if ((drawing || placing) && p) { e.currentTarget.focus(); onPoint?.(p); } }} onKeyDown={onKeyDown}
    onDragOver={e => { const p = dragPoint(e); if (p) onCursor?.(p); }} onDrop={e => { const p = dragPoint(e); if (p) onDrop?.(e.dataTransfer.getData('application/x-aidc-space'), p); }}>
    <defs><pattern id={`${id}-grid`} width="1" height="1" patternUnits="userSpaceOnUse"><path d="M 1 0 L 0 0 0 1" fill="none" stroke="var(--grid)" strokeWidth={.5 / scale} /></pattern></defs>
    <rect {...background} fill="var(--bg-page)" /><rect {...background} fill={`url(#${id}-grid)`} />
    {plot&&<rect data-site-plot x={plot.x} y={plot.y} width={plot.widthM} height={plot.depthM} fill="none" stroke="var(--accent)" strokeWidth={2/scale} strokeDasharray={`${8/scale} ${4/scale}`}/>}
    {frame.map(s => <g key={s.id} transform={`translate(${s.origin.x},${s.origin.y})`} className={`space-shape ${s.kind === 'data-hall' ? 'hall' : 'support'} ${s.id === selected ? 'selected' : ''}`} onClick={e => { if (!drawing && !placing) { e.stopPropagation(); onSelect?.(s.id); } }}>
      <title>{`${s.name} · ${regionArea(s).toFixed(1)} m²`}</title>
      {drawing && s.id === selected ? <polyline points={ring.map(p => `${p.x},${p.y}`).join(' ')} fill="none" strokeWidth={2 / scale} /> : <path fillRule="evenodd" d={ringPath(s)} style={{ strokeWidth: (s.id === selected ? 2 : 1) / scale }} />}
      {!(drawing && s.id === selected) && <text x={s.width / 2} y={15 / scale} fontSize={11 / scale} textAnchor="middle">{labelLines(s.name, Math.max(5, Math.floor((s.width * scale - 10) / 6)), Math.max(1, Math.min(3, Math.floor((s.depth * scale - 8) / 14)))).map((line, i) => <tspan key={i} x={s.width / 2} dy={i ? 14 / scale : 0}>{line}</tspan>)}</text>}
    </g>)}
    {ghost && <g transform={`translate(${ghost.origin.x},${ghost.origin.y})`} pointerEvents="none" data-space-ghost>
      <path d={ringPath(ghost)} fill="var(--accent-soft)" stroke={ghostInvalid ? 'var(--serious)' : 'var(--accent)'} strokeWidth={2 / scale} strokeDasharray={`${6 / scale} ${3 / scale}`} />
      <g transform={`translate(${ghost.width/2},${ghost.depth/2})`}><rect x={-55/scale} y={-14/scale} width={110/scale} height={22/scale} rx={3/scale} fill="var(--bg-panel)"/><text textAnchor="middle" fontSize={12/scale} fill="var(--text-primary)">{`${ghost.width} × ${ghost.depth} m`}</text></g>
    </g>}
    {drawing && room && <g transform={`translate(${room.origin.x},${room.origin.y})`} pointerEvents="none" data-sketch-guide>
      {local && <><polygon points={preview.map(p => `${p.x},${p.y}`).join(' ')} fill="var(--accent-soft)" />
        <polyline points={closing.map(p=>`${p.x},${p.y}`).join(' ')} fill="none" stroke="var(--text-muted)" strokeDasharray={`${4 / scale} ${4 / scale}`} strokeWidth={1 / scale}/>
        {last && <line x1={last.x} y1={last.y} x2={local.x} y2={local.y} stroke="var(--accent)" strokeWidth={2 / scale} />}
        <path d={`M ${local.x - 7 / scale} ${local.y} h ${14 / scale} M ${local.x} ${local.y - 7 / scale} v ${14 / scale}`} stroke="var(--accent)" strokeWidth={1 / scale} />
        <g transform={`translate(${local.x+12/scale},${local.y-12/scale})`}><rect x={-4/scale} y={-14/scale} width={(dimension.length*7+8)/scale} height={22/scale} rx={3/scale} fill="var(--bg-panel)" stroke="var(--border-strong)" strokeWidth={1/scale}/><text fontSize={12/scale} fill="var(--text-primary)">{dimension}</text></g></>}
      {ring.map((p, i) => <circle key={i} cx={p.x} cy={p.y} r={(i === 0 ? 5 : 3) / scale} fill={i === 0 ? 'var(--bg-page)' : 'var(--accent)'} stroke="var(--accent)" strokeWidth={2 / scale} />)}
    </g>}
    <text x={background.x + 10 / scale} y={background.y + background.height - 12 / scale} fontSize={11 / scale} fill="var(--text-muted)">{`1 m · snap ${snap} m`}</text>
  </svg>;
}
function labelLines(name: string, columns: number, max: number) {
  const lines: string[] = []; let rest = name;
  while (rest && lines.length < max) { if (rest.length <= columns) { lines.push(rest); rest = ''; break; } const at = rest.lastIndexOf(' ', columns), cut = at > 0 ? at : columns; lines.push(rest.slice(0, cut)); rest = rest.slice(cut).trim(); }
  if (rest && lines.length) lines[lines.length - 1] = lines[lines.length - 1].slice(0, Math.max(1, columns - 1)) + '…'; return lines;
}
