import { Canvas, type ThreeEvent } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { BufferAttribute, BufferGeometry, Color, InstancedMesh, Matrix4 } from 'three';
import { buildFacilityView, compatibleThermalPlant, facilityConnections, facilityThermalRoutes, linkedThermalPlant, operationsInventory, projectSpaces, resizeSiteSpace, saveFacilityPlacement, type Project } from '@aidc/core';
import { equipmentMovePosition } from '../view2d/moveEquipment.ts';
import { useApp } from '../store/appStore.ts';
import { useReadOnly } from '../ui/Collab.tsx';
import { useI18n } from '../i18n/index.ts';
import { NumberField, SelectField } from '../ui/controls.tsx';

type Box = {id:string;x:number;y:number;z:number;w:number;d:number;h:number;color:string};
type Position = {x:number;y:number;width?:number;depth?:number;clearHeight?:number;spaceId?:string;rotation?:0|90|180|270};
function CampusBoxes({boxes,onPick}:{boxes:Box[];onPick?:(id:string)=>void}){
 const ref=useRef<InstancedMesh>(null);
 useLayoutEffect(()=>{
  const mesh=ref.current;if(!mesh)return;
  const matrix=new Matrix4();
  const color=new Color();
  boxes.forEach((box,i)=>{
   matrix.makeScale(box.w,box.h,box.d).setPosition(box.x+box.w/2,box.z+box.h/2,box.y+box.d/2);
   mesh.setMatrixAt(i,matrix);
   mesh.setColorAt(i,color.set(box.color));
  });
  mesh.instanceMatrix.needsUpdate=true;
  if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;
  mesh.computeBoundingSphere();
 },[boxes]);
 const pick=(event:ThreeEvent<MouseEvent>)=>{
  const box=event.instanceId===undefined?undefined:boxes[event.instanceId];
  if(box&&onPick){event.stopPropagation();onPick(box.id);}
 };
 return <instancedMesh key={boxes.length} ref={ref} args={[undefined,undefined,boxes.length]} onClick={pick}>
  <boxGeometry args={[1,1,1]}/><meshStandardMaterial roughness={.8}/>
 </instancedMesh>;
}

function RouteSegments({vertices,color}:{vertices:number[];color:string}){
 const geometry=useMemo(()=>{
  const g=new BufferGeometry();
  g.setAttribute('position',new BufferAttribute(new Float32Array(vertices),3));
  g.computeBoundingSphere();
  return g;
 },[vertices]);
 useEffect(()=>()=>geometry.dispose(),[geometry]);
 return <lineSegments geometry={geometry}><lineBasicMaterial color={color}/></lineSegments>;
}

function editPosition(project:Project,analysis:NonNullable<ReturnType<typeof useApp.getState>['analysis']>,selected:string,position:Position) {
 if(selected.startsWith('room:')){
  const space=projectSpaces(project).find(s=>'room:'+s.id===selected)!;
  const {x,y,width=space.width,depth=space.depth,clearHeight=space.clearHeight}=position;
  resizeSiteSpace(project,{...space,origin:{x,y}},width,depth,clearHeight);
  return;
 }
 if(selected.startsWith('equipment:')){
  const id=selected.slice(10),next=equipmentMovePosition(project,id,position.x,position.y);
  if(!next)throw Error();
  project.equipment.find(e=>e.id===id)!.position=next;
  return;
 }
 const placement=project.facilityPlacements?.find(p=>p.assetId===selected);
 if(!placement)throw Error();
 saveFacilityPlacement(project,operationsInventory(project,analysis),{...placement,spaceId:position.spaceId??placement.spaceId,rotation:position.rotation??placement.rotation,position:{x:position.x,y:position.y}});
}

export function SiteSceneEditor(){
 const project=useApp(s=>s.project),analysis=useApp(s=>s.analysis),update=useApp(s=>s.update),activeHallId=useApp(s=>s.hallId);
 const readOnly=useReadOnly(),{t}=useI18n();
 const [selected,setSelected]=useState(''),[draft,setDraft]=useState<Position|null>(null),[placing,setPlacing]=useState(false),[error,setError]=useState(false),[showSystems,setShowSystems]=useState(false),[contextLost,setContextLost]=useState(false);
 const canvasCleanup=useRef<(() => void)|null>(null);
 useEffect(()=>{setSelected('');setDraft(null);setPlacing(false);setError(false);},[project.id]);
 useEffect(()=>()=>canvasCleanup.current?.(),[]);
 const scene=useMemo(()=>buildFacilityView(project,'',false,true),[project]);
 const levels=useMemo(()=>[...new Set(scene.spaces.map(s=>s.level))].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true})),[scene]);
 const storeyHeight=useMemo(()=>Math.max(4,...scene.spaces.map(s=>s.clearHeight+1)),[scene]);
 const allSpaces=useMemo(()=>new Map(scene.spaces.map(s=>[s.id,s])),[scene]);
 const levelOf=(spaceId:string)=>levels.indexOf(allSpaces.get(spaceId)?.level??'')*storeyHeight;
 const pickedRoom=scene.spaces.find(s=>'room:'+s.id===selected);
 const picked=scene.objects.find(o=>o.id===selected);
 const placement=project.facilityPlacements?.find(p=>p.assetId===selected);
 const room=pickedRoom??(draft?.spaceId?allSpaces.get(draft.spaceId):picked?allSpaces.get(picked.spaceId):undefined);
 const hallRack=selected.startsWith('equipment:')?project.equipment.find(e=>e.id===selected.slice(10)):undefined;
 const prior=pickedRoom?.origin??hallRack?.position??placement?.position;
 const position:Position|undefined=draft??prior;
 const choose=(id:string)=>{setSelected(id);setDraft(null);setPlacing(false);setError(false);};
 const x0=Math.min(0,project.site.plot?.x??0,...scene.spaces.map(s=>s.origin.x)),y0=Math.min(0,project.site.plot?.y??0,...scene.spaces.map(s=>s.origin.y));
 const x1=Math.max(10,project.site.plot?project.site.plot.x+project.site.plot.widthM:0,...scene.spaces.map(s=>s.origin.x+s.width));
 const y1=Math.max(10,project.site.plot?project.site.plot.y+project.site.plot.depthM:0,...scene.spaces.map(s=>s.origin.y+s.depth));
 const cx=(x0+x1)/2,cy=(y0+y1)/2,size=Math.max(x1-x0,y1-y0,10);
 const opts=[{value:'',label:t('workflow.integration.site.select')},...scene.spaces.map(s=>({value:'room:'+s.id,label:s.building+' / '+s.level+' · '+s.name})),...scene.objects.map(o=>({value:o.id,label:o.name}))];
 const boxes=useMemo(()=>[
  ...scene.floors.map(f=>({id:'room:'+f.spaceId,x:f.rect.x,y:f.rect.y,z:levels.indexOf(allSpaces.get(f.spaceId)?.level??'')*storeyHeight-.12,w:f.rect.w,d:f.rect.d,h:.12,color:selected==='room:'+f.spaceId?'#358add':'#45576a'})),
  ...scene.objects.map(o=>({id:o.id,x:o.rect.x,y:o.rect.y,z:levels.indexOf(allSpaces.get(o.spaceId)?.level??'')*storeyHeight+o.elevation,w:o.rect.w,d:o.rect.d,h:o.height,color:o.invalid?'#e06754':selected===o.id?'#58aaff':o.kind==='hall'?'#657e92':'#dab17c'})),
 ],[scene,levels,allSpaces,storeyHeight,selected]);
 const systems=useMemo(()=>showSystems&&analysis?facilityConnections(project,analysis.power.oneLine.nodes):[],[showSystems,analysis,project]);
 const plant=useMemo(()=>showSystems?linkedThermalPlant(project):[],[showSystems,project]);
 const waterRoutes=useMemo(()=>showSystems?facilityThermalRoutes(project,plant):[],[showSystems,project,plant]);
 const selectedHallId=pickedRoom?.hallId??hallRack?.hallId??activeHallId;
 const roomRoutes=waterRoutes.filter(route=>route.hallId===selectedHallId||route.assetId===selected);
 const cableIssues=hallRack&&analysis?.issues.filter(issue=>issue.domain==='network'&&issue.refs?.includes(hallRack.id));
 const endpoints=new Map(scene.objects.map(o=>[o.id,[o.rect.x+o.rect.w/2,levelOf(o.spaceId)+o.height,o.rect.y+o.rect.d/2] as const]));
 const save=()=>{
  if(!analysis||!draft||readOnly)return;
  try{editPosition(structuredClone(project),analysis,selected,draft);if(update(p=>editPosition(p,analysis,selected,draft)))choose(selected);}
  catch{setError(true);}
 };
 const point=(event:ThreeEvent<MouseEvent>)=>{
  if(!placing||!room||readOnly)return;
  event.stopPropagation();
  const center=(value:number)=>Math.round(value*10)/10;
  setDraft({...draft,x:center(event.point.x-(pickedRoom?0:room.origin.x)),y:center(event.point.z-(pickedRoom?0:room.origin.y))});
  setPlacing(false);
  setError(false);
 };
 return <section data-site-scene>
  <p className="task-help">{t('workflow.integration.site.hint')}</p>
  <div className="fields-2">
   <div data-ro-allow><SelectField label={t('workflow.integration.site.object')} value={selected} options={opts} onChange={choose}/></div>
   <label data-ro-allow className="row"><input type="checkbox" checked={showSystems} onChange={e=>setShowSystems(e.target.checked)}/>{t('workflow.integration.site.systems')}</label>
  </div>
  {showSystems&&plant.length>0&&selectedHallId&&<div className="fields-2" data-site-thermal-binding>
   {(['fws','chw'] as const).map(kind=>{
    const candidates=compatibleThermalPlant(project,kind,plant);
    const selectedAsset=project.facilityThermalBindings?.[selectedHallId]?.[kind]??'';
    const options=[{value:'',label:t('workflow.integration.site.nearestPlant')},...candidates.map(({connection,item})=>({value:connection.assetId,label:scene.objects.find(o=>o.id===connection.assetId)?.name??item.name}))];
    if(selectedAsset&&!options.some(o=>o.value===selectedAsset))options.push({value:selectedAsset,label:t('workflow.integration.site.missingPlant')});
    return <SelectField key={kind} label={`${project.halls.find(h=>h.id===selectedHallId)?.name??selectedHallId} · ${kind.toUpperCase()}`} value={selectedAsset} options={options} onChange={asset=>update(p=>{
     p.facilityThermalBindings??={};
     const bindings=p.facilityThermalBindings[selectedHallId]??={};
     if(asset)bindings[kind]=asset;else delete bindings[kind];
    })}/>;
   })}
  </div>}
  {showSystems&&roomRoutes.some(route=>route.crossedSpaceIds.length>0)&&<ul data-site-route-crossings>{roomRoutes.filter(r=>r.crossedSpaceIds.length>0).map(r=><li key={r.hallId+r.kind}>{t('workflow.integration.site.routeCrosses',{circuit:r.kind.toUpperCase(),rooms:r.crossedSpaceIds.map(id=>allSpaces.get(id)?.name??id).join(', ')})}</li>)}</ul>}
  {!!cableIssues?.length&&<p role="status">{t('workflow.integration.site.cableIssues',{n:cableIssues.length})}</p>}
  {position&&placement&&<div className="fields-2">
   <SelectField label={t('workflow.integration.site.dest')} value={position.spaceId??placement.spaceId} options={scene.spaces.filter(s=>!s.hallId).map(s=>({value:s.id,label:s.building+' / '+s.level+' · '+s.name}))}
    onChange={spaceId=>setDraft({...position,spaceId,x:0,y:0})}/>
   <SelectField label={t('workflow.integration.site.rotation')} value={String(position.rotation??placement.rotation)} options={[0,90,180,270].map(n=>({value:String(n),label:n+'°'}))}
    onChange={angle=>setDraft({...position,rotation:Number(angle) as 0|90|180|270})}/>
  </div>}
  {position&&pickedRoom&&<div className="fields-3">
   <NumberField label={t('facility.width')} unit="m" min={1} value={position.width??pickedRoom.width} onChange={width=>setDraft({...position,width})}/>
   <NumberField label={t('facility.depth')} unit="m" min={1} value={position.depth??pickedRoom.depth} onChange={depth=>setDraft({...position,depth})}/>
   <NumberField label={t('facility.height')} unit="m" min={1} value={position.clearHeight??pickedRoom.clearHeight} onChange={clearHeight=>setDraft({...position,clearHeight})}/>
  </div>}
  {position&&<div className="fields-2">
   <NumberField label="X" unit="m" value={position.x} onChange={x=>setDraft({...position,x})}/>
   <NumberField label="Y" unit="m" value={position.y} onChange={y=>setDraft({...position,y})}/>
  </div>}
  <div className="section-actions" style={{margin:'8px 0'}}>
   <button className="btn" aria-pressed={placing} disabled={!prior||readOnly} onClick={()=>setPlacing(!placing)}>{t('workflow.integration.site.pick')}</button>
   {draft&&<button className="btn" onClick={()=>choose(selected)}>{t('facility.cancel')}</button>}
   {error&&<span role="alert" className="section-action-context">{t('workflow.integration.site.invalid')}</span>}
   <button className="btn workflow-primary" disabled={!draft||!analysis||readOnly} onClick={save}>{t('workflow.integration.site.save')}</button>
  </div>
  <div style={{height:560,minWidth:0,position:'relative'}} aria-label={t('workflow.integration.site.title')}>
   {contextLost&&<p role="alert" style={{position:'absolute',inset:0,display:'grid',placeItems:'center',background:'rgba(17,25,34,.85)',margin:0,zIndex:2}}>{t('workflow.integration.site.fallback')}</p>}
   <Canvas camera={{fov:52,position:[cx+size*.9,size*.8,cy+size*1.1],near:.1,far:size*10+200}} dpr={[1,1.5]} frameloop="demand" fallback={<p>{t('workflow.integration.site.fallback')}</p>}
    onCreated={({gl})=>{
     canvasCleanup.current?.();
     const el=gl.domElement;
     const onLost=(e:Event)=>{e.preventDefault();setContextLost(true);};
     const onRestored=()=>setContextLost(false);
     el.addEventListener('webglcontextlost',onLost);
     el.addEventListener('webglcontextrestored',onRestored);
     canvasCleanup.current=()=>{el.removeEventListener('webglcontextlost',onLost);el.removeEventListener('webglcontextrestored',onRestored);};
    }}>
    <color attach="background" args={['#111922']}/>
    <ambientLight intensity={1.4}/><directionalLight position={[size,size,-size]} intensity={2}/>
    <OrbitControls target={[cx,0,cy]} maxPolarAngle={Math.PI/2-.02} makeDefault/>
    <gridHelper args={[size*1.6,Math.ceil(size/2),'#526679','#273842']} position={[cx,-.18,cy]}/>
    {boxes.length>0&&<CampusBoxes boxes={boxes} onPick={placing?undefined:choose}/>}
    {placing&&room&&<mesh rotation={[-Math.PI/2,0,0]} position={[cx,levelOf(room.id)+.01,cy]} onClick={point}>
     <planeGeometry args={[size*1.6,size*1.6]}/><meshBasicMaterial transparent opacity={.14} color="#39a4ff" depthTest={false}/>
    </mesh>}
    {!!draft&&room&&<mesh position={[draft.x+(pickedRoom?0:room.origin.x),levelOf(room.id)+.35,draft.y+(pickedRoom?0:room.origin.y)]}><sphereGeometry args={[.35,12,8]}/><meshBasicMaterial color="#54edbd"/></mesh>}
    {waterRoutes.map(route=>{
     const hallSpace=scene.spaces.find(s=>s.hallId===route.hallId);
     const z=(hallSpace?levelOf(hallSpace.id):0)+.35,sourceZ=levelOf(route.sourceSpaceId)+.35,source=route.points[0];
     if(!source)return null;
     const vertices=[...(sourceZ===z?[]:[source.x,sourceZ,source.y,source.x,z,source.y]),...route.points.slice(1).flatMap((to,i)=>[route.points[i].x,z,route.points[i].y,to.x,z,to.y])];
     return <RouteSegments key={route.hallId+route.kind} vertices={vertices} color={route.kind==='fws'?'#50c5e6':'#728ee5'}/>;
    })}
    {systems.map(({connection})=>{
     if(connection?.kind!=='power')return null;
     const from=endpoints.get(connection.assetId),to=endpoints.get('power:'+connection.nodeId);
     return from&&to?<RouteSegments key={connection.assetId} vertices={[...from,...to]} color="#f2bb66"/>:null;
    })}
   </Canvas>
  </div>
 </section>;
}
