import {expect,it} from 'vitest';
import * as T from 'three';
import {createReferenceProject,analyzeProject,rackCableGroups,resolveCatalog,rackSlotMap,rackDeviceLayout,cableViewRows} from '../../../packages/core/src/index.ts';
import {physicalRackJackets,physicalJacketKey,type PhysicalRackJacket} from '../../web/src/viewer/physicalRackJackets.ts';
import {packRackComputePassages} from '../../web/src/viewer/rackComputePassages.ts';
import {physicalJacketPath,physicalJacketLead} from '../../web/src/viewer/cableGeometry.ts';
import {equipmentMatrix} from '../../web/src/viewer/coords.ts';
import {buildRackCableGeometry} from '../../web/src/viewer/rackCableGeometry.ts';
import {auditCableClearance,auditCableBends} from '../../../tools/quality/cable-clearance.ts';

const project=createReferenceProject({pods:1,racksPerRow:3,calibrate:false}).project,analysis=analyzeProject(project),catalog=resolveCatalog(project),computeIds=new Set(project.equipment.filter(r=>['cpu-rack','storage-rack'].includes(catalog.items.get(r.catalogId)?.category??'')).map(r=>r.id));
const groups=project.halls.flatMap(h=>rackCableGroups(project,analysis,h.id,{detail:true,limit:65536}).groups),flat=(c:T.Curve<T.Vector3>):T.Curve<T.Vector3>[]=>c instanceof T.CurvePath?c.curves.flatMap(flat):[c];
const traces=(jackets:ReturnType<typeof physicalRackJackets>)=>[...jackets.values()].map(j=>({key:j.key,rackId:j.group.rackId,port:j.group.port,radiusM:j.radiusM,path:physicalJacketPath(j)}));

it('separates all complete CPU/storage jackets without changing the source cages, radii or addressed groups',()=>{
 const before=JSON.stringify(project),source=JSON.stringify(groups),all=physicalRackJackets(project,groups),jackets=new Map([...all].filter(([,j])=>computeIds.has(j.group.rackId)));
 expect(computeIds.size).toBe(12);expect(jackets.size).toBe(4*20*3+8*8*4);expect([...jackets.values()].every(j=>j.fanFits&&j.managerFits&&j.roofFits&&j.serviceFits!==false&&j.serviceColumns!>=1&&j.serviceColumns!<=2)).toBe(true);
 for(const j of jackets.values()){expect(j.points[0]).toEqual(j.group.points[0]);expect(j.radiusM).toBe(j.group.termination.radiusM);expect(j.logicalAddresses).toContain(j.group.port);}
 const audit=auditCableClearance(traces(jackets),{curveStepM:.0015,toleranceM:0});expect(audit.sampledSeparationPass,JSON.stringify(audit.witnesses.slice(0,2))).toBe(true);expect(audit.penetratingJacketPairs).toBe(0);
 const bends=auditCableBends(traces(jackets));expect(bends.continuityPass).toBe(true);expect(bends.minimum!.insideRadiusToDiameter).toBeGreaterThan(2);
 expect(JSON.stringify(project)).toBe(before);expect(JSON.stringify(groups)).toBe(source);
});

it.each(['cpu-rack','storage-rack'])('keeps %s service leads rigid at four rotations plus elevation with matching overhead allowance',category=>{
 const p=structuredClone(project),rack=p.equipment.find(r=>catalog.items.get(r.catalogId)?.category===category)!;rack.elevation=.3;p.halls.find(h=>h.id===rack.hallId)!.trayHeight+=.3;let baseline:Map<string,number[][]>|undefined;
 for(const rotation of [0,90,180,270] as const){
  rack.rotationDeg=rotation;const a=analyzeProject(p),source=rackCableGroups(p,a,rack.hallId,{rackIds:[rack.id],detail:true,limit:65536}).groups,jackets=physicalRackJackets(p,source),inverse=equipmentMatrix(rack.position.x,rack.position.y,rotation,.3).invert(),local=new Map([...jackets.values()].map(j=>[j.group.port!,physicalJacketLead(j).getPoints(24).map(v=>v.applyMatrix4(inverse).toArray())]));
  expect([...jackets.values()].filter(j=>!j.fanFits||!j.managerFits||!j.roofFits||j.serviceFits===false).map(j=>({port:j.group.port,fan:j.fanFits,manager:j.managerFits,roof:j.roofFits,reason:j.roofFailure}))).toEqual([]);
  const audit=auditCableClearance(traces(jackets),{curveStepM:.0015,toleranceM:0});expect(audit.sampledSeparationPass,JSON.stringify(audit.witnesses.slice(0,2))).toBe(true);
  const bends=auditCableBends(traces(jackets));expect(bends.continuityPass).toBe(true);expect(bends.minimum!.insideRadiusToDiameter).toBeGreaterThan(2);
  const item=catalog.items.get(rack.catalogId)!,load=a.network.rackLoads?.find(l=>l.rackId===rack.id),devices=rackDeviceLayout(item,rackSlotMap(item,load?.switches,id=>catalog.items.get(id),{ruCapacity:load?.ruCapacity}),id=>catalog.items.get(id)).devices,angle=rotation*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle);let body=Infinity,blank=Infinity,base=Infinity,post=Infinity,cabinet=Infinity;
  for(const j of jackets.values())for(const curve of flat(physicalJacketPath(j)))for(const point of curve.getPoints(Math.max(2,Math.ceil(curve.getLength()/.004)))){
   const dx=point.x-rack.position.x,dy=-point.z-rack.position.y,x=c*dx+s*dy,d=-s*dx+c*dy,z=point.y-.3,box=(cx:number,cd:number,cz:number,hx:number,hd:number,hz:number)=>Math.hypot(Math.max(0,Math.abs(x-cx)-hx),Math.max(0,Math.abs(d-cd)-hd),Math.max(0,Math.abs(z-cz)-hz))-j.radiusM;
   for(const device of devices){if(['server','network','storage','power'].includes(device.kind))body=Math.min(body,box(0,device.frontM-device.depthM/2,device.baseM+device.heightM/2,device.widthM/2,device.depthM/2,device.heightM/2));if(['blank','reserved'].includes(device.slot.category))blank=Math.min(blank,box(0,device.frontM-.00145,device.baseM+device.heightM/2,device.widthM/2,.00555,device.heightM/2));}
   base=Math.min(base,box(0,0,.04,item.dims.w/2,item.dims.d/2,.0175));for(const sx of [-1,1])for(const sy of [-1,1])post=Math.min(post,box(sx*(item.dims.w/2-.018),sy*(item.dims.d/2-.02),item.dims.h/2,.012,.0175,item.dims.h/2-.03));
   if(z<item.dims.h-.03)cabinet=Math.min(cabinet,item.dims.w/2-Math.abs(x)-j.radiusM,item.dims.d/2-Math.abs(d)-j.radiusM);
  }
  expect(body).toBeGreaterThan(.0005);expect(blank).toBeGreaterThan(.0005);expect(base).toBeGreaterThan(.0005);expect(post).toBeGreaterThan(0);expect(cabinet).toBeGreaterThan(.001);
  if(!baseline)baseline=local;else for(const [port,points]of local)for(const[i,point]of points.entries())for(let k=0;k<3;k++)expect(point[k]).toBeCloseTo(baseline.get(port)![i][k],7);
 }
});

it('reports insufficient overhead room when a CPU cabinet is raised without raising its tray',()=>{
 const p=structuredClone(project),rack=p.equipment.find(r=>catalog.items.get(r.catalogId)?.category==='cpu-rack')!;rack.elevation=.8;
 const a=analyzeProject(p),source=rackCableGroups(p,a,rack.hallId,{rackIds:[rack.id],detail:true,limit:65536}).groups,jackets=physicalRackJackets(p,source);
 expect([...jackets.values()].every(j=>j.fanFits&&j.managerFits&&j.serviceFits!==false)).toBe(true);expect([...jackets.values()].some(j=>!j.roofFits&&j.roofFailure==='headroom')).toBe(true);
 for(const j of jackets.values()){expect(j.radiusM).toBe(j.group.termination.radiusM);expect(j.points[0]).toEqual(j.group.points[0]);}
});

it('isolates cached fan points from consumer mutations',()=>{
 const source=groups.filter(g=>g.rackId==='eq-svc-sto01'),first=physicalRackJackets(project,source),j=[...first.values()].find(j=>j.fanFits)!,expected=structuredClone({out:j.points[1],guide:j.leadGuides![0],waypoints:j.fanWaypoints,fits:j.fanFits});
 j.points[1].x+=10;j.leadGuides![0].z+=10;if(j.fanWaypoints?.length)j.fanWaypoints[0].y+=10;else j.fanWaypoints=[{x:10,y:10,z:10}];
 const actual=physicalRackJackets(project,source).get(j.key)!;expect({out:actual.points[1],guide:actual.leadGuides![0],waypoints:actual.fanWaypoints,fits:actual.fanFits}).toEqual(expected);
});

it.each(['cpu-rack','storage-rack'])('retains the %s physical fan when an individual connection is selected',category=>{
 const rack=project.equipment.find(r=>catalog.items.get(r.catalogId)?.category===category)!,row=cableViewRows(project,analysis).find(r=>r.state==='active'&&r.fromEndpoint.equipmentId===rack.id)!;
 const full=physicalRackJackets(project,groups),selected=buildRackCableGeometry(project,analysis,rack.hallId,[],row.connectionKey,{includePortHardware:false});
 try{expect(selected.omitted).toBe(0);expect(selected.groups.some(g=>g.rackId===rack.id)).toBe(true);for(const g of selected.groups){const j=[...selected.jackets!.values()].find(j=>j.group.rackId===g.rackId&&j.logicalAddresses.includes(g.port!))!,expected=full.get(j.key)!;expect(j.points).toEqual(expected.points);expect(j.leadGuides).toEqual(expected.leadGuides);expect(j.fanWaypoints).toEqual(expected.fanWaypoints);expect(j.fanFits).toBe(expected.fanFits);expect(j.roofRoute).toEqual(expected.roofRoute);}}
 finally{for(const b of selected.buckets){b.tubes?.dispose();b.boots?.dispose();}}
});

it('retains every jacket and reports infeasible compute managers without shrinking the wire',()=>{
 const base=groups.find(g=>computeIds.has(g.rackId)&&g.routing==='overhead')!;
 const crowded=Array.from({length:200},(_,i)=>{const g=structuredClone(base),dx=i*.000001;g.port=`stress-${i}`;g.termination={...g.termination,attachment:'direct-copper',radiusM:.0045};g.socketPoint.x+=dx;g.points.forEach(p=>p.x+=dx);g.leadGuides?.forEach(p=>p.x+=dx);return g;});
 const jackets=physicalRackJackets(project,crowded);expect(jackets.size).toBe(crowded.length);expect([...jackets.values()].some(j=>!j.managerFits)).toBe(true);expect([...jackets.values()].every(j=>j.fanFits===false&&j.radiusM===.0045)).toBe(true);
 for(const j of jackets.values())expect(j.points[0]).toEqual(j.group.points[0]);
});

it('uses two metric columns when one cannot fit, with separated complete manager passages',()=>{
 const source=groups.find(g=>computeIds.has(g.rackId)&&g.termination.form==='rj45'&&g.routing==='overhead')!,rack=project.equipment.find(r=>r.id===source.rackId)!,item=catalog.items.get(rack.catalogId)!,angle=rack.rotationDeg*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle),depth=-s*(source.points[0].x-rack.position.x)+c*(source.points[0].y-rack.position.y),face=Math.cos((source.rotationDeg-rack.rotationDeg)*Math.PI/180)>=0?1:-1,world=(x:number,d:number,z:number)=>({x:rack.position.x+c*x-s*d,y:rack.position.y+s*x+c*d,z});
 const jackets:PhysicalRackJacket[]=Array.from({length:160},(_,i)=>{const g=structuredClone(source),p=world((i%20-9.5)*.020,depth,1.9-Math.floor(i/20)*.055);g.port=`dense-${i}`;g.socketPoint={x:g.socketPoint.x+p.x-g.points[0].x,y:g.socketPoint.y+p.y-g.points[0].y,z:g.socketPoint.z+p.z-g.points[0].z};g.points[0]=p;g.points[1]=world((i%20-9.5)*.020,depth+face*.035,p.z);return{key:physicalJacketKey(g),group:g,points:structuredClone(g.points),leadGuides:structuredClone(g.leadGuides),radiusM:.003,managerFits:true,roofFits:true,logicalAddresses:[g.port]};});
 packRackComputePassages(project,jackets);expect(jackets.every(j=>j.serviceColumns===2&&j.managerFits&&j.serviceFits)).toBe(true);
 const v=(p:{x:number;y:number;z:number})=>new T.Vector3(p.x,p.z,-p.y),traces=jackets.map(j=>{const path=new T.CurvePath<T.Vector3>();for(const curve of flat(physicalJacketLead(j)).slice(-2))path.add(curve);path.add(new T.LineCurve3(v(j.points[3]),v({...j.points[3],z:item.dims.h+.05})));return{key:j.key,rackId:rack.id,radiusM:j.radiusM,path};});
 const audit=auditCableClearance(traces,{curveStepM:.0015,toleranceM:0});expect(audit.sampledSeparationPass,JSON.stringify(audit.witnesses.slice(0,2))).toBe(true);expect(auditCableBends(traces).continuityPass).toBe(true);
});
