import assert from 'node:assert/strict';import * as T from 'three';
import {analyzeProject,resolveCatalog,withCatalog,rackSlotMap,rackDeviceLayout} from '../../packages/core/src/index.ts';

/** Check actual captured rail triangles at every nominal U hole and bind their
 * profile/device states to the captured project. Rigid placement is checked too. */
export function auditRackMountingSource(bytes,gltf,project,hallId,library){
 const catalog=resolveCatalog(project,library),expected=new Map();
 withCatalog(catalog,()=>{const analysis=analyzeProject(project),loads=new Map(analysis.network.rackLoads.map(l=>[l.rackId,l]));for(const rack of project.equipment.filter(e=>e.hallId===hallId)){
  const item=catalog.items.get(rack.catalogId);if(!item?.category.endsWith('-rack')||item.formFactor?.rack!=='eia-310-19')continue;
  const load=loads.get(rack.id),map=rackSlotMap(item,load?.switches,id=>catalog.items.get(id),{ruCapacity:load?.ruCapacity}),layout=rackDeviceLayout(item,map,id=>catalog.items.get(id)),devices=layout.devices.filter(d=>!['blank','reserved'].includes(d.slot.category)).map(d=>({slotU:d.slot.uStart,units:d.slot.units,kind:d.kind,mounting:d.mounting}));
  expected.set(rack.id,{rack,profile:layout.frame.mounting,devices});
 }});
 const states=new Map();for(const node of gltf.nodes.filter(n=>n.extras?.aidcRackMounting?.component==='state'))for(const id of node.extras.aidcRackMounting.equipmentIds){assert.ok(!states.has(id),'Duplicate mounting state');states.set(id,node.extras.aidcRackMounting);}
 assert.deepEqual([...states.keys()].sort(),[...expected.keys()].sort());for(const [id,e]of expected){const s=states.get(id);assert.equal(s.schema,'aidc.rack-mounting/1');assert.deepEqual(s.profile,e.profile);assert.deepEqual(s.devices,e.devices);assert.equal(s.failures,0,`${id}: mounting does not fit`);assert.equal(s.profile.fits,true);}
 const bin=28+bytes.readUInt32LE(12),seen=new Set(),sampled=new Set(),material=new T.MeshBasicMaterial({side:T.DoubleSide}),ray=new T.Raycaster();let holeSamples=0,webSamples=0;
 const geometry=p=>{
  assert.equal(p.mode??4,4);const a=gltf.accessors[p.attributes.POSITION],v=gltf.bufferViews[a.bufferView],start=bin+(v.byteOffset??0)+(a.byteOffset??0),positions=new Float32Array(a.count*3);assert.equal(a.type,'VEC3');assert.equal(a.componentType,5126);for(let i=0;i<a.count;i++)for(let k=0;k<3;k++)positions[i*3+k]=bytes.readFloatLE(start+i*(v.byteStride??12)+k*4);const g=new T.BufferGeometry().setAttribute('position',new T.BufferAttribute(positions,3));
  if(p.indices!==undefined){const a=gltf.accessors[p.indices],v=gltf.bufferViews[a.bufferView],start=bin+(v.byteOffset??0)+(a.byteOffset??0),indices=[];assert.ok([5123,5125].includes(a.componentType));for(let i=0;i<a.count;i++)indices.push(a.componentType===5125?bytes.readUInt32LE(start+i*4):bytes.readUInt16LE(start+i*2));g.setIndex(indices);}return g;
 };
 try{for(const batch of gltf.nodes.filter(n=>n.extras?.aidcRackMounting?.component==='rail')){
  const s=batch.extras.aidcRackMounting;assert.ok(batch.children?.length);for(const child of batch.children.map(i=>gltf.nodes[i])){
   const id=child.extras?.equipmentId,e=expected.get(id);assert.ok(e,id);assert.ok(!seen.has(id),'Duplicate rail set');seen.add(id);assert.deepEqual(s.profile,e.profile);
   const q=new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),e.rack.rotationDeg*Math.PI/180),expectedMatrix=new T.Matrix4().compose(new T.Vector3(e.rack.position.x,e.rack.elevation??0,-e.rack.position.y),q,new T.Vector3(1,1,1)),actualMatrix=child.matrix?new T.Matrix4().fromArray(child.matrix):new T.Matrix4().compose(new T.Vector3().fromArray(child.translation??[0,0,0]),new T.Quaternion().fromArray(child.rotation??[0,0,0,1]),new T.Vector3().fromArray(child.scale??[1,1,1]));
   for(let k=0;k<16;k++)assert.ok(Math.abs(expectedMatrix.elements[k]-actualMatrix.elements[k])<1e-6,`${id}: rail instance placement`);
   if(sampled.has(child.mesh))continue;sampled.add(child.mesh);const meshes=gltf.meshes[child.mesh].primitives.map(p=>{assert.equal(gltf.materials[p.material].alphaMode??'OPAQUE','OPAQUE');const m=new T.Mesh(geometry(p),material);m.updateMatrixWorld();return m;});
   try{const profile=e.profile;
    const bounds=new T.Box3();for(const mesh of meshes){mesh.geometry.computeBoundingBox();bounds.union(mesh.geometry.boundingBox);}const outer=profile.openingM/2+profile.railWidthM;assert.ok(Math.abs(bounds.min.x+outer)<2e-7&&Math.abs(bounds.max.x-outer)<2e-7,'Captured rail width');
    for(const rear of [false,true])for(const side of [-1,1])for(let u=0;u<profile.units;u++)for(const offset of profile.holeOffsetsM){
     const x=side*profile.holeSpacingM/2,y=profile.unitBaseM+u*profile.pitchM+offset,z=-(rear?profile.rearM:profile.frontM)+(rear?.05:-.05),direction=rear?-1:1;
     ray.set(new T.Vector3(x,y,z),new T.Vector3(0,0,direction));ray.far=.052;assert.equal(ray.intersectObjects(meshes).length,0,`${id}: rail hole closed`);holeSamples++;
     ray.ray.origin.x=x+side*.006;assert.ok(ray.intersectObjects(meshes).length,`${id}: rail web missing`);webSamples++;
    }
   }finally{meshes.forEach(m=>m.geometry.dispose());}
  }
 }}finally{material.dispose();}
 assert.deepEqual([...seen].sort(),[...expected.keys()].sort());return {passed:true,racks:seen.size,devices:[...expected.values()].reduce((s,r)=>s+r.devices.length,0),uniqueRailMeshes:sampled.size,holeSamples,webSamples,failures:0,scope:'Captured EIA rail binary hole/web/width samples once per unique rail mesh, every state binding and every rail instance matrix. Ear/blank/nut alignment and cable surface clearance have separate checks. Excludes ORv3, load rating and manufacturer fit.'};
}
