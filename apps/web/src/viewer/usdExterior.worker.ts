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
    const transfer = new Set<ArrayBuffer>();
    scene.traverseVisible(object => {
      const mesh = object as Mesh;
      if (!mesh.isMesh || Array.isArray(mesh.material)) return;
      const material = mesh.material as MeshStandardMaterial;
      if (!material.isMeshStandardMaterial) return;
      if (!mesh.geometry?.getAttribute('position')) return;
      const geometry = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
      try {
        if (!geometry.getAttribute('normal')) geometry.computeVertexNormals();
        const posAttr = geometry.getAttribute('position');
        const normAttr = geometry.getAttribute('normal');
        if (!posAttr || !normAttr) return;
        const positions = new Float32Array(posAttr.array) as UsdMeshData['positions'];
        const normals = new Float32Array(normAttr.array) as UsdMeshData['normals'];
        const rawIdx = geometry.index?.array;
        const indices = rawIdx ? (rawIdx instanceof Uint32Array ? new Uint32Array(rawIdx) : new Uint16Array(rawIdx)) as UsdMeshData['indices'] : undefined;
        // The crate writes PreviewSurface factors in linear space, just like the matching GLB.
        // USDLoader decodes the authored constants as sRGB, so restore the linear values.
        const { r, g, b } = material.color.clone().convertLinearToSRGB();
        parts.push({
          positions, normals, indices, color: [r, g, b],
          roughness: material.roughness, metalness: material.metalness, side: material.side,
        });
        transfer.add(positions.buffer);
        transfer.add(normals.buffer);
        if (indices) transfer.add(indices.buffer);
      } finally {
        geometry.dispose();
      }
    });
    worker.postMessage(parts.length ? parts : null, [...transfer]);
  } catch {
    worker.postMessage(null);
  }
};
