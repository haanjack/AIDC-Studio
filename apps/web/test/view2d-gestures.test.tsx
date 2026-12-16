// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, createEvent, fireEvent, render } from '@testing-library/react';
import { StrictMode } from 'react';
import { createNvidiaReferenceProject, findCatalogItem, instanceRect, type Project } from '@aidc/core';
import { View2DPane } from '../src/view2d/View2DPane.tsx';
import { worldToScreen } from '../src/view2d/viewXform.ts';
import { useApp } from '../src/store/appStore.ts';
import { installView2dEnv, pane, setView2dProject, settle, type View2dHandle } from './helpers/view2d-harness.ts';

// A gesture or a held key ends when the page stops seeing its pointer / key — the window loses the focus, the button goes up
// outside the page — and a frame request is taken once. None of that held: a Space held on the pane when the focus left it stayed
// "held" (its key-up went elsewhere), so later left-drags panned instead of marquee or move; a drag whose pointer-up never came
// went on with the next moves of the hovering mouse (the view kept panning with no button held), and a move drag left its preview
// on the plan for good; and the frame request of an "Open in 2D" was taken again on every remount of the pane, putting the view
// back where it had been opened and discarding the user's pan and zoom.
const project = createNvidiaReferenceProject({ pods: 1 }).project;
const pointer = (element: Element, type: 'pointerDown' | 'pointerMove' | 'pointerUp', x: number, y: number, button: number, buttons: number) =>
  fireEvent[type](element, { button, buttons, pointerId: 1, clientX: x, clientY: y, bubbles: true, cancelable: true });
const view = (handle: View2dHandle) => ({ ...handle.renderer.view });
/** the middle of a rack on screen at hall zoom */
function rackPoint(handle: View2dHandle, tag: string) {
  const rack = project.equipment.find((e) => e.tag === tag)!;
  const r = instanceRect(rack, findCatalogItem(rack.catalogId)!);
  const { view: v, w, h } = handle.renderer;
  const [x, y] = worldToScreen(v, w, h, r.x + r.w / 2, r.y + r.d / 2) as [number, number];
  return { x, y };
}

beforeAll(async () => { await installView2dEnv(); });
beforeEach(() => { setView2dProject(project); });
afterEach(() => { cleanup(); delete (window as { __aidcView2d?: unknown }).__aidcView2d; });

it('draws the plan after a StrictMode renderer restart cancels the first pending frame', async () => {
  const rendered = render(<StrictMode><View2DPane showToolbar={false} /></StrictMode>);
  await settle();
  await vi.waitFor(() => expect(rendered.container.querySelector('.v2d-canvas')?.getAttribute('data-ppm')).toBeTruthy());
});

async function mount(extra: Record<string, unknown> = {}) {
  setView2dProject(project, extra);
  (window as { __aidcView2d?: unknown }).__aidcView2d = {};
  const rendered = render(<View2DPane showToolbar={false} />);
  await settle();
  return { handle: pane(), root: rendered.container.querySelector('.v2d-canvas') as HTMLDivElement, rendered };
}
/** a drag from (x, y) by (dx, dy) — with its pointer-up, or without */
function drag(root: Element, x: number, y: number, dx: number, dy: number, button: number, withUp = true) {
  const buttons = button === 1 ? 4 : 1;
  pointer(root, 'pointerDown', x, y, button, buttons);
  pointer(root, 'pointerMove', x + dx / 2, y + dy / 2, button, buttons);
  pointer(root, 'pointerMove', x + dx, y + dy, button, buttons);
  if (withUp) pointer(root, 'pointerUp', x + dx, y + dy, button, 0);
}

describe('a gesture ends when its pointer-up does not arrive', () => {
  it('the window losing the focus mid-pan: the mouse moving afterwards, with no button held, does not pan', async () => {
    const { handle, root } = await mount();
    const before = view(handle);
    drag(root, 400, 300, 20, 0, 1, false);
    const mid = view(handle);
    expect(mid.cx).not.toBe(before.cx);
    fireEvent(window, new Event('blur'));
    fireEvent(window, new Event('focus'));
    pointer(root, 'pointerMove', 100, 100, 0, 0);
    pointer(root, 'pointerMove', 60, 80, 0, 0);
    expect(view(handle)).toEqual(mid);
  });

  it('even without the window saying so: a move with no button held is not a drag', async () => {
    const { handle, root } = await mount();
    drag(root, 400, 300, 20, 0, 1, false);
    const mid = view(handle);
    pointer(root, 'pointerMove', 100, 100, 0, 0);
    expect(view(handle)).toEqual(mid);
    // and the next press starts a gesture of its own
    drag(root, 400, 300, 0, 20, 1);
    expect(view(handle).cy).toBeCloseTo(mid.cy + 20 / mid.ppm, 9);
  });

  it('a marquee let go selects nothing; a later press does not finish the one before', async () => {
    const { handle, root } = await mount();
    // over racks: a marquee dragged there would select them
    const at = rackPoint(handle, 'SU01-A-01');
    drag(root, at.x - 30, at.y - 40, 120, 80, 0, true);
    expect(useApp.getState().selection.length).toBeGreaterThan(0);
    act(() => useApp.getState().setSelection([]));
    const overlay = vi.spyOn(handle.renderer, 'drawOverlay');
    drag(root, at.x - 30, at.y - 40, 120, 80, 0, false);
    await settle();
    expect(overlay.mock.lastCall?.[0].marquee).not.toBeNull(); // on the overlay while the gesture is on
    fireEvent(window, new Event('blur'));
    await settle();
    expect(overlay.mock.lastCall?.[0].marquee).toBeNull(); // let go with it: no rectangle left on the plan
    pointer(root, 'pointerUp', at.x + 90, at.y + 40, 0, 0); // a late pointer-up of the gesture let go
    expect(useApp.getState().selection).toEqual([]);
    expect(root.querySelector('[data-equipment-move-preview]')).toBeNull();
  });

  it('losing the pointer capture ends it too', async () => {
    const { handle, root } = await mount();
    drag(root, 400, 300, 20, 0, 1, false);
    const mid = view(handle);
    fireEvent(root, new Event('lostpointercapture', { bubbles: true }));
    pointer(root, 'pointerMove', 100, 100, 0, 1);
    expect(view(handle)).toEqual(mid);
  });
});

describe('a move drag whose pointer-up never arrives', () => {
  it('leaves no preview: the window losing the focus lets it go, and so does the mouse moving on with no button', async () => {
    const { handle, root } = await mount({ editMode: true });
    const at = rackPoint(handle, 'SU01-A-02');
    drag(root, at.x, at.y, 40, 0, 0, false);
    expect(root.querySelector('[data-equipment-move-preview]')).not.toBeNull();
    pointer(root, 'pointerMove', at.x + 80, at.y, 0, 0);
    expect(root.querySelector('[data-equipment-move-preview]')).toBeNull();
    drag(root, at.x, at.y, 40, 0, 0, false);
    expect(root.querySelector('[data-equipment-move-preview]')).not.toBeNull();
    fireEvent(window, new Event('blur'));
    expect(root.querySelector('[data-equipment-move-preview]')).toBeNull();
    // nothing was moved, and a click afterwards is a click: no ghost, the selection is what it picks
    const positions = useApp.getState().project.equipment.map((e) => [e.id, e.position.x, e.position.y]);
    pointer(root, 'pointerDown', at.x, at.y, 0, 1);
    pointer(root, 'pointerUp', at.x, at.y, 0, 0);
    await settle();
    expect(root.querySelector('[data-equipment-move-preview]')).toBeNull();
    expect(useApp.getState().project.equipment.map((e) => [e.id, e.position.x, e.position.y])).toEqual(positions);
    expect(useApp.getState().selection).toEqual(['eq-du01-a-02']);
  });

  it('a press elsewhere ends it: no preview stays on the plan, and nothing moves', async () => {
    const { handle, root } = await mount({ editMode: true });
    const at = rackPoint(handle, 'SU01-A-02');
    const positions = useApp.getState().project.equipment.map((e) => [e.id, e.position.x, e.position.y]);
    drag(root, at.x, at.y, 40, 0, 0, false);
    expect(root.querySelector('[data-equipment-move-preview]')).not.toBeNull();
    // the user presses on empty ground, away from the rack: a click
    pointer(root, 'pointerDown', 60, 560, 0, 1);
    pointer(root, 'pointerUp', 60, 560, 0, 0);
    await settle();
    expect(root.querySelector('[data-equipment-move-preview]')).toBeNull();
    expect(useApp.getState().project.equipment.map((e) => [e.id, e.position.x, e.position.y])).toEqual(positions);
    expect(useApp.getState().selection).toEqual([]);
  });
});

describe('Space held when the focus leaves the pane', () => {
  it('is not held afterwards: a left-drag is a marquee, not a pan', async () => {
    const { handle, root } = await mount();
    root.focus();
    fireEvent.keyDown(root, { code: 'Space', key: ' ', bubbles: true, cancelable: true });
    // the focus goes to another element of the page while Space is down: the key-up is that element's
    const other = document.createElement('button');
    document.body.appendChild(other);
    other.focus();
    fireEvent.keyUp(other, { code: 'Space', key: ' ', bubbles: true });
    document.body.removeChild(other);
    const before = view(handle);
    drag(root, 600, 500, 60, 40, 0);
    expect(view(handle)).toEqual(before);
  });

  it('or to another window: the same', async () => {
    const { handle, root } = await mount();
    root.focus();
    fireEvent.keyDown(root, { code: 'Space', key: ' ', bubbles: true, cancelable: true });
    fireEvent(window, new Event('blur'));
    fireEvent(window, new Event('focus'));
    const before = view(handle);
    drag(root, 600, 500, 60, 40, 0);
    expect(view(handle)).toEqual(before);
  });

  it('while it is held, a left-drag pans — and letting go of Space ends that', async () => {
    const { handle, root } = await mount();
    root.focus();
    fireEvent.keyDown(root, { code: 'Space', key: ' ', bubbles: true, cancelable: true });
    const before = view(handle);
    drag(root, 600, 500, 60, 40, 0);
    const panned = view(handle);
    expect(panned.cx).toBeCloseTo(before.cx - 60 / before.ppm, 9);
    fireEvent.keyUp(root, { code: 'Space', key: ' ', bubbles: true });
    drag(root, 600, 500, 60, 40, 0);
    expect(view(handle)).toEqual(panned);
  });
});

describe('an "Open in 2D" frame request', () => {
  it('is taken once: the pane\'s next mount keeps the user\'s pan and zoom', async () => {
    const { handle, root, rendered } = await mount();
    act(() => useApp.getState().view2d.open({ mode: 'plan', hallId: useApp.getState().hallId, frame: { x: 5, y: 5, w: 20, d: 10 } }));
    await settle();
    const opened = view(handle);
    expect(opened.cx).toBeCloseTo(15, 6);
    expect(opened.cy).toBeCloseTo(10, 6);
    // the user pans (middle-drag) and zooms (the wheel at the cursor; happy-dom's WheelEvent keeps no clientX of its init)
    drag(root, 400, 300, -100, -50, 1);
    const wheel = createEvent.wheel(root, { deltaY: -300, cancelable: true });
    Object.defineProperty(wheel, 'clientX', { get: () => 300 });
    Object.defineProperty(wheel, 'clientY', { get: () => 250 });
    fireEvent(root, wheel);
    await settle(120);
    const mine = view(handle);
    expect(mine.cx).not.toBeCloseTo(opened.cx, 3);
    expect(mine.ppm).not.toBeCloseTo(opened.ppm, 6);
    // 3D, then Plan again: the pane is mounted anew
    rendered.unmount();
    delete (window as { __aidcView2d?: unknown }).__aidcView2d;
    (window as { __aidcView2d?: unknown }).__aidcView2d = {};
    await settle();
    render(<View2DPane showToolbar={false} />);
    await settle();
    expect(view(pane())).toEqual(mine);
  });
});
