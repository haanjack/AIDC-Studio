// @vitest-environment happy-dom
// A document is written from a project and the analysis of that project, as a pair. For the large projects the analysis is
// recomputed in a worker, and until it arrives the store holds the previous one next to the new project (analysisPending).
// Measured before this was seen to: a rack moved, and a deliverable asked for before the new analysis arrived carried the
// cable lengths from before the move (BOM total 13,894 m for 13,890 m) — built from the new project and the old analysis.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { analyzeProject, createReferenceProject, type Project, type ProjectAnalysis } from '@aidc/core';

const runDocsJob = vi.hoisted(() => vi.fn());
// no worker here: the client's inline path — every job goes through runDocsJob, which stands in for the builder and records its inputs
vi.mock('../src/app/docsJobs.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/app/docsJobs.ts')>();
  return { ...actual, createDocsWorkerClient: () => ({ run: (input: Parameters<typeof actual.runDocsJob>[0]) => runDocsJob(input), dispose() {} }) };
});

import { DocsPanel } from '../src/panels/DocsPanel.tsx';
import { useApp } from '../src/store/appStore.ts';
import type { DocsJobInput } from '../src/app/docsJobs.ts';

const initial = useApp.getState();
type Input = DocsJobInput & { project: Project; analysis: ProjectAnalysis | null };
const fileJobs = () => runDocsJob.mock.calls.map(([input]) => input as Input).filter((input) => input.job.kind !== 'design-html');
const docJobs = () => runDocsJob.mock.calls.map(([input]) => input as Input).filter((input) => input.job.kind === 'design-html');

/** a reference project with one rack renamed — a design change, whose analysis the store has not received yet */
function editedDesign() {
  const { project } = createReferenceProject({ pods: 1 });
  const before = analyzeProject(project);
  const edited = structuredClone(project);
  edited.equipment[0].tag = `${edited.equipment[0].tag}b`;
  return { edited, before, after: analyzeProject(edited) };
}

async function clickFirstCsv(container: HTMLElement) {
  const button = [...container.querySelectorAll('button')].find((b) => b.getAttribute('aria-label')?.endsWith(' · CSV'))!;
  expect(button).toBeDefined();
  expect(button.disabled).toBe(false);
  await act(async () => { fireEvent.click(button); });
}

/** the module worker exists as a global: the panel takes its worker path (the client is replaced above) */
class WorkerStub {}

beforeEach(() => {
  vi.stubGlobal('Worker', WorkerStub);
  runDocsJob.mockReset();
  runDocsJob.mockImplementation(async (input: Input) => input.job.kind === 'design-html'
    ? { type: 'html', html: '<!doctype html><p>design document</p>' }
    : { type: 'file', file: { path: 'file' in input.job ? input.job.path : 'x', content: 'content', kind: 'other' } });
});

afterEach(() => { cleanup(); useApp.setState(initial); vi.unstubAllGlobals(); });

it('a deliverable asked for while the analysis is being recomputed waits for it, and is built from the project and its own analysis', async () => {
  const { edited, before, after } = editedDesign();
  useApp.setState({ ...initial, bootStatus: 'ready', projectLoading: null, serverOnline: false, uiLocale: 'en', project: edited, analysis: before, analysisPending: true });
  const { container } = render(<DocsPanel />);
  await clickFirstCsv(container);
  // asked, and waiting: the analysis the store holds is that of the design before the edit
  await act(async () => { await new Promise((r) => setTimeout(r, 60)); });
  expect(fileJobs()).toEqual([]);
  // the new analysis arrives
  await act(async () => { useApp.setState({ analysis: after, analysisPending: false }); });
  await waitFor(() => expect(fileJobs()).toHaveLength(1));
  expect(fileJobs()[0]).toMatchObject({ project: edited, analysis: after });
  expect(fileJobs()[0].analysis).not.toBe(before);
});

it('the design document shown is built from the pair too — never from the new project with the old analysis', async () => {
  const { edited, before, after } = editedDesign();
  useApp.setState({ ...initial, bootStatus: 'ready', projectLoading: null, serverOnline: false, uiLocale: 'en', project: edited, analysis: before, analysisPending: true });
  const { container } = render(<DocsPanel />);
  await act(async () => { await new Promise((r) => setTimeout(r, 60)); });
  expect(docJobs().filter((input) => input.analysis === before)).toEqual([]);
  // and nothing is shown until then
  expect(container.querySelector('iframe')?.getAttribute('srcdoc') ?? '').not.toContain('design document');
  await act(async () => { useApp.setState({ analysis: after, analysisPending: false }); });
  await waitFor(() => expect(docJobs().some((input) => input.analysis === after)).toBe(true));
  expect(docJobs().every((input) => input.analysis !== before)).toBe(true);
  await waitFor(() => expect(container.querySelector('iframe')?.getAttribute('srcdoc')).toContain('design document'));
});

// another project opened while the analysis was pending — before the job began to wait (it waits 30 ms for the busy state to paint),
// and after: nothing is built for the one asked in, and the wait ends
for (const beforeSwitch of [0, 60]) it(`another project opened while the analysis was pending (${beforeSwitch} ms after the click): nothing is built for the one asked in`, async () => {
  cleanup();
  runDocsJob.mockClear();
  const { edited, before } = editedDesign();
  useApp.setState({ ...initial, bootStatus: 'ready', projectLoading: null, serverOnline: false, uiLocale: 'en', project: edited, analysis: before, analysisPending: true });
  const { container } = render(<DocsPanel />);
  await clickFirstCsv(container);
  await act(async () => { await new Promise((r) => setTimeout(r, beforeSwitch)); });
  expect(fileJobs()).toEqual([]);
  const other = { ...createReferenceProject({ pods: 1 }).project, id: 'another-project' };
  await act(async () => { useApp.setState({ project: other, analysis: analyzeProject(other), analysisPending: false }); });
  await act(async () => { await new Promise((r) => setTimeout(r, 80)); });
  expect(fileJobs()).toEqual([]);
  // and the wait is over: the new project's deliverables are not left behind a busy state
  await waitFor(() => expect([...container.querySelectorAll('button')].find((b) => b.getAttribute('aria-label')?.endsWith(' · CSV'))?.disabled).toBe(false));
});

it('without a worker the document is written on the main thread — not from an analysis that is being recomputed either', async () => {
  vi.unstubAllGlobals();
  const { edited, before, after } = editedDesign();
  useApp.setState({ ...initial, bootStatus: 'ready', projectLoading: null, serverOnline: false, uiLocale: 'en', project: edited, analysis: before, analysisPending: true });
  const { container } = render(<DocsPanel />);
  expect(container.querySelector('iframe')?.getAttribute('srcdoc') ?? '').not.toContain('rack');
  await act(async () => { useApp.setState({ analysis: after, analysisPending: false }); });
  expect(container.querySelector('iframe')?.getAttribute('srcdoc')).toContain('<html');
  expect(runDocsJob).not.toHaveBeenCalled();
});

it('with the analysis in step, a deliverable is built at once', async () => {
  const { edited, after } = editedDesign();
  useApp.setState({ ...initial, bootStatus: 'ready', projectLoading: null, serverOnline: false, uiLocale: 'en', project: edited, analysis: after, analysisPending: false });
  const { container } = render(<DocsPanel />);
  await clickFirstCsv(container);
  await waitFor(() => expect(fileJobs()).toHaveLength(1));
  expect(fileJobs()[0]).toMatchObject({ project: edited, analysis: after });
});

it('a CFD snapshot stored since is in the next deliverable: the bundle cached for the analysis is not reused without it', async () => {
  const { edited, after } = editedDesign();
  useApp.setState({ ...initial, bootStatus: 'ready', projectLoading: null, serverOnline: false, uiLocale: 'en', project: edited, analysis: after, analysisPending: false });
  const { container } = render(<DocsPanel />);
  const csv = () => [...container.querySelectorAll('button')].find((b) => b.getAttribute('aria-label')?.endsWith(' · CSV'))!;
  await act(async () => { fireEvent.click(csv()); });
  await waitFor(() => expect(fileJobs()).toHaveLength(1));
  await waitFor(() => expect(csv().disabled).toBe(false));
  // a CFD run is stored into the project as a record: no new analysis, the same analysis object
  const snapshot = { id: 'cfd-run-1', hallId: edited.halls[0].id, at: new Date().toISOString(), layoutHash: 'h', maxInletC: 31.5, racks: [] };
  await act(async () => { useApp.setState({ project: { ...edited, thermalSnapshots: [snapshot] } }); });
  await act(async () => { fireEvent.click(csv()); });
  await waitFor(() => expect(fileJobs()).toHaveLength(2));
  expect(fileJobs()[1].project.thermalSnapshots).toEqual([snapshot]);
  expect(fileJobs()[1].key).not.toBe(fileJobs()[0].key);
  expect(fileJobs()[1].analysis).toBe(after);
});
