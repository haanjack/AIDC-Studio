import {expect,it} from 'vitest';
import * as THREE from 'three';
import {DIFFUSER_PRISM_PITCH_M,DIFFUSER_TILE_M,diffuserMaps,linearLuminaireModel} from '../../web/src/viewer/assets/linearLuminaire.ts';
import {LIGHT_UNIT,lightMatrix,type LightStrip} from '../../web/src/viewer/geometry/primMeshes.ts';
import {REFERENCE_LIGHTING} from '../../web/src/viewer/assets/referenceAisle.ts';
import {portableSceneSnapshot} from '../../web/src/viewer/assets/exportGlb.ts';

it('keeps each strip envelope in both axes without stretching caps, fasteners or metric diffuser UVs',()=>{
  for(const detailed of [false,true])for(const length of [.05,1.2,4.2])for(const axis of ['x','y'] as const) {
    const parts=linearLuminaireModel(length,detailed),root=new THREE.Group();
    const strip:LightStrip={primId:'strip',axis,x:4,y:7,z:2.8,len:length},matrix=lightMatrix(strip).scale(new THREE.Vector3(1/length,1,1));
    for(const part of parts){const mesh=new THREE.Mesh(part.geometry,part.material);mesh.applyMatrix4(matrix);root.add(mesh);}
    root.updateMatrixWorld(true);const box=new THREE.Box3().setFromObject(root),size=box.getSize(new THREE.Vector3());
    expect(size.x).toBeCloseTo(axis==='x'?length:LIGHT_UNIT.w,6);expect(size.z).toBeCloseTo(axis==='x'?LIGHT_UNIT.w:length,6);expect(size.y).toBeCloseTo(LIGHT_UNIT.h,6);
    expect(box.getCenter(new THREE.Vector3()).toArray()).toEqual(expect.arrayContaining([expect.closeTo(4,6),expect.closeTo(2.8,6),expect.closeTo(-7,6)]));
    const diffuser=parts.find(p=>p.component==='diffuser')!,positions=diffuser.geometry.attributes.position,uv=diffuser.geometry.attributes.uv;
    for(let i=0;i<positions.count;i++){expect(uv.getX(i)*DIFFUSER_TILE_M).toBeCloseTo(positions.getX(i),6);expect(uv.getY(i)*DIFFUSER_TILE_M).toBeCloseTo(positions.getZ(i),6);}
    for(const part of parts){expect(Array.from(part.geometry.attributes.position.array).every(Number.isFinite)).toBe(true);expect(part.geometry.attributes.position.count/3).toBeLessThan(4000);part.geometry.dispose();part.material.dispose();}
  }
});
it('emits only from the single downward diffuser and leaves the source below its shadow-casting housing',()=>{
  const parts=linearLuminaireModel(1.2),diffuser=parts.find(p=>p.component==='diffuser')!;
  try {
    expect(diffuser.material.emissiveIntensity).toBe(3.2);expect(diffuser.material.emissiveMap).not.toBeNull();expect(diffuser.castShadow).toBe(false);
    const lens=new THREE.Mesh(diffuser.geometry,diffuser.material);lens.updateMatrixWorld();
    expect(new THREE.Raycaster(new THREE.Vector3(0,-.2,0),new THREE.Vector3(0,1,0)).intersectObject(lens).length).toBeGreaterThan(0);
    expect(new THREE.Raycaster(new THREE.Vector3(0,.2,0),new THREE.Vector3(0,-1,0)).intersectObject(lens)).toHaveLength(0);
    for(const part of parts.filter(p=>p.component!=='diffuser'))expect(part.material.emissive.getHex()).toBe(0);
    const root=new THREE.Group();parts.forEach(p=>root.add(new THREE.Mesh(p.geometry,p.material)));root.updateMatrixWorld(true);
    expect(new THREE.Raycaster(new THREE.Vector3(0,-.04,0),new THREE.Vector3(0,-1,0)).intersectObject(root,true)).toHaveLength(0);
  } finally {parts.forEach(p=>{p.geometry.dispose();p.material.dispose();});}
});
it('uses original fixed-pitch data maps and aligns the reference diffuser with its directed light',()=>{
  const maps=diffuserMaps();expect(diffuserMaps()).toBe(maps);expect(DIFFUSER_TILE_M/DIFFUSER_PRISM_PITCH_M).toBe(8);
  expect(maps.normal.colorSpace).toBe(THREE.NoColorSpace);expect(maps.roughness.colorSpace).toBe(THREE.NoColorSpace);expect(maps.emission.colorSpace).toBe(THREE.SRGBColorSpace);
  const bytes=(maps.emission.image as {data:Uint8Array}).data;expect(Math.min(...bytes)).toBeGreaterThan(200);expect(new Set(bytes).size).toBeGreaterThan(10);
  for(const light of REFERENCE_LIGHTING.lights) {
    const direction=new THREE.Vector3(...light.target).sub(new THREE.Vector3(...light.position)).normalize(),q=new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,-1,0),direction);
    expect(new THREE.Vector3(0,-1,0).applyQuaternion(q).dot(direction)).toBeCloseTo(1,10);
    expect(new THREE.Vector3(1,0,0).applyQuaternion(q).dot(new THREE.Vector3(1,0,0))).toBeCloseTo(1,10);
  }
});
it('retains each physical fixture identity in portable instances and restores its hidden interior group',()=>{
  const root=new THREE.Group(),parts=linearLuminaireModel(1.2,false),container=new THREE.Group();container.visible=false;container.userData.aidcInterior='fixture';root.add(container);
  const part=parts[0],batch=new THREE.InstancedMesh(part.geometry,part.material,2);batch.userData={fixtureIds:['strip-a','strip-b'],aidcLuminaire:part.geometry.userData.aidcLuminaire};
  batch.setMatrixAt(0,new THREE.Matrix4().makeTranslation(1,2,-3));batch.setMatrixAt(1,new THREE.Matrix4().makeTranslation(4,2,-3));container.add(batch);
  const before=batch.instanceMatrix.array.slice(),snapshot=portableSceneSnapshot(root,{}, {interior:true});
  try {
    expect(snapshot.root.children[0].visible).toBe(true);const ids:string[]=[];snapshot.root.traverse(n=>{if(n.userData.aidcFixtureSourceId)ids.push(n.userData.aidcFixtureSourceId);});
    expect(ids).toEqual(['strip-a','strip-b']);expect(container.visible).toBe(false);expect(batch.instanceMatrix.array).toEqual(before);
  } finally {snapshot.dispose();batch.dispose();parts.forEach(p=>{p.geometry.dispose();p.material.dispose();});}
});
