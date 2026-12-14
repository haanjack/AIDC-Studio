import {useMemo,useState} from 'react';
import {analyzeReadiness,planningMode,resolveCatalog,validatePlanning,FACILITY_SERVICE_CATEGORIES,type FacilityServiceGroup,type FacilityIncident,type ScheduleAdjustment} from '@aidc/core';
import {useApp} from '../store/appStore.ts';
import {useT} from '../i18n/index.ts';
import {DataTable,NumberField,SelectField,TextField} from '../ui/controls.tsx';
import {fmtPower} from '../app/format.ts';
import {randomUuid} from '../app/session.ts';

export function FacilityServicePlanning() {
  const project=useApp(s=>s.project);
  return <FacilityServicePlanningBody key={project.id}/>;
}
function FacilityServicePlanningBody() {
  const project=useApp(s=>s.project),analysis=useApp(s=>s.analysis),libraryVersion=useApp(s=>s.libraryVersion),update=useApp(s=>s.update),setSelection=useApp(s=>s.setSelection),t=useT();
  const catalog=useMemo(()=>resolveCatalog(project),[project,libraryVersion]),report=useMemo(()=>analysis?analyzeReadiness(project,analysis):null,[project,analysis]);
  const [name,setName]=useState(''),[service,setService]=useState<FacilityServiceGroup['service']>('liquid'),[redundancy,setRedundancy]=useState<FacilityServiceGroup['redundancy']>('n+1'),[rackIds,setRackIds]=useState<string[]>([]),[assetIds,setAssetIds]=useState<string[]>([]),[capacities,setCapacities]=useState<Record<string,number>>({}),[groupSource,setGroupSource]=useState('');
  const [editingId,setEditingId]=useState('');
  const [incidentAsset,setIncidentAsset]=useState(''),[start,setStart]=useState(project.planning?.asOf??project.schedule.projectStart),[end,setEnd]=useState(''),[reason,setReason]=useState(''),[source,setSource]=useState(''),[taskId,setTaskId]=useState(''),[error,setError]=useState('');
  const categories=['ups','transformer','switchgear','generator','battery','rpp','cdu','crah','chiller','dry-cooler','cooling-tower','fan-wall'];
  const assets=[...project.equipment.map(e=>({id:'equipment:'+e.id,name:e.tag,catalogId:e.catalogId})),...(project.facilityEquipment??[]).map(e=>({id:'facility:'+e.id,name:e.name,catalogId:e.catalogId}))].filter(e=>categories.includes(catalog.items.get(e.catalogId)?.category??''));
  const racks=project.equipment.filter(e=>catalog.items.get(e.catalogId)?.category==='gpu-rack');
  const serviceAssets=assets.filter(a=>FACILITY_SERVICE_CATEGORIES[service].includes(catalog.items.get(a.catalogId)?.category??''));
  const unitCapacity=(id:string)=>{const item=catalog.items.get(assets.find(a=>a.id===id)?.catalogId??'');return item?.capacity?.coolingKW??item?.capacity?.powerKW??(item?.capacity?.powerKVA??0)*.95;};
  const groups=project.planning?.serviceGroups??[],incidents=project.planning?.incidents??[];
  const selectedAsset=assets.some(a=>a.id===incidentAsset)?incidentAsset:assets[0]?.id??'';
  const affectedRackIds=new Set(groups.filter(g=>g.units.some(u=>u.assetId===selectedAsset)).flatMap(g=>g.rackIds));
  const affectedWaves=new Set(racks.filter(r=>affectedRackIds.has(r.id)).map(r=>r.waveId??project.schedule.waves.find(w=>r.podId&&w.podIds.includes(r.podId))?.id??project.schedule.waves[0]?.id));
  const affectedTasks=analysis?.schedule.tasks.filter(task=>!!task.waveId&&affectedWaves.has(task.waveId))??[];
  const patch=(values:Partial<NonNullable<typeof project.planning>>)=>update(d=>{d.planning={mode:planningMode(d),...d.planning,...values};});
  const addGroup=()=>{
    const group:FacilityServiceGroup={id:editingId||randomUuid(),name:name.trim(),service,redundancy,rackIds:[...rackIds],source:groupSource.trim(),units:assetIds.map(assetId=>({assetId,capacityKW:capacities[assetId]??unitCapacity(assetId)}))};
    const next=[...groups.filter(g=>g.id!==group.id),group];
    try{if(!group.source||group.units.some(u=>u.capacityKW<=0||!serviceAssets.some(a=>a.id===u.assetId))||group.rackIds.some(id=>!racks.some(r=>r.id===id)))throw new Error();validatePlanning({mode:planningMode(project),...project.planning,serviceGroups:next});patch({serviceGroups:next});setEditingId('');setName('');setAssetIds([]);setRackIds([]);setError('');}catch(error){setError(t(error instanceof Error&&error.message==='planning-unit-double-booked'?'planning.unitAlreadyAssigned':'planning.invalidFacility'));}
  };
  const addIncident=()=>{
    const incident:FacilityIncident={id:randomUuid(),assetId:selectedAsset,start,...(end?{end}:{}),reason:reason.trim(),source:source.trim()};
    try {
      if(!assets.some(a=>a.id===selectedAsset)||taskId&&(!end||!affectedTasks.some(task=>task.id===taskId)))throw new Error();
      validatePlanning({mode:planningMode(project),...project.planning,incidents:[...incidents,incident]});
      const change:ScheduleAdjustment|undefined=taskId?{id:'incident:'+incident.id,taskId,kind:'maintenance',notBefore:end,reason:incident.reason,source:incident.source,recordedAt:new Date().toISOString()}:undefined;
      update(d=>{d.planning={mode:planningMode(d),...d.planning,incidents:[...(d.planning?.incidents??[]),incident]};if(change)d.schedule.adjustments=[...(d.schedule.adjustments??[]),change];});
      setReason('');setError('');
    } catch {setError(t('planning.invalidFacility'));}
  };
  return <details className="planning-editor" data-facility-service-planning><summary>{t('planning.facilityTitle')}</summary>
    <p className="hint">{t('planning.facilityHint')}</p>
    {error&&<p role="alert" className="error">{error}</p>}
    <div className="fields-2">
      <TextField label={t('planning.serviceName')} value={name} onChange={setName}/>
      <SelectField label={t('planning.service')} value={service} options={['power','liquid','air'].map(value=>({value,label:t(`planning.service.${value}`)}))} onChange={value=>{setService(value as FacilityServiceGroup['service']);setAssetIds([]);}}/>
      <SelectField label={t('planning.redundancy')} value={redundancy} options={['none','n+1'].map(value=>({value,label:t(`planning.redundancy.${value}`)}))} onChange={value=>setRedundancy(value as FacilityServiceGroup['redundancy'])}/>
      <TextField label={t('planning.source')} value={groupSource} onChange={setGroupSource}/>
    </div>
    <div className="fields-2"><fieldset className="planning-picklist"><legend>{t('planning.unitAssets')}</legend>
      {!serviceAssets.length&&<p className="hint">{t('planning.noFacilityAssets')}</p>}
      {serviceAssets.map(asset=><div key={asset.id}><label className="planning-check"><input type="checkbox" checked={assetIds.includes(asset.id)} onChange={e=>setAssetIds(ids=>e.target.checked?[...ids,asset.id]:ids.filter(id=>id!==asset.id))}/>{asset.name}</label>
        {assetIds.includes(asset.id)&&<NumberField label={`${asset.name} · ${t('planning.unitCapacity')}`} unit="kW" min={1} max={1e9} value={capacities[asset.id]??unitCapacity(asset.id)} onChange={value=>setCapacities(values=>({...values,[asset.id]:value}))}/>}
      </div>)}
    </fieldset><fieldset className="planning-picklist"><legend>{t('planning.coverage')}</legend>
      {project.halls.map(hall=><div key={hall.id}>
        <label className="planning-check"><input type="checkbox" checked={racks.some(r=>r.hallId===hall.id)&&racks.filter(r=>r.hallId===hall.id).every(r=>rackIds.includes(r.id))} onChange={e=>setRackIds(ids=>e.target.checked?[...new Set([...ids,...racks.filter(r=>r.hallId===hall.id).map(r=>r.id)])]:ids.filter(id=>!racks.some(r=>r.id===id&&r.hallId===hall.id)))}/>{hall.name}</label>
        {racks.filter(r=>r.hallId===hall.id).map(rack=><label className="planning-check" key={rack.id}><input type="checkbox" checked={rackIds.includes(rack.id)} onChange={e=>setRackIds(ids=>e.target.checked?[...ids,rack.id]:ids.filter(id=>id!==rack.id))}/>{rack.tag}</label>)}
      </div>)}
    </fieldset></div>
    <div className="row"><button className="btn" disabled={!name.trim()||!groupSource.trim()||!assetIds.length||!rackIds.length} onClick={addGroup}>{t(editingId?'planning.saveService':'planning.addService')}</button>{editingId&&<button className="btn ghost" onClick={()=>{setEditingId('');setName('');setAssetIds([]);setRackIds([]);}}>{t('planning.cancelEdit')}</button>}</div>
    {!!groups.length&&<DataTable rows={groups} rowKey={g=>g.id} columns={[
      {key:'name',header:t('planning.serviceName'),render:g=><button className="btn ghost sm" data-ro-allow onClick={()=>setSelection(g.rackIds.filter(id=>racks.some(r=>r.id===id)))}>{g.name}</button>},
      {key:'type',header:t('planning.service'),render:g=>t(`planning.service.${g.service}`)},
      {key:'capacity',header:t('planning.unitCapacity'),render:g=>{const r=report?.groups.find(r=>r.group.id===g.id);return <>{fmtPower(r?.capacityKW)} · {t('planning.offlineUnits',{n:r?.offline.length??0})}{!!r?.invalid.length&&<p className="warning">{t('planning.invalidMapping')}</p>}</>;}},
      {key:'source',header:t('planning.source'),render:g=>g.source??'—'},
      {key:'edit',header:'',render:g=><button className="btn ghost sm" onClick={()=>{setEditingId(g.id);setName(g.name);setService(g.service);setRedundancy(g.redundancy);setRackIds([...g.rackIds]);setAssetIds(g.units.map(u=>u.assetId));setCapacities(Object.fromEntries(g.units.map(u=>[u.assetId,u.capacityKW])));setGroupSource(g.source??'');}}>{t('planning.edit')}</button>},
      {key:'remove',header:'',render:g=><button className="btn ghost sm" onClick={()=>patch({serviceGroups:groups.filter(row=>row.id!==g.id)})}>{t('planning.remove')}</button>},
    ]}/>}
    <h3>{t('planning.incident')}</h3><p className="hint">{t('planning.incidentScope')}</p>
    <div className="fields-2">
      <SelectField label={t('planning.unitAssets')} value={selectedAsset} options={assets.map(a=>({value:a.id,label:a.name}))} onChange={value=>{setIncidentAsset(value);setTaskId('');}}/>
      <TextField label={t('planning.incidentStart')} type="date" value={start} onChange={setStart}/>
      <TextField label={t('planning.incidentEnd')} type="date" value={end} onChange={setEnd}/>
      <SelectField label={t('planning.scheduleImpact')} value={taskId} options={[{value:'',label:t('planning.noScheduleImpact')},...affectedTasks.map(task=>({value:task.id,label:task.name}))]} onChange={setTaskId}/>
      <TextField label={t('planning.reason')} value={reason} onChange={setReason}/>
      <TextField label={t('planning.source')} value={source} onChange={setSource}/>
    </div>
    <button className="btn" disabled={!selectedAsset||!reason.trim()||!source.trim()||!start} onClick={addIncident}>{t('planning.addIncident')}</button>
    {!!incidents.length&&<DataTable rows={incidents} rowKey={i=>i.id} columns={[
      {key:'asset',header:t('planning.unitAssets'),render:i=>assets.find(a=>a.id===i.assetId)?.name??i.assetId},
      {key:'date',header:t('planning.incidentStart'),render:i=>`${i.start} → ${i.end??'—'}`},
      {key:'reason',header:t('planning.reason'),render:i=>i.reason},
      {key:'source',header:t('planning.source'),render:i=>i.source},
      {key:'remove',header:'',render:i=><button className="btn ghost sm" onClick={()=>update(d=>{d.planning!.incidents=d.planning?.incidents?.filter(row=>row.id!==i.id);d.schedule.adjustments=d.schedule.adjustments?.filter(a=>a.id!=='incident:'+i.id);})}>{t('planning.remove')}</button>},
    ]}/>}
  </details>;
}
