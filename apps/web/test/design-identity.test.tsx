// @vitest-environment happy-dom
// Records the app stores back into the project while it runs — a CFD snapshot, the document language — are written with
// `update(…, { history: false })`. They replace the project object without changing the design: `isDesignOf` tells the new
// project from the one a study started with, so the studies are not ended by them. Any real edit breaks the chain.
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createReferenceProject, type Project } from '@aidc/core';
import { isDesignOf, useApp } from '../src/store/appStore.ts';

const initial = useApp.getState();
let base: Project;
beforeEach(() => {
  base = createReferenceProject({ pods: 1 }).project;
  useApp.setState({ ...initial, project: base, bootStatus: 'ready', serverOnline: false, projectLoading: null, dirty: false, past: [], future: [] });
});
afterEach(() => { useApp.setState(initial); });

const storeSnapshot = (hall: string) => useApp.getState().update((d) => { d.thermalSnapshots = [...(d.thermalSnapshots ?? []), { hallId: hall } as never]; }, { history: false });
const edit = () => useApp.getState().update((d) => { d.name = `${d.name} edited`; });

it('a record stored back into the project is still the design a study started with, however many of them follow', () => {
  expect(storeSnapshot('hall-a')).toBe(true);
  const first = useApp.getState().project;
  expect(first).not.toBe(base);
  expect(isDesignOf(first, base)).toBe(true);
  expect(isDesignOf(first, first)).toBe(true);
  useApp.getState().update((d) => { d.locale = 'ko'; }, { history: false });
  const second = useApp.getState().project;
  expect(isDesignOf(second, base)).toBe(true);
  expect(isDesignOf(second, first)).toBe(true);
  // it is a stored record, not an edit: nothing to undo, and the design reads the same
  expect(useApp.getState().past).toEqual([]);
  expect(second.equipment).toEqual(first.equipment);
  expect(second.thermalSnapshots).toEqual([{ hallId: 'hall-a' }]);
});

it('a real edit is a new design: it breaks the chain on both sides', () => {
  storeSnapshot('hall-a');
  const before = useApp.getState().project;
  edit();
  const edited = useApp.getState().project;
  expect(isDesignOf(edited, before)).toBe(false);
  expect(isDesignOf(edited, base)).toBe(false);
  storeSnapshot('hall-b');
  const after = useApp.getState().project;
  expect(isDesignOf(after, edited)).toBe(true);
  expect(isDesignOf(after, before)).toBe(false);
  // undo returns to the design before the edit
  useApp.getState().undo();
  expect(isDesignOf(useApp.getState().project, before)).toBe(true);
});

it('nothing is a design of a missing source, and replacing the project is never the same design', () => {
  expect(isDesignOf(useApp.getState().project, null)).toBe(false);
  storeSnapshot('hall-a');
  const before = useApp.getState().project;
  useApp.getState().replaceProject(createReferenceProject({ pods: 1 }).project);
  expect(isDesignOf(useApp.getState().project, before)).toBe(false);
});
