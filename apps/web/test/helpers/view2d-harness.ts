// Mounts the real 2D pane in a test: the canvas and Path2D are stubs (nothing is drawn), and the draw-list worker — a module
// that talks to `self` — runs inline, in this thread.
import { vi } from 'vitest';
import { act } from '@testing-library/react';
import { analyzeProject, type Project } from '@aidc/core';
import { useApp } from '../../src/store/appStore.ts';

function fakeCtx(): unknown {
  const state: Record<string, unknown> = {};
  return new Proxy(state, {
    get(target, key) {
      if (key in target) return target[key as string];
      if (key === 'measureText') return (text: string) => ({ width: String(text).length * 6 });
      if (key === 'createPattern') return () => null;
      return () => {};
    },
    set(target, key, value) {
      target[key as string] = value;
      return true;
    },
  });
}

/** what the worker module sees as `self` */
const workerSelf: { onmessage: ((event: { data: unknown }) => void) | null; postMessage: (message: unknown) => void } = { onmessage: null, postMessage: () => {} };
/** the pane's `new Worker(url)`: messages go to the worker module, and its answers come back as messages */
class InlineWorker {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: { message: string }) => void) | null = null;
  onmessageerror: (() => void) | null = null;
  constructor() {
    workerSelf.postMessage = (message) => { void Promise.resolve().then(() => this.onmessage?.({ data: message })); };
  }
  postMessage(message: unknown) { void Promise.resolve().then(() => workerSelf.onmessage?.({ data: message })); }
  terminate() {}
}

let installed = false;
export async function installView2dEnv(): Promise<void> {
  if (installed) return;
  installed = true;
  vi.stubGlobal('Path2D', class { rect() {} moveTo() {} lineTo() {} arc() {} closePath() {} ellipse() {} });
  (HTMLCanvasElement.prototype as unknown as { getContext: unknown }).getContext = () => fakeCtx();
  (OffscreenCanvas.prototype as unknown as { getContext: unknown }).getContext = () => fakeCtx();
  const realSelf = globalThis.self;
  vi.stubGlobal('self', workerSelf);
  await import('../../src/view2d/drawlist.worker.ts');
  vi.stubGlobal('self', realSelf);
}

/** the DOM as the pane needs it: an 800 × 600 canvas, and Worker as the inline one */
export function installView2dDom(): void {
  vi.stubGlobal('Worker', InlineWorker);
  Element.prototype.getBoundingClientRect = function () {
    return { x: 0, y: 0, left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600, toJSON() {} } as DOMRect;
  };
}

/** the store as the pane needs it for `project` (on its first hall, the plan view, nothing selected) */
export function setView2dProject(project: Project, extra: Record<string, unknown> = {}): void {
  installView2dDom();
  const initial = useApp.getState();
  const analysis = project.equipment.length > 200 ? null : analyzeProject(project);
  useApp.setState({
    ...initial, project, analysis, hallId: project.halls[0].id, uiLocale: 'en', bootStatus: 'ready', serverOnline: false,
    editMode: false, selection: [], previewProject: null, analysisPending: false, toast: null,
    view2d: { ...initial.view2d, mode: 'plan', split: false, frameRequest: null, cuts: [], activeCutId: null, tool: 'select', snap: true, elevation: null },
    ...extra,
  } as typeof initial);
}

/** let the pane and the inline worker exchange what they have to */
export const settle = async (ms = 40): Promise<void> => {
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
};

export interface View2dHandle {
  /** the scene drawn — the section's cut among it (null while none is built) */
  scene: { space: string; hallId: string; cut?: { id: string; hallId: string; kind?: string; axis: string; at: number } } | null;
  renderer: {
    view: { cx: number; cy: number; ppm: number };
    w: number;
    h: number;
    pick(sx: number, sy: number, tolPx?: number): number | null;
    primOf(i: number): { refId?: string; tag?: string; emitter: string } | undefined;
    itemsOfRef(refId: string): number[];
    itemRect(i: number): { x: number; y: number; w: number; d: number };
  };
  setView(view: { cx: number; cy: number; ppm: number }): void;
}
/** the pane publishes its renderer for tests as `window.__aidcView2d` */
export const pane = (): View2dHandle => (window as unknown as { __aidcView2d: View2dHandle }).__aidcView2d;
