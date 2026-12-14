// @vitest-environment happy-dom
// Deleting the open project moves the workspace to the next one. When that next project cannot be opened — the server fails on
// the read — the workspace used to stay in the deleted project (clean, so the next edit brought it back as a browser copy), and
// the "open failed" error was replaced by "Moved … to Recently deleted". It now goes to Home and says both.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act } from '@testing-library/react';
import { createReferenceProject, type Project } from '@aidc/core';
import { useApp, type ProjectActionResult } from '../src/store/appStore.ts';
import { api } from '../src/app/api.ts';
import { readCachedProject, writeCachedProject } from '../src/app/projectDrafts.ts';

const initial = useApp.getState();
const project = (id: string, name: string): Project => ({ ...structuredClone(initial.project), id, name, updatedAt: '2026-12-13T09:00:00.000Z' });
const a = project('proj-a', 'Hall A'), b = project('proj-b', 'Hall B');
const item = (p: Project) => ({ id: p.id, name: p.name, updatedAt: p.updatedAt });

beforeEach(() => {
  localStorage.clear();
  useApp.setState({ ...initial, bootStatus: 'ready', serverOnline: true, projectAdmin: true, uiLocale: 'en', project: a, atHome: false, dirty: false, saveOrigin: { baseRevision: a.updatedAt }, projects: [item(a), item(b)], toast: null, past: [], future: [] });
  vi.spyOn(api, 'deleteProject').mockResolvedValue(undefined as never);
  vi.spyOn(api, 'listProjects').mockResolvedValue([item(b)]);
  vi.spyOn(api, 'listTrash').mockResolvedValue([]);
});
afterEach(() => { vi.restoreAllMocks(); useApp.setState(initial); localStorage.clear(); });

it('the workspace moves to the next project', async () => {
  vi.spyOn(api, 'getProject').mockResolvedValue(b);
  let result!: ProjectActionResult;
  await act(async () => { result = await useApp.getState().deleteProject('proj-a'); });
  expect(result).toEqual({ ok: true });
  expect(useApp.getState()).toMatchObject({ atHome: false, project: { id: 'proj-b' } });
  expect(useApp.getState().toast).toMatchObject({ kind: 'ok' });
  expect(useApp.getState().toast?.text).toContain('Moved Hall A to Recently deleted');
});

it('when the next project cannot be opened, the workspace leaves the deleted one for Home and says what happened', async () => {
  vi.spyOn(api, 'getProject').mockRejectedValue(new Error('500 Internal Server Error'));
  let result!: ProjectActionResult;
  await act(async () => { result = await useApp.getState().deleteProject('proj-a'); });
  expect(result).toEqual({ ok: true });
  expect(useApp.getState().atHome).toBe(true);
  expect(useApp.getState().toast).toMatchObject({ kind: 'info' });
  expect(useApp.getState().toast?.text).toContain('Moved Hall A to Recently deleted');
  expect(useApp.getState().toast?.text).toContain('Hall B');
  // the deleted project is not offered as the one to continue
  expect(useApp.getState().projects.some((p) => p.id === 'proj-a')).toBe(false);
});

it('with no other project left, the workspace goes to Home as well', async () => {
  vi.mocked(api.listProjects).mockResolvedValue([]);
  await act(async () => { await useApp.getState().deleteProject('proj-a'); });
  expect(useApp.getState().atHome).toBe(true);
});

// Measured before this was seen to: with the project saved, its copy cached for an offline start and it the one last opened,
// deleting it (and nothing else to open) put the workspace on Home — and left the deleted project the current one, with the
// workspace "opened": the brand button offered "Back to work: Hall A" and returned to the deleted project, and a start
// without the server reopened it from the cached copy.
it('and Home is the first visit again: nothing to go back to, nothing cached to reopen, nothing left as last opened', async () => {
  await writeCachedProject(a);
  localStorage.setItem('aidc:lastProjectId', a.id);
  useApp.setState({ workspaceOpened: true });
  vi.mocked(api.listProjects).mockResolvedValue([]);
  await act(async () => { await useApp.getState().deleteProject('proj-a'); });
  const state = useApp.getState();
  expect(state).toMatchObject({ atHome: true, workspaceOpened: false, saveOrigin: { baseRevision: null } });
  expect(state.project.id).not.toBe('proj-a');
  expect(localStorage.getItem('aidc:lastProjectId')).toBeNull();
  expect(await readCachedProject()).toBeNull();
});
