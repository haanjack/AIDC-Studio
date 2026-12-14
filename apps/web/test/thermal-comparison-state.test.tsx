// @vitest-environment happy-dom
import { afterEach, expect, it } from 'vitest';
import { createReferenceProject, type Project } from '@aidc/core';
import { comparisonOutlived } from '../src/panels/thermalComparisonState.ts';
import { useApp } from '../src/store/appStore.ts';

const initial = useApp.getState();
// the store keeps the options object until they are set: the same object is "the same options"
const options = { ...initial.thermal.options };
const shown = () => ({ project: initial.project as Project, libraryVersion: initial.libraryVersion, thermal: { options } });
const withOptions = (patch: object) => ({ ...shown(), thermal: { options: { ...options, ...patch } } });

it('a change of the cooling options outlives the comparison, as a change of the design or of the catalog does', () => {
  // measured before this was seen to: the comparison and its table stayed after the load factor, the supply temperature,
  // the containment or the blanking was changed on the page — read as the current option's result for options it was not
  // run with
  expect(comparisonOutlived(withOptions({ loadFactor: .5 }), shown())).toBe(true);
  expect(comparisonOutlived(withOptions({ supplyAirC: 24 }), shown())).toBe(true);
  // the options set again to the same values: taken as a change — the comparison starts over, and comes out the same
  expect(comparisonOutlived(withOptions({}), shown())).toBe(true);
  expect(comparisonOutlived({ ...shown(), libraryVersion: initial.libraryVersion + 1 }, shown())).toBe(true);
  expect(comparisonOutlived({ ...shown(), project: createReferenceProject({ pods: 1 }).project as Project }, shown())).toBe(true);
});

it('nothing changed: the comparison stands, running or done', () => {
  expect(comparisonOutlived(shown(), shown())).toBe(false);
});

afterEach(() => useApp.setState(initial));

it('a record the app stores back into the project is not a change of the design', () => {
  const base = createReferenceProject({ pods: 1 }).project;
  useApp.setState({ ...initial, project: base, bootStatus: 'ready', serverOnline: false, projectLoading: null, dirty: false, past: [], future: [] });
  // as the page does when a CFD run is stored into the project
  useApp.getState().update((d) => { d.thermalSnapshots = [...(d.thermalSnapshots ?? []), { hallId: 'hall-a' } as never]; }, { history: false });
  const stored = { ...shown(), project: useApp.getState().project };
  expect(stored.project).not.toBe(base);
  expect(comparisonOutlived(stored, { ...shown(), project: base })).toBe(false);
  // while an edit of the design does outlive it
  useApp.getState().update((d) => { d.name = `${d.name} edited`; });
  expect(comparisonOutlived({ ...shown(), project: useApp.getState().project }, { ...shown(), project: base })).toBe(true);
});
