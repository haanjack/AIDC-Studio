import {useInspectorWidth} from './useInspectorWidth.ts';
import {useEffect,useMemo,useState,useRef,type ReactNode} from 'react';
import {useShallow} from 'zustand/react/shallow';
import {assessObservation,catalogImage,type InfrastructureObservation} from '@aidc/core';
import {useApp} from '../store/appStore.ts';
import {useI18n} from '../i18n/index.ts';
import {api,downloadText} from '../app/api.ts';
import {useCableFocus} from '../app/cablingNav.ts';
import {cachedPowerScenario,usePowerScenarioResult} from '../panels/PowerPanel.tsx';
import {useReadOnly} from '../ui/Collab.tsx';
import {RackDeviceTree} from './RackDeviceTree.tsx';
import {useRackDeviceFocus} from '../app/resourceNav.ts';
import {useRackComposerRequest} from '../app/rackComposerNav.ts';
import {PanelTabs} from '../ui/PanelTabs.tsx';
import {resourceDetail,latestResourceObservations} from './resourceData.ts';

export function ResourceInspector(){
 const {projectId,id}=useApp(useShallow(s=>({projectId:s.project.id,id:s.selection.length===1?s.selection[0]:undefined})));
 // Keying resets the selected internal device and tab when another rack/project is selected.
 return id?<ResourceInspectorBody key={`${projectId}:${id}`} equipmentId={id}/>:null;
}
export function ResourceInspectorBody({equipmentId,initialTab='spec',initialUnit}:{equipmentId:string;initialTab?:string;initialUnit?:number}){
 const resize=useInspectorWidth();
 const s=useApp(useShallow(st=>({
  project:st.project,
  analysis:st.analysis,
  serverOnline:st.serverOnline,
  thermalResult:st.thermal.result,
  powerScenario:st.powerScenario,
  view2dSplit:st.view2d.split,
  closeAnalysis3D:st.closeAnalysis3D,
  setPage:st.setPage,
  select:st.select,
  openAnalysis3D:st.openAnalysis3D,
  setEditMode:st.setEditMode,
  setOverlays:st.setOverlays,
 }))),readOnly=useReadOnly(),{t,num,date}=useI18n(),[tab,setTab]=useState(initialTab),[collapsed,setCollapsed]=useState(false);
 const [now,setNow]=useState(Date.now);
 useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),60000);return()=>clearInterval(timer);},[]);
 const importFile=useRef<HTMLInputElement>(null),[importError,setImportError]=useState(false);
 const [observations,setObservations]=useState<InfrastructureObservation[]>([]),[readingState,setReadingState]=useState('idle'),[refresh,setRefresh]=useState(0);
 const deviceFocus=useRackDeviceFocus(),deviceKey=deviceFocus.projectId===s.project.id&&deviceFocus.rackId===equipmentId?deviceFocus.key:undefined;
 const d=useMemo(()=>resourceDetail(s.project,s.analysis,equipmentId,initialUnit,deviceKey),[s.project,s.analysis,equipmentId,initialUnit,deviceKey]);
 useEffect(()=>{if(deviceKey&&d&&!d.slot)deviceFocus.choose(s.project.id,equipmentId);},[deviceKey,d,s.project.id,equipmentId,deviceFocus.choose]);
 const activeScenario=usePowerScenarioResult();
 const normal=useMemo(()=>s.analysis?cachedPowerScenario(s.project,s.analysis,{kind:'normal'}):null,[s.project,s.analysis]);
 useEffect(()=>{let active=true;setObservations([]);if(!s.serverOnline){setReadingState('offline');return;}
  setReadingState('loading');api.operationsObservations(s.project.id).then(r=>{if(active){setObservations(r.observations);setReadingState(r.truncated?'truncated':'ready');}}).catch(()=>{if(active)setReadingState('error');});return()=>{active=false;};
 },[s.project.id,s.serverOnline,refresh]);
 if(!d)return null;
 const {equipment:e,item,slot,deviceItem,map,nodeSpec,selectedDevice}=d,shown=deviceItem??item,compute=slot?(deviceItem?.compute??(slot.nodeIndex!==undefined?item.compute:undefined)):item.compute;
 const node=slot?.nodeIndex!==undefined,perNode=node&&!deviceItem?.compute&&!nodeSpec;
 const nodeCount=item.compute?.nodesPerRack??map?.slots.filter(s=>s.nodeIndex!==undefined).length??1;
 const gpus=nodeSpec?nodeSpec.gpu?.count:(perNode?(item.compute?.gpusPerNode??(item.compute?.gpus??0)/Math.max(1,nodeCount)):compute?.gpus);
 const cpuCount=nodeSpec?.cpu.count??(perNode?(item.compute?.cpus??0)/Math.max(1,nodeCount):compute?.cpus);
 const rackPower=(activeScenario??normal)?.racks?.find(r=>r.id===e.id);
 const thermal=s.thermalResult?.options.hallId===e.hallId?s.thermalResult.metrics:null;
 const heat=thermal?.racks.find(r=>r.id===e.id),cooler=thermal?.coolers.find(c=>c.id===e.id);
 const referenceImage=slot?(deviceItem?catalogImage(deviceItem):undefined):catalogImage(item);
 const readings=latestResourceObservations(observations,'equipment:'+e.id);
 const pair=(label:string,value:ReactNode)=><div key={label}><dt>{label}</dt><dd>{value??'—'}</dd></div>;
 const value=(n:number|undefined,suffix:string,digits=1)=>n===undefined?'—':`${num(n,digits)} ${suffix}`;
 const go = (page: 'layout' | 'network' | 'workload' | 'power' | 'cooling') => { s.closeAnalysis3D(); s.setPage(page); };
 return <aside ref={resize.panelRef} className="resource-inspector" data-analysis-selection aria-label={t('inspector.title')} onKeyDown={event=>{if(['Delete','Backspace'].includes(event.key)||(!event.ctrlKey&&!event.metaKey&&!event.altKey&&event.key.toLowerCase()==='r')){event.preventDefault();event.stopPropagation();return;}if(event.key==='Escape'){event.preventDefault();event.stopPropagation();s.select(null);}}} data-collapsed={collapsed||undefined}>
  <div className="resource-inspector-resize" role="separator" aria-orientation="vertical" aria-label={t('inspector.resize')} aria-valuenow={resize.width} aria-valuemin={280} aria-valuemax={640} tabIndex={0} onPointerDown={resize.down} onPointerMove={resize.move} onPointerUp={resize.up} onPointerCancel={resize.up} onLostPointerCapture={resize.up} onKeyDown={resize.key} onDoubleClick={resize.reset}/>
  <header className="resource-inspector-head"><div><span className="resource-inspector-kicker">{t('inspector.title')}</span><h2>{e.tag}</h2></div><button className="btn ghost sm" aria-label={t(collapsed?'inspector.expand':'inspector.collapse')} aria-expanded={!collapsed} onClick={()=>setCollapsed(!collapsed)}>{collapsed?'＋':'−'}</button><button className="btn ghost sm" aria-label={t('inspector.close')} onClick={()=>s.select(null)}>✕</button></header>
  {!collapsed&&<div className="resource-inspector-columns"><div className="resource-inspector-identity"><p>{item.name}</p><div className="row wrap"><span>{s.project.halls.find(h=>h.id===e.hallId)?.name}</span><button className="btn ghost sm" onClick={() => s.openAnalysis3D({ split: s.view2dSplit, focus: { equipmentId: e.id, view: 'front' } })}>{t('inspector.focus')}</button></div>
   {!!d.slots.length&&d.layout&&map&&<details className="inspector-structure"><summary>{t('inspector.structure')} · {d.slots.length}</summary><RackDeviceTree key={e.id} rackId={e.id} tag={e.tag} slots={d.slots} unit={map.unit} selected={slot} layout={d.layout} item={item} onSelect={unit=>{const device=d.layout?.devices.find(d=>d.slot.uStart===unit);deviceFocus.choose(s.project.id,e.id,device?.key);if(device)s.setEditMode(false);useCableFocus.getState().focus(s.project.id,'');}}/></details>}
   {slot&&<p className="hint">{slot.model} · {t(`catalog.source.${slot.source}`)}</p>}
  </div>
  <div className="resource-inspector-details"><PanelTabs label={t('inspector.title')} value={tab} onChange={setTab} options={['spec','network','simulation','readings'].map(value=>({value,label:t(`inspector.tab.${value}`)}))}>
   <div className="resource-inspector-content">
   {tab==='spec'&&<><h3>{t(slot?'inspector.deviceSpec':'inspector.rackSpec')}</h3><dl className="resource-facts">
    {pair(t('inspector.model'),nodeSpec?.name??deviceItem?.name??slot?.model??item.model)}
    {!slot&&pair(t('inspector.dimensions'),`${num(item.dims.w,2)} × ${num(item.dims.d,2)} × ${num(item.dims.h,2)} m`)}
    {slot&&pair(t('inspector.unit'),`${slot.uStart}–${slot.uEnd} ${map?.unit}`)}
    {slot&&pair(t('inspector.source'),t(`catalog.source.${slot.source}`))}{nodeSpec&&pair(t('inspector.specSource'),t(`catalog.source.${nodeSpec.source}`))}
    {(compute||node)&&<>{gpus!==undefined&&gpus>0&&pair('GPU',gpus!==undefined?`${num(gpus)} × ${nodeSpec?.gpu?.model??compute?.gpuModel??item.compute?.gpuModel}`:'—')}{gpus!==undefined&&gpus>0&&pair(t('inspector.hbm'),value(nodeSpec?.gpu?.memoryGB??compute?.gpuMemoryGB??item.compute?.gpuMemoryGB,'GB / GPU'))}{pair('CPU',`${num(cpuCount??0)} × ${nodeSpec?.cpu.model??compute?.cpuModel??item.compute?.cpuModel??'—'}`)}{compute&&gpus!==undefined&&gpus>0&&pair(t('inspector.nic'),`${compute.scaleOutPortsPerGpu} × ${compute.scaleOutPortGbps} Gb/s / GPU`)}{compute&&gpus!==undefined&&gpus>0&&pair(t('inspector.scaleup'),`${compute.scaleUp.family??compute.scaleUp.kind} · ${compute.scaleUp.domainSize} GPU`)}</>}
    {nodeSpec&&pair(t('inspector.systemMemory'),value(nodeSpec.memoryGB,'GB'))}
    {nodeSpec?.nics.map((nic,i)=>pair(`${t('inspector.adapter')} · ${nic.role} #${i+1}`,`${nic.count} × ${nic.portsPerNic} × ${nic.portGbps} Gb/s`))}
    {nodeSpec&&pair(t('inspector.nameplate'),value(nodeSpec.power.nameplateKW,'kW'))}
    {selectedDevice&&<>{pair(t('inspector.genericShape'),t(`inspector.group.${selectedDevice.kind}`))}{pair(t('inspector.dimensions'),`${num(selectedDevice.widthM,3)} × ${num(selectedDevice.depthM,3)} × ${num(selectedDevice.heightM,3)} m`)}{pair(t('inspector.shapeBasis'),t(selectedDevice.depthBasis==='catalog'?'inspector.catalogDepth':selectedDevice.depthBasis==='helios-interface-estimate'?'inspector.heliosDepth':'inspector.genericDepth'))}</>}
    {shown.switch&&<>{pair(t('inspector.fabric'),shown.switch.fabric)}{pair(t('inspector.ports'),`${shown.switch.ports} × ${shown.switch.portGbps} Gb/s`)}</>}
    {!!d.switches.length&&pair(t('inspector.switches'),d.switches.length)}
    {(!slot||deviceItem)&&shown.power&&pair(t('inspector.nameplate'),value(shown.power.nameplateKW,'kW'))}
    {!slot&&pair(t('inspector.position'),`${num(e.position.x,2)}, ${num(e.position.y,2)} m · ${e.rotationDeg}°`)}
   </dl>{selectedDevice&&<p className="hint">{t('inspector.geometryHint')}</p>}{selectedDevice&&!selectedDevice.servicePlacement.fits&&<p className="hint">{t('inspector.serviceDepthLimited')}</p>}{!!d.layout?.depthIssues.length&&<div role="alert"><p>{t('inspector.rackDepthInvalid',{depth:num(item.dims.d,3)})}</p><ul>{d.layout.depthIssues.map(({slot,depthM})=><li key={slot.uStart}>{slot.label} · {num(depthM,3)} m</li>)}</ul></div>}{d.layout&&!d.layout.frame.fitsHeight&&<p role="alert">{t('inspector.rackHeightInvalid')}</p>}{perNode&&<p className="hint">{t('inspector.nodeDerived')}</p>}{!slot&&item.description&&<p className="hint">{item.description}</p>}{referenceImage&&referenceImage.kind!=='schematic'&&<details className="resource-reference"><summary>{t('inspector.referenceImage')}</summary><img src={referenceImage.src} alt={shown.name} loading="lazy" onError={event=>{event.currentTarget.hidden=true;}}/>{referenceImage.credit&&<small>{referenceImage.credit}</small>}</details>}<button className="btn sm" onClick={()=>go('layout')}>{t('inspector.edit')}</button>{item.category.endsWith('-rack')&&<button className="btn sm" disabled={readOnly} onClick={()=>{useRackComposerRequest.getState().open(s.project.id,item.id,e.id);s.closeAnalysis3D();s.setPage('catalog');}}>{t('rackconfig.edit')}</button>}</>}
   {tab==='network'&&<><p className="resource-basis">{t('inspector.networkBasis')}</p>
    {!!d.switches.length&&<dl className="resource-facts">{d.switches.map(sw=>pair(`${sw.u} ${map?.unit} · ${sw.role}`,`${sw.fabricKey} · ${sw.ports} × ${sw.portGbps} Gb/s`))}{d.asns.map(a=>pair(a.deviceId,`ASN ${a.asn}`))}</dl>}
    <h3>{t('inspector.addresses')} <span className="secondary">{d.addresses.length}</span></h3>
    {d.addresses.length?<div className="resource-table"><table><thead><tr><th>{t('inspector.port')}</th><th>IP / VLAN</th></tr></thead><tbody>{d.addresses.slice(0,60).map((a,i)=><tr key={i}><td><code>{a.port}</code><small>{a.device}</small></td><td><code>{a.ip}</code>{a.ipv6&&<small>{a.ipv6}</small>}{a.vlan!==undefined&&<small>VLAN {a.vlan}</small>}{a.gw&&<small>GW {a.gw}</small>}</td></tr>)}</tbody></table></div>:<p className="hint">{t('inspector.noAddresses')}</p>}
    <h3>{t('inspector.connections')} <span className="secondary">{d.connections.length}</span></h3>
    {d.connections.length?<div className="resource-connections">{d.connections.slice(0,60).map((c,i)=><button key={`${c.row.connectionKey}:${i}`} className="resource-connection" onClick={()=>{useCableFocus.getState().focus(s.project.id,c.row.connectionKey);s.setOverlays({cables:true});}}><span><code>{c.port}</code><small>{c.row.fabricKey} · {value(c.row.speedGbps,'Gb/s',0)} · {value(c.row.lengthM,'m',1)}</small></span><span>{c.peerTag}<small>{c.peer.port}</small></span></button>)}</div>:<p className="hint">{t('inspector.noConnections')}</p>}
    {(d.addresses.length>60||d.connections.length>60)&&<p className="hint">{t('inspector.capped')}</p>}<button className="btn sm" onClick={()=>go('network')}>{t('inspector.openNetwork')}</button></>}
   {tab==='simulation'&&<><p className="resource-basis">{t('inspector.simulationBasis')}</p>{slot&&<p className="hint">{t('inspector.rackScope')}</p>}
    <h3>{t('inspector.power')}</h3><dl className="resource-facts">{pair(t('inspector.scenario'),s.powerScenario?t(`inspector.scenario.${s.powerScenario.kind}`):t('inspector.normal'))}{pair(t('inspector.demand'),value(rackPower?.demandKW,'kW'))}{pair(t('inspector.delivered'),rackPower?value(rackPower.kwA+rackPower.kwB,'kW'):'—')}{pair(t('inspector.feeds'),rackPower?`A ${num(rackPower.kwA,1)} · B ${num(rackPower.kwB,1)} kW`:'—')}{pair(t('inspector.powerState'),rackPower?t(`inspector.state.${rackPower.state}`):'—')}</dl>
    <h3>{t('inspector.thermal')}</h3><p className="hint">{t('inspector.thermalBasis')}</p>{heat||cooler?<><dl className="resource-facts">{pair(t(heat?'inspector.inlet':'inspector.coolerReturn'),value(heat?.inletMaxC??cooler?.returnC,'°C'))}{pair(t(heat?'inspector.exhaust':'inspector.coolerSupply'),value(heat?.exhaustC??cooler?.supplyC,'°C'))}{pair(t(heat?'inspector.airHeat':'inspector.coolerLoad'),value(heat?.airKW??cooler?.loadKW,'kW'))}{pair(t('inspector.airflow'),value(heat?.airflowM3s??cooler?.airflowM3s,'m³/s',2))}</dl><p className="hint">{t(thermal?.converged?'inspector.converged':'inspector.unconverged')}</p></>:<p className="hint">{t('inspector.noThermal')}</p>}
    <div className="row wrap"><button className="btn sm" onClick={()=>go('power')}>{t('inspector.openPower')}</button><button className="btn sm" onClick={()=>go('cooling')}>{t('inspector.openCooling')}</button></div>
    <h3>{t('inspector.workload')}</h3><p className="hint">{t('inspector.workloadScope')}</p>
    {!s.analysis?.workloads.length&&<p className="hint">{t('inspector.noWorkloads')}</p>}{s.analysis?.workloads.map(w=><div className="resource-workload" key={w.workloadId}><strong>{s.project.workloads.find(b=>b.id===w.workloadId)?.name??w.workloadId}</strong><dl className="resource-facts">{pair(t('inspector.allocated'),value(w.allocatedGpus??w.gpus,'GPU',0))}{w.memory&&pair(t('inspector.memoryEstimate'),value(w.memory.totalGBPerGpu,'GB / GPU'))}{typeof w.details?.weightGBPerGpu==='number'&&pair(t('inspector.weights'),value(w.details.weightGBPerGpu,'GB / GPU'))}{typeof w.details?.kvGBPerGpuPerSequence==='number'&&pair(t('inspector.kv'),value(w.details.kvGBPerGpuPerSequence,'GB / GPU',2))}</dl></div>)}
    <h3>{t('inspector.traffic')}</h3><p className="hint">{t('inspector.trafficScope')}</p><dl className="resource-facts">{s.analysis?.network.traffic?.perTier.map(tier=>pair(tier.tier,value(tier.utilization*100,'%',1)))}</dl>{!s.analysis?.network.traffic&&<p className="hint">{t('inspector.noTraffic')}</p>}<button className="btn sm" onClick={()=>go('workload')}>{t('inspector.openWorkload')}</button>
   </>}
   {tab==='readings'&&<><p className="resource-basis">{t('inspector.readingsBasis')}</p>{slot&&<p className="hint">{t('inspector.rackScope')}</p>}<dl className="resource-facts">{pair(t('inspector.assetId'),<code>{'equipment:'+e.id}</code>)}</dl><div className="row wrap"><button className="btn sm" onClick={()=>downloadText(JSON.stringify({schema:'aidc.observations/1',observations:[],exampleObservation:{id:'replace-with-unique-id',assetId:'equipment:'+e.id,metric:'memoryUsedGB',value:0,unit:'GB',observedAt:new Date().toISOString(),source:'replace-with-source'}},null,2),'resource-observations.json','application/json')}>{t('inspector.template')}</button><button className="btn sm" disabled={readOnly||!s.serverOnline||readingState==='loading'} onClick={()=>importFile.current?.click()}>{t('inspector.import')}</button><button className="btn sm" disabled={readingState==='loading'||!s.serverOnline} onClick={()=>setRefresh(r=>r+1)}>{t('inspector.refresh')}</button></div><input ref={importFile} type="file" hidden accept=".json" onChange={async event=>{const f=event.target.files?.[0];event.target.value='';if(!f)return;setImportError(false);setReadingState('loading');try{if(f.size>5_000_000)throw new Error();const v=JSON.parse(await f.text());await api.operationsObserve(s.project,Array.isArray(v)?v:v.observations);setRefresh(r=>r+1);}catch{setImportError(true);setReadingState('error');}}}/>{importError&&<p className="error" role="alert">{t('inspector.importError')}</p>}
    {['loading','offline','error','truncated'].includes(readingState)&&<p className="hint" role="status">{t(`inspector.reading.${readingState}`)}</p>}
    {readings.length?readings.map(o=>{const status=assessObservation(o,s.project.monitoringRules?.find(r=>r.assetId===o.assetId&&r.metric===o.metric),now);return <div className="resource-reading" key={`${o.metric}:${o.dataKind}`}><div><strong>{t(`operations.metric.${o.metric}`)}</strong><span>{num(o.value,2)} {o.unit}</span></div><small>{t(o.dataKind==='synthetic'?'monitor.kind.synthetic':'monitor.kind.unspecified')} · {t(`monitor.freshness.${status.freshness}`)}</small><small>{date(o.observedAt)} · {o.source}</small></div>;}):readingState==='ready'&&<p className="hint">{t('inspector.noReadings')}</p>}
   </>}
   </div>
  </PanelTabs></div></div>}
 </aside>;
}
