import assert from 'node:assert/strict';
import * as T from 'three';
import {analyzeProject,rackSlotMap,rackDeviceLayout,resolveCatalog,withCatalog} from '../../packages/core/src/index.ts';

/** Check exported physical panels against the captured CFD project/override.
 * The image and numerical field must describe the same installed/missing case. */
export function auditRackBlankingSource(bytes,gltf,inputs,hallId){
 const project=inputs.project,catalog=resolveCatalog(project,inputs.library),override=inputs.options.overrides?.blanking;
 const expected=withCatalog(catalog,()=>{
  const analysis=analyzeProject(project),loads=new Map(analysis.network.rackLoads.map(l=>[l.rackId,l]));
  return project.equipment.filter(e=>e.hallId===hallId&&catalog.items.get(e.catalogId)?.category.endsWith('-rack')).map(e=>{
   const item=catalog.items.get(e.catalogId),load=loads.get(e.id),map=rackSlotMap(item,load?.switches,id=>catalog.items.get(id),{ruCapacity:load?.ruCapacity}),layout=rackDeviceLayout(item,map,id=>catalog.items.get(id));
   const panels=layout.devices.filter(d=>['blank','reserved'].includes(d.slot.category)).flatMap(d=>Array.from({length:d.slot.units},(_,i)=>({unit:d.slot.uStart+i,center:d.baseM+(i+.5)*layout.frame.pitchM,front:d.frontM,width:d.mounting?.fits?d.mounting.panelSpanM:d.widthM,...(d.mounting?.fits?{boltXs:[-d.mounting.holeX,d.mounting.holeX]}:{})})));
   return {id:e.id,installed:override??e.blanking!==false,panels};
  });
 });
 const states=gltf.nodes.filter(n=>n.extras?.aidcRackBlanking?.component==='state'),actual=new Map();
 for(const node of states){const spec=node.extras.aidcRackBlanking;assert.equal(spec.schema,'aidc.rack-blanking/1');for(const id of spec.equipmentIds){assert.ok(!actual.has(id),'Duplicate rack blanking state');actual.set(id,spec);}}
 assert.deepEqual([...actual.keys()].sort(),expected.map(e=>e.id).sort());
 const panels=gltf.nodes.filter(n=>n.extras?.aidcRackBlanking?.component==='blanking-panel'),drawn=new Map(),binaryStart=28+bytes.readUInt32LE(12);
 const vector3=index=>{
  const a=gltf.accessors[index],view=gltf.bufferViews[a.bufferView];assert.equal(a.componentType,5126);assert.equal(a.type,'VEC3');
  const packed=new Float32Array(a.count*3),stride=view.byteStride??12,start=binaryStart+(view.byteOffset??0)+(a.byteOffset??0);
  for(let i=0;i<a.count;i++)for(let k=0;k<3;k++)packed[i*3+k]=bytes.readFloatLE(start+i*stride+k*4);return new T.BufferAttribute(packed,3);
 };
 const material=new T.MeshBasicMaterial({side:T.DoubleSide}),ray=new T.Raycaster();let sampledUnits=0;
 try{
  for(const batch of panels){
   const spec=batch.extras.aidcRackBlanking,children=(batch.children??[]).map(i=>gltf.nodes[i]);assert.ok(children.length);
   for(const child of children){const id=child.extras?.equipmentId,plan=expected.find(e=>e.id===id);assert.ok(plan?.installed);assert.ok(!drawn.has(id),'Duplicate panel mesh for a rack');drawn.set(id,spec.panelCount);
    for(const primitive of gltf.meshes[child.mesh].primitives){
     assert.equal(primitive.mode??4,4);assert.equal(gltf.materials[primitive.material].alphaMode??'OPAQUE','OPAQUE');
     const geometry=new T.BufferGeometry().setAttribute('position',vector3(primitive.attributes.POSITION));
     if(primitive.indices!==undefined){const a=gltf.accessors[primitive.indices],view=gltf.bufferViews[a.bufferView],start=binaryStart+(view.byteOffset??0)+(a.byteOffset??0),indices=[];for(let i=0;i<a.count;i++)indices.push(a.componentType===5125?bytes.readUInt32LE(start+i*4):bytes.readUInt16LE(start+i*2));geometry.setIndex(indices);}
     const mesh=new T.Mesh(geometry,material);mesh.updateMatrixWorld();
     try{
      geometry.computeBoundingBox();const width=Math.max(...plan.panels.map(p=>p.width));assert.ok(Math.abs(geometry.boundingBox.min.x+width/2)<2e-7&&Math.abs(geometry.boundingBox.max.x-width/2)<2e-7,`${id}: binary blanking width differs`);
      for(const p of plan.panels){for(const x of [-p.width/2+.003,-p.width*.30,0,p.width*.30,p.width/2-.003]){ray.set(new T.Vector3(x,p.center,-p.front-.02),new T.Vector3(0,0,1));ray.far=.04;assert.ok(ray.intersectObject(mesh).length,`${id} empty unit ${p.unit} has no opaque panel`);}for(const x of p.boltXs??[]){ray.set(new T.Vector3(x,p.center,-p.front-.02),new T.Vector3(0,0,1));ray.far=.04;assert.equal(ray.intersectObject(mesh).length,0,`${id}: mounting slot is closed`);}sampledUnits++;}
     }finally{geometry.dispose();}
    }
   }
  }
 }finally{material.dispose();}
 for(const plan of expected){const spec=actual.get(plan.id);assert.equal(spec.installed,plan.installed);assert.deepEqual([...spec.eligibleUnits].sort((a,b)=>a-b),plan.panels.map(p=>p.unit).sort((a,b)=>a-b));assert.equal(spec.panelCount,plan.installed?plan.panels.length:0);assert.equal(drawn.get(plan.id)??0,plan.installed?plan.panels.length:0);}
 return {passed:true,override:override??'as-designed',racks:expected.length,installedRacks:expected.filter(e=>e.installed).length,physicalPanels:[...drawn.values()].reduce((s,n)=>s+n,0),sampledUnits,scope:'Exported front plates: five opaque probes per empty/reserved unit, exact binary width and open EIA mounting slots, plus captured installation state. Not a new CFD boundary or airflow certificate.'};
}
