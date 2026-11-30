import { expect, it } from 'vitest';
import * as THREE from 'three';
import type { Containment, Hall } from '@aidc/core';
import { validateNativeReflectionVolumes } from '@aidc/core';
import { nativeReflectionVolumes } from '../../web/src/viewer/assets/nativeReflections.ts';
import { referenceReflections } from '../../web/src/viewer/assets/referenceAisle.ts';

function fixture(angle=0) {
  const root=new THREE.Group(),geometry=new THREE.BoxGeometry(.6,2.286,1.068);geometry.translate(0,1.143,0);
  const material=new THREE.MeshBasicMaterial(),mesh=new THREE.InstancedMesh(geometry,material,6);
  mesh.userData={pick:true,category:'gpu-rack',equipmentIds:['a0','a1','a2','b0','b1','b2']};
  for(let i=0;i<6;i++) {
    const matrix=new THREE.Matrix4().makeRotationY((i<3?Math.PI:0));matrix.setPosition(5.7+(i%3)*.6,0,i<3?-2.934:-5.202);
    matrix.premultiply(new THREE.Matrix4().makeRotationY(angle));mesh.setMatrixAt(i,matrix);
  }
  root.add(mesh);if(angle)root.position.x=10;
  const hall={id:'hall',width:14,depth:18,clearHeight:3,keepouts:[]} as unknown as Hall;
  const aisle={id:'gpu',hallId:'hall',kind:'hot-aisle',height:2.286,roof:true,endDoors:true,rect:{x:5.4,y:3.468,w:1.8,d:1.2}} as Containment;
  return {root,hall,aisle,mesh,dispose:()=>{geometry.dispose();material.dispose();mesh.dispose();}};
}
it('derives actual roof-aware aisles and both external service faces without editing source transforms',()=>{
  const f=fixture();
  try {
    const matrix=f.mesh.instanceMatrix.array.slice(),hall=structuredClone(f.hall),c=structuredClone(f.aisle);
    const data=nativeReflectionVolumes(f.root,f.hall,[f.aisle]);
    expect(data.volumes.filter(v=>v.kind==='aisle')).toHaveLength(1);
    const aisle=data.volumes.find(v=>v.kind==='aisle')!;
    [6.3,1.5,-4.068].forEach((n,i)=>expect(aisle.capture[i]).toBeCloseTo(n,8));expect(aisle.center[1]+aisle.size[1]/2).toBeCloseTo(2.286);
    const service=data.volumes.filter(v=>v.kind==='service');expect(service).toHaveLength(2);
    expect(service.every(v=>v.center[1]+v.size[1]/2===3)).toBe(true);
    expect(service.every(v=>v.sourceIds.length===3)).toBe(true);
    expect(data.volumes.every(v=>v.size[0]<=4.2)).toBe(true);
    expect(f.mesh.instanceMatrix.array).toEqual(matrix);expect(f.hall).toEqual(hall);expect(f.aisle).toEqual(c);
    const removed=nativeReflectionVolumes(f.root,f.hall,[]);expect(removed.volumes.some(v=>v.capture[2]<-3.6&&v.capture[2]>-4.5)).toBe(true);
  } finally {f.dispose();}
});
it('follows rotated world transforms and rejects blocked capture corridors',()=>{
  const f=fixture(Math.PI/2);
  try {
    const initial=nativeReflectionVolumes(f.root,f.hall);expect(initial.volumes.length).toBeGreaterThan(0);
    expect(initial.volumes.every(v=>Math.abs(Math.abs(v.rotationYRad)-Math.PI/2)<1e-6)).toBe(true);
    const chosen=initial.volumes[0],p=chosen.capture;
    f.hall.keepouts=[{id:'column',kind:'column',rect:{x:p[0]-.5,y:-p[2]-.5,w:1,d:1}}];
    const blocked=nativeReflectionVolumes(f.root,f.hall);
    expect(blocked.volumes.every(v=>Math.hypot(v.capture[0]-p[0],v.capture[2]-p[2])>.5)).toBe(true);
    f.hall.holes=[[{x:0,y:0},{x:14,y:0},{x:14,y:18},{x:0,y:18}]];
    expect(nativeReflectionVolumes(f.root,f.hall).volumes).toHaveLength(0);
  } finally {f.dispose();}
});
it('validates local origins, identities, budgets and reference variants',()=>{
  const data=referenceReflections(1.068);expect(validateNativeReflectionVolumes(data)).toEqual(data);
  expect(validateNativeReflectionVolumes(referenceReflections(1.5)).volumes).toHaveLength(3);
  for(const edit of [
    (d:any)=>d.volumes.push(d.volumes[0]),
    (d:any)=>d.volumes[0].capture=[100,1.5,0],
    (d:any)=>d.volumes[0].rotationYRad=NaN,
    (d:any)=>d.volumes[0].size[1]=0,
    (d:any)=>d.volumes=Array.from({length:1025},(_,i)=>({...d.volumes[0],id:String(i)})),
  ]) {const bad=structuredClone(data);edit(bad);expect(()=>validateNativeReflectionVolumes(bad)).toThrow();}
});

it('splits long rows into bounded metric regions while retaining the source rack identities',()=>{
  const root=new THREE.Group(),geometry=new THREE.BoxGeometry(.6,2.3,1.1);geometry.translate(0,1.15,0);
  const material=new THREE.MeshBasicMaterial(),mesh=new THREE.InstancedMesh(geometry,material,16);
  const ids=Array.from({length:16},(_,i)=>`rack-${i}`);mesh.userData={pick:true,category:'gpu-rack',equipmentIds:ids};
  for(let i=0;i<16;i++)mesh.setMatrixAt(i,new THREE.Matrix4().makeTranslation(2+i*.6,.2,-6));root.add(mesh);
  try {
    const hall={id:'long',width:16,depth:20,clearHeight:3.3,keepouts:[]} as unknown as Hall;
    const regions=nativeReflectionVolumes(root,hall).volumes;
    expect(regions).toHaveLength(6);expect(regions.every(v=>v.size[0]<=4.200001)).toBe(true);
    expect([...new Set(regions.flatMap(v=>v.sourceIds))].sort()).toEqual([...ids].sort());
    expect(regions.every(v=>v.sourceIds.length<16)).toBe(true);
    expect(regions.every(v=>Math.abs(v.center[1]+v.size[1]/2-3.3)<1e-6)).toBe(true);
    expect(regions.every(v=>v.capture[1]>1.69&&v.capture[1]<1.71)).toBe(true);
  } finally {geometry.dispose();material.dispose();mesh.dispose();}
});

it('assigns distinct reflection IDs to separated runs on the same row', () => {
  const f = fixture();
  try {
    for (const [index, x] of [2, 2.6, 3.2, 8, 8.6, 9.2].entries()) {
      f.mesh.setMatrixAt(index, new THREE.Matrix4().makeTranslation(x, 0, -6));
    }
    const { volumes } = nativeReflectionVolumes(f.root, f.hall);
    expect(volumes).toHaveLength(4);
    expect(new Set(volumes.map(volume => volume.id)).size).toBe(volumes.length);
    expect(volumes.filter(volume => volume.sourceIds.includes('a0'))).toHaveLength(2);
    expect(volumes.filter(volume => volume.sourceIds.includes('b0'))).toHaveLength(2);
  } finally {
    f.dispose();
  }
});
