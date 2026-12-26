// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { parseShortcuts, matchesShortcut } from '../src/app/shortcuts.ts';
import { useApp } from '../src/store/appStore.ts';
import { DataTable } from '../src/ui/controls.tsx';
import { StudyLayout } from '../src/ui/StudyLayout.tsx';
import { Term } from '../src/ui/Term.tsx';

afterEach(() => {
  cleanup();
  localStorage.clear();
});

it('retains earlier custom shortcuts and leaves composition and text editing alone', () => {
  const saved = { focus: ['Mod+KeyK'], panel: ['KeyP'] };
  expect(parseShortcuts(JSON.stringify(saved))).toEqual({ ...saved, quickFind: [] });
  const key = { metaKey: true, code: 'KeyK' };
  expect(matchesShortcut('quickFind', key)).toBe(true);
  expect(matchesShortcut('quickFind', { ...key, isComposing: true })).toBe(false);
  expect(matchesShortcut('quickFind', { ...key, target: document.createElement('input') })).toBe(false);
});

it('exposes sorting without nesting glossary triggers inside sort buttons', () => {
  const rows = [1, 3, 2];
  const view = render(<DataTable rows={rows} rowKey={String}
    columns={[{ key: 'pue', header: <Term id="pue">PUE</Term>, render: String, sortValue: n => n }]} />);
  const sort = view.container.querySelector('.table-sort')!;
  const header = view.getByRole('columnheader');
  expect(sort.tagName).toBe('BUTTON');
  expect(sort.querySelector('[data-term]')).toBeNull();
  fireEvent.click(sort);
  expect(header.getAttribute('aria-sort')).toBe('descending');
  expect(view.getAllByRole('cell').map(c => c.textContent)).toEqual(['3', '2', '1']);
  fireEvent.click(sort);
  expect(header.getAttribute('aria-sort')).toBe('ascending');
  expect(rows).toEqual([1, 3, 2]);
});

it('preserves entered values across layout changes and falls back to stacking for a narrow panel', () => {
  let resize: (width: number) => void;
  const Original = globalThis.ResizeObserver;
  globalThis.ResizeObserver = class {
    constructor(callback: ResizeObserverCallback) {
      resize = width => callback([{ contentRect: { width } } as ResizeObserverEntry], this);
    }
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  const app = useApp.getState();
  try {
    const layout = <StudyLayout actions={null} inputs={<input defaultValue="46"/>} hasResult={false}>Preview</StudyLayout>;
    const v = render(layout);
    const body = v.container.querySelector('.study-body')!;
    const input = v.getByRole('textbox');
    const setWidth = (w: number) => act(() => resize(w));
    setWidth(1500);
    expect(body.getAttribute('data-layout')).toBe('split');
    fireEvent.change(input, { target: { value: '83' } });
    const handle = v.getByRole('separator');
    fireEvent.keyDown(handle, { key: 'Home' });
    expect(handle.getAttribute('aria-valuenow')).toBe('370');
    setWidth(560);
    expect(body.getAttribute('data-layout')).toBe('stacked');
    expect(v.queryByRole('separator')).toBeNull();
    setWidth(1500);
    expect(body.getAttribute('data-layout')).toBe('split');
    fireEvent.click(v.container.querySelector('.study-layout-options button:last-child')!);
    expect(body.getAttribute('data-layout')).toBe('stacked');
    expect(v.getByDisplayValue('83')).toBe(input);
    v.unmount();
    const next = render(layout);
    setWidth(1500);
    expect(next.container.querySelector('.study-body')?.getAttribute('data-layout')).toBe('stacked');
    expect(useApp.getState().project).toBe(app.project);
  } finally {
    globalThis.ResizeObserver = Original;
  }
});
