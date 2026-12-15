// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { createNvidiaReferenceProject, findCatalogItem, instanceRect, type Project } from '@aidc/core';
import { View2DPane } from '../src/view2d/View2DPane.tsx';
import { DRAG_THRESHOLD_PX, equipmentMovePosition, MOVE_MIN_PX, movableOnScreen } from '../src/view2d/moveEquipment.ts';
import { useApp } from '../src/store/appStore.ts';
import { worldToScreen } from '../src/view2d/viewXform.ts';
import { installView2dEnv, pane, setView2dProject, settle, type View2dHandle } from './helpers/view2d-harness.ts';

// Dragging equipment in the plan, in edit mode. A press on a rack started a move, and a press whose pointer wandered past the
// drag threshold (4 px) counted as a drag. At the zoom that shows the whole hall a rack is 5 px wide: a click meant to select
// it, with 5 px of wander, moved it a whole tile (0.6 m — the snap takes any drag past half a tile for a tile) and wrote an
// undo entry. A rack can be dragged only when it is at least 8 px on its shorter side now (moveEquipment.ts); smaller, the
// press selects it, and a drag says to zoom in.
const project = createNvidiaReferenceProject({ pods: 1 }).project;
const pointer = (element: Element, type: 'pointerDown' | 'pointerMove' | 'pointerUp', x: number, y: number, buttons: number) =>
  fireEvent[type](element, { button: 0, buttons, pointerId: 1, clientX: x, clientY: y, bubbles: true, cancelable: true });
const positionOf = (id: string) => { const e = useApp.getState().project.equipment.find((x) => x.id === id)!; return { x: e.position.x, y: e.position.y }; };

beforeAll(async () => { await installView2dEnv(); });
beforeEach(() => { setView2dProject(project); });
afterEach(() => { cleanup(); delete (window as { __aidcView2d?: unknown }).__aidcView2d; });

async function atZoom(ppm: number) {
  setView2dProject(project, { editMode: true });
  (window as { __aidcView2d?: unknown }).__aidcView2d = {};
  const rendered = render(<View2DPane showToolbar={false} />);
  await settle();
  const handle = pane();
  act(() => handle.setView({ cx: handle.renderer.view.cx, cy: handle.renderer.view.cy, ppm }));
  await settle(20);
  return { handle, root: rendered.container.querySelector('.v2d-canvas') as HTMLDivElement, rendered };
}
const centre = (handle: View2dHandle, rack: Project['equipment'][number]) => {
  const r = instanceRect(rack, findCatalogItem(rack.catalogId)!);
  const { view, w, h } = handle.renderer;
  return worldToScreen(view, w, h, r.x + r.w / 2, r.y + r.d / 2) as [number, number];
};
/** a rack with one free tile next to it along x, and that direction */
function rackWithAFreeTile() {
  for (const rack of project.equipment) {
    if (!findCatalogItem(rack.catalogId)?.category.endsWith('-rack')) continue;
    for (const dir of [1, -1]) if (equipmentMovePosition(project, rack.id, rack.position.x + 0.6 * dir, rack.position.y)) return { rack, dir };
  }
  throw new Error('no rack with a free tile next to it');
}
function pressMoveUp(root: Element, x: number, y: number, dx: number, dy: number) {
  pointer(root, 'pointerDown', x, y, 1);
  pointer(root, 'pointerMove', x + dx / 2, y + dy / 2, 1);
  pointer(root, 'pointerMove', x + dx, y + dy, 1);
  pointer(root, 'pointerUp', x + dx, y + dy, 0);
}

describe('movableOnScreen', () => {
  const rack = project.equipment.find((e) => e.tag === 'SU01-A-01')!;
  const item = findCatalogItem(rack.catalogId)!;
  it('needs the item, a zoom, and the shorter side at twice the drag threshold', () => {
    expect(MOVE_MIN_PX).toBe(2 * DRAG_THRESHOLD_PX);
    const narrow = instanceRect(rack, item).w; // 0.6 m
    expect(movableOnScreen(rack, item, (MOVE_MIN_PX - 0.01) / narrow)).toBe(false);
    expect(movableOnScreen(rack, item, MOVE_MIN_PX / narrow)).toBe(true);
    expect(movableOnScreen(rack, item, 8)).toBe(false); // the hall: a 4.8 px rack
    expect(movableOnScreen(rack, item, 0)).toBe(false);
    expect(movableOnScreen(rack, undefined, 40)).toBe(false);
  });
});

describe('dragging a rack in the plan, in edit mode', () => {
  it('at 8 px/m — the whole hall — a click with 5 px of wander selects the rack, and neither moves it nor writes history', async () => {
    const { handle, root } = await atZoom(8);
    const { rack } = rackWithAFreeTile();
    const [sx, sy] = centre(handle, rack);
    expect(instanceRect(rack, findCatalogItem(rack.catalogId)!).w * 8).toBeLessThan(MOVE_MIN_PX);
    const before = positionOf(rack.id);
    const history = useApp.getState().past.length;
    pressMoveUp(root, sx, sy, 5, 0); // just past the drag threshold: 0.625 m at this zoom, a whole tile once snapped
    await settle();
    expect(useApp.getState().project.equipment.find((e) => e.id === rack.id)!.position).toEqual(before);
    expect(useApp.getState().past.length).toBe(history);
    expect(useApp.getState().selection).toContain(rack.id);
  });

  it('at 8 px/m a deliberate drag does not move it either — and says to zoom in', async () => {
    const { handle, root } = await atZoom(8);
    const { rack, dir } = rackWithAFreeTile();
    const [sx, sy] = centre(handle, rack);
    const before = positionOf(rack.id);
    const history = useApp.getState().past.length;
    pointer(root, 'pointerDown', sx, sy, 1);
    pointer(root, 'pointerMove', sx + 10 * dir, sy, 1);
    await settle();
    expect(root.querySelector('[data-equipment-move-preview]')).toBeNull();
    expect(useApp.getState().toast?.text).toContain(rack.tag);
    expect(useApp.getState().toast?.kind).toBe('info');
    pointer(root, 'pointerUp', sx + 40 * dir, sy, 0);
    await settle();
    expect(positionOf(rack.id)).toEqual(before);
    expect(useApp.getState().past.length).toBe(history);
  });

  it('zoomed in, so that the rack is 10 px wide, a drag of two tiles moves it by two tiles — one history entry', async () => {
    const ppm = 17;
    const { handle, root } = await atZoom(ppm);
    const { rack, dir } = rackWithAFreeTile();
    const [sx, sy] = centre(handle, rack);
    expect(instanceRect(rack, findCatalogItem(rack.catalogId)!).w * ppm).toBeGreaterThanOrEqual(MOVE_MIN_PX);
    const before = positionOf(rack.id);
    const history = useApp.getState().past.length;
    pointer(root, 'pointerDown', sx, sy, 1);
    pointer(root, 'pointerMove', sx + 0.6 * ppm * dir, sy, 1);
    await settle();
    expect(root.querySelector('[data-equipment-move-preview]')).not.toBeNull();
    pointer(root, 'pointerUp', sx + 0.6 * ppm * dir, sy, 0);
    await settle();
    expect(useApp.getState().toast).toBeNull();
    // one tile: 0.6 m in the free direction
    expect(positionOf(rack.id).x).toBeCloseTo(before.x + 0.6 * dir, 9);
    expect(positionOf(rack.id).y).toBeCloseTo(before.y, 9);
    expect(useApp.getState().past.length).toBe(history + 1);
  });

  it('zoomed in, a click with 5 px of wander — less than half a tile — moves nothing and writes nothing', async () => {
    const ppm = 17;
    const { handle, root } = await atZoom(ppm);
    const { rack, dir } = rackWithAFreeTile();
    const [sx, sy] = centre(handle, rack);
    const before = positionOf(rack.id);
    const history = useApp.getState().past.length;
    pressMoveUp(root, sx, sy, 5 * dir, 0); // 0.29 m: the snap keeps the rack where it is
    await settle();
    expect(useApp.getState().project.equipment.find((e) => e.id === rack.id)!.position).toEqual(before);
    expect(useApp.getState().past.length).toBe(history);
    expect(useApp.getState().selection).toContain(rack.id);
  });
});
