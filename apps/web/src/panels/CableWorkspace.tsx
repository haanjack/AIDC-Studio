import { CableRoutePreview } from './CableRoutePreview.tsx';
import {CableSizingPanel} from './CableSizingPanel.tsx';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { cableConnectionView, isOpticalCable, exportPhysicalTopology, buildCableSchedule, buildGeneratedCableSchedule, buildSwitchUnits, cableEditFromRow, cableEndpointKey, cablePortInventory, cableScheduleCsv, cableScheduleHtml,
  cableTypes, resolveCablePlan, summarizeCableSchedule, type CableEdit, type CablePlanRow } from '@aidc/core';
import { useApp, type AnalysisFocus } from '../store/appStore.ts';
import { useI18n } from '../i18n/index.ts';
import { useCableFocus } from '../app/cablingNav.ts';
import { downloadText } from '../app/api.ts';
import { randomUuid } from '../app/session.ts';
import { DataTable, Empty } from '../ui/controls.tsx';
import { useModal } from '../ui/useModal.ts';

const PAGE_SIZE = 50;
export function CableWorkspace() {
  const { t, num } = useI18n();
  const project = useApp(s => s.project), analysis = useApp(s => s.analysis), libraryVersion = useApp(s => s.libraryVersion);
  const update = useApp(s => s.update);
  const focus = useCableFocus();
  const detailsId = useId();
  const [query, setQuery] = useState(''), [fabric, setFabric] = useState('all'), [state, setState] = useState('all'), [source, setSource] = useState('all');
  const [optical,setOptical]=useState(false);
  const [page, setPage] = useState(0), [edit, setEdit] = useState<CableEdit | null>(null);
  const [sizingOpen, setSizingOpen] = useState(false);
  const [cableProjectId, setCableProjectId] = useState(project.id);
  if (cableProjectId !== project.id) {
    setCableProjectId(project.id);
    setQuery('');
    setFabric('all');
    setState('all');
    setSource('all');
    setOptical(false);
    setPage(0);
    setEdit(null);
  }
  const data = useMemo(() => {
    if (!analysis) return null;
    const baseline = analysis.network.cablePlan?.baseline ?? buildGeneratedCableSchedule(project, analysis), units = buildSwitchUnits(project, analysis);
    const plan = analysis.network.cablePlan ?? resolveCablePlan(project, baseline, units);
    const active = buildCableSchedule(project, analysis);
    const summary = summarizeCableSchedule(active, units);
    let conflictCount = 0, manualCount = 0, disabledCount = 0;
    for (const row of plan.rows) {
      if (row.state === 'conflict') conflictCount++;
      if (row.source === 'manual') manualCount++;
      if (row.state === 'disabled') disabledCount++;
    }
    const activeLengthKm = active.reduce((sum, row) => sum + row.lengthM, 0) / 1000;
    const types = new Map(cableTypes().map(c => [c.id, c.name]));
    const notes = new Map((project.network.cableEdits ?? []).map(e => [e.id, e.notes]));
    return { baseline, units, plan, active, summary, conflictCount, manualCount, disabledCount, activeLengthKm, types, notes };
  }, [project, analysis, libraryVersion]);
  const q = query.trim().toLowerCase();
  const filtered = useMemo(() => {
    if (!data) return [] as CablePlanRow[];
    return data.plan.rows.filter(r => (fabric === 'all' || r.fabricKey === fabric) && (state === 'all' || r.state === state) && (source === 'all' || r.source === source) && (!optical || isOpticalCable(project, r.cableTypeId))
      && (!q || [r.cableId, r.fromPort, r.toPort, r.fabric, r.tier, r.wave, data.types.get(r.cableTypeId), r.cableTypeId, r.editId ? data.notes.get(r.editId) : '', ...r.problems].join(' ').toLowerCase().includes(q)));
  }, [data, fabric, state, source, optical, project, q]);
  const filteredActive = useMemo(() => filtered.filter(r => r.state === 'active'), [filtered]);
  // A connection handed over from elsewhere (the network study's path test, the inspector's connection list) has to land on its
  // row: when a filter would hide it the filters are cleared, and the list turns to its page — once per connection, so that
  // paging and filtering stay free while it is open.
  const focusedKey = focus.projectId === project.id ? focus.key : '';
  const handledFocus = useRef('');
  useEffect(() => {
    const id = `${project.id}|${focusedKey}`;
    if (handledFocus.current === id || !focusedKey || !data) return;
    handledFocus.current = id;
    const inFiltered = filtered.findIndex(r => r.connectionKey === focusedKey), inPlan = data.plan.rows.findIndex(r => r.connectionKey === focusedKey);
    if (inFiltered < 0 && inPlan >= 0) { setFabric('all'); setState('all'); setSource('all'); setOptical(false); setQuery(''); }
    const index = inFiltered >= 0 ? inFiltered : inPlan;
    if (index >= 0) setPage(Math.floor(index / PAGE_SIZE));
  }, [project.id, focusedKey, data, filtered]);
  if (!analysis || !data) return <Empty>{t('network.common.noAnalysis')}</Empty>;
  const { plan, baseline, units, active, summary, conflictCount, manualCount, disabledCount, activeLengthKm, types, notes } = data;
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE)), current = Math.min(page, pages - 1);
  const visible = filtered.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE);
  const selected = focus.projectId === project.id ? filtered.find(r => r.connectionKey === focus.key) : undefined;
  const select = (r: CablePlanRow) => useCableFocus.getState().focus(project.id, r.connectionKey);
  const reset = () => setPage(0);
  const openEdit = (r: CablePlanRow) => setEdit(r.editId ? structuredClone(project.network.cableEdits!.find(e => e.id === r.editId)!) : cableEditFromRow(r, randomUuid()));
  const showPath = (row: CablePlanRow) => {
    const s = useApp.getState();
    const from = project.equipment.find((e) => e.id === row.fromEndpoint.equipmentId);
    const to = project.equipment.find((e) => e.id === row.toEndpoint.equipmentId);
    const hall = project.halls.find((h) => h.id === from?.hallId);
    select(row);
    if (hall) s.setHall(hall.id);
    s.setCameraMode('orbit');
    s.setEditMode(false);
    s.setSelection([...new Set([row.fromEndpoint.equipmentId, row.toEndpoint.equipmentId])]);
    s.setOverlays({ cables: true });
    let focus: AnalysisFocus | undefined = from ? { equipmentId: from.id } : undefined;
    if (from && to && hall && from.hallId === to.hallId) {
      const routed=cableConnectionView(project,analysis,row).segments.flatMap(s=>s.points).map(p=>({x:p.x-hall.origin.x,y:p.y-hall.origin.y,z:p.z}));
      const points=[...routed,{...from.position,z:0},{...to.position,z:0}],x0=Math.min(...points.map(p=>p.x)),x1=Math.max(...points.map(p=>p.x)),y0=Math.min(...points.map(p=>p.y)),y1=Math.max(...points.map(p=>p.y));
      const x=(x0+x1)/2,y=(y0+y1)/2;
      const distance=Math.max(6,Math.max(x1-x0,y1-y0)+5),z=Math.max(4,distance*.65,...points.map(p=>p.z+2)),height=z-1.3;
      focus = { pose: {
        x: x - distance * .8, y: y - distance * .6, z,
        yaw: Math.atan2(.6, .8) * 180 / Math.PI, pitch: -Math.atan2(height, distance) * 180 / Math.PI,
        targetDistanceM: Math.hypot(distance, height),
      } };
    }
    s.openAnalysis3D({ focus });
  };
  return <div className="cable-workspace" data-cable-workspace>
    <div className="cable-heading cable-workspace-heading">
      <h2>{t('cabling.title')}</h2>
      <details className="cable-exports" data-ro-allow>
        <summary>{t('cabling.export')}</summary>
        <div className="row wrap">
          <button type="button" className="btn sm" data-ro-allow onClick={() => downloadText(cableScheduleCsv(filteredActive), 'cables.csv', 'text/csv;charset=utf-8')}>{t('cabling.csv')}</button>
          <button type="button" className="btn sm" data-ro-allow onClick={() => downloadText(cableScheduleHtml(project, filteredActive, project.locale ?? 'en', new Date().toISOString()), 'cables.html', 'text/html')}>{t('cabling.html')}</button>
          <button type="button" className="btn sm" data-ro-allow onClick={() => downloadText(JSON.stringify(exportPhysicalTopology(project, analysis), null, 2), 'topology.json', 'application/json')}>{t('cabling.topologyJson')}</button>
        </div>
      </details>
    </div>
    {plan.topologyChanged && <p className="hint">{t('cabling.topologyEstimate')}</p>}
    <div className="cable-filters" data-ro-allow>
      <label>{t('network.sch.search')}<input type="search" value={query} data-testid="schedule-search" placeholder={t('cabling.searchHint')} onChange={e=>{setQuery(e.target.value);reset();}} /></label>
      <label>{t('cabling.fabric')}<select value={fabric} onChange={e=>{setFabric(e.target.value);reset();}}><option value="all">{t('cabling.all')}</option>{['scale-out','frontend','storage','oob'].map(k=><option key={k} value={k}>{k}</option>)}</select></label>
      <label>{t('cabling.source')}<select value={source} onChange={e=>{setSource(e.target.value);reset();}}><option value="all">{t('cabling.all')}</option>{['automatic','manual'].map(k=><option key={k} value={k}>{t(`cabling.${k}`)}</option>)}</select></label>
      <label>{t('cabling.state')}<select value={state} onChange={e=>{setState(e.target.value);reset();}}><option value="all">{t('cabling.all')}</option>{['active','disabled','conflict'].map(k=><option key={k} value={k}>{t(`cabling.${k}`)}</option>)}</select></label>
    </div>
    <div className="row wrap" data-ro-allow>
      <button type="button" className="btn sm" onClick={() => {
        setFabric('scale-out');
        setOptical(true);
        setState('active');
        setSource('all');
        setQuery('');
        reset();
        const row = plan.rows.find(row => row.state === 'active' && row.fabricKey === 'scale-out' && isOpticalCable(project, row.cableTypeId));
        if (row) select(row);
        else useCableFocus.getState().focus(project.id, '');
      }}>{t('cabling.optical.preset')}</button>
      <label className="check">
        <input type="checkbox" checked={optical} onChange={event => { setOptical(event.target.checked); reset(); }} />
        {t('cabling.optical.only')}
      </label>
    </div>
    <div className="cable-pagination" data-ro-allow><div className="row wrap"><span aria-live="polite">{t('cabling.showing',{start:filtered.length ? current*PAGE_SIZE+1 : 0,end:Math.min((current+1)*PAGE_SIZE,filtered.length),total:num(filtered.length)})}{filtered.length!==plan.rows.length&&` · ${t('cabling.totalRows',{n:num(plan.rows.length)})}`}</span>
      {conflictCount > 0 && <span className="cable-conflict-count">{t('cabling.conflict')} {num(conflictCount)}</span>}
      {selected && <a href={`#${detailsId}`}>{t('cabling.detail')} · {selected.cableId}</a>}</div>
      <div className="row"><button className="btn sm" disabled={!current} aria-label={t('cabling.first')} onClick={()=>setPage(0)}>«</button>
      <button className="btn sm" disabled={!current} onClick={()=>setPage(current-1)}>{t('cabling.prev')}</button><span>{current+1} / {num(pages)}</span>
      <button className="btn sm" disabled={current+1>=pages} onClick={()=>setPage(current+1)}>{t('cabling.next')}</button>
      <button className="btn sm" disabled={current+1>=pages} aria-label={t('cabling.last')} onClick={()=>setPage(pages-1)}>»</button></div></div>
    <div className="cable-list-and-detail"><div className="cable-table"><DataTable columns={[
      {key:'id',header:t('network.sch.col.id'),width:145,render:(r:CablePlanRow)=><button data-ro-allow className="cable-select" aria-pressed={selected?.connectionKey===r.connectionKey} onClick={()=>select(r)}>{r.cableId}</button>},
      {key:'from',header:t('network.sch.col.from'),width:200,render:(r)=><span className="cable-end"><strong>{r.fromRack}</strong><code>{r.fromEndpoint.port}</code></span>},
      {key:'to',header:t('network.sch.col.to'),width:200,render:r=><span className="cable-end"><strong>{r.toRack}</strong><code>{r.toEndpoint.port}</code></span>},
      {key:'type',header:t('network.sch.col.type'),width:200,render:r=>types.get(r.cableTypeId)??r.cableTypeId},
      {key:'length',header:t('network.sch.col.length'),num:true,width:75,render:r=>`${r.lengthM.toFixed(1)} m`},
      {key:'state',header:t('cabling.state'),width:140,render:r=><span className={`cable-state ${r.state}`}>{t(`cabling.${r.source}`)} · {t(`cabling.${r.state}`)}</span>},
    ]} rows={visible} rowKey={r=>r.connectionKey} onRowClick={r=>select(r)} selectedKeys={selected?[selected.connectionKey]:[]} maxHeight="52vh" /></div>
    {!filtered.length && <Empty>{t('cabling.noResults')}</Empty>}
    <details className="task-reference cable-picker" data-ro-allow>
      <summary>{t('workflow.reports.selected')}</summary>
      <select aria-label={t('workflow.reports.selected')} data-cable-quick-select value={selected?.connectionKey ?? ''} onChange={e=>{const row=visible.find(r=>r.connectionKey===e.target.value);if(row)select(row);}}><option value="">—</option>{visible.map(r=><option key={r.connectionKey} value={r.connectionKey}>{r.cableId} · {r.fromRack} → {r.toRack}</option>)}</select>
    </details>
    {selected && <section className="cable-detail" id={detailsId} tabIndex={-1} aria-label={t('cabling.detail')}>
      <div className="cable-heading"><div><h3>{selected.cableId}</h3>{selected.state !== 'active' && <p className="hint">{selected.fromPort} → {selected.toPort}</p>}</div><div className="row wrap">
        <button className="btn" data-ro-allow disabled={selected.state!=='active'} onClick={()=>showPath(selected)}>{t('cabling.showPath')}</button>
        <button className="btn" onClick={() => setEdit({ ...cableEditFromRow(selected,randomUuid()),baseKey:undefined,disabled:false })}>{t('cabling.add')}</button>
        {selected.source==='manual' && <button className="btn" onClick={()=>update(d=>{d.network.cableEdits=d.network.cableEdits?.filter(e=>e.id!==selected.editId);})}>{t('cabling.reset')}</button>}
        <button className="btn ghost" data-ro-allow onClick={()=>{useCableFocus.getState().focus(project.id,'');useApp.getState().select(null);}}>{t('cabling.clear')}</button>
        <button className="btn primary" onClick={()=>openEdit(selected)}>{t('cabling.edit')}</button></div></div>
      {selected.problems.length>0 && <ul className="cable-problems" role="status">{selected.problems.map(p=><li key={p}>{t(`cabling.problem.${p}`)}</li>)}</ul>}
      {selected.editId&&notes.get(selected.editId)&&<p><strong>{t('cabling.notes')}: </strong>{notes.get(selected.editId)}</p>}
      <p className="hint">{t('cabling.retention')}</p>
      {selected.state === 'active' && <>
        <p className="hint">{t('workflow.reports.physical')}</p>
        <CableRoutePreview project={project} analysis={analysis} row={selected} heading={t('cabling.optical.preview')} />
      </>}
    </section>}
    </div>
    <details className="task-reference cable-cost-output" onToggle={(e) => setSizingOpen((e.currentTarget as HTMLDetailsElement).open)}>
      <summary>{t('workflow.reports.installation')}</summary>
      {sizingOpen && <CableSizingPanel project={project} analysis={analysis} />}
    </details>
    <details className="task-reference">
      <summary>{t('cabling.summary')}</summary>
      <dl className="cable-counts">
        <div><dt>{t('cabling.totalActive')}</dt><dd>{num(summary.cables)} · {num(activeLengthKm, 1)} km</dd></div>
        <div><dt>{t('cabling.manual')}</dt><dd>{num(manualCount)}</dd></div>
        <div><dt>{t('cabling.conflict')}</dt><dd>{num(conflictCount)}</dd></div>
        <div><dt>{t('cabling.disabled')}</dt><dd>{num(disabledCount)}</dd></div>
      </dl>
    </details>
    {edit && <CableEditor key={edit.id} initial={edit} baseline={baseline} units={units} onClose={()=>setEdit(null)} />}
  </div>;
}

function CableEditor({initial,baseline,units,onClose}:{initial:CableEdit;baseline:ReturnType<typeof buildGeneratedCableSchedule>;units:ReturnType<typeof buildSwitchUnits>;onClose:()=>void}) {
  const {t}=useI18n(), project=useApp(s=>s.project), libraryVersion=useApp(s=>s.libraryVersion), update=useApp(s=>s.update);
  const ref=useRef<HTMLFormElement>(null);useModal(ref,onClose);
  const [draft,setDraft]=useState(initial);
  const inventory=useMemo(()=>cablePortInventory(baseline,units),[baseline,units]);
  const { portsByEquipment, equipmentWithPorts, hallNameById } = useMemo(() => {
    const byEq = new Map<string, ReturnType<typeof inventory.values> extends Iterable<infer P> ? P[] : never>();
    for (const p of inventory.values()) {
      let arr = byEq.get(p.endpoint.equipmentId);
      if (!arr) { arr = []; byEq.set(p.endpoint.equipmentId, arr); }
      arr.push(p);
    }
    return {
      portsByEquipment: byEq,
      equipmentWithPorts: project.equipment.filter((e) => byEq.has(e.id)),
      hallNameById: new Map(project.halls.map((h) => [h.id, h.name])),
    };
  }, [inventory, project.equipment, project.halls]);
  const problems = useMemo(() => {
    const next = { ...project, network: { ...project.network, cableEdits: [...(project.network.cableEdits ?? []).filter(e => e.id !== draft.id), draft] } };
    const preview = resolveCablePlan(next, baseline, units).rows.filter(r => r.state === 'conflict');
    return [...new Set(preview.filter(r => r.editId === draft.id || r.problems.includes('port-occupied')).flatMap(r => r.problems))];
  }, [project, baseline, units, draft.id, draft.from, draft.to, draft.cableTypeId, draft.lengthM, draft.disabled]);
  const allCableTypes = useMemo(() => cableTypes(), [project.cableExtensions, libraryVersion]);
  const endpoint=(side:'from'|'to')=><fieldset><legend>{t(side==='from'?'network.sch.col.from':'network.sch.col.to')}</legend>
    <label>{t('cabling.rack')}<select value={draft[side].equipmentId} onChange={e=>setDraft({...draft,[side]:{equipmentId:e.target.value,port:''}})}>{equipmentWithPorts.map(e=><option key={e.id} value={e.id}>{hallNameById.get(e.hallId)} · {e.tag}</option>)}</select></label>
    <label>{t('cabling.port')}<input data-autofocus={side==='from'?'':undefined} list={`cable-${side}-ports`} value={draft[side].port} onChange={e=>setDraft({...draft,[side]:{...draft[side],port:e.target.value}})} /><datalist id={`cable-${side}-ports`}>{(portsByEquipment.get(draft[side].equipmentId)??[]).map(p=><option key={cableEndpointKey(p.endpoint)} value={p.endpoint.port} />)}</datalist></label></fieldset>;
  return <div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)onClose();}}><form ref={ref} className="modal cable-modal" role="dialog" aria-modal="true" aria-labelledby="cable-editor-title" onSubmit={e=>{e.preventDefault();if(problems.length&&!draft.disabled)return;update(d=>{d.network.cableEdits=[...(d.network.cableEdits??[]).filter(x=>x.id!==draft.id),draft];});onClose();}}>
    <h2 id="cable-editor-title">{t('cabling.editor')}</h2><div className="cable-editor-ends">{endpoint('from')}{endpoint('to')}</div>
    <label>{t('network.sch.col.type')}<select value={draft.cableTypeId} onChange={e=>setDraft({...draft,cableTypeId:e.target.value})}>{allCableTypes.map(c=><option key={c.id} value={c.id}>{c.name} · ≤ {c.maxReachM} m</option>)}</select></label>
    <div className="cable-editor-ends"><label>{t('network.sch.col.length')} (m)<input type="number" min="0.1" step="0.1" value={draft.lengthM} onChange={e=>setDraft({...draft,lengthM:Number(e.target.value)})} /></label>
    <label>{t('cabling.speed')} (Gbps)<input type="number" min="1" value={draft.speedGbps} onChange={e=>setDraft({...draft,speedGbps:Number(e.target.value)})} /></label></div>
    <label>{t('cabling.notes')}<input value={draft.notes??''} onChange={e=>setDraft({...draft,notes:e.target.value})} /></label>
    {draft.baseKey && <label className="check"><input type="checkbox" checked={!!draft.disabled} onChange={e=>setDraft({...draft,disabled:e.target.checked})} />{t('cabling.disableConnection')}</label>}
    {!draft.disabled&&problems.length>0&&<ul className="cable-problems" role="alert">{problems.map(p=><li key={p}>{t(`cabling.problem.${p}`)}</li>)}</ul>}
    <p className="hint">{t('cabling.editorHint')}</p><div className="section-actions"><button type="button" className="btn" onClick={onClose}>{t('cabling.cancel')}</button><button type="submit" className="btn primary" disabled={!draft.disabled&&problems.length>0}>{t('cabling.save')}</button></div>
  </form></div>;
}
