import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import * as THREE from 'three';
import {containmentPrims,resolveCatalog,withCatalog} from '../../packages/core/src/index.ts';
import {containmentParts,disposeParts,mergeParts,partsByMat} from '../../apps/web/src/viewer/geometry/primMeshes.ts';

// Containments are merged by material into ONE visual group. Audit physical vertices for every
// planned aisle instead of confusing the wrapper count with the number of physical containments.
export function auditContainmentSource(bytes,gltf,inputs,hallId,removed=false){
  const project=inputs.project,hall=project.halls.find(h=>h.id===hallId);assert.ok(hall);
  const planned=removed?[]:project.containments.filter(c=>c.hallId===hallId);
  const wrappers=gltf.nodes.filter(n=>n.extras?.aidcContainment);
  assert.equal(wrappers.length,planned.length?1:0,'Merged containment wrapper presence');
  const fingerprint=(count,point)=>{
    const packed=Buffer.alloc(count*12);
    for(let i=0;i<count;i++){
      const v=point(i);[v.x,v.y,v.z].forEach((value,axis)=>packed.writeInt32LE(Math.round(value*100000),i*12+axis*4));
    }
    return {vertices:count,position_sha256_10um:createHash('sha256').update(packed).digest('hex')};
  };
  const expected=withCatalog(resolveCatalog(project,inputs.library),()=>{
    const equipment=project.equipment.filter(e=>e.hallId===hallId),prims=planned.flatMap(c=>containmentPrims(c,hall,equipment)),parts=containmentParts(prims),records=[];
    try{
      for(const list of partsByMat(parts).values()){
        const mesh=mergeParts(list);assert.ok(mesh);const p=mesh.getAttribute('position');
        records.push(fingerprint(p.count,i=>new THREE.Vector3().fromBufferAttribute(p,i)));mesh.dispose();
      }
      return records;
    }finally{disposeParts(parts);}
  });
  const parents=new Map();gltf.nodes.forEach((n,i)=>(n.children??[]).forEach(child=>parents.set(child,i)));
  const worlds=new Map();
  const world=index=>{
    if(worlds.has(index))return worlds.get(index);
    const n=gltf.nodes[index],local=n.matrix?new THREE.Matrix4().fromArray(n.matrix):new THREE.Matrix4().compose(new THREE.Vector3().fromArray(n.translation??[0,0,0]),new THREE.Quaternion().fromArray(n.rotation??[0,0,0,1]),new THREE.Vector3().fromArray(n.scale??[1,1,1]));
    const result=parents.has(index)?world(parents.get(index)).clone().multiply(local):local;worlds.set(index,result);return result;
  };
  const binary=20+bytes.readUInt32LE(12)+8,actual=[];
  const visit=index=>{
    const node=gltf.nodes[index];
    if(node.mesh!==undefined)for(const primitive of gltf.meshes[node.mesh].primitives){
      assert.equal(primitive.mode??4,4);const accessor=gltf.accessors[primitive.attributes.POSITION],view=gltf.bufferViews[accessor.bufferView];
      assert.equal(accessor.componentType,5126);assert.equal(accessor.type,'VEC3');assert.equal(primitive.indices,undefined);
      const start=binary+(view.byteOffset??0)+(accessor.byteOffset??0),stride=view.byteStride??12,matrix=world(index);
      actual.push(fingerprint(accessor.count,i=>new THREE.Vector3(bytes.readFloatLE(start+i*stride),bytes.readFloatLE(start+i*stride+4),bytes.readFloatLE(start+i*stride+8)).applyMatrix4(matrix)));
    }
    for(const child of node.children??[])visit(child);
  };
  for(const wrapper of wrappers)visit(gltf.nodes.indexOf(wrapper));
  const ordered=records=>records.map(v=>`${v.vertices}:${v.position_sha256_10um}`).sort();
  assert.deepEqual(ordered(actual),ordered(expected),'Containment world-position geometry differs from captured planning inputs');
  return {wrapperCount:wrappers.length,plannedIds:planned.map(c=>c.id),meshGroups:actual.length,vertices:actual.reduce((sum,v)=>sum+v.vertices,0),positionQuantumM:.00001,positionFingerprints:actual};
}
