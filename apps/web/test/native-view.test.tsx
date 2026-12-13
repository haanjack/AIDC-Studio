import { afterEach, expect, it, vi } from 'vitest';
import type { NativeViewSession, Project } from '@aidc/core';
import type { ViewerApi } from '../src/viewer/types.ts';
vi.mock('../src/store/appStore.ts', () => ({ useApp: { subscribe: () => () => {} } }));
vi.mock('../src/app/api.ts', () => ({ api: { nativeViewOpen: vi.fn(), nativeViewControl: vi.fn(), nativeViewStatus: vi.fn(), nativeViewInfo: vi.fn() } }));
import { api } from '../src/app/api.ts';
import { nativeSceneContext, useNativeView } from '../src/app/nativeView.ts';

const deferred = <T,>() => { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done; }); return { promise, resolve }; };
const fakeSession = { id: 'owned', phase: 'starting' } as NativeViewSession;
afterEach(async () => {
  useNativeView.setState({ session: null }); await useNativeView.getState().close(); vi.resetAllMocks();
});

it('ignores autosave timestamps but invalidates actual engineering and cooling changes', () => {
  const project = { id: 'a', createdAt: 'one', updatedAt: 'one', equipment: [{ catalogId: 'liquid-4u' }] } as unknown as Project;
  const key = nativeSceneContext(project, 'hall');
  expect(nativeSceneContext({ ...project, updatedAt: 'two' }, 'hall')).toBe(key);
  expect(nativeSceneContext({ ...project, equipment: [{ catalogId: 'air-10u' }] } as Project, 'hall')).not.toBe(key);
  expect(nativeSceneContext(project, 'other-hall')).not.toBe(key);
  expect(nativeSceneContext(project, 'hall', 'other-case')).not.toBe(key);
  expect(nativeSceneContext(project, 'hall', '', 1)).not.toBe(key);
});

it('cancels a pending exporter without launching its late scene', async () => {
  const result = deferred<ArrayBuffer>();
  const viewer = { exportGlb: vi.fn(() => result.promise) } as unknown as ViewerApi;
  const opening = useNativeView.getState().open(viewer, 'context', 'normal', 1, 'forward_plus');
  await useNativeView.getState().close(); result.resolve(new ArrayBuffer(4)); await opening;
  expect(api.nativeViewOpen).not.toHaveBeenCalled();
  expect(useNativeView.getState().preparing).toBe(false);
});

it('closes an owned process returned after cancellation during upload', async () => {
  const uploaded = deferred<NativeViewSession>();
  vi.mocked(api.nativeViewOpen).mockReturnValue(uploaded.promise);
  vi.mocked(api.nativeViewControl).mockResolvedValue({ ...fakeSession, phase: 'closing' });
  const viewer = { exportGlb: vi.fn(async () => new ArrayBuffer(4)) } as unknown as ViewerApi;
  const opening = useNativeView.getState().open(viewer, 'context', 'normal', 1, 'forward_plus');
  await Promise.resolve(); await useNativeView.getState().close();
  uploaded.resolve(fakeSession); await opening;
  expect(api.nativeViewControl).toHaveBeenCalledWith('owned', 'close');
  expect(useNativeView.getState().session).toBeNull();
});

it('rejects an exported scene when its project changed during preparation', async () => {
  const result = deferred<ArrayBuffer>();
  const viewer = { exportGlb: vi.fn(() => result.promise) } as unknown as ViewerApi;
  const opening = useNativeView.getState().open(viewer, 'context', 'high', .75, 'forward_plus');
  useNativeView.getState().invalidate('changed'); result.resolve(new ArrayBuffer(4)); await opening;
  expect(api.nativeViewOpen).not.toHaveBeenCalled();
  expect(useNativeView.getState().error).toMatch(/Project changed/);
});

it('keeps the selected containment change when the user omits the CFD overlay', async () => {
  const viewer = { exportGlb: vi.fn(async () => new ArrayBuffer(4)) } as unknown as ViewerApi;
  vi.mocked(api.nativeViewOpen).mockResolvedValue(fakeSession);
  await useNativeView.getState().open(viewer, 'no-containment', 'normal', 1, 'forward_plus', undefined, 'none');
  expect(viewer.exportGlb).toHaveBeenCalledWith({ native: true, analysis: undefined, containment: 'none' });
  expect(vi.mocked(api.nativeViewOpen).mock.calls[0][5]).toBeUndefined();
});

it('keeps the selected missing-blanking case when the user omits the CFD overlay',async()=>{
 const viewer={exportGlb:vi.fn(async()=>new ArrayBuffer(4))} as unknown as ViewerApi;
 vi.mocked(api.nativeViewOpen).mockResolvedValue(fakeSession);
 await useNativeView.getState().open(viewer,'no-blanking','normal',1,'forward_plus',undefined,'as-designed',false);
 expect(viewer.exportGlb).toHaveBeenCalledWith({native:true,analysis:undefined,containment:'as-designed',blanking:false});
 expect(vi.mocked(api.nativeViewOpen).mock.calls[0][5]).toBeUndefined();
});
it('records the app stores back into the project do not change the scene context', () => {
  const project = { id: 'a', createdAt: 'one', updatedAt: 'one', equipment: [{ catalogId: 'liquid-4u' }] } as unknown as Project;
  const key = nativeSceneContext(project, 'hall');
  // a CFD snapshot for the rack elevation documents, and the document language
  expect(nativeSceneContext({ ...project, thermalSnapshots: [{ hallId: 'hall', at: 'one' }] } as unknown as Project, 'hall')).toBe(key);
  expect(nativeSceneContext({ ...project, locale: 'ko' } as Project, 'hall')).toBe(key);
  // the scene itself still counts
  expect(nativeSceneContext({ ...project, thermalSnapshots: [], equipment: [{ catalogId: 'air-10u' }] } as unknown as Project, 'hall')).not.toBe(key);
});
