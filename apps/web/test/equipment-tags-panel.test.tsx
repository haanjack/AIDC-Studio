// @vitest-environment happy-dom
// The layout editor's Add, Duplicate and Delete buttons and its tag field, through the real panel and store. An equipment tag
// identifies the rack in its hall (deploy deliverables address rack ends as H<hall>.<tag>-U<u>), so none of them may leave two
// racks of one hall sharing a tag.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { LayoutPanel } from '../src/panels/LayoutPanel.tsx';
import { useApp } from '../src/store/appStore.ts';
import { validateProject } from '@aidc/core';

const initial = useApp.getState();
let view: ReturnType<typeof render>;
let hallId: string;
/** Every tag of the active hall (sorted), and the racks a click just added (they are appended). */
const tags = () => useApp.getState().project.equipment.filter((e) => e.hallId === hallId).map((e) => e.tag).sort();
const lastAdded = () => useApp.getState().project.equipment.at(-1)!;
const button = (scope: ParentNode, text: string) => [...scope.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!;
const tagIssues = () => validateProject(useApp.getState().project).filter((i) => i.id.startsWith('layout-tag-'));

beforeEach(() => {
  useApp.setState({ ...initial, bootStatus: 'ready', uiLocale: 'en', serverOnline: false, atHome: false, page: 'layout' });
  hallId = useApp.getState().hallId;
  view = render(<LayoutPanel />);
  fireEvent.click(view.container.querySelector('[role=tab]:nth-child(3)')!); // "Edit equipment"
});
afterEach(() => { cleanup(); useApp.setState(initial); vi.restoreAllMocks(); });

/** Add one GPU rack of the first platform through the panel's Add button; the new rack is selected. */
const addRack = () => {
  const section = view.container.querySelector('#layout-add-equipment')!.nextElementSibling!;
  fireEvent.change(section.querySelector('select')!, { target: { value: 'nvidia-gb300-nvl72' } });
  fireEvent.click(button(section, 'Add'));
  return lastAdded();
};
const selectedPanel = () => view.container.querySelector('[data-layout-selected]')!;

it('Add numbers new racks after the tags the hall uses, and uses the gap a removal left', () => {
  expect(addRack().tag).toBe('GB300NVL-1');
  expect(addRack().tag).toBe('GB300NVL-2');
  expect(addRack().tag).toBe('GB300NVL-3');
  // remove the first one with the panel's Delete button, then place again
  const first = useApp.getState().project.equipment.at(-3)!;
  act(() => useApp.getState().select(first.id));
  fireEvent.click(button(selectedPanel(), 'Delete'));
  expect(tags()).not.toContain('GB300NVL-1');
  expect(addRack().tag).toBe('GB300NVL-1');
  expect(new Set(tags()).size).toBe(tags().length);
  expect(tagIssues()).toEqual([]);
});

it('Duplicate gives every copy a tag of its own', () => {
  const original = addRack();
  fireEvent.click(button(selectedPanel(), 'Duplicate'));
  expect(lastAdded().tag).toBe('GB300NVL-1-copy');
  // the copy is the selected rack now: a copy of it is named after it
  fireEvent.click(button(selectedPanel(), 'Duplicate'));
  expect(lastAdded().tag).toBe('GB300NVL-1-copy-copy');
  // a second copy of the original rack takes the next free number instead of the tag of the first copy
  act(() => useApp.getState().select(original.id));
  fireEvent.click(button(selectedPanel(), 'Duplicate'));
  expect(lastAdded().tag).toBe('GB300NVL-1-copy-2');
  expect(new Set(tags()).size).toBe(tags().length);
  expect(tagIssues()).toEqual([]);
});

it('the tag field does not save a tag another rack of the hall already carries', () => {
  addRack();
  const second = addRack();
  const input = view.container.querySelector('[data-layout-selected] [data-equipment-tag]') as HTMLInputElement;
  expect(input.value).toBe('GB300NVL-2');
  fireEvent.change(input, { target: { value: 'GB300NVL-1' } });
  fireEvent.blur(input);
  expect(useApp.getState().project.equipment.find((e) => e.id === second.id)!.tag).toBe('GB300NVL-2');
  expect(view.container.querySelector('[data-equipment-tag-error]')?.textContent).toContain('"GB300NVL-1"');
  // a tag that is free in the hall is saved, trimmed
  fireEvent.change(input, { target: { value: '  MY-RACK  ' } });
  fireEvent.blur(input);
  expect(useApp.getState().project.equipment.find((e) => e.id === second.id)!.tag).toBe('MY-RACK');
  expect(view.container.querySelector('[data-equipment-tag-error]')).toBeNull();
  expect(tagIssues()).toEqual([]);
});
