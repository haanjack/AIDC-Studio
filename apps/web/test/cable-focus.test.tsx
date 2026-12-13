// @vitest-environment happy-dom
// Reports › Cables lists the cable plan 50 rows at a time. Other places hand it a connection to open — the network study's
// path test, the inspector's connection list. That connection has to be found whatever page it is on and whatever filter would
// hide it; and once it is open, paging stays free (the list does not jump back on its own).
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { analyzeProject, buildGeneratedCableSchedule, buildSwitchUnits, createNvidiaReferenceProject, resolveCablePlan, type CablePlanRow } from '@aidc/core';
import { CableWorkspace } from '../src/panels/CableWorkspace.tsx';
import { useApp } from '../src/store/appStore.ts';
import { useCableFocus } from '../src/app/cablingNav.ts';

const initial = useApp.getState();
const project = createNvidiaReferenceProject().project;
const analysis = analyzeProject(project);
const rows: CablePlanRow[] = resolveCablePlan(project, analysis.network.cablePlan?.baseline ?? buildGeneratedCableSchedule(project, analysis), buildSwitchUnits(project, analysis)).rows;
const PAGE = 50;
let view: ReturnType<typeof render>;
const text = () => view.container.textContent ?? '';
/** "Connection details · <cable id>": the link to the details of the open connection. */
const openDetails = (row: CablePlanRow) => text().includes(`Connection details · ${row.cableId}`);
/** 1-based page number shown by the pager ("4 / 12"). */
const pageShown = () => Number(/(\d+) \/ \d+/.exec(text())?.[1]);
/** the rows of the table body (the details link repeats the id of the open connection, so it is left out) */
const tableText = () => [...view.container.querySelectorAll('tbody tr')].map((row) => row.textContent).join('\n');
const focus = (row: CablePlanRow) => act(() => { useCableFocus.setState({ projectId: project.id, key: row.connectionKey }); });

beforeEach(() => {
  useApp.setState({ ...initial, project, analysis, uiLocale: 'en', bootStatus: 'ready', serverOnline: false });
  useCableFocus.setState({ projectId: '', key: '' });
  view = render(<CableWorkspace />);
});
afterEach(() => { cleanup(); useCableFocus.setState({ projectId: '', key: '' }); useApp.setState(initial); vi.restoreAllMocks(); });

it('the list has several pages, and a connection beyond the first page is not open by itself', () => {
  expect(rows.length).toBeGreaterThan(4 * PAGE);
  const far = rows[3 * PAGE + 7];
  expect(pageShown()).toBe(1);
  expect(text()).toContain(rows[0].cableId);
  expect(text()).not.toContain(far.cableId);
  expect(openDetails(far)).toBe(false);
});

it('a connection handed over from elsewhere is opened: the list turns to its page and offers its details', () => {
  const far = rows[3 * PAGE + 7];
  focus(far);
  expect(openDetails(far)).toBe(true);
  expect(pageShown()).toBe(4);
  expect(text()).toContain(`${3 * PAGE + 1}–${4 * PAGE} of`);
  expect(text()).not.toContain(rows[0].cableId);
});

it('a filter that would hide the connection is cleared for it', () => {
  const far = rows[3 * PAGE + 7];
  const search = view.container.querySelector('input[type="search"]') as HTMLInputElement;
  fireEvent.change(search, { target: { value: 'no-such-cable-anywhere' } });
  expect(text()).not.toContain(rows[0].cableId);
  focus(far);
  expect(search.value).toBe('');
  expect(pageShown()).toBe(4);
  expect(openDetails(far)).toBe(true);
});

it('paging stays free once the connection is open', () => {
  const far = rows[3 * PAGE + 7];
  focus(far);
  expect(pageShown()).toBe(4);
  fireEvent.click([...view.container.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Next')!);
  expect(pageShown()).toBe(5);
  expect(openDetails(far)).toBe(true); // still open
  expect(tableText()).not.toContain(far.cableId); // the list moved on and did not jump back
  expect(tableText()).toContain(rows[4 * PAGE + 3].cableId);
  // a filter change starts again at the first page, as it always does — it does not jump to the open connection instead
  const search = view.container.querySelector('input[type="search"]') as HTMLInputElement;
  fireEvent.change(search, { target: { value: far.cableId.split('-').slice(0, 2).join('-') } });
  expect(openDetails(far)).toBe(true); // the connection is still among the filtered rows, and still open
  expect(pageShown()).toBe(1);
});
