import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { facilityConnections, addFacilityEquipment, proposeFacilityEquipment, assessObservation, canPlaceFacilityAsset, createSyntheticObservations, facilityPlacementProblems, facilityPlacementReview, findCatalogItem, instanceRect, OBSERVATION_UNITS, operationsInventory, placementFootprint, projectSpaces, saveFacilityPlacement, validateObservations,
  type FacilityEquipmentRequest, type FacilityPlacement, type InfrastructureObservation, type ObservationMetric, type OperationsInventory, type Project, type ProjectAnalysis, type StoredObservation } from '@aidc/core';
import { useApp } from '../store/appStore.ts';
import { useReadOnly } from '../ui/Collab.tsx';
import { useI18n } from '../i18n/index.ts';
import { NumberField, SelectField } from '../ui/controls.tsx';
import { api, downloadText } from '../app/api.ts';
import { randomUuid } from '../app/session.ts';
import { FacilityAssetPlan, type FacilityPlanGlyph, type PlanState, type FacilityPlanTarget } from './FacilityAssetPlan.tsx';
import { FacilityEquipmentToolbox } from './FacilityEquipmentToolbox.tsx';
import {FacilityServicePlanning} from '../planning/FacilityServicePlanning.tsx';
import { FacilityVolumePlan } from './FacilityVolumePlan.tsx';
import { ObservationInspector } from './ObservationInspector.tsx';

export function FacilityAssetsWorkspace({onOpenSpaces}:{onOpenSpaces?:()=>void}) {
  const project = useApp(s => s.project), analysis = useApp(s => s.analysis), { t } = useI18n();
  return analysis ? <FacilityAssetsEditor key={project.id} project={project} analysis={analysis} onOpenSpaces={onOpenSpaces} /> : <p role="status">{t('monitor.loading')}</p>;
}
function FacilityAssetsEditor({ project, analysis, onOpenSpaces }: { project: Project; analysis: ProjectAnalysis; onOpenSpaces?:()=>void }) {
  const { t, num, date } = useI18n(), update = useApp(s => s.update), online = useApp(s => s.serverOnline), readOnly = useReadOnly();
  const spaces = useMemo(() => projectSpaces(project), [project]), inventory = useMemo(() => operationsInventory(project, analysis), [project, analysis]);
  const assets = inventory.assets.filter(a => canPlaceFacilityAsset(a) || a.id.startsWith('equipment:'));
  const links=useMemo(()=>facilityConnections(project,analysis.power.oneLine.nodes),[project,analysis]);
  const first = project.facilityPlacements?.find(p => inventory.assets.some(a => a.id === p.assetId && a.category === 'ups'))?.assetId ?? assets[0]?.id ?? '';
  const [selectedId, setSelectedId] = useState(first), [roomId, setRoomId] = useState(inventory.assets.find(a => a.id === first)?.spaceId ?? spaces.find(s => !s.hallId)?.id ?? spaces[0]?.id ?? '');
  const [draft, setDraft] = useState<FacilityPlacement | null>(null), [locating, setLocating] = useState(false), [focus, setFocus] = useState(true), [query, setQuery] = useState(''), [filter, setFilter] = useState('room');
  const [metric, setMetric] = useState<ObservationMetric>('temperatureC'), [dataKind, setDataKind] = useState<'synthetic' | 'unspecified'>('unspecified');
  const [observations, setObservations] = useState<StoredObservation[]>([]), [busy, setBusy] = useState(false), [loading, setLoading] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState(''), [loadedAt, setLoadedAt] = useState(''), [refreshKey, setRefreshKey] = useState(0);
  const [pending, setPending] = useState<InfrastructureObservation[] | null>(null), [now, setNow] = useState(Date.now());
  const [latestTruncated,setLatestTruncated]=useState(false);
  const [view,setView]=useState<'plan'|'volume'>('plan');
  const [mode,setMode]=useState<'placement'|'observations'>('placement'),[equipmentRequest,setEquipmentRequest]=useState<FacilityEquipmentRequest|null>(null),[hover,setHover]=useState<FacilityPlanTarget|null>(null);
  const file = useRef<HTMLInputElement>(null), assetList=useRef<HTMLDivElement>(null), sequence = useRef(0);
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 60000); return () => clearInterval(timer); }, []);
  const refresh = useCallback(async () => {
    if (!online) return; const ticket = ++sequence.current; setLoading(true); setError('');
    try { const r = await api.operationsObservations(project.id); if (sequence.current === ticket) { setObservations(r.observations.map(o => ({ ...o, dataKind: o.dataKind ?? 'unspecified' }))); setLatestTruncated(!!r.truncated);setLoadedAt(new Date().toISOString()); setNow(Date.now()); setRefreshKey(k => k + 1); } }
    catch { if (sequence.current === ticket) setError(t('operations.databaseUnavailable')); }
    finally { if (sequence.current === ticket) setLoading(false); }
  }, [project.id, online, t]);
  useEffect(() => { if(mode==='observations')void refresh(); return () => { sequence.current++; }; }, [refresh,mode]);
  const room = spaces.find(s => s.id === roomId) ?? spaces[0], asset = inventory.assets.find(a => a.id === selectedId);
  const saved = project.facilityPlacements?.find(p => p.assetId === selectedId), envelope = draft ?? saved;
  const reviews = useMemo(() => facilityPlacementReview(project, inventory), [project, inventory]);
  const problems = useMemo(() => draft ? facilityPlacementProblems(project, inventory, draft) : reviews.find(r => r.placement.id === saved?.id)?.problems ?? [], [draft, project, inventory, reviews, saved?.id]);
  const { selectedObservations, latest } = useMemo(() => {
    const sel = observations.filter(o => o.dataKind === dataKind);
    return { selectedObservations: sel, latest: new Map(sel.map(o => [`${o.assetId}\0${o.metric}`, o])) };
  }, [observations, dataKind]);
  const read = (id: string) => latest.get(`${id}\0${metric}`);
  const rulesByAsset = useMemo(() => new Map((project.monitoringRules ?? []).filter(r => r.metric === metric).map(r => [r.assetId, r])), [project.monitoringRules, metric]);
  const assessment = (id: string) => assessObservation(read(id), rulesByAsset.get(id), now);
  const state = (id: string): PlanState => { if(mode==='placement')return 'missing';const a = assessment(id); return a.freshness === 'missing' ? 'missing' : a.freshness !== 'fresh' ? 'stale' : ['above', 'below'].includes(a.condition) ? 'exception' : a.condition === 'within' ? 'within' : 'fresh'; };
  const status = (id: string) => { if(mode==='placement')return t('facility.equipment.planned');const a = assessment(id); return `${t(`monitor.freshness.${a.freshness}`)} · ${t(`monitor.condition.${a.condition}`)}`; };
  const baseGlyphs = useMemo<FacilityPlanGlyph[]>(() => {
    const placements = [...(project.facilityPlacements ?? []).filter(p => !draft || p.id !== draft.id), ...(draft ? [draft] : [])];
    const projectWithDraft = draft ? { ...project, facilityPlacements: placements } : project;
    const assetById = new Map(inventory.assets.map(a => [a.id, a]));
    const spaceByHallId = new Map(spaces.filter(s => s.hallId).map(s => [s.hallId!, s]));
    const reviewInvalid = draft ? null : new Set(reviews.filter(r => r.problems.length > 0).map(r => r.placement.id));
    const list: FacilityPlanGlyph[] = placements.flatMap(p => {
      const a = assetById.get(p.assetId); if (!a || !p.position) return [];
      const invalid = reviewInvalid ? reviewInvalid.has(p.id) : facilityPlacementProblems(projectWithDraft, inventory, p).length > 0;
      return [{ assetId: a.id, spaceId: p.spaceId, name: a.name, shortName: a.name.split(' · ')[0], rect: placementFootprint(p), state: state(a.id), status: status(a.id), planning: true, invalid, draft: p.id === draft?.id }];
    });
    for (const e of project.equipment) {
      const item = findCatalogItem(e.catalogId), s = spaceByHallId.get(e.hallId);
      if (!item || !s || item.category === 'switch') continue;
      list.push({ assetId: 'equipment:' + e.id, spaceId: s.id, name: e.tag, shortName: e.tag, rect: instanceRect(e, item), state: state('equipment:' + e.id), status: status('equipment:' + e.id), planning: false });
    }
    return list;
  }, [project, draft, inventory, spaces, reviews, latest, rulesByAsset, mode, now, metric, t]);
  const chooseAsset = (id: string) => { if (draft||equipmentRequest) return; setSelectedId(id); const spaceId = inventory.assets.find(a => a.id === id)?.spaceId ?? project.facilityPlacements?.find(p => p.assetId === id)?.spaceId; if (spaceId && spaces.some(s => s.id === spaceId)) setRoomId(spaceId); setError(''); };
  const filtered = assets.filter(a => (!query || [a.name, a.id, a.category, a.kind].join(' ').toLowerCase().includes(query.toLowerCase())) && (filter === 'all' || filter === 'room' && a.spaceId === room?.id || filter === 'unplaced' && canPlaceFacilityAsset(a) && !a.placementId));
  const patch = (value: Partial<FacilityPlacement>) => { if (!envelope) return; setDraft({ ...envelope, ...value }); setError(''); };
  const prepare = (values: unknown) => { try { const validated = validateObservations(values, inventory); if (!validated.length) throw new Error(); setPending(validated); setError(''); } catch { setError(t('operations.importError')); } };
  const ingest = async () => {
    if (!pending || !online) return; setBusy(true); setError('');
    try { const r = await api.operationsObserve(project, pending); setDataKind(pending.every(o => o.dataKind === 'synthetic') ? 'synthetic' : 'unspecified'); setPending(null); setNotice(t('operations.imported', { n: r.inserted, duplicates: r.duplicates })); await refresh(); }
    catch { setError(t('operations.importError')); } finally { setBusy(false); }
  };
  const cancelEquipment=()=>{setEquipmentRequest(null);setHover(null);};
  const proposal=equipmentRequest&&hover?proposeFacilityEquipment(project,inventory,{...equipmentRequest,spaceId:hover.spaceId,position:hover.point}):null;
  const glyphs = proposal ? [...baseGlyphs, ...proposal.placements.map((p, idx) => ({ assetId: p.assetId, spaceId: p.spaceId, name: proposal.equipment.find(e => 'facility:' + e.id === p.assetId)?.name ?? p.assetId, shortName: String(idx + 1), rect: placementFootprint(p), state: 'fresh' as const, status: t('facility.equipment.preview'), planning: true, draft: true, invalid: !!proposal.problems.length }))] : baseGlyphs;
  const placeEquipment=(request:FacilityEquipmentRequest)=>{
    if(readOnly||draft)return;
    try{const preview=proposeFacilityEquipment(project,inventory,request);if(preview.problems.length){setError(preview.problems.map(p=>t(`facility.equipment.problem.${p}`)).join(' · '));return;}
      if(!update(p=>{addFacilityEquipment(p,inventory,request);}))return;setSelectedId('facility:'+preview.equipment[0].id);setRoomId(request.spaceId);cancelEquipment();setError('');setNotice(t('facility.equipment.added',{n:preview.equipment.length}));
    }catch{setError(t('monitor.saveError'));}
  };
  const eligibleRooms = spaces.filter(s => !s.hallId), unassignedCount = assets.filter(a => canPlaceFacilityAsset(a) && !a.placementId).length;
  const unknownCount = selectedObservations.filter(o => !inventory.assets.some(a => a.id === o.assetId)).length;
  return <div className={`facility-assets-workspace is-${mode}`} data-facility-assets>
    <p className="task-help">{t('workflow.space.assetsScope')}</p><FacilityServicePlanning/>
    {!!links.length&&<details className="card" data-facility-connections>
     <summary>{t('workflow.integration.facility.connections')} · {links.filter(link=>link.connection).length}/{links.length}</summary>
     <p className="hint">{t('workflow.integration.facility.hint')}</p>
     <ul>{links.map(link=>{
      const asset=project.facilityEquipment?.find(item=>'facility:'+item.id===link.assetId);
      const connection=link.connection;
      return <li key={link.assetId}>
       <strong>{asset?.name??link.assetId}</strong>{' · '}
       {connection?(connection.kind==='power'?link.powerTargets.find(n=>n.id===connection.nodeId)?.label:t('workflow.integration.facility.'+connection.kind)):t('workflow.integration.facility.'+(link.reason??'review'))}
       {link.powerTargets.length>1&&<SelectField label={t('workflow.integration.facility.powerTarget')} value={project.facilityPowerBindings?.[link.assetId]??(connection?.kind==='power'?connection.nodeId:'')} options={[{value:'',label:t('workflow.integration.facility.review')},...link.powerTargets.map(node=>({value:node.id,label:node.label}))]} onChange={value=>update(p=>{p.facilityPowerBindings={...p.facilityPowerBindings};if(value)p.facilityPowerBindings[link.assetId]=value;else delete p.facilityPowerBindings[link.assetId];})}/>}
      </li>;
     })}</ul>
    </details>}
    <div className="cable-heading"><div><h2>{t('monitor.title')}</h2><p className="hint">{t('monitor.subtitle')}</p></div><div className="row wrap" data-ro-allow>
      <button className="btn" onClick={() => downloadText(JSON.stringify({ schema: 'aidc.facility/1', inventory, spaces, equipment:project.facilityEquipment??[], placements: project.facilityPlacements ?? [], monitoringRules: project.monitoringRules ?? [], observations: [] }, null, 2), 'facility-assets.json', 'application/json')}>{t('monitor.exportAssets')}</button>
      {mode==='observations'&&<><button className="btn" disabled={readOnly || !online || busy} onClick={() => file.current?.click()}>{t('operations.importObservations')}</button>
      <button className="btn" disabled={readOnly || !online || busy} onClick={() => prepare(createSyntheticObservations(inventory))}>{t('monitor.demo')}</button>
      <button className="btn" disabled={!online || busy || loading} onClick={() => void refresh()}>{t(loading ? 'monitor.loading' : 'operations.refresh')}</button></>}
      <input hidden ref={file} type="file" accept=".json" onChange={async e => { const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; try { if (f.size > 5_000_000) throw new Error(); const input = JSON.parse(await f.text()); prepare(Array.isArray(input) ? input : input.observations); } catch { setError(t('operations.importError')); } }} />
    </div></div>
    <div className="tabs" role="tablist" aria-label={t('facility.equipment.mode')} data-ro-allow>{(['placement','observations'] as const).map(m=><button key={m} role="tab" aria-selected={mode===m} disabled={!!draft} onClick={()=>{cancelEquipment();setMode(m);}}>{t(`facility.equipment.mode.${m}`)}</button>)}</div>
    {mode==='observations'&&<p className="hint monitor-connection">{t('monitor.connection')}{loadedAt ? ` · ${t('monitor.loadedAt', { at: date(loadedAt) })}` : ''}</p>}
    {mode==='observations'&&latestTruncated&&<p role="status" className="hint">{t('monitor.latestLimit')}</p>}
    {error && <p className="error" role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}
    {mode==='observations'&&pending && <section className="observation-import-preview" role="region" aria-label={t('monitor.importPreview')} data-ro-allow><h3>{t('monitor.importPreview')}</h3><p>{t('monitor.previewCount', { n: pending.length, assets: new Set(pending.map(o => o.assetId)).size })}</p><p className="hint">{t(pending.some(o => o.dataKind === 'synthetic') ? 'monitor.syntheticHint' : 'monitor.importHint')}</p><div className="row wrap"><button className="btn primary" disabled={readOnly || busy || !online} onClick={() => void ingest()}>{t(pending.every(o => o.dataKind === 'synthetic') ? 'monitor.applyDemo' : 'monitor.applyImport')}</button><button className="btn" disabled={busy} onClick={() => setPending(null)}>{t('facility.cancel')}</button><button className="btn" onClick={() => downloadText(JSON.stringify({ schema: 'aidc.observations/1', observations: pending }, null, 2), 'observations.json', 'application/json')}>{t('monitor.downloadInput')}</button></div></section>}
    <div className="facility-asset-toolbar" data-ro-allow>
      <label>{t('monitor.space')}<select value={room?.id ?? ''} disabled={!!draft||!!equipmentRequest} onChange={e => setRoomId(e.target.value)}>{spaces.map(s => <option key={s.id} value={s.id}>{s.building} / {s.level} · {s.name}</option>)}</select></label>
      {mode==='observations'&&<><label>{t('operations.metric')}<select value={metric} onChange={e => setMetric(e.target.value as ObservationMetric)}>{Object.keys(OBSERVATION_UNITS).map(m => <option key={m} value={m}>{t(`operations.metric.${m}`)}</option>)}</select></label>
      <label>{t('monitor.dataKind')}<select value={dataKind} onChange={e => setDataKind(e.target.value as typeof dataKind)}><option value="unspecified">{t('monitor.kind.unspecified')}</option><option value="synthetic">{t('monitor.kind.synthetic')}</option></select></label></>}
    </div>
    {mode==='placement'&&<><FacilityEquipmentToolbox roomId={room?.id??''} disabled={readOnly||!!draft||!room||!!room.hallId} armed={!!equipmentRequest} armedRotation={equipmentRequest?.rotation} onCancel={cancelEquipment} onArm={r=>{setError('');setNotice('');setHover({spaceId:r.spaceId,point:{x:.3,y:.3}});setEquipmentRequest(r);}} onAutomatic={placeEquipment} onDesign={()=>{cancelEquipment();setFilter('unplaced');setQuery('');assetList.current?.scrollIntoView({block:'start'});}} />{room?.hallId&&<div className="row wrap"><p className="hint">{t('monitor.hallLocationHint')}</p>{onOpenSpaces&&<button className="btn sm" data-ro-allow onClick={onOpenSpaces}>{t('facility.equipment.addSupport')}</button>}</div>}</>}
    {mode==='observations' && dataKind === 'synthetic' && <p className="monitor-synthetic-notice">{t('monitor.syntheticHint')}</p>}
    {mode==='observations'&&unknownCount > 0 && <p className="hint">{t('monitor.unknownAssets', { n: unknownCount })}</p>}
    <div className="facility-asset-summary"><span>{t('monitor.placedCount', { n: project.facilityPlacements?.length ?? 0 })}</span><span>{t('monitor.unplacedCount', { n: unassignedCount })}</span><span className={reviews.some(r => r.problems.length) ? 'error' : ''}>{t('monitor.issueCount', { n: reviews.filter(r => r.problems.length).length })}</span></div>
    <div className="facility-asset-layout">
      <div className="facility-asset-main"><div className="space-canvas-bar" data-ro-allow><span>{room?.building} / {room?.level} · {mode==='observations'?t(`operations.metric.${metric}`):t('facility.equipment.mode.placement')}</span><div className="row wrap"><div className="row" role="group" aria-label={t('facility.volume.view')}>{(['plan','volume'] as const).map(v=><button className={`btn sm ${view===v?'active':''}`} key={v} aria-pressed={view===v} disabled={!!draft||!!equipmentRequest} onClick={()=>setView(v)}>{t(`facility.volume.${v}`)}</button>)}</div><button className="btn sm" aria-pressed={focus} onClick={() => setFocus(v => !v)}>{t(focus ? 'facility.zoomAll' : 'facility.zoomSelected')}</button></div></div>
        {view==='volume'&&!draft&&!equipmentRequest?<FacilityVolumePlan project={project} spaceId={room?.id??''} focus={focus} selectedAsset={selectedId} glyphs={glyphs} onSelect={chooseAsset}/>:<FacilityAssetPlan spaces={spaces} glyphs={glyphs} selectedSpace={room?.id ?? ''} selectedAsset={selectedId} focus={focus} label={t('monitor.plan')} editing={locating||!!equipmentRequest} onSpace={id => { if (!draft&&!equipmentRequest) setRoomId(id); }} onAsset={chooseAsset}
          onHover={target=>{setHover(target);if(locating&&draft&&target&&!readOnly)patch({position:target.point,spaceId:target.spaceId});}}
          onLocate={(point,spaceId)=>{if(readOnly)return;if(equipmentRequest)placeEquipment({...equipmentRequest,position:point,spaceId});else if(draft){patch({position:point,spaceId});setRoomId(spaceId);setLocating(false);}}}
          onDrop={!readOnly&&!draft?(payload,target)=>{try{const request=JSON.parse(payload) as FacilityEquipmentRequest;placeEquipment({...request,spaceId:target.spaceId,position:target.point});}catch{setError(t('monitor.saveError'));}}:undefined}
          onKeyDown={e=>{
            if(readOnly)return;
            if(e.key==='Escape'){e.preventDefault();cancelEquipment();setLocating(false);}
            if(!equipmentRequest)return;
            if(e.key.toLowerCase()==='r'){e.preventDefault();setEquipmentRequest({...equipmentRequest,rotation:((equipmentRequest.rotation+90)%360) as FacilityEquipmentRequest['rotation']});}
            if(e.key==='Enter'&&hover){e.preventDefault();placeEquipment({...equipmentRequest,spaceId:hover.spaceId,position:hover.point});}
            const delta=({ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]} as Record<string,number[]>)[e.key];
            if(delta&&hover){e.preventDefault();const step=e.shiftKey?1:.1;setHover({...hover,point:{x:Math.round((hover.point.x+delta[0]*step)*10)/10,y:Math.round((hover.point.y+delta[1]*step)*10)/10}});}
          }} />}
        {equipmentRequest&&<div className="spatial-tool-status" role="status"><span>{t('facility.equipment.placingHint')}{proposal?.problems.length?` · ${proposal.problems.map(p=>t(`facility.equipment.problem.${p}`)).join(' · ')}`:''}</span><button className="btn sm" onClick={cancelEquipment}>{t('facility.cancel')}</button></div>}
        {mode==='observations'&&<div className="facility-plan-legend">{(['exception', 'stale', 'within', 'fresh', 'missing'] as const).map(s => <span key={s} className={`plan-state ${s}`}>{t(`monitor.legend.${s}`)}</span>)}</div>}
        <p className="hint">{t(locating?'monitor.locatingHint':mode==='placement'?'facility.equipment.planHint':'monitor.planHint')}</p>
        <div ref={assetList} className="facility-asset-list" data-ro-allow><div className="asset-list-filters"><label>{t('operations.assetSearch')}<input type="search" value={query} onChange={e => setQuery(e.target.value)} /></label><label>{t('monitor.show')}<select value={filter} onChange={e => setFilter(e.target.value)}>{['room', 'all', 'unplaced'].map(f => <option key={f} value={f}>{t(`monitor.filter.${f}`)}</option>)}</select></label></div>
          <p className="hint">{t('monitor.assetCount', { n: filtered.length })}</p><div className="asset-list-scroll">{filtered.length ? filtered.map(a => <button key={a.id} className={`facility-asset-row ${a.id === selectedId ? 'active' : ''}`} aria-pressed={a.id === selectedId} disabled={!!draft||!!equipmentRequest} onClick={() => chooseAsset(a.id)}><span className={`asset-state-dot ${state(a.id)}`} /><span><strong>{a.name}</strong><small>{a.spaceId ? spaces.find(s => s.id === a.spaceId)?.name : t('monitor.unplaced')} · {a.category ? t(`${a.kind==='facility-equipment'?'catalog.cat':'monitor.category'}.${a.category}`) : t('monitor.hallEquipment')}</small></span>{mode==='observations'&&<span className="asset-row-reading">{read(a.id) ? `${num(read(a.id)!.value, 1)} ${read(a.id)!.unit}` : '—'}<small>{status(a.id)}</small></span>}</button>) : <p className="hint">{t('monitor.noAssets')}</p>}</div>
        </div>
        {reviews.some(r => r.problems.length) && <details className="facility-placement-issues"><summary>{t('monitor.reviewPlacements')}</summary>{reviews.filter(r => r.problems.length).map((r, i) => <div key={r.placement.id + i}><p><code>{r.placement.assetId}</code> · {r.problems.map(p => t(`monitor.problem.${p}`)).join(' · ')}</p>{!inventory.assets.some(a => a.id === r.placement.assetId) && <button className="btn danger sm" disabled={readOnly} onClick={() => update(p => { p.facilityPlacements = p.facilityPlacements?.filter(x => x.id !== r.placement.id); })}>{t('monitor.removePlacement')}</button>}</div>)}</details>}
      </div>
      <aside className="facility-asset-inspector" aria-label={t('monitor.inspector')}>
        {!asset ? <p className="hint">{t('monitor.chooseAsset')}</p> : <>
          <h3>{asset.name}</h3><code className="asset-id">{asset.id}</code>
          {canPlaceFacilityAsset(asset) ? <section className="asset-placement-editor"><h3>{t('monitor.placement')}</h3><p className="hint">{t('monitor.envelopeHint')}</p>
            {!envelope ? <button className="btn primary" disabled={readOnly || !eligibleRooms.length} onClick={() => { const s = eligibleRooms.find(s => s.id === room?.id) ?? eligibleRooms[0]; setRoomId(s.id); const dims=asset.catalogId?findCatalogItem(asset.catalogId)?.dims:undefined;setDraft({ id: randomUuid(), assetId: asset.id, spaceId: s.id, position: { x: 1, y: 1 }, width: dims?.w??3, depth: dims?.d??1.2, height: dims?.h??2.2, rotation: 0 });setLocating(true); }}>{t('monitor.place')}</button> : <fieldset disabled={readOnly||!!equipmentRequest}>
              <div className="asset-fields"><label>{t('monitor.space')}<select value={envelope.spaceId} onChange={e => { patch({ spaceId: e.target.value }); setRoomId(e.target.value); }}>{!spaces.some(s => s.id === envelope.spaceId) && <option value={envelope.spaceId}>{t('monitor.problem.space-missing')}</option>}{eligibleRooms.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
                <div className="asset-dimensions">{(['x', 'y'] as const).map(axis => <NumberField key={axis} label={t(`monitor.local.${axis}`)} unit="m" step={.1} value={envelope.position[axis]} onChange={v => patch({ position: { ...envelope.position, [axis]: v } })} />)}{(['width', 'depth', 'height'] as const).map(k => <NumberField key={k} label={t(`monitor.${k}`)} unit="m" min={.1} step={.1} value={envelope[k]} onChange={v => patch({ [k]: v })} />)}<label>{t('monitor.rotation')}<select value={envelope.rotation} onChange={e => patch({ rotation: Number(e.target.value) as FacilityPlacement['rotation'] })}>{[0, 90, 180, 270].map(r => <option key={r} value={r}>{r}°</option>)}</select></label></div>
                <label>{t('cabling.notes')}<textarea rows={2} maxLength={4000} value={envelope.notes ?? ''} onChange={e => patch({ notes: e.target.value })} /></label>
              </div>
              {problems.length > 0 && <ul className="error" role="alert">{problems.map(p => <li key={p}>{t(`monitor.problem.${p}`)}</li>)}</ul>}
              <div className="row wrap asset-placement-actions"><button className="btn sm" aria-pressed={locating} onClick={() => { if (!draft) setDraft({ ...envelope }); setRoomId(envelope.spaceId); setLocating(v => !v); setFocus(true); }}>{t('monitor.locate')}</button>
                {saved && <button className="btn danger sm" disabled={!!draft} onClick={() => update(p => { p.facilityPlacements = p.facilityPlacements?.filter(x => x.id !== saved.id); })}>{t('monitor.removePlacement')}</button>}
                {draft && <><button className="btn sm" onClick={() => { setDraft(null); setLocating(false); }}>{t('facility.cancel')}</button><button className="btn primary sm" disabled={!!problems.length} onClick={() => { try { saveFacilityPlacement(structuredClone(project), inventory, draft); update(p => saveFacilityPlacement(p, inventory, draft)); setDraft(null); setLocating(false); setNotice(t('monitor.placementSaved')); } catch { setError(t('monitor.saveError')); } }}>{t('monitor.savePlacement')}</button></>}
              </div>
            </fieldset>}
          </section> : <p className="hint">{t(asset.id.startsWith('equipment:') ? 'monitor.hallLocationHint' : 'monitor.logicalNodeHint')}</p>}
          <AssetConnections inventory={inventory} assetId={asset.id} onChoose={chooseAsset} />
          {asset.kind==='facility-equipment'&&<button className="btn danger sm" disabled={readOnly||!!draft||!!equipmentRequest} onClick={()=>{update(p=>{p.facilityEquipment=p.facilityEquipment?.filter(e=>'facility:'+e.id!==asset.id);p.facilityPlacements=p.facilityPlacements?.filter(e=>e.assetId!==asset.id);p.monitoringRules=p.monitoringRules?.filter(r=>r.assetId!==asset.id);if(p.facilityPowerBindings)delete p.facilityPowerBindings[asset.id];});setSelectedId('');}}>{t('facility.equipment.remove')}</button>}
          {mode==='observations'&&<ObservationInspector key={asset.id + metric} asset={asset} inventory={inventory} metric={metric} observation={read(asset.id)} dataKind={dataKind} now={now} refreshKey={refreshKey} />}
        </>}
      </aside>
    </div>
  </div>;
}
function AssetConnections({ inventory, assetId, onChoose }: { inventory: OperationsInventory; assetId: string; onChoose: (id: string) => void }) {
  const { t } = useI18n(), edges = inventory.relationships.filter(r => r.kind === 'feeds' && (r.from === assetId || r.to === assetId));
  return !edges.length ? null : <details className="asset-connections" data-ro-allow><summary>{t('monitor.connections')} ({edges.length})</summary>{edges.map(edge => { const id = edge.from === assetId ? edge.to : edge.from; return <button className="btn ghost sm" key={edge.id} onClick={() => onChoose(id)}>{edge.from === assetId ? '→' : '←'} {inventory.assets.find(a => a.id === id)?.name ?? id}</button>; })}</details>;
}
