import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {parseArgs} from 'node:util';
import {resolve} from 'node:path';
import * as T from 'three';
import {analyzeProject,buildHallPrims,resolveCatalog,withCatalog,rackCableGroups,rackSlotMap} from '../../packages/core/src/index.ts';
import {physicalRackJackets} from '../../apps/web/src/viewer/physicalRackJackets.ts';
import {physicalJacketPath} from '../../apps/web/src/viewer/cableGeometry.ts';
import {rackDetailModel} from '../../apps/web/src/viewer/rackDetailModel.ts';
import {equipmentMatrix} from '../../apps/web/src/viewer/coords.ts';
import {cableSegmentDistanceSquared} from '../../apps/web/src/viewer/cablePathClearance.ts';
const {values}=parseArgs({options:{project:{type:'string'},output:{type:'string',default:'_workspace/coolant-clearance/current'}}});
if(!values.project)throw new Error('Pass --project');
const normalize=p=>process.platform==='win32'?p.toLowerCase():p;
if(normalize(resolve(values.project))===normalize(resolve(values.output,'review.json')))throw new Error('Choose an output directory that preserves the source project');
const bytes=await readFile(values.project),project=JSON.parse(bytes),catalog=resolveCatalog(project);
const flatten=c=>c instanceof T.CurvePath?c.curves.flatMap(flatten):[c];
const report=withCatalog(catalog,()=>{
 const analysis=analyzeProject(project),records=[],pairContacts=[],pipeContacts=[];let roofRoutingFailures=0;
 for(const hall of project.halls){
  const prims=buildHallPrims(project,analysis,{hallId:hall.id,detail:'pod'}),connections=prims.pipes?.rackConnections??[];
  if(!connections.length)continue;
  const v=p=>new T.Vector3(p.x,p.y,p.z);
  const gap=(a,b,ar,br)=>{let closest=Infinity;for(let i=1;i<a.length;i++)for(let j=1;j<b.length;j++)closest=Math.min(closest,Math.sqrt(cableSegmentDistanceSquared(v(a[i-1]),v(a[i]),v(b[j-1]),v(b[j])).distanceSquared)-ar-br);return closest;};
  for(let i=0;i<connections.length;i++){
   const a=connections[i];
   for(let j=i+1;j<connections.length;j++){const b=connections[j],distance=gap(a.points,b.points,a.radiusM,b.radiusM);if(distance<=0)pairContacts.push({a:a.id,b:b.id,gapM:distance});}
   for(const b of prims.pipes?.runs??[]){if(b.id===a.branchRunId)continue;const distance=gap(a.points,b.points,a.radiusM,Math.max(.02,b.dnMM/2000+.005));if(distance<=0)pipeContacts.push({connection:a.id,run:b.id,gapM:distance});}
  }
  const groups=rackCableGroups(project,analysis,hall.id,{rackIds:[...new Set(connections.map(c=>c.equipmentId))],detail:true,limit:65536}).groups;
  const grid=new Map(),cell=p=>[Math.floor(p.x/.04),Math.floor(p.y/.04),Math.floor(p.z/.04)];
  // 2 mm sampling bounds centreline error by 1 mm, subtracted from reported clearance.
  for(const jacket of physicalRackJackets(project,groups).values()){
   if(!jacket.roofFits)roofRoutingFailures++;
   const curve=physicalJacketPath(jacket);
   for(const segment of flatten(curve))for(const p of segment.getSpacedPoints(Math.max(1,Math.ceil(segment.getLength()/.002)))){const key=cell(p).join(),items=grid.get(key)??[];items.push({p,r:jacket.radiusM,port:jacket.group.port});grid.set(key,items);}
  }
  for(const rackId of new Set(connections.map(c=>c.equipmentId))){
   const rack=project.equipment.find(e=>e.id===rackId),item=catalog.items.get(rack.catalogId),load=analysis.network.rackLoads.find(l=>l.rackId===rackId),lookup=id=>catalog.items.get(id);
   const model=rackDetailModel(item,rackSlotMap(item,load?.switches,lookup,{ruCapacity:load?.ruCapacity}),lookup,true),inverse=equipmentMatrix(rack.position.x,rack.position.y,rack.rotationDeg,rack.elevation).invert(),roof=[];
   for(const part of model.parts.filter(p=>p.geometry.userData.component==='frame')){
    const p=part.geometry.attributes.position,ix=part.geometry.index,n=ix?.count??p.count;
    for(let i=0;i<n;i+=3){const tri=new T.Triangle(...[0,1,2].map(k=>new T.Vector3().fromBufferAttribute(p,ix?ix.getX(i+k):i+k)));if(Math.min(tri.a.y,tri.b.y,tri.c.y)>item.dims.h-.065)roof.push(tri);}
   }
   for(const c of connections.filter(c=>c.equipmentId===rackId)){
    let cableGap=.1,roofGap=.1,witness=null;
    for(let i=1;i<c.points.length;i++){
     const a=new T.Vector3(c.points[i-1].x,c.points[i-1].z,-c.points[i-1].y),b=new T.Vector3(c.points[i].x,c.points[i].z,-c.points[i].y);
     for(let k=0,n=Math.ceil(a.distanceTo(b)/.002);k<=n;k++){
      const p=a.clone().lerp(b,k/n),local=p.clone().applyMatrix4(inverse),base=cell(p);
      for(const tri of roof)roofGap=Math.min(roofGap,tri.closestPointToPoint(local,new T.Vector3()).distanceTo(local)-c.radiusM-.001);
      for(let x=-1;x<=1;x++)for(let y=-1;y<=1;y++)for(let z=-1;z<=1;z++)for(const s of grid.get([base[0]+x,base[1]+y,base[2]+z].join())??[]){
       const gap=p.distanceTo(s.p)-c.radiusM-s.r-.002;
       if(gap<cableGap){cableGap=gap;witness={port:s.port,point:p.toArray()};}
      }
     }
    }
    records.push({id:c.id,equipmentId:rackId,circuit:c.circuit,roofGapM:roofGap,cableGapM:witness?cableGap:null,witness});
   }
   for(const p of model.parts){p.geometry.dispose();for(const m of Array.isArray(p.material)?p.material:[p.material])m.dispose();}
  }
 }
 return {scope:'Sampled geometric planning check of rendered rack roof and local jackets, not manufacturer/whole-facility clearance. Null cable gaps mean no jacket within adjacent 40 mm bins; no exact minimum is claimed.',connections:records.length,roofRoutingFailures,roofContacts:records.filter(r=>r.roofGapM<=0).length,cableContacts:records.filter(r=>r.cableGapM!==null&&r.cableGapM<=0).length,pairContacts,pipeContacts,records};
});
if(!bytes.equals(await readFile(values.project)))throw new Error('Source project changed');
report.passed=report.connections>0&&report.roofContacts===0&&report.cableContacts===0&&report.roofRoutingFailures===0&&report.pairContacts.length===0&&report.pipeContacts.length===0;
await mkdir(resolve(values.output),{recursive:true});await writeFile(resolve(values.output,'review.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
process.exitCode=report.passed?0:1;
