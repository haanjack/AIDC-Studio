import type { Mesh, MeshStandardMaterial } from 'three';
import { USDLoader } from 'three/examples/jsm/loaders/USDLoader.js';
import type { UsdMeshData } from './usdExterior.ts';

const worker = self as unknown as {
  onmessage: (event: MessageEvent<string>) => void;
  postMessage: (data: UsdMeshData[] | null, transfer?: ArrayBuffer[]) => void;
};

worker.onmessage = async ({ data: url }) => {
  try {
    const response = await fetch(url);
    if (!response.ok || !response.body) throw new Error('OpenUSD exterior unavailable');
    const downloaded = await response.arrayBuffer();
    const signature = new Uint8Array(downloaded, 0, Math.min(downloaded.byteLength, 2));
    // Some static hosts apply Content-Encoding: gzip and fetch has already unpacked the bytes.
    const bytes = signature[0] === 0x1f && signature[1] === 0x8b
      ? await new Response(new Blob([downloaded]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
      : downloaded;
    const header = new TextDecoder().decode(bytes.slice(0, 8));
    if (header !== 'PXR-USDC') throw new Error('Expected a binary OpenUSD exterior');
    const scene = new USDLoader().parse(bytes);
    scene.updateMatrixWorld(true);
    const parts: UsdMeshData[] = [];
    const transfer: ArrayBuffer[] = [];
    scene.traverseVisible(object => {
      const mesh = object as Mesh;
      if (!mesh.isMesh || Array.isArray(mesh.material)) return;
      const material = mesh.material as MeshStandardMaterial;
      if (!material.isMeshStandardMaterial) return;
      const geometry = mesh.geometry.applyMatrix4(mesh.matrixWorld);
      if (!geometry.getAttribute('normal')) geometry.computeVertexNormals();
      const positions = geometry.getAttribute('position').array as UsdMeshData['positions'];
      const normals = geometry.getAttribute('normal').array as UsdMeshData['normals'];
      const indices = geometry.index?.array as UsdMeshData['indices'];
      // The crate writes PreviewSurface factors in linear space, just like the matching GLB.
      // USDLoader decodes the authored constants as sRGB, so restore the linear values.
      const { r, g, b } = material.color.clone().convertLinearToSRGB();
      parts.push({
        positions, normals, indices, color: [r, g, b],
        roughness: material.roughness, metalness: material.metalness, side: material.side,
      });
      transfer.push(positions.buffer, normals.buffer);
      if (indices) transfer.push(indices.buffer);
    });
    worker.postMessage(parts.length ? parts : null, transfer);
  } catch {
    worker.postMessage(null);
  }
};
