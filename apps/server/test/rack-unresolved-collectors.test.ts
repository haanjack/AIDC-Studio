import {expect,it} from 'vitest';
import * as T from 'three';
import {createReferenceProject,analyzeProject,resolveCatalog,rackCableGroups,cableViewRows} from '../../../packages/core/src/index.ts';
import {physicalRackJackets,physicalJacketKey} from '../../web/src/viewer/physicalRackJackets.ts';
import {physicalRackCords,physicalJacketPath} from '../../web/src/viewer/cableGeometry.ts';
import {buildRackCableGeometry} from '../../web/src/viewer/rackCableGeometry.ts';
import {equipmentMatrix} from '../../web/src/viewer/coords.ts';
import {auditCableClearance,auditCableBends} from '../../../tools/quality/cable-clearance.ts';
const project=createReferenceProject({pods:1,racksPerRow:3,calibrate:false}).project,analysis=analyzeProject(project),catalog=resolveCatalog(project),groups=project.halls.flatMap(h=>rackCableGroups(project,analysis,h.id,{detail:true,limit:65536}).groups),before=JSON.stringify(groups),jackets=[...physicalRackJackets(project,groups).values()],pending=jackets.filter(j=>j.unresolvedLocalCollector),v=(p:{x:number;y:number;z:number})=>new T.Vector3(p.x,p.z,-p.y);

it('preserves unresolved shared-cage identities while separating their source collectors',()=>{
 const byAddress=new Map(groups.map(g=>[JSON.stringify([g.rackId,g.port]),g])),uses=new Map<string,Set<string>>();
 for(const g of groups){const key=physicalJacketKey(g),keys=uses.get(key)??new Set();if(g.localConnectionKey)keys.add(g.localConnectionKey);else keys.add('nonlocal:'+g.port);uses.set(key,keys);}
 const rows=cableViewRows(project,analysis).filter(r=>r.state==='active'&&r.fromEndpoint.equipmentId===r.toEndpoint.equipmentId),shared=rows.filter(r=>[r.fromEndpoint,r.toEndpoint].some(e=>{const g=byAddress.get(JSON.stringify([e.equipmentId,e.port]));return g&&uses.get(physicalJacketKey(g))!.size>1;})),expected=new Set(shared.flatMap(r=>[r.fromEndpoint,r.toEndpoint].map(e=>byAddress.get(JSON.stringify([e.equipmentId,e.port]))!).filter(g=>g.routing==='local'&&uses.get(physicalJacketKey(g))!.size===1).map(physicalJacketKey)));
 expect(new Set(pending.map(j=>j.key))).toEqual(expected);expect(pending.length).toBeGreaterThan(0);
 for(const j of pending){expect(j.localCord).toBeUndefined();expect(j.localCordFailure).toBe('shared-cage-breakout');expect(j.roofRoute!.handoff).toBe('unbound-representative-route');expect(j.serviceRoute).toBeDefined();expect(j.radiusM).toBe(j.group.termination.radiusM);expect(j.points[0]).toEqual(j.group.points[0]);const path=physicalJacketPath(j),rack=project.equipment.find(r=>r.id===j.group.rackId)!,item=catalog.items.get(rack.catalogId)!;expect(path.getPoint(0).distanceTo(v(j.group.points[0]))).toBeLessThan(1e-12);expect(path.getPoint(1).distanceTo(v(j.group.points.at(-1)!))).toBeGreaterThan(.01);expect(path.getLength()).toBeGreaterThan((rack.elevation??0)+item.dims.h-j.points[0].z+.1);}
 for(let i=0;i<pending.length;i++)for(let k=i+1;k<pending.length;k++)if(pending[i].group.rackId===pending[k].group.rackId)expect(physicalJacketPath(pending[i]).getPoint(1).distanceTo(physicalJacketPath(pending[k]).getPoint(1))).toBeGreaterThan(pending[i].radiusM+pending[k].radiusM);
 expect(JSON.stringify(groups)).toBe(before);
});

it('keeps all located cords separate without treating geometric clearance as connected topology',()=>{
 const cords=[...physicalRackCords(jackets).values()],traces=cords.map(c=>({key:c.key,rackId:c.representative.group.rackId,port:c.representative.group.port,radiusM:c.representative.radiusM,path:c.path}));
 expect(auditCableClearance(traces,{curveStepM:.0015,toleranceM:0}).sampledSeparationPass).toBe(true);expect(auditCableBends(traces).continuityPass).toBe(true);expect(jackets.filter(j=>j.localCordFailure==='shared-cage-breakout').length).toBeGreaterThan(pending.length);
 const view=buildRackCableGeometry(project,analysis,project.halls[0].id,[],undefined,{physicalOverview:true,includePortHardware:false});
 try{const records=view.buckets.map(b=>b.physical!);expect(records.reduce((n,r)=>n+r.unresolvedLocalCollectorCount,0)).toBe(pending.length);expect(records.flatMap(r=>r.unresolvedLocalCollectors).every(e=>e.reason==='shared-cage-breakout'&&e.handoff==='unbound-representative-route'&&e.connectionKeys.length>0)).toBe(true);expect(records.reduce((n,r)=>n+r.unresolvedLocalConnectionCount,0)).toBeGreaterThan(0);}finally{for(const b of view.buckets){b.tubes?.dispose();b.boots?.dispose();}}
});

it('preserves collector geometry through rotations and elevated floors',()=>{
 const id=pending[0].group.rackId,reference=new Map(pending.filter(j=>j.group.rackId===id).map(j=>{const rack=project.equipment.find(r=>r.id===id)!,inverse=equipmentMatrix(rack.position.x,rack.position.y,rack.rotationDeg,rack.elevation??0).invert();return[j.group.port,physicalJacketPath(j).getPoints(32).map(p=>p.applyMatrix4(inverse).toArray())];}));
 for(const rotation of [0,90,180,270] as const){const p=structuredClone(project),rack=p.equipment.find(r=>r.id===id)!;rack.rotationDeg=rotation;rack.elevation=.3;p.halls.find(h=>h.id===rack.hallId)!.trayHeight+=.3;const a=analyzeProject(p),g=rackCableGroups(p,a,rack.hallId,{rackIds:[id],detail:true,limit:65536}).groups,j=[...physicalRackJackets(p,g).values()].filter(j=>j.unresolvedLocalCollector),inverse=equipmentMatrix(rack.position.x,rack.position.y,rotation,.3).invert();expect(j).toHaveLength(reference.size);for(const cord of j)for(const[i,point]of physicalJacketPath(cord).getPoints(32).entries())for(const[k,value]of point.applyMatrix4(inverse).toArray().entries())expect(value).toBeCloseTo(reference.get(cord.group.port)![i][k],7);}
});

it('retains full-size unresolved geometry when roof headroom is insufficient',()=>{
 const p=structuredClone(project),rack=p.equipment.find(r=>r.id===pending[0].group.rackId)!;p.halls.find(h=>h.id===rack.hallId)!.trayHeight=catalog.items.get(rack.catalogId)!.dims.h+.1;const a=analyzeProject(p),g=rackCableGroups(p,a,rack.hallId,{rackIds:[rack.id],detail:true,limit:65536}).groups,j=[...physicalRackJackets(p,g).values()].filter(j=>j.unresolvedLocalCollector);expect(j).toHaveLength(pending.filter(j=>j.group.rackId===rack.id).length);for(const c of j){expect(c.roofFits).toBe(false);expect(c.roofRoute!.handoff).toBe('unbound-representative-route');expect(c.localCordFailure).toBe('shared-cage-breakout');expect(c.radiusM).toBe(c.group.termination.radiusM);expect(c.roofRoute!.segments.length).toBeGreaterThan(0);}
});
