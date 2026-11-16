import assert from 'node:assert/strict';
import * as T from 'three';
import {analyzeProject,resolveCatalog,withCatalog,rackSlotMap,rackDeviceLayout,rackDevicePortPanel,compactHostRegions,rackCableGroups} from '../../packages/core/src/index.ts';

/** Verify the actual exported host bodies and coverage, independently of PNGs.
 * Rays use binary mesh data in cabinet coordinates, not procedural geometry. */
export function auditCompactHostSource(bytes,gltf,project,hallId,library){
 const catalog=resolveCatalog(project,library),expected=new Map();let coverage;
 withCatalog(catalog,()=>{
  const analysis=analyzeProject(project),loads=new Map(analysis.network.rackLoads.map(l=>[l.rackId,l]));
  coverage=rackCableGroups(project,analysis,hallId,{detail:true,limit:65536});assert.equal(coverage.omitted,0);
  for(const rack of project.equipment.filter(e=>e.hallId===hallId)){
   const item=catalog.items.get(rack.catalogId);if(!item?.category.endsWith('-rack'))continue;
   const load=loads.get(rack.id),map=rackSlotMap(item,load?.switches,id=>catalog.items.get(id),{ruCapacity:load?.ruCapacity});
   const devices=rackDeviceLayout(item,map,id=>catalog.items.get(id)).devices.flatMap(d=>{
    const panel=rackDevicePortPanel(item,d,id=>catalog.items.get(id));if(panel.chassis!=='compact-host/1')return [];
    const r=compactHostRegions(d);return [{device:d,record:{slotU:d.slot.uStart,kind:d.kind,units:d.slot.units,widthM:d.widthM,heightM:d.heightM,profile:panel.chassis,ports:panel.ports,carrierFaces:r.bays.length,powerServiceCovers:r.powerBays.length}}];
   });if(devices.length)expected.set(rack.id,{rack,item,devices});
  }
 });
 const coverageRecords=gltf.nodes.filter(n=>n.extras?.aidcCableCoverage).map(n=>n.extras.aidcCableCoverage);assert.equal(coverageRecords.length,1);
 const captured=coverageRecords[0];assert.equal(captured.schema,'aidc.cable-coverage/1');assert.equal(captured.hallId,hallId);assert.equal(captured.groups,coverage.groups.length);assert.equal(captured.unknown,coverage.unknown);assert.deepEqual(captured.unknownEndpoints,coverage.unknownEndpoints);assert.equal(captured.omitted,0);
 const binaryStart=28+bytes.readUInt32LE(12),seen=new Set(),seenRacks=new Set(),sampled=new Set(),material=new T.MeshBasicMaterial({side:T.DoubleSide}),ray=new T.Raycaster();let networkMouthSamples=0,serviceMouthSamples=0,carrierSamples=0;
 const attribute=index=>{const a=gltf.accessors[index],v=gltf.bufferViews[a.bufferView],start=binaryStart+(v.byteOffset??0)+(a.byteOffset??0);assert.equal(a.componentType,5126);assert.equal(a.type,'VEC3');const values=new Float32Array(a.count*3);for(let i=0;i<a.count;i++)for(let k=0;k<3;k++)values[i*3+k]=bytes.readFloatLE(start+i*(v.byteStride??12)+k*4);return new T.BufferAttribute(values,3);};
 try{
  for(const batch of gltf.nodes.filter(n=>n.extras?.aidcHostExterior)){
   const spec=batch.extras.aidcHostExterior;assert.equal(spec.schema,'aidc.host-exterior/1');assert.equal(spec.basis,'generic-host-exterior');assert.ok(batch.children?.length);assert.ok(spec.devices.length);const kind=spec.devices[0].kind;assert.ok(spec.devices.every(d=>d.kind===kind));
   for(const child of batch.children.map(i=>gltf.nodes[i])){
    const id=child.extras?.equipmentId,plan=expected.get(id),key=JSON.stringify([id,kind]);assert.ok(plan,id);assert.ok(!seen.has(key),'Duplicate host body batch');seen.add(key);seenRacks.add(id);
    const devices=plan.devices.filter(d=>d.record.kind===kind);assert.deepEqual(spec.devices,devices.map(d=>d.record));assert.equal(batch.extras.catalogId,plan.item.id);
    if(sampled.has(child.mesh))continue;sampled.add(child.mesh);
    const meshes=gltf.meshes[child.mesh].primitives.map(p=>{
     assert.equal(p.mode??4,4);assert.equal(gltf.materials[p.material].alphaMode??'OPAQUE','OPAQUE');const geometry=new T.BufferGeometry().setAttribute('position',attribute(p.attributes.POSITION));
     if(p.indices!==undefined){const a=gltf.accessors[p.indices],v=gltf.bufferViews[a.bufferView],start=binaryStart+(v.byteOffset??0)+(a.byteOffset??0),indices=[];assert.ok([5123,5125].includes(a.componentType));for(let i=0;i<a.count;i++)indices.push(a.componentType===5125?bytes.readUInt32LE(start+i*4):bytes.readUInt16LE(start+i*2));geometry.setIndex(indices);}
     const mesh=new T.Mesh(geometry,material);mesh.updateMatrixWorld();return mesh;
    });
    try{for(const {device:d,record}of devices){
     const r=compactHostRegions(d),rear=-d.frontM+d.depthM;
     for(const p of record.ports)for(const dx of [-.35,0,.35]){ray.set(new T.Vector3(p.x+dx*p.widthM,d.centerM+p.z,rear+.020),new T.Vector3(0,0,-1));ray.far=.025;assert.equal(ray.intersectObjects(meshes).length,0,`${id}:${record.slotU}:${p.name} body covers rear socket`);networkMouthSamples++;}
     for(const p of r.rearIoOpenings){ray.set(new T.Vector3(p.x,d.centerM+p.z,rear+.020),new T.Vector3(0,0,-1));ray.far=.025;assert.equal(ray.intersectObjects(meshes).length,0,`${id}:${p.kind}`);serviceMouthSamples++;}
     for(const bay of r.bays){ray.set(new T.Vector3(bay.x,d.centerM+bay.z,-d.frontM-.020),new T.Vector3(0,0,1));ray.far=.025;assert.equal(ray.intersectObjects(meshes).length,0,`${id}:closed front carrier seat`);carrierSamples++;}
     ray.set(new T.Vector3(-d.widthM*.41,d.centerM,rear+.020),new T.Vector3(0,0,-1));ray.far=.025;assert.ok(ray.intersectObjects(meshes).length,`${id}:rear panel missing between openings`);
    }}finally{meshes.forEach(m=>m.geometry.dispose());}
   }
  }
 }finally{material.dispose();}
 assert.deepEqual([...seen].sort(),[...expected].flatMap(([id,p])=>[...new Set(p.devices.map(d=>d.record.kind))].map(kind=>JSON.stringify([id,kind]))).sort());
 return {passed:true,racks:seenRacks.size,devices:[...expected.values()].reduce((s,p)=>s+p.devices.length,0),uniqueBodyMeshes:sampled.size,networkMouthSamples,serviceMouthSamples,carrierSamples,coverage:{groups:captured.groups,unknown:captured.unknown,unknownEndpoints:captured.unknownEndpoints,omitted:captured.omitted},scope:'Per-rack exterior metadata and exact logical coverage; binary body openings/opaque metal sampled once per unique cabinet mesh in local coordinates. Assembled hardware clearance is covered separately by regression rays. No manufacturer fit, drive/PSU inventory, full harness or world-transform certificate.'};
}
