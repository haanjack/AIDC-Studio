// @vitest-environment happy-dom
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { createNvidiaReferenceProject, createReferenceProject, findCatalogItem, instanceRect, type Project } from '@aidc/core';
import { equipmentMovePosition } from '../src/view2d/moveEquipment.ts';
import { View2DPane } from '../src/view2d/View2DPane.tsx';
import { worldToScreen } from '../src/view2d/viewXform.ts';
import { useApp } from '../src/store/appStore.ts';
import { installView2dEnv, pane, setView2dProject, settle, type View2dHandle } from './helpers/view2d-harness.ts';

// Picking in the plan read a packed rect as two corners where it is x, y, width, depth — as the drawing reads it. A rack at
// x = 7.5 m, 0.6 m wide was tested as the box from 0.6 m to 7.5 m. Nothing was where the hit test said, so picking worked only
// through the hit grid's coarse box and the 4 px tolerance — and the tolerance was applied to filled footprints, a tie going to
// the later-drawn item. Measured on the GB300 reference at 13 px/m: the centre of 125 of 135 racks picked another object (its
// neighbour, or an in-row unit), 57 % of the points inside racks did, and dragging a rack by its middle in edit mode dragged the
// next rack along the row. At 6.5 px/m, 93 %.
const pointer = (element: Element, type: 'pointerDown' | 'pointerMove' | 'pointerUp', x: number, y: number, buttons: number) =>
  fireEvent[type](element, { button: 0, buttons, pointerId: 1, clientX: x, clientY: y, bubbles: true, cancelable: true });

beforeAll(async () => { await installView2dEnv(); });
afterEach(() => { cleanup(); delete (window as { __aidcView2d?: unknown }).__aidcView2d; });

async function mount(project: Project, extra: Record<string, unknown> = {}) {
  setView2dProject(project, extra);
  (window as { __aidcView2d?: unknown }).__aidcView2d = {};   // asked for before the pane mounts: it then publishes setView too
  const view = render(<View2DPane showToolbar={false} />);
  await settle();
  return { handle: pane(), root: view.container.querySelector('.v2d-canvas') as HTMLDivElement };
}
async function atZoom(handle: View2dHandle, ppm: number) {
  const r = handle.renderer;
  act(() => handle.setView({ cx: r.view.cx, cy: r.view.cy, ppm }));
  await settle(20);
}
/** wait for the rebuilt scene — the worker's round trip is ~100 ms for a hall, and not always done in one beat */
async function until(handle: View2dHandle, ready: () => boolean): Promise<void> {
  const t0 = performance.now();
  while (!ready() && performance.now() - t0 < 4000) await settle(20);
  expect(ready(), 'the pane drew the project as it is now').toBe(true);
}
const racksOf = (project: Project) => project.equipment.filter((e) => findCatalogItem(e.catalogId)?.category.endsWith('-rack'));
const screen = (handle: View2dHandle, x: number, y: number) => {
  const r = handle.renderer;
  return worldToScreen(r.view, r.w, r.h, x, y) as [number, number];
};
/** for every rack: its centre, and a 5 × 5 grid of points inside it — how many pick something else */
function wrongPicks(handle: View2dHandle, project: Project) {
  let centres = 0, inside = 0, samples = 0;
  for (const rack of racksOf(project)) {
    const rect = instanceRect(rack, findCatalogItem(rack.catalogId)!);
    const pickedAt = (x: number, y: number) => {
      const [sx, sy] = screen(handle, x, y);
      const hit = handle.renderer.pick(sx, sy);
      return handle.renderer.primOf(hit as number)?.refId;
    };
    if (pickedAt(rect.x + rect.w / 2, rect.y + rect.d / 2) !== rack.id) centres++;
    for (let i = 1; i <= 5; i++) for (let j = 1; j <= 5; j++) {
      samples++;
      if (pickedAt(rect.x + (rect.w * i) / 6, rect.y + (rect.d * j) / 6) !== rack.id) inside++;
    }
  }
  return { centres, inside, samples };
}

describe('picking in the plan', () => {
  for (const [label, make] of [['the GB300 hall', () => createNvidiaReferenceProject({ pods: 1 }).project], ['the reference hall', () => createReferenceProject({ pods: 2 }).project]] as const) {
    it(`a point inside a rack picks that rack, at every zoom — ${label}`, async () => {
      const project = make();
      const { handle } = await mount(project, { editMode: true });
      expect(racksOf(project).length).toBeGreaterThan(10);
      for (const ppm of [6.5, 8, 10, 13, 16, 20, 27, 40]) {
        await atZoom(handle, ppm);
        const wrong = wrongPicks(handle, project);
        expect(wrong, `${ppm} px/m: rack centres picking another object`).toMatchObject({ centres: 0 });
        expect(wrong.inside, `${ppm} px/m: points inside racks picking another object`).toBe(0);
      }
    });
  }

  // zoomed in to where a rack is 10 px wide: smaller than 8 px a press does not start a move (view2d-move.test.tsx)
  it('in edit mode, a rack dragged by its middle is the rack that moves', async () => {
    const project = createNvidiaReferenceProject({ pods: 1 }).project;
    const { handle, root } = await mount(project, { editMode: true });
    const ppm = 17;
    await atZoom(handle, ppm);
    const rack = project.equipment.find((e) => e.tag === 'SU01-A-02')!;
    const rect = instanceRect(rack, findCatalogItem(rack.catalogId)!);
    const [sx, sy] = screen(handle, rect.x + rect.w / 2, rect.y + rect.d / 2);
    // a way of 1.2 m in which the rack may move (so the drop is accepted)
    const d = [{ x: 1, y: 0 }, { x: -1, y: 0 }, { x: 0, y: 1 }, { x: 0, y: -1 }].find((dd) => equipmentMovePosition(project, rack.id, rack.position.x + 1.2 * dd.x, rack.position.y + 1.2 * dd.y))!;
    const before = new Map(useApp.getState().project.equipment.map((e) => [e.id, { ...e.position }]));
    const dx = 1.2 * ppm * d.x, dy = -1.2 * ppm * d.y;   // 1.2 m in pixels (the screen's y is down)
    pointer(root, 'pointerDown', sx, sy, 1);
    pointer(root, 'pointerMove', sx + dx / 2, sy + dy / 2, 1);
    pointer(root, 'pointerMove', sx + dx, sy + dy, 1);
    await settle();
    expect(document.querySelector('[data-equipment-move-preview]')).not.toBeNull();
    pointer(root, 'pointerUp', sx + dx, sy + dy, 0);
    await settle();
    const after = useApp.getState();
    expect(after.selection).toEqual([rack.id]);
    expect(after.project.equipment.filter((e) => { const b = before.get(e.id)!; return b.x !== e.position.x || b.y !== e.position.y; }).map((e) => e.tag)).toEqual(['SU01-A-02']);
    expect(after.toast).toBeNull();
  });

  it('where nothing contains the point, the nearest of what is near is picked — not the one drawn last', async () => {
    const project = createNvidiaReferenceProject({ pods: 1 }).project;
    const { handle } = await mount(project);
    const ppm = 40;   // 4 px = 10 cm
    await atZoom(handle, ppm);
    const [nearer, further] = ['SU01-A-02', 'SU01-A-03'].map((tag) => project.equipment.find((e) => e.tag === tag)!);
    const rectOf = (e: typeof nearer) => instanceRect(e, findCatalogItem(e.catalogId)!);
    // just in front of the row (nothing there contains the point), 2 px short of the third rack's left edge: the second rack
    // — drawn before the third — is the nearer (0.2 px against 2 px)
    const x = rectOf(further).x - 2 / ppm, y = rectOf(further).y - 0.2 / ppm;
    const [sx, sy] = screen(handle, x, y);
    expect(handle.renderer.primOf(handle.renderer.pick(sx, sy) as number)?.refId).toBe(nearer.id);
  });

  it('of two items drawn one over the other, the one on top — drawn last — is picked where both contain the point', async () => {
    const project = createNvidiaReferenceProject({ pods: 1 }).project;
    const { handle } = await mount(project, { editMode: true });
    await atZoom(handle, 40);
    const [under, over] = ['SU01-A-01', 'SU01-A-02'].map((tag) => project.equipment.find((e) => e.tag === tag)!);
    // the second rack moved 30 cm along the row, onto the first: drawn after it, so over it
    act(() => { useApp.getState().update((d) => { const e = d.equipment.find((x) => x.id === over.id)!; e.position = { ...e.position, x: e.position.x - 0.3 }; }); });
    const moved = useApp.getState().project.equipment.find((e) => e.id === over.id)!;
    const rectOf = (e: typeof under) => instanceRect(e, findCatalogItem(e.catalogId)!);
    await until(handle, () => {
      const items = handle.renderer.itemsOfRef(over.id);
      return items.length > 0 && Math.abs(handle.renderer.itemRect(items[0]).x - rectOf(moved).x) < 1e-9;
    });
    const x = rectOf(moved).x + 0.1, y = rectOf(moved).y + rectOf(moved).d / 2;   // in both; the deeper in the one under
    for (const e of [under, moved]) {
      const r = rectOf(e);
      expect(x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.d, e.tag).toBe(true);
    }
    expect(Math.min(...handle.renderer.itemsOfRef(under.id))).toBeLessThan(Math.min(...handle.renderer.itemsOfRef(over.id)));
    const [sx, sy] = screen(handle, x, y);
    expect(handle.renderer.primOf(handle.renderer.pick(sx, sy) as number)?.refId).toBe(over.id);
  });

  it('the tolerance is for what is near: a point just outside a rack still picks it, one further does not', async () => {
    const project = createNvidiaReferenceProject({ pods: 1 }).project;
    const { handle } = await mount(project);
    await atZoom(handle, 40);   // 4 px = 10 cm
    const rack = project.equipment.find((e) => e.tag === 'SU01-A-03')!;
    const rect = instanceRect(rack, findCatalogItem(rack.catalogId)!);
    // below the rack's front (the cold aisle): 2 px outside picks it, 8 px outside does not
    const [nearX, nearY] = screen(handle, rect.x + rect.w / 2, rect.y - 2 / 40);
    const [farX, farY] = screen(handle, rect.x + rect.w / 2, rect.y - 8 / 40);
    expect(handle.renderer.primOf(handle.renderer.pick(nearX, nearY) as number)?.refId).toBe(rack.id);
    expect(handle.renderer.primOf(handle.renderer.pick(farX, farY) as number)?.refId).not.toBe(rack.id);
  });
});
