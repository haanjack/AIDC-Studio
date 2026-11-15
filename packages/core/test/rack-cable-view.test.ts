import {expect,it} from 'vitest';
import {analyzeProject,createShowcaseProject,rackCableEnds,isOpticalCable,createNvidiaReferenceProject,cableViewRows,cableViewRuns,findCatalogItem,rackCableGroups,rackPortLayout,rackCableRoutePaths,cableRunPaths} from '../src/index.ts';
const p=createShowcaseProject({nodesPerRack:4}),a=analyzeProject(p),row=a.network.cablePlan!.rows.find(r=>r.state==='active'&&r.fabricKey==='scale-out'&&r.fromEndpoint.port.includes(':N')&&isOpticalCable(p,r.cableTypeId))!;
it('locates the selected NIC and switch in the shared U maps without editing the project',()=>{
 const before=JSON.stringify(p),ends=rackCableEnds(p,a,row);
 expect(ends[0].u).toBe(row.fromU);expect(ends[1].u).toBe(row.toU);
 for(const end of ends){expect(end.slot).toBeDefined();expect(end.point).toBeDefined();expect(end.entry!.z).toBeGreaterThan(end.point!.z);expect(end.point!.z).toBeGreaterThan(0);}
 expect(JSON.stringify(p)).toBe(before);
});
it('resolves the current NIC port after manual replacement even when copied U metadata is absent or stale',()=>{
 const changed=structuredClone(row);changed.fromEndpoint.port='N02:be0';changed.fromU=999;
 const end=rackCableEnds(p,a,changed)[0];expect(end.slot?.nodeIndex).toBe(1);expect(end.u).not.toBe(999);
 changed.fromU=undefined;expect(rackCableEnds(p,a,changed)[0].u).toBe(end.u);
});
it('does not invent a unit or connector for unknown ports or a missing rack',()=>{
 const changed=structuredClone(row);changed.fromEndpoint.port='MGMT999';changed.fromU=40;
 expect(rackCableEnds(p,a,changed)[0].point).toBeUndefined();
 changed.fromEndpoint.equipmentId='removed';expect(rackCableEnds(p,a,changed)[0].map).toBeUndefined();
 changed.toEndpoint.port='U999:P1';expect(rackCableEnds(p,a,changed)[1].point).toBeUndefined();
});
it('quarter-turns the schematic face point',()=>{
 const q=createNvidiaReferenceProject({pods:1}).project;
 const qa=analyzeProject(q),r=cableViewRows(q,qa).find(r=>r.state==='active'&&r.fromEndpoint.port.includes(':N'))!;
 expect(cableViewRuns(q,qa,'all',r.connectionKey)).toHaveLength(1);
 const rack=q.equipment.find(e=>e.id===r.fromEndpoint.equipmentId)!;rack.rotationDeg=90;
 const end=rackCableEnds(q,qa,r)[0];expect(end.point).toBeDefined();expect(end.point!.x).toBeLessThan(rack.position.x);expect(end.point!.y).toBeCloseTo(rack.position.y);
 const ou=structuredClone(p);const target=ou.equipment.find(e=>e.id===row.fromEndpoint.equipmentId)!;
 target.catalogId='missing';expect(rackCableEnds(ou,a,row)[0].map).toBeUndefined();
});

it('keeps explicit OU composition units and rejects inconsistent compound NIC addresses',()=>{
 const q=structuredClone(p),e=q.equipment.find(e=>e.id===row.fromEndpoint.equipmentId)!,original=findCatalogItem(e.catalogId)!;
 q.catalogExtensions=[{...structuredClone(original),id:'test-ou-rack',rackUnits:44,formFactor:{...original.formFactor,rack:'orv3',unitPitchMm:48,heightUnits:44,usableUnits:44},meta:{rackForm:'orv3',ruCap:44,umap:[{u:5,units:4,kind:'node',label:'Test node'}]}}];
 e.catalogId='test-ou-rack';
 const changed=structuredClone(row);changed.fromEndpoint.port='U5:N01:be0';
 const end=rackCableEnds(q,a,changed)[0];expect(end.map?.unit).toBe('OU');expect(end.map?.totalU).toBe(44);expect(end.u).toBe(5);expect(end.point).toBeDefined();
 changed.fromEndpoint.port='U9:N01:be0';expect(rackCableEnds(q,a,changed)[0].point).toBeUndefined();
});

it('shows internal groups with no schedule selection and narrows them by a clicked rack',()=>{
 const all=rackCableGroups(p,a,p.halls[0].id);expect(all.groups.length).toBeGreaterThan(4);
 const id=row.fromEndpoint.equipmentId,selected=rackCableGroups(p,a,p.halls[0].id,{rackIds:[id]});
 expect(selected.groups.length).toBeGreaterThan(0);expect(selected.groups.every(g=>g.rackId===id)).toBe(true);
 expect(selected.groups.some(g=>g.ports>1)).toBe(true);
 expect(selected.groups.every(g=>g.points.length>=5&&g.points.every(p=>Object.values(p).every(Number.isFinite)))).toBe(true);
 const focused=rackCableGroups(p,a,p.halls[0].id,{connectionKey:row.connectionKey});expect(focused.groups).toHaveLength(2);
 expect(rackCableGroups(p,a,p.halls[0].id,{connectionKey:'deleted'}).groups).toEqual([]);
 const capped=rackCableGroups(p,a,p.halls[0].id,{limit:2});expect(capped.groups).toHaveLength(2);expect(capped.omitted).toBeGreaterThan(0);
});

it('separates network roles and resolves distinct port faces connected to the real tray endpoints',()=>{
 const id=row.fromEndpoint.equipmentId,view=rackCableGroups(p,a,p.halls[0].id,{rackIds:[id],detail:true});
 expect(view.groups.some(g=>g.fabricKey==='scale-out')).toBe(true);expect(view.groups.some(g=>g.fabricKey==='oob')).toBe(true);
 expect(view.groups.every(g=>g.ports===1&&g.port)).toBe(true);
 expect(new Set(view.groups.filter(g=>g.uStart===view.groups[0].uStart).map(g=>JSON.stringify(g.points[0]))).size).toBeGreaterThan(4);
 expect(view.groups.some(g=>g.connectedToRoute)).toBe(true);
 for(const g of view.groups){expect(g.points.length).toBeGreaterThanOrEqual(5);expect(g.points.every(p=>Object.values(p).every(Number.isFinite))).toBe(true);}
 const focus=rackCableGroups(p,a,p.halls[0].id,{connectionKey:row.connectionKey,detail:true});expect(focus.groups).toHaveLength(2);expect(focus.groups.every(g=>g.connectedToRoute)).toBe(true);
 const focusedPort=focus.groups.find(g=>g.rackId===id)!,rackPort=view.groups.find(g=>g.port===focusedPort.port)!;
 expect(focusedPort.points[0]).toEqual(rackPort.points[0]);
});

it('keeps unused numbered switch ports in the face layout instead of sliding every active port together',()=>{
 const isolated=rackPortLayout(.48,.089,['U39:P23'],'U39:P23',64),full=rackPortLayout(.48,.089,Array.from({length:64},(_,i)=>`U39:P${i+1}`),'U39:P23',64);
 expect(isolated).toEqual(full);expect(full.index).toBe(22);expect(full.rows).toBe(3);
 expect(rackPortLayout(.48,.089,[],'P64',64).z).toBeGreaterThan(rackPortLayout(.48,.089,[],'P1',64).z);
});

it('joins the two ends of a same-rack patch in a shared side manager without an overhead detour',()=>{
 const local=cableViewRows(p,a).find(r=>r.state==='active'&&r.fromEndpoint.equipmentId===r.toEndpoint.equipmentId&&rackCableEnds(p,a,r).every(e=>e.point))!;
 expect(local).toBeDefined();const view=rackCableGroups(p,a,p.equipment.find(e=>e.id===local.fromEndpoint.equipmentId)!.hallId,{connectionKey:local.connectionKey,detail:true});
 expect(view.groups).toHaveLength(2);expect(view.groups.every(g=>g.routing==='local'&&g.connectedToRoute)).toBe(true);
 expect(view.groups[0].points.at(-1)).toEqual(view.groups[1].points.at(-1));
 const maxFaceHeight=Math.max(...view.groups.map(g=>g.points[0].z));expect(view.groups.every(g=>g.points.every(p=>p.z<=maxFaceHeight+.001))).toBe(true);
});

it('joins patch leads and tray tubes at the same raised riser points without changing the tray route',()=>{
 const runs=cableViewRuns(p,a,'all',row.connectionKey),hall=p.halls.find(h=>h.id===p.equipment.find(e=>e.id===row.fromEndpoint.equipmentId)!.hallId)!,opts={allEquipment:p.equipment,trunkSleeves:a.network.penetrations,containments:p.containments};
 const raw=cableRunPaths(hall,p.equipment,runs,p.trays,opts).paths[0],raised=rackCableRoutePaths(hall,p.equipment,runs,p.trays,opts).paths[0],ends=rackCableGroups(p,a,hall.id,{connectionKey:row.connectionKey,detail:true}).groups;
 expect(raised.points.slice(1,-1)).toEqual(raw.points.slice(1,-1));expect(raised.points[0].z).toBeGreaterThan(raw.points[0].z);
 expect(ends.find(e=>e.rackId===row.fromEndpoint.equipmentId)!.points.at(-1)).toEqual(raised.points[0]);
 expect(ends.find(e=>e.rackId===row.toEndpoint.equipmentId)!.points.at(-1)).toEqual(raised.points.at(-1));
 const allRuns=a.network.cableRuns,runById=new Map(allRuns.map(r=>[r.id,r]));
 const overviewPath=rackCableRoutePaths(hall,p.equipment,allRuns.filter(r=>r.fromId!==r.toId),p.trays,opts).paths.find(path=>{const r=runById.get(path.runId)!;return r.fromId===row.fromEndpoint.equipmentId&&r.toId===row.toEndpoint.equipmentId&&r.fabric===row.fabric;})!;
 const selected=rackCableGroups(p,a,hall.id,{rackIds:[row.fromEndpoint.equipmentId],detail:true}).groups.find(g=>g.port===row.fromEndpoint.port)!;
 expect(selected.points.at(-1)).toEqual(overviewPath.points[0]);
});

it('keeps vertical management inside rotated cabinets, with short service exits and unchanged socket terminations',()=>{
 const q=structuredClone(p),id=row.fromEndpoint.equipmentId,rack=q.equipment.find(e=>e.id===id)!,item=findCatalogItem(rack.catalogId)!;
 for(const rotation of [0,90,180,270] as const){
  rack.rotationDeg=rotation;rack.elevation=.3;const before=JSON.stringify(q),r=rotation*Math.PI/180;
  const view=rackCableGroups(q,a,rack.hallId,{rackIds:[id],detail:true});expect(view.groups.length).toBeGreaterThan(0);
  const local=(v:{x:number;y:number})=>({x:Math.cos(r)*(v.x-rack.position.x)+Math.sin(r)*(v.y-rack.position.y),y:-Math.sin(r)*(v.x-rack.position.x)+Math.cos(r)*(v.y-rack.position.y)});
  for(const g of view.groups){
   expect(g.managerFits).toBe(true);expect(g.managerChannelId).toBeTruthy();expect(g.leadGuides).toHaveLength(2);
   const manager=local(g.points[3]),gate=local(g.leadGuides![1]);
   expect(Math.abs(manager.x)).toBeCloseTo(item.dims.w/2-.0295,7);expect(Math.abs(manager.y)).toBeLessThan(item.dims.d/2-.06);
   expect(Math.abs(gate.x)).toBeCloseTo(item.dims.w/2-.039,7);expect(Math.abs(gate.y)).toBeCloseTo(item.dims.d/2-.12,7);
   expect(Math.hypot(g.points[1].x-g.points[0].x,g.points[1].y-g.points[0].y)).toBeCloseTo(.035,7);
   expect(Math.hypot(g.points[0].x-g.socketPoint.x,g.points[0].y-g.socketPoint.y)).toBeCloseTo(g.termination.exitM,7);
  }
  expect(JSON.stringify(q)).toBe(before);
 }
});
