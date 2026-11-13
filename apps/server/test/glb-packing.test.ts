import { expect, it } from 'vitest';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { Mesh, Vector3 } from 'three';
import { packGlb } from '../../web/src/viewer/assets/exportGlb.ts';

it('round-trips Unicode metadata, hierarchy, coordinates and binary geometry through an independent glTF importer', async () => {
  const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
  const json = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ name: '상면 A', translation: [2, 3, 4], children: [1], extras: { aidcCableColors: { roce: { color: '#bd30ff', meaning: '연산망' } } } }, { name: 'cable', mesh: 0 }], meshes: [{ primitives: [{ attributes: { POSITION: 0 }, material: 0 }] }], materials: [{ pbrMetallicRoughness: { baseColorFactor: [.5, .2, .8, 1], roughnessFactor: .6 } }], buffers: [{ byteLength: 0 }], bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: positions.byteLength }], accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] }] };
  const buffer = packGlb(json, [positions.buffer]);
  expect(new DataView(buffer).getUint32(8, true)).toBe(buffer.byteLength);
  const gltf = await new GLTFLoader().parseAsync(buffer, '');
  const mesh = gltf.scene.getObjectByName('cable') as Mesh;
  gltf.scene.updateMatrixWorld(true);
  expect(mesh.getWorldPosition(new Vector3()).toArray()).toEqual([2, 3, 4]);
  expect([...mesh.geometry.getAttribute('position').array]).toEqual([...positions]);
  expect(mesh.parent?.userData.aidcCableColors.roce.meaning).toBe('연산망');
  mesh.geometry.dispose();
  (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).forEach(m => m.dispose());
});
