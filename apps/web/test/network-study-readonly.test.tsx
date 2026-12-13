// @vitest-environment happy-dom
// In read-only mode (another person holds the project lock) the network design study is still there to be used: a draft can be
// checked and reset — that is a local simulation. Applying it writes the project, so those buttons are disabled like every other
// edit control once a check has made them available. They used to sit inside the exemption that keeps view controls usable.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { analyzeProject, createReferenceProject, type Project, type ProjectAnalysis } from '@aidc/core';
import { NetworkStudy } from '../src/panels/NetworkStudy.tsx';
import { ReadOnlyFieldset } from '../src/ui/Collab.tsx';
import { useApp } from '../src/store/appStore.ts';

const initial = useApp.getState();
const project: Project = createReferenceProject({ pods: 1 }).project;
const analysis: ProjectAnalysis = analyzeProject(project);
/** answers the study's request with an analysis, as the network study worker would */
class FakeWorker {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: { message: string }) => void) | null = null;
  onmessageerror: (() => void) | null = null;
  postMessage() { setTimeout(() => this.onmessage?.({ data: { analysis } }), 0); }
  terminate() { this.onmessage = null; }
}
beforeEach(() => {
  vi.stubGlobal('Worker', FakeWorker);
  useApp.setState({ ...initial, project, analysis, analysisPending: false, uiLocale: 'en', bootStatus: 'ready', serverOnline: false, projectLoading: null, previewProject: null, toast: null, hallId: project.halls[0].id });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); useApp.setState(initial); });

const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;
async function mount(readOnly: boolean) {
  render(<ReadOnlyFieldset readOnly={readOnly}><NetworkStudy active /></ReadOnlyFieldset>);
  await act(async () => { fireEvent.click(button('Check design')); await new Promise((resolve) => setTimeout(resolve, 5)); });
  // the check has made the draft applicable
  expect(button('Check design').disabled).toBe(false);
}

it('read-only: the draft can be checked and reset, but not applied to the project or taken to the layout', async () => {
  await mount(true);
  expect(button('Reset draft').disabled).toBe(false);
  // "Apply and review hall layout" writes the network settings and then opens the layout: an edit
  expect(button('Apply and review hall layout').disabled).toBe(true);
  expect(button('Apply and review hall layout').hasAttribute('data-ro-off')).toBe(true);
  expect(button('Apply network settings').disabled).toBe(true);
  expect(button('Apply network settings').hasAttribute('data-ro-off')).toBe(true);
});

it('with the lock free, a checked draft can be applied', async () => {
  await mount(false);
  expect(button('Reset draft').disabled).toBe(false);
  expect(button('Apply and review hall layout').disabled).toBe(false);
  expect(button('Apply network settings').disabled).toBe(false);
});
