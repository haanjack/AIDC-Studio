import {expect,it} from 'vitest';
import * as T from 'three';
import {createReferenceProject,analyzeProject,resolveCatalog,rackCableGroups,cableViewRows,rackSlotMap,withCatalog} from '../../../packages/core/src/index.ts';
import {physicalRackJackets,physicalJacketKey} from '../../web/src/viewer/physicalRackJackets.ts';
import {physicalRackCords,physicalJacketPath,cableTubeGeometry} from '../../web/src/viewer/cableGeometry.ts';
import {packNetworkLocalCords} from '../../web/src/viewer/rackNetworkLocalCords.ts';
import {rackDetailModel} from '../../web/src/viewer/rackDetailModel.ts';
import {buildRackCableGeometry} from '../../web/src/viewer/rackCableGeometry.ts';
import {equipmentMatrix} from '../../web/src/viewer/coords.ts';
import {auditCableClearance,auditCableBends} from '../../../tools/quality/cable-clearance.ts';
import {auditMountingClearance} from '../../../tools/quality/rack-mounting-clearance.ts';
import {physicalCableSectionRoles} from '../../../tools/quality/physical-cable-sections.ts';

const project=createReferenceProject({pods:1,racksPerRow:3,calibrate:false}).project,catalog=resolveCatalog(project),analysis=analyzeProject(project),ids=project.equipment.filter(r=>catalog.items.get(r.catalogId)?.category==='network-rack').map(r=>r.id),groups=project.halls.flatMap(h=>rackCableGroups(project,analysis,h.id,{detail:true,rackIds:ids,limit:65536}).groups),source=JSON.stringify(groups),jackets=[...physicalRackJackets(project,groups).values()],cords=[...physicalRackCords(jackets).values()],local=cords.filter(c=>c.representative.localCord),v=(p:{x:number;y:number;z:number})=>new T.Vector3(p.x,p.z,-p.y),flat=(c:T.Curve<T.Vector3>):T.Curve<T.Vector3>[]=>c instanceof T.CurvePath?c.curves.flatMap(flat):[c];
const traces=cords.map(c=>({key:c.key,rackId:c.representative.group.rackId,port:c.representative.group.port,radiusM:c.representative.radiusM,path:c.path,sectionRoles:physicalCableSectionRoles(c.representative,c.path)}));

it('joins all independently addressed simple local edges without crossing other full jackets',()=>{
 const uses=new Map<string,Set<string>>(),address=(id:string,port:string)=>JSON.stringify([id,port]),byAddress=new Map(groups.map(g=>[address(g.rackId,g.port!),g]));
 for(const g of groups){const key=physicalJacketKey(g),set=uses.get(key)??new Set();set.add(g.localConnectionKey??'overhead:'+g.port);uses.set(key,set);}
 const rows=cableViewRows(project,analysis).filter(r=>r.state==='active'&&r.fromEndpoint.equipmentId===r.toEndpoint.equipmentId),simple=rows.filter(row=>{const ends=[row.fromEndpoint,row.toEndpoint].map(e=>byAddress.get(address(e.equipmentId,e.port)));return ends.every(Boolean)&&new Set(ends.map(g=>physicalJacketKey(g!))).size===2&&ends.every(g=>uses.get(physicalJacketKey(g!))!.size===1);});
 expect(new Set(local.map(c=>c.representative.group.localConnectionKey))).toEqual(new Set(simple.map(r=>r.connectionKey)));
 expect(local.every(c=>c.ends.every(j=>j.localCord?.routingProfile==='capsule-reserved-composite/1'&&j.localCord.clearanceFits))).toBe(true);
 const audit=auditCableClearance(traces,{curveStepM:.0015,toleranceM:0,witnessLimit:10000}),keys=new Set(local.map(c=>c.key));
 expect(audit.witnesses.filter(w=>keys.has(w.a.key)||keys.has(w.b.key))).toEqual([]);
 expect(auditCableBends(traces.filter(t=>keys.has(t.key))).continuityPass).toBe(true);
 expect(auditCableBends(traces.filter(t=>keys.has(t.key))).minimum!.insideRadiusToDiameter).toBeGreaterThan(2);
 expect(JSON.stringify(groups)).toBe(source);
});

it('retains exact sockets, full thickness and a shared tangent-continuous join for composite halves',()=>{
 expect(local.some(c=>c.representative.localCord!.segments!.length>1)).toBe(true);
 for(const cord of local){
  const [a,b]=[...cord.ends].sort((a,b)=>a.localCord!.end.localeCompare(b.localCord!.end)),pa=physicalJacketPath(a),pb=physicalJacketPath(b),ca=flat(pa),cb=flat(pb);
  expect(pa.getPoint(0).distanceTo(v(a.points[0]))).toBeLessThan(1e-12);expect(pb.getPoint(0).distanceTo(v(b.points[0]))).toBeLessThan(1e-12);expect(pa.getPoint(1).distanceTo(pb.getPoint(1))).toBeLessThan(1e-12);expect(ca.at(-1)!.getTangent(1).dot(cb.at(-1)!.getTangent(1))).toBeLessThan(-.999999);
  expect(ca[0].getTangent(0).dot(v(a.points[1]).sub(v(a.points[0])).normalize())).toBeGreaterThan(.999999);expect(cb[0].getTangent(0).dot(v(b.points[1]).sub(v(b.points[0])).normalize())).toBeGreaterThan(.999999);
  expect(cord.path.getPoint(0).distanceTo(v(a.points[0]))).toBeLessThan(1e-12);expect(cord.path.getPoint(1).distanceTo(v(b.points[0]))).toBeLessThan(1e-12);
  const geometry=cableTubeGeometry(cord.path,a.radiusM),position=geometry.attributes.position;
  try{for(const [ring,end]of [[0,a],[geometry.parameters.tubularSegments,b]] as const){const center=new T.Vector3();for(let k=0;k<8;k++)center.add(new T.Vector3().fromBufferAttribute(position,ring*9+k));center.multiplyScalar(1/8);expect(center.distanceTo(v(end.points[0]))).toBeLessThan(2e-6);for(let k=0;k<8;k++)expect(new T.Vector3().fromBufferAttribute(position,ring*9+k).distanceTo(center)).toBeCloseTo(end.radiusM,5);}}finally{geometry.dispose();}
 }
});

it('clears actual populated cabinet metal and retains cabinet bounds',()=>{
 for(const rackId of new Set(local.map(c=>c.representative.group.rackId))){
  const rack=project.equipment.find(r=>r.id===rackId)!,item=catalog.items.get(rack.catalogId)!,load=analysis.network.rackLoads?.find(l=>l.rackId===rackId),map=rackSlotMap(item,load?.switches,id=>catalog.items.get(id),{ruCapacity:load?.ruCapacity}),model=withCatalog(catalog,()=>rackDetailModel(item,map,id=>catalog.items.get(id),true)),inverse=equipmentMatrix(rack.position.x,rack.position.y,rack.rotationDeg,rack.elevation??0).invert(),parts=model.parts.filter(p=>/^(frame|shell|body-|server-mount-|mounting-|blanking-)/.test(p.geometry.userData.component??'')).map(p=>({name:p.geometry.userData.component,geometry:p.geometry})),members=local.filter(c=>c.representative.group.rackId===rackId);
  try{expect(auditMountingClearance(parts,members.map(c=>({key:c.key,path:c.path,radiusM:c.representative.radiusM,toLocal:inverse}))).contacts).toEqual([]);for(const c of members)for(const curve of flat(c.path))for(const p of curve.getPoints(100)){p.applyMatrix4(inverse);expect(Math.abs(p.x)+c.representative.radiusM).toBeLessThan(item.dims.w/2);expect(Math.abs(p.z)+c.representative.radiusM).toBeLessThan(item.dims.d/2);}}finally{for(const p of model.parts){p.geometry.dispose();for(const m of Array.isArray(p.material)?p.material:[p.material])m.dispose();}}
 }
});

it('reuses the plan across rotations and elevation while retaining exact source endpoints',()=>{
 const baseline=new Map(local.map(c=>{const rack=project.equipment.find(r=>r.id===c.representative.group.rackId)!,inverse=equipmentMatrix(rack.position.x,rack.position.y,rack.rotationDeg,rack.elevation??0).invert();return[c.representative.localCord!.id,c.path.getPoints(32).map(p=>p.applyMatrix4(inverse).toArray())];}));
 for(const rotation of [0,90,180,270] as const){const p=structuredClone(project);for(const rack of p.equipment.filter(r=>ids.includes(r.id))){rack.rotationDeg=rotation;rack.elevation=.3;}for(const h of p.halls)h.trayHeight+=.3;const a=analyzeProject(p),g=p.halls.flatMap(h=>rackCableGroups(p,a,h.id,{rackIds:ids,detail:true,limit:65536}).groups),j=[...physicalRackJackets(p,g).values()],summaries=packNetworkLocalCords(p,j);expect(summaries.every(s=>s.cacheHit&&s.cords===s.planned)).toBe(true);for(const c of physicalRackCords(j).values())if(c.representative.localCord){const rack=p.equipment.find(r=>r.id===c.representative.group.rackId)!,inverse=equipmentMatrix(rack.position.x,rack.position.y,rotation,.3).invert();expect(c.path.getPoint(0).distanceTo(v(c.ends.find(j=>j.localCord!.end==='a')!.points[0]))).toBeLessThan(1e-12);for(const[i,point]of c.path.getPoints(32).entries())for(const[k,value]of point.applyMatrix4(inverse).toArray().entries())expect(value).toBeCloseTo(baseline.get(c.representative.localCord.id)![i][k],7);}}
});

it('keeps a selected local connection on the same complete context-reserved path',()=>{
 const expected=local.find(c=>c.representative.localCord!.segments!.length>1)!,connection=expected.representative.group.localConnectionKey!,rack=project.equipment.find(r=>r.id===expected.representative.group.rackId)!,view=buildRackCableGeometry(project,analysis,rack.hallId,[],connection,{includePortHardware:false}),actual=[...physicalRackCords(view.jackets!.values()).values()].find(c=>c.representative.group.localConnectionKey===connection)!;
 try{expect(view.groups).toHaveLength(2);expect(actual.representative.localCord!.segments).toEqual(expected.representative.localCord!.segments);expect(actual.path.getPoints(32)).toEqual(expected.path.getPoints(32));}finally{for(const b of view.buckets){b.tubes?.dispose();b.boots?.dispose();}}
});

it('invalidates the cache and retains visible connected fallbacks when a source is blocked',()=>{
 const target=local[0],altered=structuredClone(jackets.filter(j=>j.group.rackId===target.representative.group.rackId)),end=altered.find(j=>j.localCord?.id===target.representative.localCord!.id)!,p=end.points[0],axis=v(end.points[1]).sub(v(p)).normalize(),q={x:p.x+axis.x*.04,y:p.y-axis.z*.04,z:p.z+axis.y*.04},blocker=structuredClone(altered.find(j=>j.serviceRoute)!);
 blocker.key='blocking-diagnostic';blocker.localCord=undefined;blocker.localConnectionKeys=[];blocker.group={...blocker.group,routing:'unrouted',localConnectionKey:undefined};blocker.radiusM=.02;blocker.serviceRoute!.segments=[[p,q]];blocker.serviceRoute!.roles=['service-fan'];altered.push(blocker);
 const summaries=packNetworkLocalCords(project,altered);expect(summaries).toHaveLength(1);expect(summaries[0].cacheHit).toBe(false);expect(summaries[0].planned).toBe(0);
 for(const c of physicalRackCords(altered).values())if(c.representative.localCord){const [a,b]=[...c.ends].sort((a,b)=>a.localCord!.end.localeCompare(b.localCord!.end));expect(a.localCord!.clearanceFits).toBe(false);expect(a.localCord!.segments).toBeUndefined();expect(c.path.getPoint(0).distanceTo(v(a.points[0]))).toBeLessThan(1e-12);expect(c.path.getPoint(1).distanceTo(v(b.points[0]))).toBeLessThan(1e-12);expect(a.radiusM).toBe(a.group.termination.radiusM);}
});
