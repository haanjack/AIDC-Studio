import type * as THREE from 'three';
import type { EquipmentModel } from './models.ts';

/**
 * How much geometry the cache keeps, in bytes.
 *
 * The reference hall has seven rack models: 59 MB plain and 92 MB detailed, 151 MB for both presets. A hall with more ways of
 * filling a rack has more models (one per placement map), and past this the one shown longest ago is let go.
 */
export const MODEL_CACHE_LIMIT = { bytes: 256 * 1024 * 1024 };

interface Entry {
  model: EquipmentModel;
  bytes: number;
  /** Whether the model's materials are its own, to be disposed with it. */
  ownsMaterials: boolean;
  owner: Map<string, Entry>;
  key: string;
}

/** Per item — another object once the catalog is another — what was built, by what it was built from. */
const scopes = new WeakMap<object, Map<string, Entry>>();
/** Every entry, the one shown longest ago first. */
let order: Entry[] = [];
let held = 0;

/** The geometry a model keeps, in bytes. */
export function modelBytes(model: EquipmentModel): number {
  let bytes = 0;
  const count = (geometry: THREE.BufferGeometry): void => {
    for (const name in geometry.attributes) bytes += geometry.attributes[name]!.array.byteLength;
    if (geometry.index) bytes += geometry.index.array.byteLength;
  };
  for (const part of model.parts) count(part.geometry);
  for (const label of model.labels ?? []) count(label.plane);
  return bytes;
}

function dispose(model: EquipmentModel, ownsMaterials: boolean): void {
  for (const part of model.parts) {
    part.geometry.dispose();
    if (ownsMaterials || model.ownsMaterials) {
      for (const material of Array.isArray(part.material) ? part.material : [part.material]) material.dispose();
    }
  }
  for (const { plane } of model.labels ?? []) plane.dispose();
}

function letGo(entry: Entry): void {
  entry.owner.delete(entry.key);
  held -= entry.bytes;
  dispose(entry.model, entry.ownsMaterials);
}

/**
 * The model kept for `scope` and `key`, when there is one — asked for, not built. Asking counts as showing it: a model a
 * group shows is not the next to go when room has to be made.
 */
export function peekModel(scope: object, key: string): EquipmentModel | undefined {
  const found = scopes.get(scope)?.get(key);
  if (!found) return undefined;
  shown(found);
  return found.model;
}

/** Shown: it moves to the back of the order, and is not the next to go. */
function shown(entry: Entry): void {
  order.splice(order.indexOf(entry), 1);
  order.push(entry);
}

/** How much geometry the cache keeps, in bytes. */
export function modelCacheBytes(): number {
  return held;
}

/**
 * The model `make` builds for `key` under `scope`: the one built before, when there is one.
 *
 * A rack model takes from 40 ms to a third of a second to build, and the view built them again each time it was opened and
 * each time the graphics preset was switched — measured on a desktop, 1.7 s and 2.5 s of long tasks, the page standing still
 * for all of it. Whoever shows a cached model does not dispose it (`shared` is set); the cache does when it has to make room.
 * A model too big for the cache on its own is returned as it was made, to be disposed as before.
 *
 * `key` holds everything the model is built from but the item: for a rack, its placement map, whether it is detailed, the
 * cable colours, blanking. `scope` is the item — another object once the catalog is another, as equipmentModelGroups tells a
 * changed catalog, and the same object across openings of the view.
 */
export function cachedModel<T extends EquipmentModel>(scope: object, key: string, ownsMaterials: boolean, make: () => T): T {
  const entries = scopes.get(scope);
  const found = entries?.get(key);
  if (found) {
    shown(found);
    return found.model as T;
  }
  const model = make();
  const bytes = modelBytes(model);
  if (bytes > MODEL_CACHE_LIMIT.bytes) return model;
  model.shared = true;
  const owner = entries ?? new Map<string, Entry>();
  scopes.set(scope, owner);
  const entry: Entry = { model, bytes, ownsMaterials, owner, key };
  owner.set(key, entry);
  order.push(entry);
  held += bytes;
  // The model just made is the last: it stays, whatever has to go for it.
  for (let oldest = order[0]; held > MODEL_CACHE_LIMIT.bytes && oldest !== entry; oldest = order[0]) {
    order.shift();
    letGo(oldest);
  }
  return model;
}

/** Lets every cached model go: after a test, or when nothing will show them again. */
export function clearModelCache(): void {
  for (const entry of order) letGo(entry);
  order = [];
  if (held !== 0) throw new Error('The model cache lost count of what it keeps.');
}
