// @vitest-environment happy-dom
// Drawings panel: a sheet that the worker finishes after an edit — the generation it was asked for is superseded, the re-list of
// the next one is on its way — is late. It was taken for the next generation's own (the new list had not arrived, so the old key
// was still "the listed one") and put in the cache that had just been emptied for it: the old design's drawing was shown as the
// current sheet under the edited design, and as the cache held it, never built again.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { analyzeProject, createReferenceProject, type DrawingSheet, type DrawingSheetMeta, type Project, type ProjectAnalysis } from '@aidc/core';
import { useSheets, type SheetsState } from '../src/panels/drawings/useSheets.ts';

/** Stands in for the module worker: records what is posted, the test delivers the replies — in whatever order. */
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

const metas = ['s1', 's2', 's3'].map((id) => ({ id })) as unknown as DrawingSheetMeta[];
const built = (generation: number, id: string) => ({ id, svg: `<svg>generation ${generation} ${id}</svg>` }) as unknown as DrawingSheet;
const RELIST = 200; // longer than the relist debounce (180 ms)
const S1 = built(1, 's1'), S2 = built(1, 's2'), S1_OF_2 = built(2, 's1'), S2_OF_2 = built(2, 's2');
type Message = Record<string, unknown>;
const deliver = async (worker: FakeWorker, message: Message) => { await act(async () => { worker.onmessage?.({ data: message }); }); };
const posted = (worker: FakeWorker, type: string, from = 0) => worker.posts.slice(from).filter((m) => m.type === type);

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('Worker', FakeWorker);
  FakeWorker.tasks = [];
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

/** generation 1 listed with s1 built; the panel waiting for s2 and s3 */
async function openedWithTwoInFlight() {
  const project = createReferenceProject({ pods: 1 }).project;
  const view = render(<Harness project={project} analysis={analyzeProject(project)} />);
  const worker = FakeWorker.tasks.at(-1)!;
  const first = worker.posts.find((m) => m.type === 'open')!;
  await deliver(worker, { type: 'list', key: first.key, sheets: metas, ms: 1 });
  act(() => latest.want(['s1', 's2', 's3']));
  await deliver(worker, { type: 'sheet', key: first.key, id: 's1', sheet: S1, ms: 2 });
  expect(latest.get('s1')).toBe(S1);
  return { project, view, worker, first };
}

/** the edit: another generation is asked for (the debounce passes), and nothing of it has arrived */
async function edited(view: ReturnType<typeof render>, worker: FakeWorker, project: Project, name: string) {
  const editedProject = { ...project, name };
  view.rerender(<Harness project={editedProject} analysis={analyzeProject(editedProject)} />);
  await act(async () => { vi.advanceTimersByTime(RELIST); });
  const next = worker.posts.filter((m) => m.type === 'open').at(-1)!;
  expect(next.key).not.toBe(worker.posts.find((m) => m.type === 'open')!.key);
  expect(latest.listing).toBe(true);
  return { editedProject, next };
}

it('a sheet of the generation before the edit, finished after the re-list was sent, is not the next generation\'s', async () => {
  const { project, view, worker, first } = await openedWithTwoInFlight();
  const { next } = await edited(view, worker, project, 'edited');
  expect(latest.get('s1')).toBeUndefined();

  // the worker finishes s2 of generation 1 (it was in its queue) and posts it under the old key
  await deliver(worker, { type: 'sheet', key: first.key, id: 's2', sheet: S2, ms: 2 });
  expect(latest.get('s2')).toBeUndefined();
  expect(latest.getStale('s2')).toBeUndefined();

  // generation 2 is listed: the panel asks for its sheets again — s2 among them, for it is not built
  await deliver(worker, { type: 'list', key: next.key, sheets: metas, ms: 1 });
  const before = worker.posts.length;
  act(() => latest.want(['s1', 's2', 's3']));
  expect(posted(worker, 'want', before).map((w) => [...(w.ids as string[])].sort())).toEqual([['s1', 's2', 's3']]);
  await deliver(worker, { type: 'sheet', key: next.key, id: 's2', sheet: S2_OF_2, ms: 2 });
  expect(latest.get('s2')).toBe(S2_OF_2);
});

it('the same when the edit comes after the new list, with its sheets in flight', async () => {
  const { project, view, worker } = await openedWithTwoInFlight();
  const { editedProject, next } = await edited(view, worker, project, 'edited once');
  await deliver(worker, { type: 'list', key: next.key, sheets: metas, ms: 1 });
  act(() => latest.want(['s1', 's2', 's3']));
  expect(posted(worker, 'want').at(-1)).toMatchObject({ key: next.key, ids: ['s1', 's2', 's3'] });

  // a second edit while generation 2 builds: generation 3 is asked for
  view.rerender(<Harness project={{ ...editedProject, name: 'edited twice' }} analysis={analyzeProject(editedProject)} />);
  await act(async () => { vi.advanceTimersByTime(RELIST); });
  const third = worker.posts.filter((m) => m.type === 'open').at(-1)!;
  expect(third.key).not.toBe(next.key);

  // generation 2's s1 and an error for its s3 arrive now: of a superseded generation both
  await deliver(worker, { type: 'sheet', key: next.key, id: 's1', sheet: S1_OF_2, ms: 2 });
  await deliver(worker, { type: 'sheet-error', key: next.key, id: 's3', message: 'boom' });
  expect(latest.get('s1')).toBeUndefined();
  expect(latest.buildError('s3')).toBeUndefined();

  await deliver(worker, { type: 'list', key: third.key, sheets: metas, ms: 1 });
  const before = worker.posts.length;
  act(() => latest.want(['s1', 's2', 's3']));
  expect(posted(worker, 'want', before).map((w) => [...(w.ids as string[])].sort())).toEqual([['s1', 's2', 's3']]);
});

it('a sheet-error of a superseded generation is not shown under the next one either', async () => {
  const { project, view, worker, first } = await openedWithTwoInFlight();
  const { next } = await edited(view, worker, project, 'edited');
  await deliver(worker, { type: 'sheet-error', key: first.key, id: 's3', message: 'boom' });
  expect(latest.buildError('s3')).toBeUndefined();
  await deliver(worker, { type: 'list', key: next.key, sheets: metas, ms: 1 });
  const before = worker.posts.length;
  act(() => latest.want(['s1', 's3']));
  expect(posted(worker, 'want', before).map((w) => [...(w.ids as string[])].sort())).toEqual([['s1', 's3']]);
});
