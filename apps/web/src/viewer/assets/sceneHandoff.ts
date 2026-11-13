import { REVIEW_VIEWS, projectReviewRecipe, reviewRecipe, type ReviewRecipe } from './reviewRecipe.ts';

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

/** Inspect the actual exported container. Scene importers must retain its graph and per-node transforms. */
export function inspectSceneGlb(bytes: Uint8Array) {
  if (bytes.byteLength < 20) throw new Error('Truncated GLB');
  const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), jsonLength = header.getUint32(12, true);
  if (header.getUint32(0, true) !== 0x46546c67 || header.getUint32(4, true) !== 2 || header.getUint32(8, true) !== bytes.byteLength || header.getUint32(16, true) !== 0x4e4f534a || 20 + jsonLength > bytes.byteLength) throw new Error('Invalid GLB container');
  const gltf = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + jsonLength)));
  if (gltf.asset?.version !== '2.0' || !Array.isArray(gltf.nodes) || !Array.isArray(gltf.meshes) || !gltf.meshes.length) throw new Error('Scene has no glTF meshes');
  const nodes: Record<string, any>[] = gltf.nodes;
  for (const node of nodes) {
    for (const [key, size] of [['matrix', 16], ['translation', 3], ['rotation', 4], ['scale', 3]] as const) {
      const value = node[key];
      if (value !== undefined && (!Array.isArray(value) || value.length !== size || !value.every(Number.isFinite))) throw new Error(`Invalid node ${key}`);
    }
    if (node.matrix && (node.translation || node.rotation || node.scale)) throw new Error('Node mixes matrix and TRS');
    if (node.mesh !== undefined && (!Number.isInteger(node.mesh) || node.mesh < 0 || node.mesh >= gltf.meshes.length)) throw new Error('Invalid node mesh');
  }
  const seen = new Uint8Array(nodes.length), parent = new Int32Array(nodes.length).fill(-1);
  const visit = (index: number) => {
    if (seen[index] === 1) throw new Error('Cyclic scene graph');
    if (seen[index] === 2) return;
    seen[index] = 1;
    const children = nodes[index].children ?? [];
    if (!Array.isArray(children)) throw new Error('Invalid scene children');
    for (const child of children) {
      if (!Number.isInteger(child) || child < 0 || child >= nodes.length) throw new Error('Invalid child index');
      if (parent[child] !== -1) throw new Error('Node has multiple parents');
      parent[child] = index; visit(child);
    }
    seen[index] = 2;
  };
  for (let i = 0; i < nodes.length; i++) if (!seen[i]) visit(i);
  const scene = gltf.scenes?.[gltf.scene ?? 0];
  if (!scene || !Array.isArray(scene.nodes) || !scene.nodes.length || new Set(scene.nodes).size !== scene.nodes.length || scene.nodes.some((root: number) => !Number.isInteger(root) || root < 0 || root >= nodes.length || parent[root] !== -1)) throw new Error('Invalid scene roots');
  for (const buffer of gltf.buffers ?? []) if (buffer.uri && !buffer.uri.startsWith('data:')) throw new Error('External buffer is not portable');
  for (const image of gltf.images ?? []) if (image.uri && !image.uri.startsWith('data:')) throw new Error('External image is not portable');
  const recipes = nodes.map(n => n.extras?.aidcReview).filter(Boolean);
  if (recipes.length !== 1) throw new Error('Expected one actual-camera review recipe');
  const recorded = recipes[0] as ReviewRecipe;
  if (recorded.schema !== 'aidc.review/1' || recorded.units !== 'm' || recorded.axes !== 'glTF-y-up' || (!Object.hasOwn(REVIEW_VIEWS, recorded.view) && recorded.view !== 'project')) throw new Error('Unsupported scene review recipe');
  // Validate through the existing camera contract, retaining the exact exported values.
  if (recorded.view === 'project') {
    if (!recorded.project || recorded.representation !== 'project-hall') throw new Error('Missing project review context');
    projectReviewRecipe(recorded.camera, recorded.output.width, recorded.output.height, recorded.quality, recorded.quality.effectiveDpr, recorded.project);
  } else reviewRecipe(recorded.view, recorded.camera, recorded.output.width, recorded.output.height, recorded.quality, recorded.quality.effectiveDpr);
  return { gltf, review: structuredClone(recorded) };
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
