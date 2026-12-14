// Which equipment models the viewer may request (neutralization N1a, LICENSE-AUDIT R-1.2).
//
// The viewer only fetches generated models and credited reference exteriors listed in /assets/manifest.json.
// A catalog item whose model is not listed — including every
// item when the manifest itself is missing — keeps its procedural model, without a network request (no 404 noise).
// Pure module (no three.js) so apps/server/test can exercise it.
import { allowedModelFiles, type AssetManifest } from '@aidc/core';

type Fetcher = (url: string) => Promise<{ ok: boolean; json(): Promise<unknown> }>;

let index: Promise<Set<string>> | null = null;

/** Load (once) the allowed GLB and close-range USD names from the asset manifest. */
export function loadModelIndex(url = '/assets/manifest.json', fetcher: Fetcher = (u) => fetch(u)): Promise<Set<string>> {
  if (index) return index;
  const request = (async () => {
    try {
      const res = await fetcher(url);
      if (res.ok) return allowedModelFiles((await res.json()) as AssetManifest, { reference: true, nearUsd: true });
    } catch {
      // A temporary fetch or decode failure must not hide assets for the rest of the session.
    }
    return null;
  })();
  const pending = request.then(files => {
    if (!files && index === pending) index = null;
    return files ?? new Set<string>();
  });
  index = pending;
  return pending;
}

/** Replace the cached index (tests, harness); `null` forces a reload on the next lookup. */
export function setModelIndex(files: Iterable<string> | null): void {
  index = files ? Promise.resolve(new Set(files)) : null;
}

/** GLB file name of a model URL (`/assets/models/x.glb?v=1` → `x.glb`). */
export function modelFileOf(url: string): string {
  const path = url.split(/[?#]/)[0];
  return decodeURIComponent(path.slice(path.lastIndexOf('/') + 1));
}

/** True when the model URL points at a manifest-listed redistributable model. */
export async function isModelAllowed(url: string, fetcher?: Fetcher): Promise<boolean> {
  const files = await loadModelIndex(undefined, fetcher);
  // A file of the models directory by its name. A path that climbs out of the directory is not one, whatever it ends in:
  // /assets/models/../../api/x.glb was allowed, its name after the last slash being a listed model's.
  const path = url.split(/[?#]/)[0];
  if (!/^(?:https?:\/\/[^/]+)?\/assets\/models\/[^/]+$/.test(path) || /%2e|%2f|%5c|\\/i.test(path)) return false;
  return files.has(modelFileOf(url));
}
