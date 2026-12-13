// @vitest-environment happy-dom
// "Reset to the reference template" replaces the whole design. The confirmation says Undo is available afterwards, and what
// was replaced has to survive: one Undo step away here, and as a version of its own on the server (the save that stores the
// reset says what it replaces).
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act } from '@testing-library/react';
import type { Project } from '@aidc/core';
import { useApp } from '../src/store/appStore.ts';
import { api } from '../src/app/api.ts';

const initial = useApp.getState();
const REV = '2026-12-13T09:00:00.000Z';
const SAVED = '2026-12-13T09:05:00.000Z';
/** the project as the user left it before the reset: the start project with a name and a site of its own */
const designed = (): Project => ({ ...structuredClone(initial.project), name: 'My hall', site: { ...initial.project.site, location: 'Incheon' } });

beforeEach(() => { vi.useFakeTimers(); localStorage.clear(); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); useApp.setState(initial); localStorage.clear(); });

async function reset(online: boolean) {
  const previous = designed();
  useApp.setState({ ...initial, project: previous, serverOnline: online, projectAdmin: online, bootStatus: 'ready', uiLocale: 'en', saveOrigin: { baseRevision: REV }, dirty: false, past: [], future: [], toast: null });
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
  const create = vi.spyOn(api, 'createProject').mockResolvedValue(structuredClone(initial.project));
  const save = vi.spyOn(api, 'saveProject').mockImplementation(async (p) => ({ ...p, updatedAt: SAVED }));
  vi.spyOn(api, 'listProjects').mockResolvedValue([]);
  await act(async () => { await useApp.getState().resetProjectToTemplate('reference'); });
  return { previous, create, save };
}

it('the reset design is one Undo step away, and the save tells the server what it replaces', async () => {
  const { previous, save } = await reset(true);
  // the template is in place again, under the same id and name
  expect(useApp.getState().project).toMatchObject({ id: previous.id, name: 'My hall', site: { location: initial.project.site.location } });
  expect(useApp.getState().toast).toMatchObject({ kind: 'ok' });
  // this save replaces the whole design; the server keeps what it replaces as a version
  expect(save).toHaveBeenCalledTimes(1);
  expect(save.mock.calls[0][1]).toBe(REV);
  expect(save.mock.calls[0][4]).toBe('template-reset');
  // … and the replaced design is still one Undo step away
  expect(useApp.getState().past).toEqual([previous]);
  expect(useApp.getState().future).toEqual([]);
  act(() => useApp.getState().undo());
  expect(useApp.getState().project).toBe(previous);
  expect(useApp.getState().dirty).toBe(true);
  // redo goes back to the reset state
  act(() => useApp.getState().redo());
  expect(useApp.getState().project.site.location).toBe(initial.project.site.location);
  expect(useApp.getState().project.name).toBe('My hall');
  // the reason belongs to that one save: a later save is an ordinary one
  await act(async () => { await useApp.getState().save('manual'); });
  expect(save.mock.calls.at(-1)?.[4]).toBeUndefined();
});

it('offline: the built-in template is used, nothing is sent, and the design is still one Undo step away', async () => {
  const { previous, create, save } = await reset(false);
  expect(create).not.toHaveBeenCalled();
  expect(save).not.toHaveBeenCalled();
  expect(useApp.getState().project).toMatchObject({ id: previous.id, name: 'My hall', site: { location: initial.project.site.location } });
  expect(useApp.getState().past).toEqual([previous]);
  act(() => useApp.getState().undo());
  expect(useApp.getState().project).toBe(previous);
});

it('the API layer sends the reason as a header, and nothing for an ordinary save', async () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
  const project = designed();
  const header = (call: unknown[]) => {
    const headers = (call[1] as { headers: Headers | Record<string, string> }).headers;
    return headers instanceof Headers ? headers.get('x-aidc-before') : (headers as Record<string, string>)['x-aidc-before'];
  };
  await expect(api.saveProject(project, REV, false, undefined, 'template-reset')).rejects.toThrow();
  expect(header(vi.mocked(fetch).mock.calls.at(-1)!)).toBe('template-reset');
  await expect(api.saveProject(project, REV)).rejects.toThrow();
  expect(header(vi.mocked(fetch).mock.calls.at(-1)!)).toBeUndefined();
});

it('an edit made while the template is being prepared cancels the reset, and says so', async () => {
  const previous = designed();
  useApp.setState({ ...initial, project: previous, serverOnline: true, projectAdmin: true, bootStatus: 'ready', uiLocale: 'en', saveOrigin: { baseRevision: REV }, dirty: false, past: [], future: [], toast: null });
  let release!: (p: Project) => void;
  vi.spyOn(api, 'createProject').mockImplementation(() => new Promise<Project>((resolve) => { release = resolve; }));
  const save = vi.spyOn(api, 'saveProject').mockResolvedValue(previous);
  let pending!: Promise<void>;
  act(() => { pending = useApp.getState().resetProjectToTemplate('reference'); });
  // the user keeps working while the request is in flight
  act(() => { useApp.getState().update((d) => { d.site.location = 'Busan'; }); });
  await act(async () => { release(structuredClone(initial.project)); await pending; });
  const edited = useApp.getState().project;
  expect(edited.site.location).toBe('Busan');
  expect(useApp.getState().toast).toMatchObject({ kind: 'info' });
  expect(useApp.getState().toast?.text).toContain('cancelled');
  expect(save).not.toHaveBeenCalled();
  expect(useApp.getState().past).toEqual([previous]);
});
