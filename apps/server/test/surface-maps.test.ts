import {afterEach, describe, expect, it, vi} from 'vitest';
import * as THREE from 'three';
import {acceptSurfaceMaps, industrialMaterial, SURFACE_KINDS, surfaceMaps, surfaceMapsData, surfaceMapsHeld} from '../../web/src/viewer/assets/surfaceMaps.ts';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function finishMetrics(size: 512 | 1024) {
  const maps = surfaceMaps('brushed', size);
  const normal = (maps.normal.image as {data: Uint8Array}).data;
  const roughness = (maps.roughness.image as {data: Uint8Array}).data;
  let normalEnergy = 0, rowEnergy = 0, slopeEnergy = 0, roughX = 0, roughY = 0, seamX = 0, seamY = 0;
  for (let y = 0; y < size; y++) {
    let row = 0;
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4, nx = normal[i] - 127.5, ny = normal[i + 1] - 127.5;
      row += ny; normalEnergy += ny * ny; slopeEnergy += nx * nx + ny * ny;
      roughX += (roughness[i + 1] - roughness[(y * size + (x + 1) % size) * 4 + 1]) ** 2;
      roughY += (roughness[i + 1] - roughness[(((y + 1) % size) * size + x) * 4 + 1]) ** 2;
    }
    rowEnergy += (row / size) ** 2;
    seamX += (roughness[y * size * 4 + 1] - roughness[(y * size + size - 1) * 4 + 1]) ** 2;
    seamY += (roughness[y * 4 + 1] - roughness[((size - 1) * size + y) * 4 + 1]) ** 2;
  }
  return {maps, normal, roughness, coherentRows: rowEnergy * size / normalEnergy,
    slopeRms: Math.sqrt(slopeEnergy / (size * size)) / 127.5,
    directionality: roughY / roughX, seamX: seamX * size / roughX, seamY: seamY * size / roughY};
}

describe('portable brushed-metal finish', () => {
  it.each([512, 1024] as const)('avoids full-width scanlines and a hard repeat seam at %i pixels', size => {
    const metrics = finishMetrics(size);
    // A coherent sine stripe has almost all its energy in row means. Realistic
    // irregular marks vary along the row while retaining a preferred direction.
    expect(metrics.coherentRows).toBeLessThan(.15);
    expect(metrics.directionality).toBeGreaterThan(4);
    expect(metrics.seamX).toBeLessThan(2.5); expect(metrics.seamY).toBeLessThan(2.5);
    for (let i = 0; i < metrics.roughness.length; i += 4) {
      if (metrics.roughness[i] !== 255 || metrics.roughness[i + 2] !== 255 || metrics.roughness[i + 3] !== 255) throw new Error('Non-portable ORM channels');
      if (metrics.normal[i + 2] < 250 || metrics.normal[i + 3] !== 255) throw new Error('Invalid shallow tangent normal');
    }
    expect(metrics.maps.normal.colorSpace).toBe(THREE.NoColorSpace);
    expect(metrics.maps.roughness.colorSpace).toBe(THREE.NoColorSpace);
  });

  it('retains physical normal strength when changing texture resolution', () => {
    const low = finishMetrics(512), high = finishMetrics(1024);
    expect(low.slopeRms / high.slopeRms).toBeGreaterThan(.85);
    expect(low.slopeRms / high.slopeRms).toBeLessThan(1.15);
    const material = industrialMaterial('brushed', '#9da8b0', .65);
    expect(material.normalScale.toArray()).toEqual([1, 1]);
    expect(material.roughnessMap).toBe(material.metalnessMap);
    material.dispose();
  });
});

describe('surface maps made in the background', () => {
  const pixels = (maps: ReturnType<typeof surfaceMaps>) => [(maps.normal.image as {data: Uint8Array}).data, (maps.roughness.image as {data: Uint8Array}).data];

  it('the pixels made for the worker are the pixels the view makes for itself, for every kind', () => {
    for (const kind of SURFACE_KINDS) {
      expect(pixels(surfaceMaps(kind, 512))).toEqual([surfaceMapsData(kind, 512).normal, surfaceMapsData(kind, 512).roughness]);
    }
  });

  it('and they are told apart by what they are: the one is packed ORM (red, blue and alpha full), the other has its up in blue', () => {
    for (const kind of SURFACE_KINDS) {
      const { normal, roughness } = surfaceMapsData(kind, 512);
      for (let i = 0; i < roughness.length; i += 16) {
        if (roughness[i] !== 255 || roughness[i + 2] !== 255 || roughness[i + 3] !== 255) throw new Error(kind + ': the roughness map is not packed ORM');
        // the normal's blue is its up: high throughout, where the roughness map's red is full and its blue is full
        if (normal[i + 2] < 200 || normal[i + 3] !== 255) throw new Error(kind + ': the normal map has no up in blue');
      }
    }
    const brushed = surfaceMapsData('brushed', 512);
    if (!brushed.normal.some((value, i) => i % 4 === 0 && value !== 255)) throw new Error('the normal map\'s red is full: it is the roughness map');
  });

  it('maps handed over from the background are shown as they came, and not made again', () => {
    const made = surfaceMapsData('epoxy', 1024);
    expect(surfaceMapsHeld()).toBe(0);
    expect(acceptSurfaceMaps('epoxy', 1024, made)).toBe(true);
    expect(surfaceMapsHeld()).toBe(1);
    expect(pixels(surfaceMaps('epoxy', 1024))).toEqual([made.normal, made.roughness]);
    // (in Node the texture keeps the very arrays: nothing was copied or made)
    expect((surfaceMaps('epoxy', 1024).normal.image as {data: Uint8Array}).data).toBe(made.normal);
    // taken: their pixels are not held any more
    expect(surfaceMapsHeld()).toBe(0);
  });

  it("a kind made already is not replaced, and no pixels are held for nothing", () => {
    expect(acceptSurfaceMaps('epoxy', 1024, surfaceMapsData('galvanized', 1024))).toBe(false);
    expect(surfaceMapsHeld()).toBe(0);
    expect((surfaceMaps('epoxy', 1024).normal.image as {data: Uint8Array}).data).toEqual(surfaceMapsData('epoxy', 1024).normal);
  });

  it('the worker is asked for every kind; what it hands over is kept; the worker is let go once it is done', async () => {
    vi.stubGlobal('document', {});          // "in a page"
    class FakeWorker {
      static last: FakeWorker;
      posted: {kind: string; resolution: number}[] = [];
      onmessage: ((event: {data: unknown}) => void) | null = null;
      onerror: (() => void) | null = null;
      terminated = false;
      constructor(public url: URL, public options: unknown) { FakeWorker.last = this; }
      postMessage(message: {kind: string; resolution: number}) { this.posted.push(message); }
      terminate() { this.terminated = true; }
    }
    vi.stubGlobal('Worker', FakeWorker);
    const {warmSurfaceMaps} = await import('../../web/src/viewer/assets/surfaceMapsWarmup.ts');
    const warmed = warmSurfaceMaps();
    expect(warmSurfaceMaps()).toBe(warmed);          // once per page
    // every kind there is, at the one resolution the view uses
    expect([...new Set(FakeWorker.last.posted.map(message => message.resolution))]).toEqual([1024]);
    expect(FakeWorker.last.posted.map(message => message.kind)).toEqual(['powder', 'brushed', 'galvanized', 'epoxy', 'ribbed-rubber', 'cable-jacket']);
    expect(String(FakeWorker.last.url)).toMatch(/workers\/surfaceMaps\.worker\.ts$/);
    // the worker's answers, one per kind, the last one after the others
    let settled = false;
    void warmed.then(() => { settled = true; });
    for (const [i, message] of FakeWorker.last.posted.entries()) {
      const data = surfaceMapsData(message.kind as 'powder', 1024);
      FakeWorker.last.onmessage!({data: {...message, ...data}});
      if (i < FakeWorker.last.posted.length - 1) expect(FakeWorker.last.terminated).toBe(false);
      // done only with the last of them
      await Promise.resolve();
      expect(settled).toBe(i === FakeWorker.last.posted.length - 1);
    }
    await warmed;
    expect(FakeWorker.last.terminated).toBe(true);
    vi.unstubAllGlobals();                          // back in Node: the view takes the maps as textures
    expect(pixels(surfaceMaps('galvanized', 1024))).toEqual([surfaceMapsData('galvanized', 1024).normal, surfaceMapsData('galvanized', 1024).roughness]);
  });

  it('a worker that fails is let go, and the view is left to make the maps itself', async () => {
    vi.stubGlobal('document', {});
    class Broken {
      static last: Broken;
      onmessage: ((event: {data: unknown}) => void) | null = null;
      onerror: (() => void) | null = null;
      terminated = false;
      constructor(_url: URL, _options: unknown) { Broken.last = this; }
      postMessage() {}
      terminate() { this.terminated = true; }
    }
    vi.stubGlobal('Worker', Broken);
    vi.resetModules();
    const {warmSurfaceMaps} = await import('../../web/src/viewer/assets/surfaceMapsWarmup.ts');
    const warmed = warmSurfaceMaps();
    // the worker dies while at it
    expect(Broken.last.terminated).toBe(false);
    Broken.last.onerror!();
    await warmed;
    expect(Broken.last.terminated).toBe(true);
    vi.unstubAllGlobals();
    const {surfaceMaps: fresh} = await import('../../web/src/viewer/assets/surfaceMaps.ts');
    expect(pixels(fresh('cable-jacket', 512))).toEqual([surfaceMapsData('cable-jacket', 512).normal, surfaceMapsData('cable-jacket', 512).roughness]);
  });

  it('with no page to run in there is nothing to warm, no worker is started, and nothing waits', async () => {
    const started = vi.fn();
    vi.stubGlobal('Worker', class { constructor() { started(); } });
    vi.resetModules();
    const {warmSurfaceMaps} = await import('../../web/src/viewer/assets/surfaceMapsWarmup.ts');
    await warmSurfaceMaps();
    expect(started).not.toHaveBeenCalled();
  });

  it('a kind the worker could not make is made by the view, and not taken from an answer without pixels', async () => {
    vi.stubGlobal('document', {});
    let worker: FakeReplying | undefined;
    class FakeReplying {
      posted: {kind: string; resolution: number}[] = [];
      onmessage: ((event: {data: unknown}) => void) | null = null;
      onerror: (() => void) | null = null;
      constructor() { worker = this; }
      postMessage(message: {kind: string; resolution: number}) { this.posted.push(message); }
      terminate() {}
    }
    vi.stubGlobal('Worker', FakeReplying);
    vi.resetModules();
    const maps = await import('../../web/src/viewer/assets/surfaceMaps.ts');
    const {warmSurfaceMaps} = await import('../../web/src/viewer/assets/surfaceMapsWarmup.ts');
    const warmed = warmSurfaceMaps();
    for (const [i, message] of worker!.posted.entries()) {
      // the third kind comes back with an error and no pixels
      const answer = i === 2 ? { error: 'out of memory' } : maps.surfaceMapsData(message.kind as 'powder', 1024);
      worker!.onmessage!({ data: { ...message, ...answer } });
    }
    await warmed;
    vi.unstubAllGlobals();
    expect(worker!.posted[2].kind).toBe('galvanized');
    expect(maps.surfaceMapsHeld()).toBe(5);          // the five the worker made
    expect(pixels(maps.surfaceMaps('galvanized', 1024))).toEqual([maps.surfaceMapsData('galvanized', 1024).normal, maps.surfaceMapsData('galvanized', 1024).roughness]);
    expect(maps.surfaceMapsHeld()).toBe(5);
  });
});

describe('a worker that cannot be started', () => {
  it('the warm-up resolves: the view makes the maps itself, and nothing waits', async () => {
    vi.stubGlobal('document', {});
    vi.stubGlobal('Worker', class { constructor() { throw new Error('no workers here'); } });
    vi.resetModules();
    const {warmSurfaceMaps} = await import('../../web/src/viewer/assets/surfaceMapsWarmup.ts');
    await Promise.race([warmSurfaceMaps(), new Promise((_, reject) => setTimeout(() => reject(new Error('the warm-up waited')), 2000))]);
  });
});
