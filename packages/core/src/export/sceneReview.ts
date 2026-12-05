import { validateNativeAnalysisContext } from './nativeField.ts';
import { validateNativeReflectionVolumes } from './nativeReflections.ts';

export interface ReviewGraphicsOptions {
  preset: 'performance' | 'balanced' | 'presentation';
  resolution: number; adaptive: boolean; detailed: boolean; ao: boolean;
  shadows: 0 | 1024 | 2048 | 4096;
}

export const REVIEW_VIEWS = {
  aisle: { position: [-1.65, 1.7, 0], target: [1.2, 1.45, 0] },
  server: { position: [-.87, 1.60, -.24], target: [-.74, 1.527, -.785] },
  serverRear: { position: [-.58, 1.62, -2.34], target: [-.74, 1.527, -1.725] },
  gpu: { position: [-.85, 1.69, -.07], target: [-.74, 1.54, -.785] },
  tray: { position: [-.9, 3.18, -.08], target: [.1, 2.72, -.57] },
  services: { position: [1.25, 1.65, .3], target: [2.8, 1.1, 2.1] },
  basket: { position: [3.65, 3.18, .3], target: [2.3, 2.72, 1.05] },
} satisfies Record<string, { position: [number, number, number]; target: [number, number, number] }>;
export type ReviewView = keyof typeof REVIEW_VIEWS;
export interface ReviewCamera { position: number[]; target: number[]; up?: number[]; verticalFovDeg: number; nearM?: number; farM?: number }
export interface ProjectReviewContext { id: string; hallId: string; hallName: string; revision: string; bounds: { width: number; depth: number; height: number } }
export interface ReviewRecipe {
  schema: 'aidc.review/1';
  assetRevision: number;
  units: 'm';
  axes: 'glTF-y-up';
  view: ReviewView | 'project';
  camera: ReviewCamera;
  views: Record<string, { position: number[]; target: number[]; up?: number[]; verticalFovDeg?: number }>;
  output: { width: number; height: number };
  quality: ReviewGraphicsOptions & { effectiveDpr: number };
  representation: 'generic-visual-reference' | 'project-hall';
  project?: ProjectReviewContext;
  referenceServer?: {catalogId:string;cooling:'air'|'liquid';units:number;unit:string;nodeHeightM:number;nodesPerRack:number;gpusPerNode:number;inRackCdu?:string};
}

/** Stored in GLB node extras so offline renders can use the actual inspection camera, not a guess. */
export function reviewRecipe(view: ReviewView, camera: ReviewCamera, width: number, height: number, quality: ReviewGraphicsOptions, dpr: number): ReviewRecipe {
  if (![...camera.position, ...camera.target, camera.verticalFovDeg, width, height, dpr].every(Number.isFinite)
    || camera.position.length !== 3 || camera.target.length !== 3 || width < 1 || height < 1 || width > 16384 || height > 16384
    || dpr <= 0 || camera.verticalFovDeg <= 5 || camera.verticalFovDeg >= 140
    || (camera.nearM !== undefined && (!Number.isFinite(camera.nearM) || camera.nearM <= 0))
    || (camera.farM !== undefined && (!Number.isFinite(camera.farM) || camera.farM <= (camera.nearM ?? .02)))
    || (camera.up !== undefined && (camera.up.length !== 3 || !camera.up.every(Number.isFinite) || Math.hypot(...camera.up) < 1e-6))
    || camera.position.every((value, i) => Math.abs(value - camera.target[i]) < 1e-8)) throw new Error('Invalid review camera or output size');
  const direction = camera.target.map((value, i) => value - camera.position[i]), up = camera.up ?? [0, 1, 0];
  if (Math.hypot(...direction) < 1e-4 || Math.hypot(up[1]*direction[2]-up[2]*direction[1], up[2]*direction[0]-up[0]*direction[2], up[0]*direction[1]-up[1]*direction[0]) < 1e-6) throw new Error('Invalid review camera orientation');
  return {
    schema: 'aidc.review/1', assetRevision: 6, units: 'm', axes: 'glTF-y-up', view,
    camera: { ...camera, position: [...camera.position], target: [...camera.target], ...(camera.up ? { up: [...camera.up] } : {}) },
    views: structuredClone(REVIEW_VIEWS), output: { width: Math.round(width), height: Math.round(height) },
    quality: { ...quality, effectiveDpr: dpr }, representation: 'generic-visual-reference',
  };
}

/** Actual project camera, kept distinct from the asset lab's generic reference views. */
export function projectReviewRecipe(camera: ReviewCamera, width: number, height: number, quality: ReviewGraphicsOptions, dpr: number, project: ProjectReviewContext): ReviewRecipe {
  if (![project.id, project.hallId, project.hallName, project.revision].every(value => typeof value === 'string' && value.length > 0)
    || !project.bounds || !(['width', 'depth', 'height'] as const).every(key => Number.isFinite(project.bounds[key]) && project.bounds[key] > 0)) throw new Error('Invalid project review context');
  const base = reviewRecipe('aisle', camera, width, height, quality, dpr);
  return { ...base, view: 'project', representation: 'project-hall', project: structuredClone(project), views: { project: { position: [...camera.position], target: [...camera.target] } } };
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
  if (!recorded.views || typeof recorded.views !== 'object' || Array.isArray(recorded.views) || !Object.keys(recorded.views).length || Object.keys(recorded.views).length > 64) throw new Error('Invalid review viewpoints');
  for (const [name, pose] of Object.entries(recorded.views)) {
    if (name.length > 80 || !pose || typeof pose !== 'object') throw new Error('Invalid review viewpoint');
    reviewRecipe('aisle', { ...recorded.camera, ...pose }, recorded.output.width, recorded.output.height, recorded.quality, recorded.quality.effectiveDpr);
  }
  const analyses = nodes.filter(n => n.extras?.aidcAnalysisContext !== undefined).map(n => n.extras.aidcAnalysisContext);
  if (analyses.length > 1) throw new Error('Multiple native analysis contexts');
  const analysis = analyses.length ? validateNativeAnalysisContext(analyses[0]) : undefined;
  if (analysis && (recorded.view !== 'project' || analysis.projectId !== recorded.project?.id || analysis.hallId !== recorded.project.hallId)) throw new Error('Scene analysis project/hall mismatch');
  const regions = nodes.filter(n => n.extras?.aidcReflectionVolumes !== undefined).map(n => n.extras.aidcReflectionVolumes);
  if (regions.length > 1) throw new Error('Multiple native reflection volumes');
  const reflections = regions.length ? validateNativeReflectionVolumes(regions[0]) : undefined;
  if (reflections && reflections.hallId !== (recorded.project?.hallId ?? null)) throw new Error('Reflection volume hall mismatch');
  return { gltf, review: structuredClone(recorded), analysis, reflections };
}

