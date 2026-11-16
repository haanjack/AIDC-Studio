import assert from 'node:assert/strict';import {readFile,writeFile,mkdir} from 'node:fs/promises';import {createHash} from 'node:crypto';import {resolve,dirname} from 'node:path';import {parseArgs} from 'node:util';
import * as T from 'three';
import {resolveCatalog,withCatalog,analyzeProject,rackCableGroups,rackSlotMap,rackDeviceLayout,inspectSceneGlb} from '../../packages/core/src/index.ts';
import {physicalRackJackets} from '../../apps/web/src/viewer/physicalRackJackets.ts';
import {physicalRackCords} from '../../apps/web/src/viewer/cableGeometry.ts';
import {equipmentMatrix} from '../../apps/web/src/viewer/coords.ts';
import {rackDetailModel} from '../../apps/web/src/viewer/rackDetailModel.ts';
import {auditMountingClearance} from './rack-mounting-clearance.ts';
import {CABLE_PLANNER_SOURCES} from './cable-clearance.ts';

const {values}=parseArgs({options:{project:{type:'string'},scene:{type:'string'},output:{type:'string',default:'_workspace/rack-mounting-review/review.json'},'require-mounted':{type:'boolean',default:false}}});assert.ok(values.project,'Pass --project');
const hash=b=>createHash('sha256').update(b).digest('hex'),projectBytes=await readFile(resolve(values.project)),project=JSON.parse(projectBytes),catalog=resolveCatalog(project),actual=new Map(),owned=[];let sourceSha256;
if(values.scene){
 const bytes=await readFile(resolve(values.scene)),g=inspectSceneGlb(bytes).gltf,bin=28+bytes.readUInt32LE(12),cache=new Map();sourceSha256=hash(bytes);
 const primitiveGeometry=p=>{
  assert.equal(p.mode??4,4);const a=g.accessors[p.attributes.POSITION],v=g.bufferViews[a.bufferView],start=bin+(v.byteOffset??0)+(a.byteOffset??0);assert.equal(a.componentType,5126);assert.equal(a.type,'VEC3');const positions=new Float32Array(a.count*3);for(let i=0;i<a.count;i++)for(let k=0;k<3;k++)positions[i*3+k]=bytes.readFloatLE(start+i*(v.byteStride??12)+k*4);const geometry=new T.BufferGeometry().setAttribute('position',new T.BufferAttribute(positions,3));
  if(p.indices!==undefined){const a=g.accessors[p.indices],v=g.bufferViews[a.bufferView],start=bin+(v.byteOffset??0)+(a.byteOffset??0),indices=[];assert.ok([5123,5125].includes(a.componentType));for(let i=0;i<a.count;i++)indices.push(a.componentType===5125?bytes.readUInt32LE(start+i*4):bytes.readUInt16LE(start+i*2));geometry.setIndex(indices);}owned.push(geometry);return geometry;
 };
 for(const batch of g.nodes){const spec=batch.extras?.aidcRackMounting;if(!spec||['state','unit-mark'].includes(spec.component))continue;assert.ok(batch.children?.length);for(const child of batch.children.map(i=>g.nodes[i])){
  const id=child.extras?.equipmentId;assert.ok(id);let geometries=cache.get(child.mesh);if(!geometries){geometries=g.meshes[child.mesh].primitives.map(primitiveGeometry);cache.set(child.mesh,geometries);}const list=actual.get(id)??[];for(const geometry of geometries)list.push({name:spec.component,geometry});actual.set(id,list);
 }}
}
const geometrySourceFiles={};for(const file of CABLE_PLANNER_SOURCES)geometrySourceFiles[file]=hash(await readFile(file));
const auditSourceFiles={};for(const file of ['tools/quality/rack-mounting-review.mjs','tools/quality/rack-mounting-clearance.ts','node_modules/three-mesh-bvh/src/core/MeshBVH.js','node_modules/three-mesh-bvh/src/math/ExtendedTriangle.js'])auditSourceFiles[file]=hash(await readFile(file));
let report;
try{report=withCatalog(catalog,()=>{
 const analysis=analyzeProject(project),loads=new Map(analysis.network.rackLoads.map(l=>[l.rackId,l])),unlocated=[],groups=project.halls.flatMap(h=>{const view=rackCableGroups(project,analysis,h.id,{detail:true,limit:65536});assert.equal(view.omitted,0);unlocated.push(...view.unknownEndpoints.map(e=>({...e,hallId:h.id})));return view.groups;}),jackets=physicalRackJackets(project,groups),cords=[...physicalRackCords(jackets.values()).values()],racks=[];
 for(const rack of project.equipment){const item=catalog.items.get(rack.catalogId);if(!item?.category.endsWith('-rack')||item.formFactor?.rack!=='eia-310-19')continue;
  const load=loads.get(rack.id),map=rackSlotMap(item,load?.switches,id=>catalog.items.get(id),{ruCapacity:load?.ruCapacity}),layout=rackDeviceLayout(item,map,id=>catalog.items.get(id)),model=values.scene?undefined:rackDetailModel(item,map,id=>catalog.items.get(id),true);
  try{
   const profile=layout.frame.mounting,failures=layout.devices.filter(d=>!['blank','reserved'].includes(d.slot.category)&&!d.mounting?.fits).map(d=>({slotU:d.slot.uStart,reasons:d.mounting?.reasons}));
   const parts=values.scene?actual.get(rack.id):model.parts.filter(p=>p.geometry.userData.aidcRackMounting&&p.geometry.userData.aidcRackMounting.component!=='unit-mark').map(p=>({name:p.geometry.userData.aidcRackMounting.component,geometry:p.geometry}));assert.ok(parts?.length,`${rack.id}: no captured mounting geometry`);
   const inverse=equipmentMatrix(rack.position.x,rack.position.y,rack.rotationDeg,rack.elevation??0).invert(),traces=cords.filter(c=>c.representative.group.rackId===rack.id).map(c=>({key:c.key,radiusM:c.representative.radiusM,path:c.path,toLocal:inverse})),audit=auditMountingClearance(parts,traces);
   racks.push({rackId:rack.id,profileFits:profile.fits,profileReasons:profile.reasons,failures,...audit});console.log(JSON.stringify({rack:rack.id,cords:traces.length,contacts:audit.penetratingCords,failures:failures.length}));
  }finally{if(model)for(const p of model.parts){p.geometry.dispose();for(const material of Array.isArray(p.material)?p.material:[p.material])material.dispose();}}
 }
 if(values.scene)assert.deepEqual([...actual.keys()].sort(),racks.map(r=>r.rackId).sort());
 return {schema:'aidc.mounting-clearance/1',passed:racks.length>0&&racks.every(r=>r.profileFits&&!r.failures.length&&r.sampledSeparationPass),project:resolve(values.project),projectSha256:hash(projectBytes),source:values.scene?resolve(values.scene):null,sourceSha256,geometrySourceFiles,auditSourceFiles,totalSceneCords:cords.length,unlocatedEndpoints:unlocated,representation:values.scene?'captured-glb-triangles':'current-procedural-triangles',racks,cords:racks.reduce((s,r)=>s+r.cords,0),penetratingCords:racks.reduce((s,r)=>s+r.penetratingCords,0),scope:'EIA mounting/frame/blanking triangle surfaces versus complete physical jackets, plus declared mounting failures. Includes true radii and conservative 25 um curve inflation. Excludes ORv3, equipment body containment, logical port resolution, cable-to-cable contacts, load rating and manufacturer fit; the complete-harness gate remains separate.'};
 });}finally{owned.forEach(g=>g.dispose());}
await mkdir(dirname(resolve(values.output)),{recursive:true});await writeFile(resolve(values.output),JSON.stringify(report,null,2));console.log(JSON.stringify({passed:report.passed,output:resolve(values.output),cords:report.cords,contacts:report.penetratingCords}));if(values['require-mounted']&&!report.passed)process.exitCode=2;
