import {expect,it} from 'vitest';
import * as T from 'three';
import {createReferenceProject,analyzeProject,resolveCatalog,rackCableGroups,rackSlotMap,withCatalog} from '../../../packages/core/src/index.ts';
import {physicalRackJackets,physicalJacketKey} from '../../web/src/viewer/physicalRackJackets.ts';
import {physicalRackCords,physicalJacketPath} from '../../web/src/viewer/cableGeometry.ts';
import {rackDetailModel} from '../../web/src/viewer/rackDetailModel.ts';
import {equipmentMatrix} from '../../web/src/viewer/coords.ts';
import {networkServiceBand} from '../../web/src/viewer/rackNetworkProfile.ts';
import {auditCableClearance,auditCableBends} from '../../../tools/quality/cable-clearance.ts';
import {auditMountingClearance} from '../../../tools/quality/rack-mounting-clearance.ts';
const project=createReferenceProject({pods:1,racksPerRow:3,calibrate:false}).project,catalog=resolveCatalog(project),analysis=analyzeProject(project),networkIds=project.equipment.filter(r=>catalog.items.get(r.catalogId)?.category==='network-rack').map(r=>r.id),groups=project.halls.flatMap(h=>rackCableGroups(project,analysis,h.id,{rackIds:networkIds,detail:true,limit:65536}).groups),source=JSON.stringify(groups),before=JSON.stringify(project),jackets=physicalRackJackets(project,groups),grid=[...jackets.values()].filter(j=>j.serviceRoute),traces=grid.map(j=>({key:j.key,rackId:j.group.rackId,port:j.group.port,radiusM:j.radiusM,path:physicalJacketPath(j)}));
it('preserves actual source sockets, device envelopes and jacket thickness across dense network racks',()=>{
 expect(grid.length).toBeGreaterThan(0);expect(jackets.size).toBe(new Set(groups.map(physicalJacketKey)).size);
 for(const j of grid){expect(j.serviceRoute!.segments[0][0]).toEqual(j.group.points[0]);expect(j.points[0]).toEqual(j.group.points[0]);expect(j.radiusM).toBe(j.group.termination.radiusM);expect(j.group.deviceEnvelope!.heightM).toBeGreaterThan(0);expect(j.serviceFits).toBe(true);expect(j.managerFits).toBe(true);expect(j.roofFits).toBe(true);expect(j.roofRoute!.strategy).toBe('concentric-side-grid');
  const path=physicalJacketPath(j),p=j.group.points,axis=new T.Vector3(p[1].x-p[0].x,p[1].z-p[0].z,-p[1].y+p[0].y).normalize(),end=j.roofRoute!.segments.at(-1)!.at(-1)!;
  const first=(path.curves[0] as T.CurvePath<T.Vector3>).curves[0];
  expect(first.getTangent(0).dot(axis)).toBeGreaterThan(.999999);expect(path.getPoint(0).distanceTo(new T.Vector3(p[0].x,p[0].z,-p[0].y))).toBeLessThan(1e-12);expect(path.getPoint(1).distanceTo(new T.Vector3(end.x,end.z,-end.y))).toBeLessThan(1e-12);
 }
 expect(JSON.stringify(groups)).toBe(source);expect(JSON.stringify(project)).toBe(before);
});
it('keeps every structured grid cord clear at zero penetration tolerance with continuous bends',()=>{
 const audit=auditCableClearance(traces,{curveStepM:.0015,toleranceM:0});expect(audit.sampledSeparationPass,JSON.stringify(audit.witnesses.slice(0,2))).toBe(true);
 const bends=auditCableBends(traces);expect(bends.continuityPass).toBe(true);expect(bends.minimum!.insideRadiusToDiameter).toBeGreaterThan(2);
});
it('clears actual device, rail, blanking, shell and open-entry roof triangles',()=>{
 for(const rackId of new Set(grid.map(j=>j.group.rackId))){
  const rack=project.equipment.find(r=>r.id===rackId)!,item=catalog.items.get(rack.catalogId)!,load=analysis.network.rackLoads?.find(l=>l.rackId===rack.id),map=rackSlotMap(item,load?.switches,id=>catalog.items.get(id),{ruCapacity:load?.ruCapacity}),model=withCatalog(catalog,()=>rackDetailModel(item,map,id=>catalog.items.get(id),true)),parts=model.parts.filter(p=>/^(frame|shell|body-|server-mount-|mounting-|blanking-)/.test(p.geometry.userData.component??'')).map(p=>({name:p.geometry.userData.component,geometry:p.geometry}));
  try{const inverse=equipmentMatrix(rack.position.x,rack.position.y,rack.rotationDeg,rack.elevation??0).invert(),audit=auditMountingClearance(parts,traces.filter(t=>t.rackId===rackId).map(t=>({...t,toLocal:inverse})));expect(audit.sampledSeparationPass,JSON.stringify(audit.contacts.slice(0,2))).toBe(true);
   for(const trace of traces.filter(t=>t.rackId===rackId))for(const curve of (trace.path as T.CurvePath<T.Vector3>).curves)for(const p of curve.getPoints(Math.max(4,Math.ceil(curve.getLength()/.004)))){p.applyMatrix4(inverse);expect(Math.abs(p.x)+trace.radiusM).toBeLessThan(item.dims.w/2-.0005);expect(Math.abs(p.z)+trace.radiusM).toBeLessThan(item.dims.d/2-.0005);}
  }finally{for(const p of model.parts){p.geometry.dispose();for(const m of Array.isArray(p.material)?p.material:[p.material])m.dispose();}}
 }
});
it('retains local geometry at all cabinet rotations and elevation',()=>{
 const rackId=grid.find(j=>j.group.fabricKey==='scale-out')!.group.rackId,p=structuredClone(project),rack=p.equipment.find(r=>r.id===rackId)!;rack.elevation=.3;p.halls.find(h=>h.id===rack.hallId)!.trayHeight+=.3;let reference:Map<string,number[][]>|undefined;
 for(const rotation of [0,90,180,270] as const){rack.rotationDeg=rotation;const a=analyzeProject(p),g=rackCableGroups(p,a,rack.hallId,{rackIds:[rackId],detail:true,limit:65536}).groups,j=physicalRackJackets(p,g),inverse=equipmentMatrix(rack.position.x,rack.position.y,rotation,.3).invert(),actual=new Map([...j.values()].filter(j=>j.serviceRoute).map(j=>[j.group.port!,physicalJacketPath(j).getPoints(40).map(p=>p.applyMatrix4(inverse).toArray())]));if(!reference)reference=actual;else{expect([...actual.keys()]).toEqual([...reference.keys()]);for(const[port,points]of actual)for(const[i,p]of points.entries())for(let k=0;k<3;k++)expect(p[k]).toBeCloseTo(reference.get(port)![i][k],7);}}
});
it('preserves full-size diagnostic routes when a tray is too low',()=>{
 const p=structuredClone(project),rack=p.equipment.find(r=>r.id===grid[0].group.rackId)!;p.halls.find(h=>h.id===rack.hallId)!.trayHeight=catalog.items.get(rack.catalogId)!.dims.h+.1;
 const a=analyzeProject(p),g=rackCableGroups(p,a,rack.hallId,{rackIds:[rack.id],detail:true,limit:65536}).groups,j=[...physicalRackJackets(p,g).values()].filter(j=>j.serviceRoute);expect(j.length).toBeGreaterThan(0);expect(j.every(j=>!j.roofFits&&j.roofFailure==='headroom')).toBe(true);for(const cable of j){expect(cable.radiusM).toBe(cable.group.termination.radiusM);expect(cable.serviceRoute!.segments[0][0]).toEqual(cable.group.points[0]);expect(cable.roofRoute!.segments.length).toBeGreaterThan(0);}
});
it('keeps legacy inputs and unsupported interfaces explicit instead of inventing an EIA layout',()=>{
 const rack=project.equipment.find(r=>r.id===grid[0].group.rackId)!,legacy=structuredClone(groups.filter(g=>g.rackId===rack.id));for(const g of legacy)delete g.deviceEnvelope;
 expect([...physicalRackJackets(project,legacy).values()].every(j=>!j.serviceRoute)).toBe(true);
 const item=structuredClone(catalog.items.get(rack.catalogId)!);item.formFactor!.rack='orv3';expect(networkServiceBand(item)).toBeUndefined();item.formFactor!.rack='eia-310-19';item.dims.w=.48;expect(networkServiceBand(item)).toBeUndefined();
});
