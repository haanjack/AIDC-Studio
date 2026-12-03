import {expect,it} from 'vitest';
import * as T from 'three';
import {createGpuExampleProject,createReferenceProject,analyzeProject,rackCableGroups,findCatalogItem,rackSlotMap,rackDeviceLayout,cableViewRows} from '../../../packages/core/src/index.ts';
import {physicalRackJackets,physicalJacketKey} from '../../web/src/viewer/physicalRackJackets.ts';
import {physicalJacketPath,physicalJacketLead,cableTubeGeometry} from '../../web/src/viewer/cableGeometry.ts';
import {buildRackCableGeometry} from '../../web/src/viewer/rackCableGeometry.ts';
import {cableLaneAssignment} from '../../web/src/viewer/cableLaneAssignment.ts';
import {serviceShelfHeights} from '../../web/src/viewer/rackServicePassages.ts';
import {rackRoofPath} from '../../web/src/viewer/rackRoofRouting.ts';
import {auditCableClearance} from '../../../tools/quality/cable-clearance.ts';
import {networkServiceBand} from '../../web/src/viewer/rackNetworkProfile.ts';

const project=createReferenceProject({pods:1,racksPerRow:3,calibrate:false}).project,analysis=analyzeProject(project);
const groups=rackCableGroups(project,analysis,project.halls[0].id,{detail:true,limit:65536}).groups;
const v=(p:{x:number;y:number;z:number})=>new T.Vector3(p.x,p.z,-p.y);
const flatten=(c:T.Curve<T.Vector3>):T.Curve<T.Vector3>[]=>c instanceof T.CurvePath?c.curves.flatMap(flatten):[c];
const pathFor=(j:ReturnType<typeof physicalRackJackets> extends Map<string,infer V>?V:never)=>physicalJacketPath(j);
function radius(c:T.Curve<T.Vector3>,t:number){const e=1e-5,a=c.getPoint(t-e),b=c.getPoint(t),d=c.getPoint(t+e),first=d.clone().sub(a).multiplyScalar(.5/e),second=d.clone().add(a).addScaledVector(b,-2).multiplyScalar(1/e**2),cross=first.clone().cross(second).length();return cross<1e-9?Infinity:first.length()**3/cross;}

it('covers every visible cage once, retaining shared logical addresses and immutable socket/project data',()=>{
 const before=JSON.stringify(project),source=JSON.stringify(groups),jackets=physicalRackJackets(project,groups);
 const sockets=new Set(groups.map(g=>JSON.stringify([g.rackId,g.socketPoint,g.termination.form])));
 expect(jackets.size).toBe(sockets.size);expect(jackets.size).toBeGreaterThan(2000);expect(jackets.size).toBeLessThan(groups.length);
 expect([...jackets.values()].some(j=>j.logicalAddresses.length>1)).toBe(true);
 for(const g of groups){const j=jackets.get(physicalJacketKey(g))!;expect(j.points[0]).toEqual(g.points[0]);expect(j.logicalAddresses).toContain(g.port);expect(j.radiusM).toBe(j.group.termination.radiusM);}
 expect(JSON.stringify(project)).toBe(before);expect(JSON.stringify(groups)).toBe(source);
});

it('separates the circular jackets throughout overlapping vertical manager runs',()=>{
 const jackets=[...physicalRackJackets(project,groups).values()].filter(j=>j.group.routing!=='local');let minGap=Infinity;
 expect(jackets.every(j=>j.managerFits)).toBe(true);
 for(const [i,j]of jackets.entries())for(const k of jackets.slice(i+1)){
  if(j.group.rackId!==k.group.rackId)continue;
  const minTop=Math.min(j.points[4].z,k.points[4].z),maxBottom=Math.max(j.points[3].z,k.points[3].z);if(minTop<=maxBottom)continue;
  minGap=Math.min(minGap,Math.hypot(j.points[3].x-k.points[3].x,j.points[3].y-k.points[3].y)-j.radiusM-k.radiusM);
 }
 expect(minGap).toBeGreaterThan(.0004);
});

it('keeps the packed full jackets outside device bodies with smooth, non-pinched bends',()=>{
 const loads=new Map((analysis.network.rackLoads??[]).map(l=>[l.rackId,l]));expect(loads.size).toBeGreaterThan(0);
 const jackets=physicalRackJackets(project,groups),bodies=new Map(project.equipment.flatMap(rack=>{const item=findCatalogItem(rack.catalogId),load=loads.get(rack.id);if(!item?.category.endsWith('-rack'))return [];const all=rackDeviceLayout(item,rackSlotMap(item,load?.switches,findCatalogItem,{ruCapacity:load?.ruCapacity}),findCatalogItem).devices;return [[rack.id,{rack,item,devices:all.filter(d=>['server','network','storage','power'].includes(d.kind)),blanks:all.filter(d=>d.slot.category==='blank'||d.slot.category==='reserved')}] as const];}));
 let clearance=Infinity,minRatio=Infinity,minJoin=1,postClearance=Infinity,floorClearance=Infinity,roofClearance=Infinity,roofSamples=0,blankingClearance=Infinity,baseClearance=Infinity;
 for(const j of jackets.values()){
  const {rack,item,devices,blanks}=bodies.get(j.group.rackId)!,a=rack.rotationDeg*Math.PI/180,curves=flatten(pathFor(j)).filter(c=>c.getLength()>1e-8);
  for(const [i,c]of curves.entries()){
   if(i)minJoin=Math.min(minJoin,curves[i-1].getTangent(1).dot(c.getTangent(0)));
   if(!(c instanceof T.LineCurve3))for(let k=1;k<50;k++)minRatio=Math.min(minRatio,radius(c,k/50)/j.radiusM);
   for(const p of c.getPoints(Math.max(2,Math.ceil(c.getLength()/.004)))){
    const dx=p.x-rack.position.x,dy=-p.z-rack.position.y,x=Math.cos(a)*dx+Math.sin(a)*dy,depth=-Math.sin(a)*dx+Math.cos(a)*dy,height=p.y-(rack.elevation??0);
    for(const d of devices)clearance=Math.min(clearance,Math.hypot(Math.max(0,Math.abs(x)-d.widthM/2),Math.max(0,d.frontM-d.depthM-depth,depth-d.frontM),Math.max(0,d.baseM-height,height-d.baseM-d.heightM))-j.radiusM);
    for(const d of blanks)blankingClearance=Math.min(blankingClearance,Math.hypot(Math.max(0,Math.abs(x)-d.widthM/2),Math.max(0,d.frontM-.007-depth,depth-d.frontM-.0041),Math.max(0,d.baseM-height,height-d.baseM-d.heightM))-j.radiusM);
    floorClearance=Math.min(floorClearance,height-j.radiusM);
    baseClearance=Math.min(baseClearance,Math.hypot(Math.max(0,Math.abs(x)-item.dims.w/2),Math.max(0,Math.abs(depth)-item.dims.d/2),Math.max(0,Math.abs(height-.04)-.0175))-j.radiusM);
    if(height>item.dims.h-.06&&height<item.dims.h+.04){
     const box=(cx:number,cd:number,cz:number,hx:number,hd:number,hz:number)=>Math.hypot(Math.max(0,Math.abs(x-cx)-hx),Math.max(0,Math.abs(depth-cd)-hd),Math.max(0,Math.abs(height-cz)-hz))-j.radiusM;
     roofSamples++;roofClearance=Math.min(roofClearance,box(0,0,item.dims.h-.0085,(networkServiceBand(item)?.roofPlateWidthM??item.dims.w-.09)/2,item.dims.d/2,.001));
     for(const sign of [-1,1])roofClearance=Math.min(roofClearance,box(sign*(item.dims.w/2-.007),0,item.dims.h-.025,.007,item.dims.d/2,.0175),box(0,sign*(item.dims.d/2-.0175),item.dims.h-.025,item.dims.w/2,.0175,.0175));
    }
    for(const sx of [-1,1])for(const sy of [-1,1])postClearance=Math.min(postClearance,Math.hypot(Math.max(0,Math.abs(x-sx*(item.dims.w/2-.018))-.012),Math.max(0,Math.abs(depth-sy*(item.dims.d/2-.02))-.0175),Math.max(0,.03-height,height-(item.dims.h-.03)))-j.radiusM);
   }
  }
 }
 expect(clearance).toBeGreaterThan(.0005);expect(minRatio).toBeGreaterThan(5);expect(minJoin).toBeGreaterThan(.9999);expect(postClearance).toBeGreaterThan(0);expect(floorClearance).toBeGreaterThan(0);
 expect(roofSamples).toBeGreaterThan(1000);expect(roofClearance).toBeGreaterThan(0);
 expect(blankingClearance).toBeGreaterThan(.0005);expect(baseClearance).toBeGreaterThan(.0005);
});

it('sweeps an unchanged jacket radius from each connector through the roof rather than splicing seven enlarged strands',()=>{
 const jackets=physicalRackJackets(project,groups),picked=[...jackets.values()].filter(j=>j.group.rackId==='eq-du01-a-02'&&j.group.uStart===16);
 expect(picked.some(j=>j.group.fabricKey==='scale-out')).toBe(true);expect(picked.some(j=>j.group.fabricKey==='oob')).toBe(true);
 for(const j of picked){const geometry=cableTubeGeometry(pathFor(j),j.radiusM),position=geometry.attributes.position;
  try{for(let ring=0;ring<=geometry.parameters.tubularSegments;ring++){
   const center=new T.Vector3();for(let k=0;k<8;k++)center.add(new T.Vector3().fromBufferAttribute(position,ring*9+k));center.multiplyScalar(1/8);
   for(let k=0;k<8;k++)expect(new T.Vector3().fromBufferAttribute(position,ring*9+k).distanceTo(center)).toBeCloseTo(j.radiusM,5);
  }}finally{geometry.dispose();}
 }
});

it('retains the same packed path when a rack or individual connection is selected',()=>{
 const native=buildRackCableGeometry(project,analysis,project.halls[0].id,[],undefined,{physicalOverview:true,includePortHardware:false});
 const row=cableViewRows(project,analysis).find(r=>r.state==='active'&&r.fromEndpoint.equipmentId==='eq-du01-a-02'&&r.fabricKey==='scale-out')!;
 const selected=buildRackCableGeometry(project,analysis,project.halls[0].id,[],row.connectionKey,{includePortHardware:false});
 try{for(const g of selected.groups){const key=physicalJacketKey(g),actual=selected.jackets!.get(key)!,whole=native.jackets!.get(key)!;expect(actual.points).toEqual(whole.points);expect(actual.leadGuides).toEqual(whole.leadGuides);expect(actual.serviceArcHandleM).toBe(whole.serviceArcHandleM);expect(actual.fanWaypoints).toEqual(whole.fanWaypoints);expect(actual.fanFits).toBe(whole.fanFits);expect(actual.roofRoute).toEqual(whole.roofRoute);}}
 finally{for(const view of [native,selected])for(const bucket of view.buckets){bucket.tubes?.dispose();bucket.boots?.dispose();}}
});

it.each(['ubb8-oam-dlc-hpr-5x','amd-mi355x-dlc-8x','amd-mi355x-air-4x'])('rotates and elevates %s manager lanes with their cabinet',catalogId=>{
 const p=structuredClone(project),rack=p.equipment.find(e=>findCatalogItem(e.catalogId)?.category==='gpu-rack')!;rack.catalogId=catalogId;rack.elevation=.3;
 const a=analyzeProject(p);let baseline:Map<string,{x:number;y:number;z:number}[]>|undefined;
 for(const rotation of [0,90,180,270] as const){
  rack.rotationDeg=rotation;const groups=rackCableGroups(p,a,rack.hallId,{rackIds:[rack.id],detail:true,limit:65536}).groups,jackets=physicalRackJackets(p,groups),angle=rotation*Math.PI/180;
  const local=new Map([...jackets.values()].map(j=>[j.group.port!,[3,4].map(i=>{const dx=j.points[i].x-rack.position.x,dy=j.points[i].y-rack.position.y;return{x:Math.cos(angle)*dx+Math.sin(angle)*dy,y:-Math.sin(angle)*dx+Math.cos(angle)*dy,z:j.points[i].z-rack.elevation!};})]));
  expect([...jackets.values()].every(j=>j.managerFits&&j.roofFits)).toBe(true);
  const separation=auditCableClearance([...jackets.values()].map(j=>({key:j.key,rackId:rack.id,radiusM:j.radiusM,path:pathFor(j)})),{curveStepM:.0015,toleranceM:0});
  expect(separation.penetratingJacketPairs,JSON.stringify(separation.witnesses.slice(0,2))).toBe(0);expect(separation.sampledSeparationPass).toBe(true);
  const item=findCatalogItem(catalogId)!,load=a.network.rackLoads?.find(l=>l.rackId===rack.id),devices=rackDeviceLayout(item,rackSlotMap(item,load?.switches,findCatalogItem,{ruCapacity:load?.ruCapacity}),findCatalogItem).devices.filter(d=>['server','network','storage','power'].includes(d.kind));
  let bodyGap=Infinity,cabinetGap=Infinity,baseGap=Infinity,bendRatio=Infinity;
  for(const j of jackets.values())for(const curve of flatten(physicalJacketLead(j))){
   if(!(curve instanceof T.LineCurve3))for(let k=1;k<50;k++)bendRatio=Math.min(bendRatio,radius(curve,k/50)/j.radiusM);
   for(const q of curve.getPoints(Math.max(2,Math.ceil(curve.getLength()/.004)))){
    const dx=q.x-rack.position.x,dy=-q.z-rack.position.y,x=Math.cos(angle)*dx+Math.sin(angle)*dy,depth=-Math.sin(angle)*dx+Math.cos(angle)*dy,height=q.y-rack.elevation!;
    cabinetGap=Math.min(cabinetGap,item.dims.w/2-Math.abs(x)-j.radiusM,item.dims.d/2-Math.abs(depth)-j.radiusM);
    baseGap=Math.min(baseGap,height-.0575-j.radiusM);
    for(const d of devices)bodyGap=Math.min(bodyGap,Math.hypot(Math.max(0,Math.abs(x)-d.widthM/2),Math.max(0,d.frontM-d.depthM-depth,depth-d.frontM),Math.max(0,d.baseM-height,height-d.baseM-d.heightM))-j.radiusM);
   }
  }
  expect(bodyGap).toBeGreaterThan(.0005);expect(cabinetGap).toBeGreaterThan(.001);expect(baseGap).toBeGreaterThan(.0005);expect(bendRatio).toBeGreaterThan(5);
  if(!baseline)baseline=local;
  else for(const [port,points]of local)for(const [i,point]of points.entries())for(const axis of ['x','y','z'] as const)expect(point[axis]).toBeCloseTo(baseline.get(port)![i][axis],7);
 }
});

it('gives each GPU cage a distinct service shelf with connected ends and separated whole jackets',()=>{
 const jackets=[...physicalRackJackets(project,groups).values()].filter(j=>findCatalogItem(project.equipment.find(r=>r.id===j.group.rackId)!.catalogId)?.category==='gpu-rack');
 expect(jackets.length).toBeGreaterThan(300);
 const shelves=new Map<string,typeof jackets>();
 for(const j of jackets){
  expect(j.serviceArcHandleM).toBeGreaterThan(0);
  const key=JSON.stringify([j.group.rackId,j.points[3].x>project.equipment.find(r=>r.id===j.group.rackId)!.position.x,j.points[3].y,j.points[3].z]),shelf=shelves.get(key)??[];shelf.push(j);shelves.set(key,shelf);
  const lead=physicalJacketLead(j);expect(lead.getPoint(0).distanceTo(v(j.points[0]))).toBeLessThan(1e-10);expect(lead.getPoint(1).distanceTo(v(j.points[3]))).toBeLessThan(1e-10);
 }
 expect(shelves.size).toBe(jackets.length);expect([...shelves.values()].every(shelf=>shelf.length===1)).toBe(true);
 const separation=auditCableClearance(jackets.map(j=>({key:j.key,rackId:j.group.rackId,radiusM:j.radiusM,path:pathFor(j)})),{curveStepM:.0015,toleranceM:0});
 expect(separation.jackets).toBe(jackets.length);expect(separation.witnesses).toEqual([]);expect(separation.sampledSeparationPass).toBe(true);
});

it('packs GPU scale-out leads in two columns at the front corners without moving their plugs',()=>{
 const sample=createGpuExampleProject('mi355x',512),rack=sample.equipment.find(e=>e.tag==='SU01-A-01')!;
 const view=rackCableGroups(sample,analyzeProject(sample),rack.hallId,{rackIds:[rack.id],detail:true});
 const leads=[...physicalRackJackets(sample,view.groups).values()].filter(j=>j.group.fabricKey==='scale-out');
 expect(leads).toHaveLength(64);
 const angle=rack.rotationDeg*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle);
 for(const side of [-1,1]){
  const frontDepths=new Set<string>();
  const bundle=leads.filter(j=>Math.sign(c*(j.points[3].x-rack.position.x)+s*(j.points[3].y-rack.position.y))===side);
  expect(bundle).toHaveLength(32);
  for(const lead of bundle){
   const manager=lead.points[3],depth=-s*(manager.x-rack.position.x)+c*(manager.y-rack.position.y);
   expect(depth).toBeGreaterThan(.29);
   frontDepths.add(depth.toFixed(6));
   expect(physicalJacketLead(lead).getPoint(0).distanceTo(v(lead.group.points[0]))).toBeLessThan(1e-9);
   expect(lead.managerFits&&lead.roofFits).toBe(true);
  }
  expect(frontDepths.size).toBe(bundle.length/2);
 }
});

it('reports an overfilled synthetic manager without deleting or shrinking its jackets',()=>{
 const base=groups.find(g=>g.routing==='overhead')!;expect(base).toBeDefined();
 const crowded=Array.from({length:180},(_,i)=>{
  const dx=i*.000001,g=structuredClone(base);g.termination={...g.termination,attachment:'direct-copper',radiusM:.0045};g.port=`stress-${i}`;g.socketPoint.x+=dx;g.points.forEach(p=>p.x+=dx);g.leadGuides?.forEach(p=>p.x+=dx);g.managerChannelId=`stress:${Math.floor(i/5)}`;return g;
 });
 const jackets=physicalRackJackets(project,crowded);
 expect(jackets.size).toBe(crowded.length);expect([...jackets.values()].some(j=>!j.managerFits)).toBe(true);
 expect([...jackets.values()].every(j=>j.radiusM===.0045)).toBe(true);
});

it('finds the shortest physical lane assignment without changing the endpoint set',()=>{
 const starts=[{x:0,y:0},{x:0,y:1},{x:1,y:0},{x:1,y:1}],targets=[{x:2,y:1.1},{x:2,y:.1},{x:3,y:1},{x:3,y:0}];
 const actual=cableLaneAssignment(starts,targets),cost=(a:number[])=>a.reduce((sum,j,i)=>sum+Math.hypot(starts[i].x-targets[j].x,starts[i].y-targets[j].y),0);
 const permutations=(values:number[]):number[][]=>values.length?values.flatMap((v,i)=>permutations(values.filter((_,j)=>j!==i)).map(p=>[v,...p])):[[]];
 expect(new Set(actual).size).toBe(starts.length);expect(cost(actual)).toBeCloseTo(Math.min(...permutations([0,1,2,3]).map(cost)),10);
});

it('removes the observed coplanar roof crossings and separates final collector risers',()=>{
 const jackets=physicalRackJackets(project,groups),horizontal:{j:NonNullable<ReturnType<typeof jackets.get>>;c:T.LineCurve3}[]=[],vertical:typeof horizontal=[];
 expect([...jackets.values()].every(j=>j.roofFits)).toBe(true);
 for(const j of jackets.values()){
  if(!j.roofRoute)continue;
  for(const c of flatten(rackRoofPath(j.roofRoute)))if(c instanceof T.LineCurve3&&c.getLength()>.001){
   if(Math.abs(c.v1.y-c.v2.y)<1e-7)horizontal.push({j,c});
   if(Math.abs(c.v1.x-c.v2.x)<1e-7&&Math.abs(c.v1.z-c.v2.z)<1e-7)vertical.push({j,c});
  }
 }
 const cross=(a:T.Vector2,b:T.Vector2)=>a.x*b.y-a.y*b.x;let crossings=0,minVerticalGap=Infinity;
 for(let i=0;i<horizontal.length;i++)for(let k=i+1;k<horizontal.length;k++){
  const a=horizontal[i],b=horizontal[k];if(a.j.key===b.j.key||a.j.group.rackId!==b.j.group.rackId||Math.abs(a.c.v1.y-b.c.v1.y)>1e-7)continue;
  const p=new T.Vector2(a.c.v1.x,a.c.v1.z),q=new T.Vector2(b.c.v1.x,b.c.v1.z),r=new T.Vector2(a.c.v2.x-a.c.v1.x,a.c.v2.z-a.c.v1.z),s=new T.Vector2(b.c.v2.x-b.c.v1.x,b.c.v2.z-b.c.v1.z),den=cross(r,s);if(Math.abs(den)<1e-12)continue;
  const d=q.sub(p),t=cross(d,s)/den,u=cross(d,r)/den;if(t>1e-5&&t<1-1e-5&&u>1e-5&&u<1-1e-5)crossings++;
 }
 for(let i=0;i<vertical.length;i++)for(let k=i+1;k<vertical.length;k++){
  const a=vertical[i],b=vertical[k];if(a.j.key===b.j.key||a.j.group.rackId!==b.j.group.rackId)continue;
  if(Math.min(Math.max(a.c.v1.y,a.c.v2.y),Math.max(b.c.v1.y,b.c.v2.y))<=Math.max(Math.min(a.c.v1.y,a.c.v2.y),Math.min(b.c.v1.y,b.c.v2.y)))continue;
  minVerticalGap=Math.min(minVerticalGap,Math.hypot(a.c.v1.x-b.c.v1.x,a.c.v1.z-b.c.v1.z)-a.j.radiusM-b.j.radiusM);
 }
 expect(horizontal.length).toBeGreaterThan(0);expect(vertical.length).toBeGreaterThan(0);expect(crossings).toBe(0);expect(minVerticalGap).toBeGreaterThan(.0004);
});

it('separates incoming passages from vertical managers and keeps sub-roof service cords inside the cabinet',()=>{
 const jackets=[...physicalRackJackets(project,groups).values()],racks=new Map(project.equipment.map(r=>[r.id,r]));let clearance=Infinity,passages=0;
 for(const j of jackets){
  expect(j.serviceFits).not.toBe(false);const rack=racks.get(j.group.rackId)!,item=findCatalogItem(rack.catalogId)!,angle=rack.rotationDeg*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle);
  const across=(p:{x:number;y:number})=>Math.abs(c*(p.x-rack.position.x)+s*(p.y-rack.position.y));
  if(!j.serviceRoute&&j.leadGuides?.length===4){
   passages++;
   for(const k of jackets)if(k.group.rackId===j.group.rackId&&k.group.routing!=='local')clearance=Math.min(clearance,across(k.points[3])-k.radiusM-across(j.leadGuides[0])-j.radiusM);
  }
  for(const curve of flatten(pathFor(j)))for(const p of curve.getPoints(Math.max(2,Math.ceil(curve.getLength()/.006)))){
   const height=p.y-(rack.elevation??0);if(height>=item.dims.h-.03)continue;
   const dx=p.x-rack.position.x,dy=-p.z-rack.position.y,x=c*dx+s*dy,depth=-s*dx+c*dy;
   expect(Math.abs(x)+j.radiusM).toBeLessThan(item.dims.w/2);expect(Math.abs(depth)+j.radiusM).toBeLessThan(item.dims.d/2);
  }
 }
 expect(passages).toBe(jackets.filter(j=>!j.serviceRoute&&j.leadGuides?.length===4).length);expect(passages).toBeGreaterThan(0);expect(clearance).toBeGreaterThan(.0005);
});

it('finds the nearest ordered service heights with metric separation rather than collapsing rows onto one guide',()=>{
 expect(serviceShelfHeights([0,0,0],[2,2,2],0)).toEqual([2,0,-2]);
 expect(serviceShelfHeights([4,1,-2],[2,2,2],0)).toEqual([4,1,-2]);
 expect(serviceShelfHeights([10,1,-1],[2,2,2],0,{min:0,max:10})).toEqual([10,2,0]);
 expect(serviceShelfHeights([12,6,2],[2,2,2],0,{min:0,max:10})).toEqual([10,6,2]);
 expect(()=>serviceShelfHeights([0,0,0],[2,2,2],0,{min:0,max:3})).toThrow(/bounds/);
 expect(()=>serviceShelfHeights([0],[0])).toThrow(/dimensions/);expect(()=>serviceShelfHeights([0],[])).toThrow(/dimensions/);
});

it('separates curved roof bends and collector legs above the unchanged manager stems from local/unrouted cords',()=>{
 const jackets=[...physicalRackJackets(project,groups).values()],roofKeys=new Set(jackets.filter(j=>j.group.routing==='overhead').map(j=>j.key));
 expect(roofKeys.size).toBeGreaterThan(2000);
 const traces=jackets.map(j=>{
  if(roofKeys.has(j.key)){
   expect(j.roofFits).toBe(true);expect(j.roofRoute).toBeDefined();expect(j.roofRoute!.logicalAnchor).toEqual(j.group.points.at(-1));expect(j.roofRoute!.handoff).toBe('unbound-representative-route');
   const rack=project.equipment.find(r=>r.id===j.group.rackId)!,hall=project.halls.find(h=>h.id===rack.hallId)!;
   expect(j.points.at(-1)!.z).toBeLessThanOrEqual(hall.trayHeight-.09);
  }
  // The first straight is the pre-existing manager stem. Its service-level
  // contacts remain covered by the failing whole-jacket clearance audit.
  const route=j.roofRoute,firstBend=route?.segments.findIndex(points=>points.length===4);
  return {key:j.key,rackId:j.group.rackId,radiusM:j.radiusM,path:route?rackRoofPath({...route,segments:route.segments.slice(firstBend)}):pathFor(j)};
 });
 const audit=auditCableClearance(traces,{curveStepM:.0015,toleranceM:0,witnessLimit:100000});
 expect(audit.witnesses.filter(w=>roofKeys.has(w.a.key)||roofKeys.has(w.b.key)).map(w=>[w.a.rackId,w.a.key,w.b.key,w.gapM])).toEqual([]);
});

it('isolates cached roof plans from consumers and rejects an insufficient changed tray budget',()=>{
 const rack=project.equipment.find(r=>r.id==='eq-du01-a-02')!,source=groups.filter(g=>g.rackId===rack.id),first=physicalRackJackets(project,source),j=[...first.values()].find(j=>j.roofRoute)!;
 const original=structuredClone(j.roofRoute);j.roofRoute!.segments[0][0].x+=10;
 expect(physicalRackJackets(project,source).get(j.key)!.roofRoute).toEqual(original);
 const p=structuredClone(project),hall=p.halls.find(h=>h.id===rack.hallId)!;hall.trayHeight=(rack.elevation??0)+findCatalogItem(rack.catalogId)!.dims.h+.04;
 const before=JSON.stringify(p),crowded=[...physicalRackJackets(p,source).values()];
 expect(crowded).toHaveLength(first.size);expect(crowded.some(j=>!j.roofFits&&j.roofFailure==='headroom')).toBe(true);
 for(const j of crowded){expect(j.radiusM).toBe(j.group.termination.radiusM);expect(j.points[0]).toEqual(j.group.points[0]);}
 expect(JSON.stringify(p)).toBe(before);
});
