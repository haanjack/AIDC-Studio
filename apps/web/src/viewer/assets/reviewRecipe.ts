import type { GraphicsOptions } from '../../app/graphics.ts';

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
  views: Record<string, { position: number[]; target: number[] }>;
  output: { width: number; height: number };
  quality: GraphicsOptions & { effectiveDpr: number };
  representation: 'generic-visual-reference' | 'project-hall';
  project?: ProjectReviewContext;
  referenceServer?: {catalogId:string;cooling:'air'|'liquid';units:number;unit:string;nodeHeightM:number;nodesPerRack:number;gpusPerNode:number};
}

/** Stored in GLB node extras so offline renders can use the actual inspection camera, not a guess. */
export function reviewRecipe(view: ReviewView, camera: ReviewCamera, width: number, height: number, quality: GraphicsOptions, dpr: number): ReviewRecipe {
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
export function projectReviewRecipe(camera: ReviewCamera, width: number, height: number, quality: GraphicsOptions, dpr: number, project: ProjectReviewContext): ReviewRecipe {
  if (![project.id, project.hallId, project.hallName, project.revision].every(value => typeof value === 'string' && value.length > 0)
    || !project.bounds || !(['width', 'depth', 'height'] as const).every(key => Number.isFinite(project.bounds[key]) && project.bounds[key] > 0)) throw new Error('Invalid project review context');
  const base = reviewRecipe('aisle', camera, width, height, quality, dpr);
  return { ...base, view: 'project', representation: 'project-hall', project: structuredClone(project), views: { project: { position: [...camera.position], target: [...camera.target] } } };
}
