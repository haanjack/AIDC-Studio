import { expect, it } from 'vitest';
import * as THREE from 'three';
import type { Containment, Hall } from '@aidc/core';
import { nativeInteriorCamera, nativeInteriorViews } from '../../web/src/viewer/assets/nativeCamera.ts';
import { portableSceneSnapshot } from '../../web/src/viewer/assets/exportGlb.ts';

it('restores a complete interior only in the independent native snapshot', () => {
  const root = new THREE.Group(), material = new THREE.MeshStandardMaterial({ transparent: true, opacity: .005, depthWrite: false });
  const wall = new THREE.Mesh(new THREE.BoxGeometry(), material); wall.userData.aidcInterior = 'wall'; wall.visible = false; root.add(wall);
  const ceiling = new THREE.Group(); ceiling.visible = false; ceiling.userData.aidcInterior = 'ceiling'; root.add(ceiling);
  const ordinary = portableSceneSnapshot(root), native = portableSceneSnapshot(root, {}, { interior: true });
  try {
    expect(ordinary.root.children[0].visible).toBe(false);
    expect(native.root.children.every(c => c.visible)).toBe(true);
    expect((native.root.children[0] as THREE.Mesh).material).toMatchObject({ opacity: 1, transparent: false, depthWrite: true });
    expect(wall.visible).toBe(false); expect(material.opacity).toBe(.005); expect(ceiling.visible).toBe(false);
  } finally { ordinary.dispose(); native.dispose(); wall.geometry.dispose(); material.dispose(); }
});

it('keeps a valid interior camera, or places an aerial view at eye height outside equipment and room holes', () => {
  const root = new THREE.Group(), pick = new THREE.InstancedMesh(new THREE.BoxGeometry(2, 2, 2), new THREE.MeshBasicMaterial(), 1);
  pick.userData.pick = true; pick.setMatrixAt(0, new THREE.Matrix4().makeTranslation(5, 1, -4)); root.add(pick);
  const hall = { width: 10, depth: 8, clearHeight: 4, holes: [[{ x: 1, y: 1 }, { x: 2, y: 1 }, { x: 2, y: 2 }, { x: 1, y: 2 }]] } as Hall;
  const aerial = { position: [5, 20, -4], target: [5, 0, -4], verticalFovDeg: 45 };
  const camera = nativeInteriorCamera(root, aerial, hall);
  expect(camera.position[1]).toBe(1.7);
  expect(camera.position[0] < 3.77 || camera.position[0] > 6.23 || camera.position[2] < -5.23 || camera.position[2] > -2.77).toBe(true);
  expect(nativeInteriorCamera(root, camera, hall)).toEqual(camera);
  expect(aerial.position).toEqual([5, 20, -4]);
  pick.geometry.dispose(); (pick.material as THREE.Material).dispose(); pick.dispose();
});

function shortAisle(rotated = false,hot = false) {
  const root=new THREE.Group(),geometry=new THREE.BoxGeometry(.6,2.286,1.068);geometry.translate(0,1.143,0);
  const material=new THREE.MeshBasicMaterial(),pick=new THREE.InstancedMesh(geometry,material,2);
  pick.userData={pick:true,category:'gpu-rack',equipmentIds:['gpu-a','gpu-b']};
  for(let i=0;i<2;i++){
    const matrix=new THREE.Matrix4().makeRotationY((i?Math.PI:0)+(hot?Math.PI:0));matrix.setPosition(6.3,0,i?-5.202:-2.934);
    if(rotated)matrix.premultiply(new THREE.Matrix4().makeRotationY(Math.PI/2));
    pick.setMatrixAt(i,matrix);
  }
  root.add(pick);
  if(rotated)root.position.x=10;
  const hall={width:12,depth:23.4,clearHeight:3} as Hall;
  const c={id:'gpu-pod',kind:hot?'hot-aisle':'cold-aisle',height:2.286,endDoors:true,rect:rotated?{x:10-4.668,y:4.8,w:1.2,d:2.4}:{x:4.8,y:3.468,w:2.4,d:1.2}} as Containment;
  const source={position:[6,15,-12],target:[6,0,-12],verticalFovDeg:45};
  return {root,hall,c,source,dispose:()=>{geometry.dispose();material.dispose();pick.dispose();}};
}

it('selects the real GPU corridor even when its closed-door length is shorter than three metres',()=>{
  const f=shortAisle();
  try{
    const v=nativeInteriorViews(f.root,f.source,f.hall,[f.c]);
    expect(v.selection).toBe('gpu-aisle');expect(v.aisleId).toBe(f.c.id);
    expect(v.camera.position[1]).toBe(1.7);expect(-v.camera.position[2]).toBeCloseTo(4.068);
    expect(v.camera.position[0]).toBeGreaterThan(5.09);expect(v.camera.position[0]).toBeLessThan(6.91);
    expect(Object.keys(v.views)).toEqual(expect.arrayContaining(['project','gpu-aisle','rack-front','rack-rear']));
    const same=nativeInteriorViews(f.root,v.camera,f.hall,[f.c]);
    expect(same.selection).toBe('preserved');expect(same.camera).toEqual(v.camera);
    const removed=nativeInteriorViews(f.root,f.source,f.hall,[],[f.c]);
    expect(removed.camera).toEqual(v.camera); // Removing panels must not create an unrelated comparison camera.
  }finally{f.dispose();}
});

it('starts an automatic hot-aisle inspection on the service face when real front clearance exists',()=>{
  const f=shortAisle(false,true);
  try{
    const v=nativeInteriorViews(f.root,f.source,f.hall,[f.c]);
    expect(v.selection).toBe('service-row');expect(v.views.project).toEqual(v.views['service-row']);
    expect(v.views['gpu-aisle'].position[2]).toBeCloseTo(-4.068);
    expect(nativeInteriorViews(f.root,f.source,f.hall,[],[f.c]).camera).toEqual(v.camera);
  }finally{f.dispose();}
});

it('uses world transforms for rotated aisles and excludes a room hole from candidate positions and paths',()=>{
  const f=shortAisle(true);
  try{
    const v=nativeInteriorViews(f.root,f.source,f.hall,[f.c]);
    expect(v.selection).toBe('gpu-aisle');expect(v.camera.position[0]).toBeCloseTo(10-4.068);
    expect(v.camera.target[2]).toBeLessThan(v.camera.position[2]);
    f.hall.holes=[[{x:f.c.rect.x-.1,y:4.7},{x:f.c.rect.x+1.3,y:4.7},{x:f.c.rect.x+1.3,y:7.3},{x:f.c.rect.x-.1,y:7.3}]];
    expect(nativeInteriorViews(f.root,f.source,f.hall,[f.c]).selection).not.toBe('gpu-aisle');
  }finally{f.dispose();}
});
