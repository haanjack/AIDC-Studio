import {afterEach, describe, expect, it, vi} from 'vitest';
import * as THREE from 'three';
import {analyzeProject, createReferenceProject, findCatalogItem} from '@aidc/core';
import {MODEL_CACHE_LIMIT, cachedModel, clearModelCache, modelBytes, modelCacheBytes} from '../../web/src/viewer/modelCache.ts';
import type {EquipmentModel} from '../../web/src/viewer/models.ts';
import {equipmentModelGroups} from '../../web/src/viewer/equipmentModelGroups.ts';
import {rackDetailModel} from '../../web/src/viewer/rackDetailModel.ts';

// A model of a given size: one part whose position attribute is that many bytes, a material, and what becomes of them.
function modelOf(bytes: number, options: { labels?: boolean; ownsMaterials?: boolean } = {}): EquipmentModel & { geometry: THREE.BufferGeometry; material: THREE.Material } {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(bytes / 4), 3));
  const material = new THREE.MeshStandardMaterial();
  const model: EquipmentModel = { parts: [{ geometry, material, tint: false, castShadow: false }], source: 'procedural', dims: { w: 1, d: 1, h: 1 }, ownsMaterials: options.ownsMaterials };
  if (options.labels) model.labels = [{ text: 'RACK 01', plane: new THREE.PlaneGeometry(.1, .02) }];
  return Object.assign(model, { geometry, material });
}
/** Who was disposed: the watchers are put on everything the model keeps. */
function watched(model: ReturnType<typeof modelOf>) {
  const disposed = { geometry: vi.spyOn(model.geometry, 'dispose'), material: vi.spyOn(model.material, 'dispose'), label: model.labels?.[0] ? vi.spyOn(model.labels[0].plane, 'dispose') : null };
  return () => [disposed.geometry.mock.calls.length > 0, disposed.material.mock.calls.length > 0, !!disposed.label?.mock.calls.length] as [geometry: boolean, material: boolean, label: boolean];
}
const budget = MODEL_CACHE_LIMIT.bytes;
afterEach(() => { clearModelCache(); MODEL_CACHE_LIMIT.bytes = budget; vi.restoreAllMocks(); });

describe('the model cache', () => {
  it('gives the model built before for the same catalog and the same key, and has it built only once', () => {
    const catalog = {}, make = vi.fn(() => modelOf(400));
    const first = cachedModel(catalog, 'rack A | detailed', true, make);
    expect(cachedModel(catalog, 'rack A | detailed', true, make)).toBe(first);
    expect(make).toHaveBeenCalledTimes(1);
    expect(first.shared).toBe(true);                    // whoever shows it does not dispose it: the cache does
    expect(modelCacheBytes()).toBe(modelBytes(first));
  });

  it('keeps apart what was built from different things: detailed or not, other cable colours, another catalog', () => {
    const catalog = {}, other = {}, make = vi.fn(() => modelOf(400));
    const plain = cachedModel(catalog, 'rack A | false | blue', true, make);
    const detailed = cachedModel(catalog, 'rack A | true | blue', true, make);
    const recoloured = cachedModel(catalog, 'rack A | false | green', true, make);
    const elsewhere = cachedModel(other, 'rack A | false | blue', true, make);
    expect(new Set([plain, detailed, recoloured, elsewhere]).size).toBe(4);
    expect(cachedModel(catalog, 'rack A | true | blue', true, make)).toBe(detailed);
    expect(make).toHaveBeenCalledTimes(4);
  });

  it('past its budget it lets go of what was shown longest ago, disposing it; the model just made stays', () => {
    MODEL_CACHE_LIMIT.bytes = 300;
    const catalog = {};
    const a = modelOf(100), b = modelOf(152);
    const goneA = watched(a), goneB = watched(b);
    cachedModel(catalog, 'A', true, () => a);
    cachedModel(catalog, 'B', true, () => b);
    expect(modelCacheBytes()).toBe(252);
    const c = cachedModel(catalog, 'C', true, () => modelOf(200));
    expect(modelCacheBytes()).toBe(200);
    expect([goneA(), goneB()]).toEqual([[true, true, false], [true, true, false]]);
    expect(cachedModel(catalog, 'C', true, () => { throw new Error('built again'); })).toBe(c);
    // everything else goes for one model: it is alone, but it is there
    const goneC = watched(c);
    const d = cachedModel(catalog, 'D', true, () => modelOf(248));
    expect(modelCacheBytes()).toBe(248);
    expect(goneC()[0]).toBe(true);
    expect(cachedModel(catalog, 'D', true, () => { throw new Error('built again'); })).toBe(d);
  });

  it('a model shown again is not the one to go', () => {
    MODEL_CACHE_LIMIT.bytes = 300;
    const catalog = {};
    const a = modelOf(100), b = modelOf(152);
    const goneA = watched(a), goneB = watched(b);
    cachedModel(catalog, 'A', true, () => a);
    cachedModel(catalog, 'B', true, () => b);
    cachedModel(catalog, 'A', true, () => { throw new Error('built again'); });
    cachedModel(catalog, 'C', true, () => modelOf(200));
    expect([goneA()[0], goneB()[0]]).toEqual([false, true]);
  });

  it('lets go of a model with its caption plates, and of its materials only when they are its own', () => {
    MODEL_CACHE_LIMIT.bytes = 300;
    const catalog = {};
    const own = modelOf(60, { labels: true });     // with its caption plate: about 210 bytes in all
    const shared = Object.assign(modelOf(60), { ownsMaterials: false });
    const goneOwn = watched(own), goneShared = watched(shared);
    // the caption plate is geometry too: it is in what the model keeps
    expect(modelBytes(own)).toBeGreaterThan(60 + 100);
    expect(modelBytes(modelOf(60))).toBe(60);
    cachedModel(catalog, 'rack', true, () => own);
    cachedModel(catalog, 'service', false, () => shared);
    cachedModel(catalog, 'next', true, () => modelOf(200));
    expect(goneOwn()).toEqual([true, true, true]);
    expect(goneShared()[0]).toBe(false);
    cachedModel(catalog, 'next but one', true, () => modelOf(100));
    // the service model's materials are not its own: they stay
    expect(goneShared()).toEqual([true, false, false]);
  });

  it("a model too big for the cache on its own is given as it was made, to be disposed by whoever shows it", () => {
    MODEL_CACHE_LIMIT.bytes = 500;
    const catalog = {}, make = vi.fn(() => modelOf(600));
    const model = cachedModel(catalog, 'huge', true, make);
    expect(model.shared).toBeUndefined();
    expect(modelCacheBytes()).toBe(0);
    expect(cachedModel(catalog, 'huge', true, make)).not.toBe(model);
    expect(make).toHaveBeenCalledTimes(2);
  });

  it('clearModelCache lets everything go', () => {
    const catalog = {};
    const a = modelOf(100), b = modelOf(100);
    const goneA = watched(a), goneB = watched(b);
    cachedModel(catalog, 'A', true, () => a);
    cachedModel(catalog, 'B', true, () => b);
    clearModelCache();
    expect(modelCacheBytes()).toBe(0);
    expect([goneA()[0], goneB()[0]]).toEqual([true, true]);
    // the catalog's models are gone from its book too: asking again builds again
    const make = vi.fn(() => modelOf(100));
    cachedModel(catalog, 'A', true, make);
    expect(make).toHaveBeenCalledTimes(1);
  });

  it('a rack of the reference hall: built once for a placement and a preset, the same model after', () => {
    const project = createReferenceProject({ pods: 1, racksPerRow: 1, calibrate: false }).project;
    const [group] = equipmentModelGroups(project.equipment, analyzeProject(project), undefined, false).filter((g) => g.rackMap);
    if (!group.rackMap) throw new Error('the reference hall has a rack with a placement map');
    const catalog = {}, colours = 'blue,orange';
    const key = (detailed: boolean) => `${group.key}|${detailed}|${colours}`;
    const build = vi.fn(() => rackDetailModel(group.item, group.rackMap!, findCatalogItem, true));
    const first = cachedModel(catalog, key(true), true, build);
    expect(cachedModel(catalog, key(true), true, build)).toBe(first);
    expect(build).toHaveBeenCalledTimes(1);
    expect(modelBytes(first)).toBeGreaterThan(1024 * 1024);
    // the other preset is another model
    const plain = vi.fn(() => rackDetailModel(group.item, group.rackMap!, findCatalogItem, false));
    expect(cachedModel(catalog, key(false), true, plain)).not.toBe(first);
    expect(plain).toHaveBeenCalledTimes(1);
  });
});
