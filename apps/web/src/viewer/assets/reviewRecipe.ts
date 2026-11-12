import type { GraphicsOptions } from '../../app/graphics.ts';

export const REVIEW_VIEWS = {
  aisle: { position: [-2.8, 1.65, -4.2], target: [0, 1.3, -.1] },
  server: { position: [-.85, 1.5, -1.35], target: [-.36, 1.25, -.55] },
  tray: { position: [-.7, 3.5, -2.2], target: [0, 2.72, -.3] },
  services: { position: [3.6, 1.65, -3.3], target: [2.8, 1.1, 0] },
  basket: { position: [3.6, 3.6, -1.6], target: [2.4, 2.75, .1] },
} satisfies Record<string, { position: [number, number, number]; target: [number, number, number] }>;
export type ReviewView = keyof typeof REVIEW_VIEWS;
export interface ReviewCamera { position: number[]; target: number[]; verticalFovDeg: number }
export interface ReviewRecipe {
  schema: 'aidc.review/1';
  assetRevision: number;
  units: 'm';
  axes: 'glTF-y-up';
  view: ReviewView;
  camera: ReviewCamera;
  views: typeof REVIEW_VIEWS;
  output: { width: number; height: number };
  quality: GraphicsOptions & { effectiveDpr: number };
  representation: 'generic-visual-reference';
}

/** Stored in GLB node extras so offline renders can use the actual inspection camera, not a guess. */
export function reviewRecipe(view: ReviewView, camera: ReviewCamera, width: number, height: number, quality: GraphicsOptions, dpr: number): ReviewRecipe {
  if (![...camera.position, ...camera.target, camera.verticalFovDeg, width, height, dpr].every(Number.isFinite)
    || camera.position.length !== 3 || camera.target.length !== 3 || width < 1 || height < 1 || width > 16384 || height > 16384
    || dpr <= 0 || camera.verticalFovDeg <= 5 || camera.verticalFovDeg >= 140
    || camera.position.every((value, i) => Math.abs(value - camera.target[i]) < 1e-8)) throw new Error('Invalid review camera or output size');
  return {
    schema: 'aidc.review/1', assetRevision: 2, units: 'm', axes: 'glTF-y-up', view,
    camera: { position: [...camera.position], target: [...camera.target], verticalFovDeg: camera.verticalFovDeg },
    views: structuredClone(REVIEW_VIEWS), output: { width: Math.round(width), height: Math.round(height) },
    quality: { ...quality, effectiveDpr: dpr }, representation: 'generic-visual-reference',
  };
}
