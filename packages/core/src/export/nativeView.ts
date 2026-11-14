import type { ProjectReviewContext } from './sceneReview.ts';

export interface NativeViewSession {
  id: string;
  phase: 'starting' | 'ready' | 'stale' | 'closing' | 'closed' | 'error';
  sourceSha256: string;
  project: ProjectReviewContext;
  startedAt: string;
  quality: 'normal' | 'high';
  renderScale: number;
  readyAt?: string;
  adapter?: string;
  renderer?: string;
  error?: string;
}
