import { expect, it } from 'vitest';
import * as THREE from 'three';
import type { Hall } from '@aidc/core';
import { nativeInteriorCamera } from '../../web/src/viewer/assets/nativeCamera.ts';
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
