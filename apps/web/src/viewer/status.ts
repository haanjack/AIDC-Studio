/** Lightweight runtime probe (also exposed on window for scripted screenshots). */
export const viewerStatus = {
  active: false,
  suspended:false,
  suspendReason:'',
  frames: 0,
  fps: 0,
  dpr: 1,
  quality: 'balanced',
  glbPending: 0,
  glbLoaded: 0,
  usdPending: 0,
  usdLoaded: 0,
  drawCalls: 0,
  triangles: 0,
  renderer: '',
  glError: 0,
  contextLost: false,
  contextRestores: 0,
  postfx: true,
  ao: true,
  fxLevel: 0,
  layerRenders: 0,
  frameBuilds: 0,
  flowCount: 0,
  flowElapsed: 0,
  hoverChanges: 0,
  /** Why the last frame held was held (see programGate.ts): 'gpu' | 'links' | null, and how many frames each held. */
  hold: null as 'gpu' | 'links' | null,
  holds: { gpu: 0, links: 0 },
  gpuFrameMs: 0,
};

declare global {
  interface Window {
    __viewerStatus?: typeof viewerStatus;
    /** debug switches: { postfx?: boolean; ao?: boolean } */
    __AIDC_VIEWER_FLAGS?: { postfx?: boolean; ao?: boolean; nanGuard?: boolean; aoHalfRes?: boolean; autoFallback?: boolean; tooltip?: boolean; controls?: boolean };
  }
}

if (typeof window !== 'undefined') window.__viewerStatus = viewerStatus;
