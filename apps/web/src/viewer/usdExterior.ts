import * as THREE from 'three';
import { isModelAllowed } from './modelIndex.ts';
import type { ModelPart } from './models.ts';
import { viewerStatus } from './status.ts';

export interface UsdMeshData {
  positions: Float32Array<ArrayBuffer>;
  normals: Float32Array<ArrayBuffer>;
  indices?: Uint16Array<ArrayBuffer> | Uint32Array<ArrayBuffer>;
  color: [number, number, number];
  metalness: number;
  roughness: number;
  side: THREE.Side;
}

const cache = new Map<string, Promise<ModelPart[] | null>>();

export function loadUsdExterior(file: string): Promise<ModelPart[] | null> {
  let result = cache.get(file);
  if (result) return result;
  result = (async () => {
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*\.usdc\.gz$/.test(file)) return null;
    const path = `/assets/models/${file}`;
    if (!(await isModelAllowed(path))) return null;
    viewerStatus.usdPending++;
    try {
      return await new Promise<ModelPart[] | null>((resolve) => {
        const worker = new Worker(new URL('./usdExterior.worker.ts', import.meta.url), { type: 'module' });
        const finish = (parts: ModelPart[] | null) => {
          clearTimeout(timeout);
          worker.terminate();
          resolve(parts);
        };
        const timeout = setTimeout(() => finish(null), 30_000);
        worker.onerror = () => finish(null);
        worker.onmessageerror = () => finish(null);
        worker.onmessage = ({ data }: MessageEvent<UsdMeshData[] | null>) => {
          if (!data?.length) return finish(null);
          const parts = data.map(({ positions, normals, indices, color, metalness, roughness, side }) => {
            const geometry = new THREE.BufferGeometry();
            geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
            geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
            if (indices) geometry.setIndex(new THREE.BufferAttribute(indices, 1));
            const material = new THREE.MeshStandardMaterial({
              color: new THREE.Color(...color), metalness, roughness, side, envMapIntensity: 0.7,
            });
            return { geometry, material, tint: true, castShadow: false };
          });
          viewerStatus.usdLoaded++;
          finish(parts);
        };
        worker.postMessage(new URL(path, location.origin).href);
      });
    } catch {
      return null;
    } finally {
      viewerStatus.usdPending--;
    }
  })();
  cache.set(file, result);
  void result.then(parts => {
    if (!parts) cache.delete(file);
  });
  return result;
}
