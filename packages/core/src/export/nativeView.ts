import type { ProjectReviewContext } from './sceneReview.ts';
import type { NativeAnalysisContext } from './nativeField.ts';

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
  analysis?: NativeAnalysisContext;
  field?: {
    phase: 'loading' | 'ready';
    sha256: string;
    inputSha256: string;
    caseKind: NativeAnalysisContext['caseKind'];
    converged: boolean;
    execution?: string;
    count?: number;
  };
}
