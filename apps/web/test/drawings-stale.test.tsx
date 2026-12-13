// @vitest-environment happy-dom
// Drawings panel: after an edit a new generation of the sheet list is built. Until its sheets arrive, the previously built
// sheet stays readable as "stale" (shown dimmed) so the preview does not blank. Only switching to another project clears it,
// so one project's drawing is never shown under another project's name.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { analyzeProject, createReferenceProject, type DrawingSheet, type DrawingSheetMeta, type Project, type ProjectAnalysis } from '@aidc/core';
import { useSheets, type SheetsState } from '../src/panels/drawings/useSheets.ts';

/** Stands in for the module worker: records what is posted, the test delivers the replies. */
class FakeWorker {
  static tasks: FakeWorker[] = [];
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: { message: string }) => void) | null = null;
  onmessageerror: (() => void) | null = null;
  posts: Record<string, unknown>[] = [];
  constructor() { FakeWorker.tasks.push(this); }
  postMessage(message: Record<string, unknown>) { this.posts.push(message); }
  terminate = vi.fn();
}

let latest: SheetsState;
function Harness({ project, analysis }: { project: Project; analysis: ProjectAnalysis | null }) {
  latest = useSheets(project, analysis, null);
  return null;
}

const metas = [{ id: 's1' }, { id: 's2' }] as unknown as DrawingSheetMeta[];
const sheet = { id: 's1', svg: '<svg>generation 1</svg>' } as unknown as DrawingSheet;
const RELIST = 200; // longer than the relist debounce (180 ms)

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('Worker', FakeWorker);
  FakeWorker.tasks = [];
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

it('keeps the previous generation\'s sheet readable while the next one is listed and built', async () => {
  const project = createReferenceProject({ pods: 1 }).project;
  const view = render(<Harness project={project} analysis={analyzeProject(project)} />);
  const worker = FakeWorker.tasks.at(-1)!;
  const first = worker.posts.find((m) => m.type === 'open')!;
  expect(first.key).toMatch(/^g\d+:\d+$/);

  // generation 1: list, then one built sheet
  await act(async () => { worker.onmessage?.({ data: { type: 'list', key: first.key, sheets: metas, ms: 1 } }); });
  act(() => latest.want(['s1']));
  expect(worker.posts.at(-1)).toMatchObject({ type: 'want', key: first.key, ids: ['s1'] });
  await act(async () => { worker.onmessage?.({ data: { type: 'sheet', key: first.key, id: 's1', sheet, ms: 2 } }); });
  expect(latest.get('s1')).toBe(sheet);
  expect(latest.getStale('s1')).toBeUndefined();

  // an edit: other project and analysis objects of the same project → another generation (listed after the debounce)
  const edited = { ...project, name: 'edited' };
  view.rerender(<Harness project={edited} analysis={analyzeProject(edited)} />);
  await act(async () => { vi.advanceTimersByTime(RELIST); });
  const second = worker.posts.filter((m) => m.type === 'open').at(-1)!;
  expect(second.key).not.toBe(first.key);
  expect(second.project).toBe(edited);

  // nothing of generation 2 has arrived: the sheet is not current any more, and the old one is still readable
  expect(latest.listing).toBe(true);
  expect(latest.get('s1')).toBeUndefined();
  expect(latest.getStale('s1')).toBe(sheet);

  // generation 2 is listed and its sheet built: current again, the stale copy can go
  await act(async () => { worker.onmessage?.({ data: { type: 'list', key: second.key, sheets: metas, ms: 1 } }); });
  act(() => latest.want(['s1']));
  const rebuilt = { id: 's1', svg: '<svg>generation 2</svg>' } as unknown as DrawingSheet;
  await act(async () => { worker.onmessage?.({ data: { type: 'sheet', key: second.key, id: 's1', sheet: rebuilt, ms: 3 } }); });
  expect(latest.get('s1')).toBe(rebuilt);
});

it('does not show a sheet of another project while that project\'s list is built', async () => {
  const project = createReferenceProject({ pods: 1 }).project;
  const view = render(<Harness project={project} analysis={analyzeProject(project)} />);
  const worker = FakeWorker.tasks.at(-1)!;
  const first = worker.posts.find((m) => m.type === 'open')!;
  await act(async () => { worker.onmessage?.({ data: { type: 'list', key: first.key, sheets: metas, ms: 1 } }); });
  act(() => latest.want(['s1']));
  await act(async () => { worker.onmessage?.({ data: { type: 'sheet', key: first.key, id: 's1', sheet, ms: 2 } }); });
  expect(latest.get('s1')).toBe(sheet);

  // another project with the same sheet id
  const other = { ...project, id: 'other-project', name: 'Other' };
  view.rerender(<Harness project={other} analysis={analyzeProject(other)} />);
  await act(async () => { vi.advanceTimersByTime(RELIST); });
  const second = worker.posts.filter((m) => m.type === 'open').at(-1)!;
  expect(second.project).toBe(other);
  expect(latest.get('s1')).toBeUndefined();
  expect(latest.getStale('s1')).toBeUndefined();
});
