import { expect, it } from 'vitest';
import { inspectSceneGlb, sceneHandoff, type ReferenceRequest } from '../../web/src/viewer/assets/sceneHandoff.ts';
import { projectReviewRecipe, reviewRecipe } from '../../web/src/viewer/assets/reviewRecipe.ts';
import { GRAPHICS_PRESETS } from '../../web/src/app/graphics.ts';
import { referenceReflections } from '../../web/src/viewer/assets/referenceAisle.ts';

function fixture(edit: (gltf: any) => void = () => {}) {
  const recipe = reviewRecipe('aisle', { position: [1, 2, 3], target: [0, 1, 0], verticalFovDeg: 46 }, 1200, 800, GRAPHICS_PRESETS.presentation, 1.5);
  const gltf: any = { asset: { version: '2.0' }, scenes: [{ nodes: [0] }], scene: 0, nodes: [{ name: 'root', children: [1], extras: { aidcReview: recipe } }, { name: 'part', translation: [1, 2, 3], mesh: 0 }], meshes: [{ primitives: [] }], materials: [{}], images: [] };
  edit(gltf);
  const text = JSON.stringify(gltf), body = new TextEncoder().encode(text + ' '.repeat((4 - text.length % 4) % 4));
  const bytes = new Uint8Array(20 + body.length), header = new DataView(bytes.buffer);
  header.setUint32(0, 0x46546c67, true); header.setUint32(4, 2, true); header.setUint32(8, bytes.length, true); header.setUint32(12, body.length, true); header.setUint32(16, 0x4e4f534a, true); bytes.set(body, 20);
  return bytes;
}
const reference: ReferenceRequest = { video: 'Odve87ieiYE', requestedStartSeconds: 62, notes: 'Tray comparison pending actual frame inspection' };

it('binds optional local reflection regions to the same hall and rejects malformed or repeated contexts',()=>{
  expect(inspectSceneGlb(fixture(g=>{g.nodes[0].extras.aidcReflectionVolumes=referenceReflections(1.068);})).reflections?.volumes).toHaveLength(3);
  for(const edit of [
    (g:any)=>g.nodes[0].extras.aidcReflectionVolumes.hallId='another-hall',
    (g:any)=>g.nodes[0].extras.aidcReflectionVolumes.volumes[0].capture=[500,1,0],
    (g:any)=>g.nodes[1].extras={aidcReflectionVolumes:g.nodes[0].extras.aidcReflectionVolumes},
  ])expect(()=>inspectSceneGlb(fixture(g=>{g.nodes[0].extras.aidcReflectionVolumes=referenceReflections(1.068);edit(g);}))).toThrow();
});

it('binds the exact scene bytes, camera and requested reference without claiming runtime or visual acceptance', async () => {
  const bytes = fixture(), manifest = await sceneHandoff(bytes, reference);
  expect(manifest.scene.sha256).toMatch(/^[a-f0-9]{64}$/); expect(manifest.scene.byteLength).toBe(bytes.length);
  expect(manifest.review.camera.position).toEqual([1, 2, 3]); expect(manifest.image).toEqual({ file: 'browser.png', width: 1200, height: 800 });
  expect(manifest.reference).toMatchObject({ requestedStartSeconds: 62, actualVideoTimeSeconds: null, frameVerified: false });
  expect(manifest.acceptance).toEqual({ runtimeImport: 'pending', visualEquivalence: 'not-established' });
  const changed = fixture(g => { g.nodes[1].translation[0] = 5; });
  expect((await sceneHandoff(changed, null)).scene.sha256).not.toBe(manifest.scene.sha256);
});

it('rejects invalid, cyclic, multiply parented and externally dependent scene graphs', () => {
  const bad = [
    (g: any) => { g.nodes[1].children = [0]; },
    (g: any) => { g.nodes[0].children = [1, 1]; },
    (g: any) => { g.nodes[0].children = [999]; },
    (g: any) => { g.scenes[0].nodes = [1]; },
    (g: any) => { g.nodes[1].matrix = Array(16).fill(0); },
    (g: any) => { g.nodes[1].translation = [1, 2]; },
    (g: any) => { g.images = [{ uri: 'https://example.invalid/private.png' }]; },
    (g: any) => { g.buffers = [{ uri: 'missing.bin' }]; },
    (g: any) => { delete g.nodes[0].extras; },
  ];
  for (const edit of bad) expect(() => inspectSceneGlb(fixture(edit))).toThrow();
  const bytes = fixture(); new DataView(bytes.buffer).setUint32(8, 2, true);
  expect(() => inspectSceneGlb(bytes)).toThrow();
});

it('limits reference IDs and requested timestamps', async () => {
  await expect(sceneHandoff(fixture(), { ...reference, requestedStartSeconds: NaN })).rejects.toThrow();
  await expect(sceneHandoff(fixture(), { ...reference, video: 'untrusted' as any })).rejects.toThrow();
});

it('validates each named inspection pose before the native UI can select it',()=>{
  for(const pose of [
    {position:[1,2,3],target:[1,2,3]},
    {position:[1,2,3],target:[2,2,3],up:[1,0,0]},
    {position:[1,2,3],target:[2,2,3],verticalFovDeg:180},
    {position:[1,2,3],target:[2,2,3],nearM:-1},
  ]) expect(()=>inspectSceneGlb(fixture(g=>{g.nodes[0].extras.aidcReview.views.inspection=pose;}))).toThrow();
});

it('carries an actual project camera and hall identity without using asset-lab preset coordinates', async () => {
  const context = { id: 'project-a', hallId: 'hall-a', hallName: '상면 A', revision: '2026-11-14T00:00:00Z', bounds: { width: 24, depth: 18, height: 4 } };
  const camera = { position: [12, 10, -30], target: [12, 3, -9], up: [0, 1, 0], verticalFovDeg: 45, nearM: .05, farM: 3000 };
  const recipe = projectReviewRecipe(camera, 1200, 800, GRAPHICS_PRESETS.presentation, 1.5, context);
  const bytes = fixture(g => { g.nodes[0].extras.aidcReview = recipe; });
  const handoff = await sceneHandoff(bytes, null);
  expect(handoff.review).toMatchObject({ view: 'project', representation: 'project-hall', project: context, camera });
  expect(Object.keys(handoff.review.views)).toEqual(['project']);
  expect(() => projectReviewRecipe({ ...camera, farM: 0 }, 1200, 800, GRAPHICS_PRESETS.presentation, 1.5, context)).toThrow();
  expect(() => projectReviewRecipe(camera, 1200, 800, GRAPHICS_PRESETS.presentation, 1.5, { ...context, hallId: '' })).toThrow();
});
