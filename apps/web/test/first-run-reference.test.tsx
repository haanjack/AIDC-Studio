// @vitest-environment happy-dom
// First run: the store's built-in start project and the project the server seeds into an empty store share one fixed id. A new
// browser profile loads nothing, so the built-in copy sits under Home WITHOUT a server base revision. Opening the project from the
// Home list must then read the server copy — the built-in copy could never be saved (a PUT needs If-Match with the base revision).
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act } from '@testing-library/react';
import { useApp } from '../src/store/appStore.ts';
import { api } from '../src/app/api.ts';

const initial = useApp.getState();
const SERVER_REV = '2026-11-30T09:00:00.000Z';

beforeEach(() => {
  useApp.setState({
    ...initial, bootStatus: 'ready', serverOnline: true, atHome: true, workspaceOpened: false, projectLoading: null, linkedProjectMissing: false,
    project: structuredClone(initial.project), saveOrigin: { baseRevision: null }, dirty: false, past: [], future: [],
  });
});
afterEach(() => { vi.restoreAllMocks(); localStorage.clear(); useApp.setState(initial); });

/** The copy on the server differs from the built-in one (it was edited earlier). */
function serverSeededCopy() {
  return { ...structuredClone(initial.project), client: 'ACME Corp', updatedAt: SERVER_REV };
}

it('a first visit opens the server copy of the reference project, not the built-in start project that shares its id', async () => {
  const serverCopy = serverSeededCopy();
  const get = vi.spyOn(api, 'getProject').mockResolvedValue(serverCopy);
  vi.spyOn(api, 'listProjects').mockResolvedValue([]);
  const save = vi.spyOn(api, 'saveProject').mockResolvedValue({ ...serverCopy, updatedAt: '2026-11-30T09:05:00.000Z' });

  await act(async () => { await useApp.getState().openProject(serverCopy.id, { name: serverCopy.name }); });

  expect(get).toHaveBeenCalledWith(serverCopy.id, expect.anything());
  expect(useApp.getState()).toMatchObject({
    atHome: false, project: { id: serverCopy.id, client: 'ACME Corp' },
    saveOrigin: { baseRevision: SERVER_REV }, dirty: false, saveStatus: 'idle',
  });
  // the first edit is saved against the server revision (it used to be a PUT without If-Match → 428, kept browser-local only)
  act(() => useApp.getState().update((d) => { d.site.location = 'Incheon'; }));
  await act(async () => { await useApp.getState().save('manual'); });
  expect(save.mock.calls.at(-1)?.[1]).toBe(SERVER_REV);
  expect(useApp.getState()).toMatchObject({ dirty: false, saveStatus: 'idle', saveOrigin: { baseRevision: '2026-11-30T09:05:00.000Z' } });
});

it('the in-memory copy is still opened directly when it is the saved copy (base revision known, pending creation, or offline)', async () => {
  const get = vi.spyOn(api, 'getProject').mockResolvedValue(serverSeededCopy());
  vi.spyOn(api, 'listProjects').mockResolvedValue([]);

  useApp.setState({ saveOrigin: { baseRevision: SERVER_REV } });
  await act(async () => { await useApp.getState().openProject(initial.project.id); });
  expect(get).not.toHaveBeenCalled();
  expect(useApp.getState()).toMatchObject({ atHome: false, saveOrigin: { baseRevision: SERVER_REV } });

  useApp.setState({ atHome: true, saveOrigin: { baseRevision: null, pendingCreation: true } });
  await act(async () => { await useApp.getState().openProject(initial.project.id); });
  expect(get).not.toHaveBeenCalled();
  expect(useApp.getState()).toMatchObject({ atHome: false, saveOrigin: { pendingCreation: true } });

  useApp.setState({ atHome: true, saveOrigin: { baseRevision: null }, serverOnline: false });
  await act(async () => { await useApp.getState().openProject(initial.project.id); });
  expect(get).not.toHaveBeenCalled();
  expect(useApp.getState()).toMatchObject({ atHome: false, saveOrigin: { baseRevision: null } });
});
