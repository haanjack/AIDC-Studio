import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import type { NativePort } from './nativePorts.ts';

interface SceneOptions { interior?: boolean; ports?: ReadonlyMap<string, NativePort[]> }

/** Standard GLB packing, also used if FileReader cannot re-read the exporter's final Blob. */
export function packGlb(json: Record<string, any>, buffers: ArrayBuffer[]): ArrayBuffer {
  const length = buffers.reduce((sum, buffer) => sum + buffer.byteLength, 0);
  const binaryLength = Math.ceil(length / 4) * 4;
  if (json.buffers?.length !== 1 || buffers.some(buffer => !(buffer instanceof ArrayBuffer))) throw new Error('Unsupported glTF buffer layout');
  const description = { ...json, buffers: [{ ...json.buffers[0], byteLength: length }] };
  const text = new TextEncoder().encode(JSON.stringify(description)), jsonLength = Math.ceil(text.length / 4) * 4;
  const total = 12 + 8 + jsonLength + 8 + binaryLength;
  if (!Number.isSafeInteger(total) || total > 0xffffffff) throw new Error('Scene exceeds the GLB container size limit');
  const result = new ArrayBuffer(total), bytes = new Uint8Array(result), header = new DataView(result);
  header.setUint32(0, 0x46546c67, true); header.setUint32(4, 2, true); header.setUint32(8, total, true);
  header.setUint32(12, jsonLength, true); header.setUint32(16, 0x4e4f534a, true);
  bytes.fill(0x20, 20, 20 + jsonLength); bytes.set(text, 20);
  const binaryOffset = 20 + jsonLength;
  header.setUint32(binaryOffset, binaryLength, true); header.setUint32(binaryOffset + 4, 0x004e4942, true);
  let offset = binaryOffset + 8;
  for (const buffer of buffers) { bytes.set(new Uint8Array(buffer), offset); offset += buffer.byteLength; }
  return result;
}

/** Preserve wide-line endpoints for importers that do not execute Three.js Line2 shaders. */
export function portableSceneSnapshot(source: THREE.Object3D, extras: Record<string, unknown> = {}, options: SceneOptions = {}) {
  const root = source.clone(true), materials = new Map<THREE.Material, THREE.Material>(), geometry = new Set<THREE.BufferGeometry>();
  const wideLines: THREE.Mesh[] = [];
  const instanced: THREE.InstancedMesh[] = [];
  const pickEnvelopes: THREE.InstancedMesh[] = [];
  root.userData = { ...root.userData, ...structuredClone(extras) };
  if (options.interior) root.visible = true;
  const copy = (material: THREE.Material) => { if (!materials.has(material)) materials.set(material, material.clone()); return materials.get(material)!; };
  root.traverse(node => {
    if (options.interior && node.userData.aidcRackCaption) {
      node.visible = false;
      return;
    }
    if (node.userData.pick) {
      if (node.visible && node instanceof THREE.InstancedMesh) pickEnvelopes.push(node);
      node.visible = false;
    }
    const mesh = node as THREE.Mesh;
    if (mesh.material) mesh.material = Array.isArray(mesh.material) ? mesh.material.map(copy) : copy(mesh.material);
    if (options.interior && node.userData.aidcInterior) {
      node.visible = true;
      if (node.userData.aidcInterior === 'wall' && mesh.material) {
        for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
          material.opacity = 1; material.transparent = false; material.depthWrite = true;
        }
      }
    }
    if ((node as unknown as { isLineSegments2?: boolean }).isLineSegments2) wideLines.push(mesh);
    if (node instanceof THREE.InstancedMesh) instanced.push(node);
  });
  // Preserve the existing nominal picking envelopes as metadata, with no render geometry.
  // These use the exact same instance transforms and elevated bases as the visible equipment.
  for(const batch of pickEnvelopes){
    if(!batch.parent)continue;
    batch.geometry.computeBoundingBox();const bounds=batch.geometry.boundingBox;
    if(!bounds||bounds.isEmpty())continue;
    const size=bounds.getSize(new THREE.Vector3()).toArray(),center=bounds.getCenter(new THREE.Vector3()).toArray();
    const group=new THREE.Group();group.name='equipment-collision-envelopes';
    group.position.copy(batch.position);group.quaternion.copy(batch.quaternion);group.scale.copy(batch.scale);
    group.matrix.copy(batch.matrix);group.matrixAutoUpdate=batch.matrixAutoUpdate;
    for(let i=0;i<batch.count;i++){
      const node=new THREE.Group();node.name=`equipment-envelope-${i}`;
      batch.getMatrixAt(i,node.matrix);node.matrixAutoUpdate=false;
      node.userData={aidcCollision:{size,center,...(batch.userData.equipmentIds?.[i]?{equipmentId:batch.userData.equipmentIds[i]}:{})}};
      if(options.interior && batch.userData.inspectionSlots?.length){
        node.userData.aidcRackInspection={rackName:batch.userData.inspectionRackNames[i],slots:batch.userData.inspectionSlots};
      }
      const ports=options.interior&&options.ports?.get(batch.userData.equipmentIds?.[i]);
      if(ports&&ports.length)node.userData.aidcPorts=ports;
      group.add(node);
    }
    batch.parent.add(group);
  }
  for (const line of wideLines) {
    const start = line.geometry.getAttribute('instanceStart'), end = line.geometry.getAttribute('instanceEnd');
    if (!start || !end || start.count !== end.count) throw new Error('Wide line endpoints are missing');
    const positions = new Float32Array(start.count * 6);
    for (let i = 0; i < start.count; i++) positions.set([start.getX(i),start.getY(i),start.getZ(i),end.getX(i),end.getY(i),end.getZ(i)], i * 6);
    const lines = new THREE.BufferGeometry(); lines.setAttribute('position', new THREE.BufferAttribute(positions, 3)); geometry.add(lines);
    const originalMaterial = line.material as THREE.Material & { color?: THREE.Color };
    const material = new THREE.LineBasicMaterial({ color: originalMaterial.color?.clone() ?? '#ffffff', transparent: originalMaterial.transparent, opacity: originalMaterial.opacity, toneMapped: originalMaterial.toneMapped });
    materials.set(material, material);
    const replacement = new THREE.LineSegments(lines, material);
    replacement.name = line.name; replacement.userData = { ...line.userData, aidcRepresentation: 'portable-polyline' };
    replacement.position.copy(line.position); replacement.quaternion.copy(line.quaternion); replacement.scale.copy(line.scale);
    replacement.matrix.copy(line.matrix); replacement.matrixAutoUpdate = line.matrixAutoUpdate; replacement.visible = line.visible;
    for (const child of [...line.children]) replacement.add(child);
    if (line.parent) { line.parent.add(replacement); line.removeFromParent(); }
  }
  const colourMaterials = new Map<string, THREE.Material>();
  for (const batch of instanced) {
    if (!batch.parent || !batch.visible) continue;
    const group = new THREE.Group(); group.name = batch.name; group.userData = { ...batch.userData, aidcRepresentation: 'portable-instances' };
    group.position.copy(batch.position); group.quaternion.copy(batch.quaternion); group.scale.copy(batch.scale);
    group.matrix.copy(batch.matrix); group.matrixAutoUpdate = batch.matrixAutoUpdate;
    const matrix = new THREE.Matrix4(), colour = new THREE.Color();
    for (let i = 0; i < batch.count; i++) {
      const tint = (material: THREE.Material) => {
        if (!batch.instanceColor) return material;
        batch.getColorAt(i, colour);
        const key = `${material.uuid}:${colour.r}:${colour.g}:${colour.b}`;
        if (!colourMaterials.has(key)) {
          const copy = material.clone() as THREE.Material & {color?: THREE.Color};
          copy.color?.multiply(colour); colourMaterials.set(key, copy); materials.set(copy, copy);
        }
        return colourMaterials.get(key)!;
      };
      const material = Array.isArray(batch.material) ? batch.material.map(tint) : tint(batch.material);
      const mesh = new THREE.Mesh(batch.geometry, material); batch.getMatrixAt(i, matrix);
      mesh.matrix.copy(matrix); mesh.matrixAutoUpdate = false;
      mesh.name = `${batch.name || 'instance'}-${i}`; mesh.userData = { aidcInstance: i, ...(Array.isArray(batch.userData.equipmentIds) ? { equipmentId: batch.userData.equipmentIds[i] } : {}), ...(Array.isArray(batch.userData.fixtureIds) ? { aidcFixtureSourceId: batch.userData.fixtureIds[i] } : {}) };
      mesh.castShadow = batch.castShadow; mesh.receiveShadow = batch.receiveShadow; group.add(mesh);
    }
    for (const child of [...batch.children]) group.add(child);
    batch.parent.add(group); batch.removeFromParent(); batch.dispose();
  }
  return { root, dispose: () => {
    new Set(materials.values()).forEach(material => material.dispose()); geometry.forEach(g => g.dispose());
    root.traverse(node => { if (node instanceof THREE.InstancedMesh) node.dispose(); }); root.clear();
  } };
}

export async function exportSceneGlb(source: THREE.Object3D, extras: Record<string, unknown> = {}, options: SceneOptions = {}): Promise<ArrayBuffer> {
  const snapshot = portableSceneSnapshot(source, extras, options);
  try {
    const exporter = new GLTFExporter();
    // The writer is supplied by the supported exporter plug-in hook. Retain its already generated
    // JSON/buffer chunks only for recovery; never put renderer resources in serialised userData.
    let generated: { json: Record<string, any>; buffers: ArrayBuffer[] } | undefined;
    exporter.register(writer => {
      generated = writer as unknown as NonNullable<typeof generated>;
      return {};
    });
    let result = await exporter.parseAsync(snapshot.root, { binary: true, onlyVisible: true });
    if (result == null && generated) {
      // Observed on a real Windows Chrome export: 259 MB first read succeeded, final FileReader
      // returned NotReadableError/null even outside the sandbox. Pack the same source bytes directly.
      result = packGlb(generated.json, generated.buffers);
      console.warn('AIDC: recovered the GLB from its generated binary chunks after a Blob read failure.');
    }
    if (!(result instanceof ArrayBuffer) || result.byteLength < 20 || new DataView(result).getUint32(0, true) !== 0x46546c67) throw new Error('GLB export did not produce readable binary data.');
    return result;
  } finally { snapshot.dispose(); }
}
