import { acceptSurfaceMaps, SURFACE_KINDS, type SurfaceKind } from './surfaceMaps.ts';

type Answer = { kind: SurfaceKind; resolution: 512 | 1024; normal?: Uint8Array; roughness?: Uint8Array; error?: string };

let warming: Promise<void> | null = null;

/**
 * Has the 3D view's surface maps made in the background, once per page, so that the view does not make them when it first
 * draws with a kind: that held the page for 0.25–1.0 s per kind (measured on a desktop, at the first switch to the
 * presentation preset). A worker runs the view's own generator for every kind and hands the pixels over; `surfaceMaps` takes
 * them from there, and makes them itself only for a kind the worker has not finished — the view was opened first, or the
 * worker failed. Resolves when the worker is done, or when there is none to be had.
 */
export function warmSurfaceMaps(): Promise<void> {
  if (warming) return warming;
  warming = new Promise<void>((resolve) => {
    if (typeof Worker === 'undefined' || typeof document === 'undefined') {   // not in a page: nothing to warm
      resolve();
      return;
    }
    let worker: Worker;
    try {
      worker = new Worker(new URL('../../workers/surfaceMaps.worker.ts', import.meta.url), { type: 'module' });
    } catch {
      resolve();
      return;
    }
    let left = SURFACE_KINDS.length;
    const done = (): void => {
      worker.terminate();
      resolve();
    };
    worker.onmessage = (event: MessageEvent<Answer>) => {
      const { kind, resolution, normal, roughness, error } = event.data;
      // An answer without pixels is not a map.
      if (!error && normal && roughness) acceptSurfaceMaps(kind, resolution, { normal, roughness });
      if (--left === 0) done();
    };
    // A worker that fails is no reason to make nothing: what it did not make, the view makes itself.
    worker.onerror = () => done();
    for (const kind of SURFACE_KINDS) worker.postMessage({ kind, resolution: 1024 });
  });
  return warming;
}
