import type { View2DFrame } from '../view2d/viewXform.ts';

/** Session-only workspace state. It never changes or travels with project design data. */
let generation = 0;
export interface RackInspectionView {
  equipmentId: string;
  face: 'front' | 'rear';
  autoFrame: boolean;
}
export const hallCameraViews = new Map<string, {
  position: [number, number, number];
  target: [number, number, number];
  fov?: number;
  inspection?: RackInspectionView;
}>();
export const hallPlanFrames = new Map<string, View2DFrame>();
export const hallAutoFrames = new Map<string, import('@aidc/core').Rect | null>();
export const hallViewKey = (projectId: string, hallId: string) => `${generation}:${projectId}:${hallId}`;

export function resetHallViewCache() {
  generation += 1;
  hallCameraViews.clear();
  hallPlanFrames.clear();
  hallAutoFrames.clear();
}
