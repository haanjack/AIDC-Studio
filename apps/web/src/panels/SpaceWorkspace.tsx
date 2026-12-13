import {FacilityVolumePlan} from './FacilityVolumePlan.tsx';
import { useMemo, useRef, useState } from 'react';
import { applySpaceBundle, closeSpaceSketch, exportSpaceBundle, importSpaceDxf, projectSpaces, regionArea, saveProjectSpace, snapSpacePoint, spaceOverlapIds, SPACE_KINDS, validateRegion, validateSpaceBundle,
  type FacilitySpace, type FacilitySpaceKind, type Project, type SpaceBundle, type Vec2 } from '@aidc/core';
import { useReadOnly } from '../ui/Collab.tsx';
import { useApp } from '../store/appStore.ts';
import { useI18n } from '../i18n/index.ts';
import { downloadText } from '../app/api.ts';
import { randomUuid } from '../app/session.ts';
import { NumberField, TextField } from '../ui/controls.tsx';
import { Icon, type IconName } from '../ui/icons.tsx';
import { SpacePlan } from './SpacePlan.tsx';

const spaceIcons: Record<FacilitySpaceKind, IconName> = { 'data-hall': 'layout', electrical: 'power', battery: 'power', 'network-room': 'network', mechanical: 'architecture', 'cooling-yard': 'cooling', circulation: 'move', other: 'drawings' };
export function SpaceWorkspace() {
  const project = useApp(s => s.project);
  return <SpaceEditor key={project.id} project={project} />;
}
function SpaceEditor({ project }: { project: Project }) {
  const { t, num } = useI18n(), update = useApp(s => s.update), readOnly = useReadOnly();
  const spaces = useMemo(() => projectSpaces(project), [project]);
  const [selected, setSelected] = useState(spaces[0]?.id ?? ''), [draft, setDraft] = useState<FacilitySpace | null>(null), [drawing, setDrawing] = useState(false), [detailView, setDetailView] = useState(false);
  const [placing, setPlacing] = useState<FacilitySpaceKind | null>(null), [cursor, setCursor] = useState<Vec2 | null>(null), [snap, setSnap] = useState(.5);
  const [size, setSize] = useState({ width: 12, depth: 8, clearHeight: 4 });
  const [volume,setVolume]=useState(false),[notice,setNotice]=useState('');
  const [incoming, setIncoming] = useState<SpaceBundle | null>(null), [error, setError] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const toolStatus = useRef<HTMLDivElement>(null);
  const beforeDraw=useRef<FacilitySpace|null>(null);
  const current = spaces.find(s => s.id === selected) ?? spaces[0], room = draft ?? current;
  const displayed = spaces.map(s => draft && s.id === draft.id ? draft : s);
  if (draft && !spaces.some(s => s.id === draft.id)) displayed.push(draft);
  const patch = (v: Partial<FacilitySpace>) => { setNotice('');if (room) setDraft({ ...room, ...v }); setError(''); };
  const resetTool = () => { setDrawing(false); setPlacing(null); setCursor(null); };
  const cancelDrawing=()=>{setDraft(beforeDraw.current);resetTool();setError('');};
  const choose = (id: string) => { if (draft) return; setSelected(id); resetTool(); setError(''); };
  const regionErrors = room ? validateRegion(room) : [], overlaps = room && !drawing ? spaceOverlapIds(room, spaces) : [];
  const plot=project.site.plot,outside=!!room&&!!plot&&(room.origin.x<plot.x||room.origin.y<plot.y||room.origin.x+room.width>plot.x+plot.widthM||room.origin.y+room.depth>plot.y+plot.depthM);
  const valid = !!room && !outside && !regionErrors.length && !overlaps.length && !!room.name.trim() && room.clearHeight > 0 && room.clearHeight<=100 && Number.isFinite(room.clearHeight) && [room.origin.x, room.origin.y].every(Number.isFinite) && !(room.outline?.some(p => !Number.isFinite(p.x) || !Number.isFinite(p.y)));
  const save = () => {
    if (!draft || !valid || readOnly) return;
    try { saveProjectSpace(structuredClone(project), draft); if(!update(p => saveProjectSpace(p, draft)))return; setSelected(draft.id); setDraft(null); resetTool(); setNotice(t('workflow.space.saved')); }
    catch { setError(t('facility.invalid')); }
  };
  const newSpace = (kind: FacilitySpaceKind, origin: Vec2): FacilitySpace => ({ id: randomUuid(), name: `${t(`facility.kind.${kind}`)} ${spaces.filter(s => s.kind === kind).length + 1}`, kind, building: room?.building ?? 'Building 1', level: room?.level ?? 'L1', origin, ...size });
  const siteSnap = (p: Vec2) => ({ x: Math.round(p.x / snap) * snap, y: Math.round(p.y / snap) * snap });
  const ghost = placing ? { id: 'cursor', name: t(`facility.kind.${placing}`), kind: placing, building: room?.building ?? 'Building 1', level: room?.level ?? 'L1', origin: cursor ? siteSnap(cursor) : { x: 0, y: 0 }, ...size } : null;
  const startPlace = (kind: FacilitySpaceKind, reveal=false) => {
    if (readOnly || draft) return;
    const floor=spaces.filter(s=>s.building===room?.building&&s.level===room?.level);
    setNotice('');resetTool();setCursor({x:Math.max(0,...floor.map(s=>s.origin.x+s.width))+2,y:Math.min(0,...floor.map(s=>s.origin.y))});setPlacing(kind);setDetailView(false);setError('');
    if(reveal) requestAnimationFrame(()=>{
      toolStatus.current?.focus({preventScroll:true});
      toolStatus.current?.scrollIntoView({block:'start'});
    });
  };
  const placeAt = (kind: string, point: Vec2) => {
    if (readOnly || draft || !SPACE_KINDS.includes(kind as FacilitySpaceKind)) return;
    const next = newSpace(kind as FacilitySpaceKind, siteSnap(point));
    const plot=project.site.plot;if(plot&&(next.origin.x<plot.x||next.origin.y<plot.y||next.origin.x+next.width>plot.x+plot.widthM||next.origin.y+next.depth>plot.y+plot.depthM)){setError(t('workflow.space.outside'));return;}
    if (spaceOverlapIds(next, spaces).length) { setError(t('facility.overlap')); return; }
    setDraft(next); setSelected(next.id); resetTool(); setError('');
  };
  const finishDrawing = () => {
    if (!room || readOnly) return;
    const outline = closeSpaceSketch(room.outline ?? []);
    if (outline.length<4||validateRegion({ ...room, outline }).length) { setError(t('facility.geometryError')); return; }
    patch({ outline }); setDrawing(false); setCursor(null);
  };
  const drawPoint = (point: Vec2) => {
    if (placing) { placeAt(placing, point); return; }
    if (!drawing || !room || readOnly) return;
    const ring = room.outline ?? [], next = snapSpacePoint({ x: point.x - room.origin.x, y: point.y - room.origin.y }, room, ring, snap), last = ring.at(-1);
    if (ring.length >= 3 && Math.hypot(next.x - ring[0].x, next.y - ring[0].y) < .01) { finishDrawing(); return; }
    if (!last || Math.hypot(last.x - next.x, last.y - next.y) > .01) patch({ outline: [...ring, next] });
  };
  const guide = drawing && cursor && room ? snapSpacePoint({ x: cursor.x - room.origin.x, y: cursor.y - room.origin.y }, room, room.outline ?? [], snap) : null;
  const preset = (kind: string) => {
    if (!room) return; const w = room.width, d = room.depth; resetTool();
    if (kind === 'rectangle') patch({ outline: undefined, holes: undefined });
    if (kind === 'l') patch({ outline: [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: d * .5 }, { x: w * .6, y: d * .5 }, { x: w * .6, y: d }, { x: 0, y: d }], holes: undefined });
    if (kind === 't') patch({ outline: [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: d * .4 }, { x: w * .7, y: d * .4 }, { x: w * .7, y: d }, { x: w * .3, y: d }, { x: w * .3, y: d * .4 }, { x: 0, y: d * .4 }], holes: undefined });
    if (kind === 'courtyard') patch({ outline: undefined, holes: [[{ x: w * .4, y: d * .4 }, { x: w * .6, y: d * .4 }, { x: w * .6, y: d * .6 }, { x: w * .4, y: d * .6 }]] });
  };
  return <div className="space-workspace" data-space-workspace>
    <div className="cable-heading"><div><h2>{t('facility.title')}</h2><p className="hint">{t('facility.subtitle')}</p></div><div className="row wrap">
      <button className="btn" data-ro-allow onClick={() => downloadText(JSON.stringify(exportSpaceBundle(project), null, 2), 'spaces.json', 'application/json')}>{t('facility.export')}</button>
      <button className="btn" disabled={readOnly || !!draft || !!placing} onClick={() => file.current?.click()}>{t('facility.import')}</button>
      <input ref={file} type="file" hidden accept=".json,.dxf" onChange={async e => { const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; try { if (f.size > 5_000_000) throw new Error(); const text = await f.text(); setIncoming(f.name.toLowerCase().endsWith('.dxf') ? importSpaceDxf(text) : validateSpaceBundle(JSON.parse(text))); setError(''); } catch { setError(t('facility.importError')); } }} />
    </div></div>
    <p className="task-help">{t('workflow.space.scope')}</p><div className="row wrap" data-ro-allow><button className="btn" disabled={!!draft||!!placing} onClick={()=>setVolume(v=>!v)}>{t('workflow.space.volume')}</button>{notice&&<span role="status">{notice}</span>}</div>
    <section className="site-plot-settings"><h3>{t('workflow.space.boundary')}</h3>{project.site.plot?<div className="fields-2"><NumberField label={t('workflow.space.width')} unit="m" min={1} max={10000} value={project.site.plot.widthM} onChange={widthM=>update(p=>{p.site.plot!.widthM=widthM;})}/><NumberField label={t('workflow.space.depth')} unit="m" min={1} max={10000} value={project.site.plot.depthM} onChange={depthM=>update(p=>{p.site.plot!.depthM=depthM;})}/></div>:<button className="btn" onClick={()=>update(p=>{const x=Math.min(0,...spaces.map(s=>s.origin.x))-10,y=Math.min(0,...spaces.map(s=>s.origin.y))-10;p.site.plot={x,y,widthM:Math.max(40,...spaces.map(s=>s.origin.x+s.width))-x+20,depthM:Math.max(30,...spaces.map(s=>s.origin.y+s.depth))-y+20};})}>{t('workflow.space.startPlot')}</button>}<p className="hint">{t('workflow.space.plotHint')}</p></section>
    <section className="spatial-toolbox" aria-label={t('facility.addSpace')}>
      <div className="toolbox-heading"><h3>{t('facility.addSpace')}</h3><p className="hint">{t('facility.paletteHint')}</p></div>
      <div className="spatial-palette">{SPACE_KINDS.map(kind => <button key={kind} className={`spatial-tool ${placing === kind ? 'active' : ''}`} disabled={readOnly || !!draft || !!incoming} aria-pressed={placing === kind} draggable={!readOnly && !draft && !incoming} onClick={() => startPlace(kind,true)} onDragStart={e => { e.dataTransfer.setData('application/x-aidc-space', kind); e.dataTransfer.effectAllowed = 'copy'; startPlace(kind); }} onDragEnd={() => { setPlacing(null); setCursor(null); }}><Icon name={spaceIcons[kind]} size={20} /><span>{t(`facility.kind.${kind}`)}</span></button>)}</div>
      <fieldset className="toolbox-fields" disabled={readOnly || !!draft}>
        {(['width', 'depth', 'clearHeight'] as const).map(k => <NumberField key={k} label={t(`facility.${k === 'clearHeight' ? 'height' : k}`)} unit="m" min={1} max={k==='clearHeight'?100:1000} step={.5} value={size[k]} onChange={v => setSize(s => ({ ...s, [k]: Math.max(1, Math.min(k==='clearHeight'?100:1000, v)) }))} />)}
        <label>{t('facility.snap')}<select value={snap} onChange={e => setSnap(Number(e.target.value))}>{[.1, .5, 1].map(n => <option key={n} value={n}>{n} m</option>)}</select></label>
      </fieldset>
    </section>
    {error && <p className="error" role="alert">{error}</p>}
    {incoming && <div className="space-import-preview" role="status"><p>{t('facility.preview', { n: incoming.spaces.length, area: num(incoming.spaces.reduce((s, r) => s + regionArea(r), 0), 1) })}</p><p className="hint">{t('facility.mergeHint')}</p><div className="row wrap"><button className="btn primary" disabled={readOnly} onClick={() => { try { const ids = new Set(incoming.spaces.map(s => s.id)), linked = new Set(incoming.spaces.map(s => s.hallId).filter(Boolean)); const combined = [...spaces.filter(s => !ids.has(s.id) && (!s.hallId || !linked.has(s.hallId))), ...incoming.spaces]; const bundle = validateSpaceBundle({ schema: 'aidc.spaces/1', units: 'm', spaces: combined }); update(p => applySpaceBundle(p, bundle)); setSelected(incoming.spaces[0]?.id ?? selected); setIncoming(null); } catch { setError(t('facility.invalid')); } }}>{t('facility.applyImport')}</button><button className="btn" onClick={() => setIncoming(null)}>{t('facility.cancel')}</button></div></div>}
    <div className="space-layout"><aside className="space-list" aria-label={t('facility.spaces')} data-ro-allow>
      <h3>{t('facility.spaces')} <span className="secondary">{num(spaces.length)}</span></h3>
      {spaces.map(s => <button key={s.id} className={`space-list-item ${s.id === room?.id ? 'active' : ''}`} disabled={!!draft || !!placing} onClick={() => choose(s.id)}><strong>{s.name}</strong><span>{s.building} / {s.level} · {t(`facility.kind.${s.kind}`)}</span><span>{num(regionArea(s), 1)} m²</span></button>)}
    </aside><div className="space-main">
      <div className="space-canvas-bar"><div className="row"><span>{room?.building} / {room?.level}</span><button className="btn sm" data-ro-allow disabled={!!placing} aria-pressed={detailView} onClick={() => setDetailView(v => !v)}>{t(detailView ? 'facility.zoomAll' : 'facility.zoomSelected')}</button></div><span className="secondary">{t(drawing ? 'facility.drawingHint' : placing ? 'facility.placingHint' : 'facility.canvasHint')}</span></div>
      {(placing || draft || drawing) && <div ref={toolStatus} tabIndex={-1} className="spatial-tool-status"><span role="status">{placing ? `${t(`facility.kind.${placing}`)} · ${size.width} × ${size.depth} m` : `${room?.name} · ${t('workflow.space.draft')}`}</span><div className="row wrap">{placing&&cursor&&<button className="btn primary sm" onClick={()=>placeAt(placing,cursor)}>{t('workflow.space.placeDraft')}</button>}<button className="btn sm" onClick={() => {if(drawing)cancelDrawing();else{setDraft(null);resetTool();setError('');}}}>{t(drawing?'facility.cancelDrawing':'facility.cancel')}</button>{drawing ? <button className="btn primary sm" disabled={(room?.outline?.length ?? 0) < 3 || readOnly} onClick={finishDrawing}>{t('facility.finishDrawing')}</button> : draft && <button className="btn primary sm" disabled={!valid || readOnly} onClick={save}>{t('facility.save')}</button>}</div></div>}
      {volume&&!draft&&!placing?<FacilityVolumePlan project={project} spaceId={room?.id??''} focus={false} selectedAsset="" glyphs={[]} onSelect={()=>{}}/>:<SpacePlan plot={project.site.plot} spaces={displayed} selected={room?.id ?? ''} focus={detailView} label={t('facility.canvas')} drawing={drawing} placing={!!placing} placementPadding={Math.max(20,size.width,size.depth)} snap={snap} ghost={cursor ? ghost : null} ghostInvalid={!!ghost && !!spaceOverlapIds(ghost, spaces).length} cursor={guide && room ? { x: guide.x + room.origin.x, y: guide.y + room.origin.y } : cursor} onCursor={setCursor} onPoint={drawPoint} onSelect={choose} onDrop={!readOnly && !draft && !incoming ? placeAt : undefined} onKeyDown={e => {
        if (readOnly) return;
        if (e.key === 'Escape') { e.preventDefault(); if (placing) resetTool(); else if (drawing) cancelDrawing(); }
        if(placing&&cursor){
          if(e.key==='Enter'){e.preventDefault();placeAt(placing,cursor);}
          const delta=({ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]} as Record<string,number[]>)[e.key];
          if(delta){e.preventDefault();const step=snap*(e.shiftKey?10:1);setCursor({x:cursor.x+delta[0]*step,y:cursor.y+delta[1]*step});}
          return;
        }
        if (!drawing) return;
        if (e.key === 'Backspace') { e.preventDefault(); patch({ outline: room.outline?.slice(0, -1) }); }
        if (e.key === 'Enter') { e.preventDefault(); finishDrawing(); }
      }} />}
      <p className="hint">{t('facility.scope')}</p>
      {room && <fieldset className="space-editor" disabled={readOnly || !!placing}>
        <div className="cable-heading"><h3>{t('facility.properties')}</h3><span>{num(regionArea(room), 1)} m²{draft ? ` · ${t('facility.unsaved')}` : ''}</span></div>
        <div className="space-properties"><TextField label={t('facility.name')} value={room.name} onChange={name => patch({ name })} /><label>{t('facility.kind')}<select value={room.kind} disabled={!!room.hallId} onChange={e => patch({ kind: e.target.value as FacilitySpaceKind })}>{SPACE_KINDS.filter(k => !spaces.some(s => s.id === room.id) || k !== 'data-hall' || room.kind === 'data-hall').map(k => <option key={k} value={k}>{t(`facility.kind.${k}`)}</option>)}</select></label>
          <TextField label={t('facility.building')} value={room.building} onChange={building => patch({ building })} /><TextField label={t('facility.level')} value={room.level} onChange={level => patch({ level })} />
          <NumberField label={t('facility.originX')} unit="m" value={room.origin.x} onChange={x => patch({ origin: { ...room.origin, x } })} /><NumberField label={t('facility.originY')} unit="m" value={room.origin.y} onChange={y => patch({ origin: { ...room.origin, y } })} />
          <NumberField label={t('facility.width')} unit="m" min={1} value={room.width} onChange={width => patch({ width })} /><NumberField label={t('facility.depth')} unit="m" min={1} value={room.depth} onChange={depth => patch({ depth })} /><NumberField label={t('facility.height')} unit="m" min={1} value={room.clearHeight} onChange={clearHeight => patch({ clearHeight })} /></div>
        <div className="row wrap space-presets"><span>{t('facility.shape')}</span>{['rectangle', 'l', 't', 'courtyard'].map(k => <button type="button" className="btn sm" key={k} onClick={() => preset(k)}>{t(`facility.preset.${k}`)}</button>)}<button type="button" className={`btn sm ${drawing ? 'active' : ''}`} onClick={() => { if (drawing) finishDrawing(); else { beforeDraw.current=draft?structuredClone(draft):null;patch({ outline: [], holes: undefined }); setDrawing(true); setCursor(null); setDetailView(true); } }}>{t(drawing ? 'facility.finishDrawing' : 'facility.draw')}</button></div>
        {room.outline && room.outline.length > 0 && <details className="space-vertices"><summary>{t('facility.vertices')} ({room.outline.length})</summary><div className="space-vertex-grid">{room.outline.map((p, i) => <div className="row" key={i}><span>{i + 1}</span>{(['x', 'y'] as const).map(axis => <label key={axis}>{axis.toUpperCase()}<input aria-label={`${t('facility.vertex')} ${i + 1} ${axis.toUpperCase()}`} type="number" step=".1" value={p[axis]} onChange={e => { const raw = e.target.value.trim(); const val = Number(raw); if (!raw || !Number.isFinite(val)) return; patch({ outline: room.outline!.map((v, j) => j === i ? { ...v, [axis]: val } : v) }); }} /></label>)}</div>)}</div></details>}
        {!drawing && regionErrors.length > 0 && <p className="error" role="alert">{t('facility.geometryError')} ({regionErrors.join(', ')})</p>}
        {outside&&<p className="error" role="alert">{t('workflow.space.outside')}</p>}
        {!!overlaps.length && <p className="error" role="alert">{t('facility.overlap')} {overlaps.map(id => spaces.find(s => s.id === id)?.name).join(', ')}</p>}
        <p className="hint">{room.hallId || room.kind === 'data-hall' ? t('facility.linkedHint') : t('facility.supportHint')}</p>
        <div className="row wrap">{!room.hallId && spaces.some(s => s.id === room.id) && <button className="btn danger" disabled={!!draft} onClick={() => { update(p => { p.facilitySpaces = p.facilitySpaces?.filter(s => s.id !== room.id); }); setSelected(spaces[0].id); resetTool(); }}>{t('facility.delete')}</button>}<span className="grow" /><button className="btn" disabled={!draft} onClick={() => { setDraft(null); resetTool(); setError(''); }}>{t('facility.cancel')}</button><button className="btn primary" disabled={!draft || !valid || drawing} onClick={save}>{t('facility.save')}</button></div>
      </fieldset>}
    </div></div>
  </div>;
}
