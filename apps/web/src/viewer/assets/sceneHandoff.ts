import { inspectSceneGlb, type ReviewRecipe } from '@aidc/core';
export { inspectSceneGlb } from '@aidc/core';

export const REFERENCE_VIDEOS = {
  TRc0z_qcze0: 'https://www.youtube.com/watch?v=TRc0z_qcze0',
  Odve87ieiYE: 'https://www.youtube.com/watch?v=Odve87ieiYE',
} as const;
export type ReferenceVideo = keyof typeof REFERENCE_VIDEOS;
export interface ReferenceRequest { video: ReferenceVideo; requestedStartSeconds: number; notes: string }
export interface SceneHandoff {
  schema: 'aidc.scene-handoff/1';
  scene: { file: 'scene.glb'; sha256: string; byteLength: number; units: 'm'; axes: 'glTF-y-up'; nodes: number; meshes: number; materials: number; images: number };
  review: ReviewRecipe;
  image: { file: 'browser.png'; width: number; height: number };
  reference: (ReferenceRequest & { url: string; actualVideoTimeSeconds: null; frameVerified: false }) | null;
  acceptance: { runtimeImport: 'pending'; visualEquivalence: 'not-established' };
}

export async function sceneHandoff(bytes: Uint8Array, reference: ReferenceRequest | null): Promise<SceneHandoff> {
  const { gltf, review } = inspectSceneGlb(bytes);
  if (reference && (!Object.hasOwn(REFERENCE_VIDEOS, reference.video) || !Number.isInteger(reference.requestedStartSeconds) || reference.requestedStartSeconds < 0 || reference.requestedStartSeconds > 86_400 || reference.notes.length > 8000)) throw new Error('Invalid reference-video request');
  if (!globalThis.crypto?.subtle) throw new Error('Scene package export requires HTTPS or localhost');
  const sha256 = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', Uint8Array.from(bytes))), n => n.toString(16).padStart(2, '0')).join('');
  return {
    schema: 'aidc.scene-handoff/1',
    scene: { file: 'scene.glb', sha256, byteLength: bytes.byteLength, units: 'm', axes: 'glTF-y-up', nodes: gltf.nodes.length, meshes: gltf.meshes.length, materials: gltf.materials?.length ?? 0, images: gltf.images?.length ?? 0 },
    review, image: { file: 'browser.png', ...review.output },
    reference: reference ? { ...reference, url: REFERENCE_VIDEOS[reference.video], actualVideoTimeSeconds: null, frameVerified: false } : null,
    acceptance: { runtimeImport: 'pending', visualEquivalence: 'not-established' },
  };
}
