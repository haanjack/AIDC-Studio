import { expect, it } from 'vitest';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { BoxGeometry, Color, Group, InstancedMesh, LineSegments, Matrix4, Mesh, MeshStandardMaterial, Vector3 } from 'three';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { packGlb, portableSceneSnapshot } from '../../web/src/viewer/assets/exportGlb.ts';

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

it('exports wide-line endpoints as portable geometry without changing the live scene', () => {
  const source = new Group(), geometry = new LineSegmentsGeometry().setPositions([1,2,3,4,5,6]), material = new LineMaterial({ color: '#bd30ff' });
  const line = new LineSegments2(geometry, material); line.name = 'port-lead'; line.position.set(10,0,0); source.add(line);
  const snapshot = portableSceneSnapshot(source), exported = snapshot.root.getObjectByName('port-lead') as LineSegments;
  expect(exported.isLineSegments).toBe(true);
  expect([...exported.geometry.getAttribute('position').array]).toEqual([1,2,3,4,5,6]);
  snapshot.root.updateMatrixWorld(true); expect(exported.getWorldPosition(new Vector3()).toArray()).toEqual([10,0,0]);
  expect(line.parent).toBe(source); expect(line.geometry).toBe(geometry); expect(line.material).toBe(material);
  snapshot.dispose(); geometry.dispose(); material.dispose();
});

it('expands instances with shared geometry, exact matrices and independent colours for standard glTF import', () => {
  const root = new Group(), geometry = new BoxGeometry(), material = new MeshStandardMaterial({ color: '#ffffff' }), batch = new InstancedMesh(geometry, material, 2);
  batch.setMatrixAt(0, new Matrix4().makeTranslation(1,2,3)); batch.setMatrixAt(1, new Matrix4().makeTranslation(4,5,6));
  batch.setColorAt(0, new Color('#bd30ff')); batch.setColorAt(1, new Color('#00ff33'));
  batch.userData.equipmentIds = ['rack-a', 'rack-b']; root.add(batch);
  const snapshot = portableSceneSnapshot(root), group = snapshot.root.children[0] as Group;
  const [a, b] = group.children as Mesh[]; snapshot.root.updateMatrixWorld(true);
  expect(a.getWorldPosition(new Vector3()).toArray()).toEqual([1,2,3]); expect(b.getWorldPosition(new Vector3()).toArray()).toEqual([4,5,6]);
  expect(a.geometry).toBe(geometry); expect(b.geometry).toBe(geometry);
  expect((a.material as MeshStandardMaterial).color.getHexString()).toBe('bd30ff'); expect((b.material as MeshStandardMaterial).color.getHexString()).toBe('00ff33');
  expect(a.userData.equipmentId).toBe('rack-a'); expect(b.userData.equipmentId).toBe('rack-b');
  expect(batch.parent).toBe(root); expect(batch.material).toBe(material);
  snapshot.dispose(); batch.dispose(); geometry.dispose(); material.dispose();
});

it('keeps nominal equipment collision envelopes and elevated rotated instance transforms without exporting pick geometry',()=>{
  const root=new Group(),parent=new Group(),geometry=new BoxGeometry(.6,2.3,1.2).translate(0,1.15,0),material=new MeshStandardMaterial(),pick=new InstancedMesh(geometry,material,1);
  parent.position.set(4,0,-2);root.add(parent);parent.add(pick);pick.userData={pick:true,equipmentIds:['rack-a']};
  const transform=new Matrix4().makeRotationY(Math.PI/2).setPosition(1,.4,-3);pick.setMatrixAt(0,transform);
  const snapshot=portableSceneSnapshot(root);snapshot.root.updateMatrixWorld(true);
  let envelope:Group|undefined; snapshot.root.traverse(n=>{if(n.userData.aidcCollision)envelope=n as Group;});
  expect(envelope?.userData.aidcCollision.equipmentId).toBe('rack-a');
  expect(envelope?.userData.aidcCollision.center[1]).toBeCloseTo(1.15,6);
  expect(envelope?.userData.aidcCollision.size[1]).toBeCloseTo(2.3,6);
  envelope!.getWorldPosition(new Vector3()).toArray().forEach((v,i)=>expect(v).toBeCloseTo([5,.4,-5][i],6));
  const actual=envelope!.matrixWorld.elements,expected=new Matrix4().makeTranslation(4,0,-2).multiply(transform).elements;
  actual.forEach((v,i)=>expect(v).toBeCloseTo(expected[i],6));
  expect(snapshot.root.getObjectByProperty('isInstancedMesh',true)?.visible).toBe(false);
  expect(pick.visible).toBe(true);expect(pick.parent).toBe(parent);
  snapshot.dispose();pick.dispose();geometry.dispose();material.dispose();
});
