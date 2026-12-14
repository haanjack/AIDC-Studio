// @vitest-environment happy-dom
// The catalog library is saved through the server. Two failures look alike and are not: a lost connection keeps the edit as an
// offline-dirty browser cache that syncs later; a server rejection (locked by another user, invalid content, too large) saves
// nothing at all. The message has to say which one happened, and a rejected save is reported as not saved to every caller.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act } from '@testing-library/react';
import { libraryCache, storeHooks, useApp } from '../src/store/appStore.ts';
import { api } from '../src/app/api.ts';
import type { CatalogLibrary } from '@aidc/core';

const initial = useApp.getState();
const DIRTY_KEY = 'aidc:catalogLibraryDirty';
const CACHE_KEY = 'aidc:catalogLibrary';
const withItem = (): CatalogLibrary => ({ items: [...libraryCache.items, { ...libraryCache.items[0], id: 'test-library-item' }], cables: libraryCache.cables });
const savedHere = () => libraryCache.items.some((item) => item.id === 'test-library-item');
const save = async (lib: CatalogLibrary) => {
  let ok: boolean | undefined;
  await act(async () => { ok = await useApp.getState().saveLibrary(lib); });
  return ok;
};

beforeEach(() => {
  useApp.setState({ ...initial, uiLocale: 'en', serverOnline: true, libraryDirty: false, toast: null });
  libraryCache.items = libraryCache.items.filter((item) => item.id !== 'test-library-item');
  localStorage.clear();
});
afterEach(() => { storeHooks.beforeEdit = undefined; storeHooks.onSaveError = undefined; storeHooks.isReadOnly = undefined; vi.restoreAllMocks(); useApp.setState(initial); localStorage.clear(); });

it('a server rejection saves nothing, here or on the server, and does not pretend the edit is kept', async () => {
  vi.spyOn(api, 'putCatalogLibrary').mockRejectedValue(new Error('423 Locked: another user is editing this project'));
  const put = vi.mocked(api.putCatalogLibrary);
  expect(await save(withItem())).toBe(false);
  expect(put).toHaveBeenCalledTimes(1);
  expect(savedHere()).toBe(false);
  expect(useApp.getState().libraryDirty).toBe(false);
  expect(localStorage.getItem(DIRTY_KEY)).toBeNull();
  expect(useApp.getState().toast).toMatchObject({ kind: 'error' });
  expect(useApp.getState().toast?.text).toContain('nothing was saved');
  expect(useApp.getState().toast?.text).toContain('423 Locked');
  expect(useApp.getState().toast?.text).not.toContain('browser cache');
});

it('a lost connection keeps the edit in the browser cache, marked to sync when the server is back', async () => {
  vi.spyOn(api, 'putCatalogLibrary').mockRejectedValue(new TypeError('Failed to fetch'));
  expect(await save(withItem())).toBe(true);
  expect(savedHere()).toBe(true);
  expect(useApp.getState().libraryDirty).toBe(true);
  expect(localStorage.getItem(DIRTY_KEY)).toBe('1');
  expect(JSON.parse(localStorage.getItem(CACHE_KEY) ?? '{}').items.some((item: { id: string }) => item.id === 'test-library-item')).toBe(true);
  expect(useApp.getState().toast).toMatchObject({ kind: 'error' });
  expect(useApp.getState().toast?.text).toContain('browser cache');
  expect(useApp.getState().toast?.text).not.toContain('nothing was saved');
});

it('a rejected save is still rejected when the message does not look like an HTTP error', async () => {
  vi.spyOn(api, 'putCatalogLibrary').mockRejectedValue(new Error('catalog-library-invalid'));
  expect(await save(withItem())).toBe(false);
  expect(savedHere()).toBe(false);
  expect(useApp.getState().libraryDirty).toBe(false);
});

it('no request is made and nothing is saved while another holder has the project lock', async () => {
  const put = vi.spyOn(api, 'putCatalogLibrary').mockResolvedValue({ items: [], cables: [] });
  storeHooks.beforeEdit = () => false;
  expect(await save(withItem())).toBe(false);
  expect(put).not.toHaveBeenCalled();
  expect(savedHere()).toBe(false);
});

// Measured before this was seen to: the push of an offline edit to the server was slow; while it was in flight the user
// saved the library as they had it now; the push's answer came back and put the offline edit's library in its place — in the
// cache and in localStorage.
it('a slow push of the offline edits does not overwrite a library saved after it started', async () => {
  const offline = withItem();
  (offline.items[offline.items.length - 1] as { id: string }).id = 'old-offline-item';
  localStorage.setItem(CACHE_KEY, JSON.stringify(offline));
  useApp.setState({ ...initial, uiLocale: 'en', serverOnline: true, libraryDirty: true });
  const now = { items: [{ ...libraryCache.items[0], id: 'new-saved-item' }], cables: [] } as CatalogLibrary;
  let letGo!: (lib: CatalogLibrary) => void;
  const put = vi.spyOn(api, 'putCatalogLibrary')
    .mockImplementationOnce(() => new Promise<CatalogLibrary>((resolve) => { letGo = resolve; }))
    .mockResolvedValueOnce(now);
  let loading!: Promise<void>;
  await act(async () => { loading = useApp.getState().loadLibrary(); });
  expect(put).toHaveBeenCalledTimes(1);                 // the push of the offline edit is in flight
  let ok!: boolean;
  await act(async () => { ok = await useApp.getState().saveLibrary(now); });
  expect(ok).toBe(true);
  expect(libraryCache.items.some((item) => item.id === 'new-saved-item')).toBe(true);
  // the push's answer comes late
  await act(async () => { letGo(offline); await loading; });
  expect(libraryCache.items.some((item) => item.id === 'old-offline-item')).toBe(false);
  expect(libraryCache.items.some((item) => item.id === 'new-saved-item')).toBe(true);
  expect(localStorage.getItem(CACHE_KEY)).not.toContain('old-offline-item');
});

it('a slow load started earlier does not overwrite a library pushed from offline edits after it', async () => {
  const stale = { items: [{ ...libraryCache.items[0], id: 'stale-server-item' }], cables: [] } as CatalogLibrary;
  const offline = { items: [{ ...libraryCache.items[0], id: 'pushed-offline-item' }], cables: [] } as CatalogLibrary;
  useApp.setState({ ...initial, uiLocale: 'en', serverOnline: true, libraryDirty: false });
  let resolveGet!: (lib: CatalogLibrary) => void;
  vi.spyOn(api, 'getCatalogLibrary').mockImplementationOnce(() => new Promise<CatalogLibrary>((r) => { resolveGet = r; }));
  vi.spyOn(api, 'putCatalogLibrary').mockResolvedValueOnce(offline);
  let earlyLoad!: Promise<void>;
  await act(async () => { earlyLoad = useApp.getState().loadLibrary(); });
  // while that load is in flight, an offline-dirty push runs and succeeds
  localStorage.setItem(CACHE_KEY, JSON.stringify(offline));
  useApp.setState({ libraryDirty: true });
  await act(async () => { await useApp.getState().loadLibrary(); });
  expect(libraryCache.items.some((item) => item.id === 'pushed-offline-item')).toBe(true);
  // the earlier load now arrives late — must not overwrite the pushed library
  await act(async () => { resolveGet(stale); await earlyLoad; });
  expect(libraryCache.items.some((item) => item.id === 'stale-server-item')).toBe(false);
  expect(libraryCache.items.some((item) => item.id === 'pushed-offline-item')).toBe(true);
});

// ── the library changed on the server since it was loaded here ──
// A stand-in for the server's library: it has a revision; a save made on a revision that is no longer current is refused
// with 412 and the library as it is (as PUT /api/catalog/custom does).
function fakeServer(initial: CatalogLibrary) {
  // as it is after one change since the library this browser loaded (rev-0)
  const state = { current: initial, revision: 'rev-1', saves: 1, refuse: false };
  const put = vi.spyOn(api, 'putCatalogLibrary').mockImplementation(async (lib, _projectId, revision) => {
    if (state.refuse || (revision && revision !== state.revision)) {
      throw Object.assign(new Error('412 Precondition Failed — {"code":"library-changed","error":"the catalog library was changed since your base revision — merge and save again"}'),
        { status: 412, body: { code: 'library-changed', revision: state.revision, items: state.current.items, cables: state.current.cables } });
    }
    state.current = { items: lib.items ?? [], cables: lib.cables ?? [] };
    state.revision = `rev-${++state.saves}`;
    return { ...state.current, revision: state.revision };
  });
  return { put, state, change: (next: CatalogLibrary) => { state.current = next; state.revision = `rev-${++state.saves}`; } };
}
const BASE_KEY = 'aidc:catalogLibraryBase';
const item = (id: string, extra: object = {}) => ({ ...libraryCache.items[0], id, name: id, ...extra });
const cacheIds = () => libraryCache.items.map((entry) => entry.id);
// this browser loads the library from the server, at revision rev-0
const loaded = async (items: CatalogLibrary['items']) => {
  vi.spyOn(api, 'getCatalogLibrary').mockResolvedValue({ items, cables: [], revision: 'rev-0' });
  await act(async () => { await useApp.getState().loadLibrary(); });
};
// an edit made without the server, kept in the browser as dirty
const offlineEdit = async (items: CatalogLibrary['items']) => {
  useApp.setState({ serverOnline: false });
  expect(await save({ items, cables: [] })).toBe(true);
  expect(useApp.getState().libraryDirty).toBe(true);
  useApp.setState({ serverOnline: true });
};
const revisions = (server: ReturnType<typeof fakeServer>) => server.put.mock.calls.map((call) => call[2]);

it('a save the server refuses because the library changed there keeps what changed there: merged, and saved once more', async () => {
  const mine = item('a-item');
  await loaded([mine]);
  const server = fakeServer({ items: [mine, item('their-item')], cables: [] });   // an entry added there, after this browser loaded
  expect(await save({ items: [{ ...mine, name: 'Edited here' }], cables: [] })).toBe(true);
  expect(revisions(server)).toEqual(['rev-0', 'rev-1']);                          // the first on what was loaded, the second on the server's
  expect(cacheIds()).toEqual(['a-item', 'their-item']);
  expect(libraryCache.items[0].name).toBe('Edited here');
  expect(JSON.parse(localStorage.getItem(CACHE_KEY) ?? '{}')).toMatchObject({ items: [{ id: 'a-item' }, { id: 'their-item' }], revision: 'rev-2' });
  expect(useApp.getState().toast).toMatchObject({ kind: 'info' });
  expect(useApp.getState().toast?.text).toMatch(/1 entries/);
  expect(useApp.getState().libraryDirty).toBe(false);
});

it('changed in both places: the server\'s version is saved, and the change made here is said not to be', async () => {
  const [a, gone, kept] = [item('a-item'), item('gone-item'), item('kept-item')];
  await loaded([a, gone, kept]);
  const server = fakeServer({ items: [{ ...a, name: 'Changed there' }, gone, { ...kept, name: 'Changed there' }], cables: [] });
  // a is edited here; gone and kept are deleted here
  expect(await save({ items: [{ ...a, name: 'Changed here' }], cables: [] })).toBe(true);
  // a: changed in both — the server's. gone: deleted here, not changed there — deleted. kept: deleted here, changed there — kept.
  expect(server.state.current.items.map((entry) => `${entry.id}:${entry.name}`)).toEqual(['a-item:Changed there', 'kept-item:Changed there']);
  expect(cacheIds()).toEqual(['a-item', 'kept-item']);
  expect(useApp.getState().toast?.text).toContain('a-item');
  expect(useApp.getState().toast?.text).toMatch(/1 entries/);
});

it('changed on the server again while the merged save was in flight: nothing is saved, and it is said', async () => {
  const mine = item('a-item');
  await loaded([mine]);
  const server = fakeServer({ items: [mine, item('their-item')], cables: [] });
  server.state.refuse = true;
  expect(await save({ items: [{ ...mine, name: 'Edited here' }, item('mine-item')], cables: [] })).toBe(false);
  expect(server.put).toHaveBeenCalledTimes(2);
  expect(cacheIds()).toEqual(['a-item']);                                       // as it was
  expect(useApp.getState().libraryDirty).toBe(false);
  expect(localStorage.getItem(DIRTY_KEY)).toBeNull();
  expect(useApp.getState().toast).toMatchObject({ kind: 'error' });
  expect(useApp.getState().toast?.text).toMatch(/changed on the server while it was being saved — nothing was saved/);
  expect(useApp.getState().toast?.text).toContain('library-changed');
});

it('the push of offline edits is made on the revision they were made on, and merged the same way', async () => {
  const [a, gone] = [item('a-item'), item('gone-item')];
  await loaded([a, gone]);
  // offline: a is edited, one is added, one is deleted
  await offlineEdit([{ ...a, name: 'Edited offline' }, item('offline-item')]);
  expect(JSON.parse(localStorage.getItem(BASE_KEY) ?? 'null')).toMatchObject({ items: [{ id: 'a-item' }, { id: 'gone-item' }] });
  const server = fakeServer({ items: [a, gone, item('their-item')], cables: [] });   // added there while this browser was away
  await act(async () => { await useApp.getState().loadLibrary(); });
  expect(revisions(server)).toEqual(['rev-0', 'rev-1']);
  // the edit, the addition and the deletion are the browser's; the addition on the server is kept; the deletion stands (it was not changed there)
  expect(server.state.current.items.map((entry) => `${entry.id}:${entry.name}`)).toEqual(['a-item:Edited offline', 'offline-item:offline-item', 'their-item:their-item']);
  expect(cacheIds()).toEqual(['a-item', 'offline-item', 'their-item']);
  expect(useApp.getState().toast?.text).toMatch(/1 entries/);
  expect(useApp.getState().libraryDirty).toBe(false);
  expect(localStorage.getItem(DIRTY_KEY)).toBeNull();
  expect(localStorage.getItem(BASE_KEY)).toBeNull();
});

it('the push of offline edits refused twice leaves them marked to sync, and says why', async () => {
  const a = item('a-item');
  await loaded([a]);
  await offlineEdit([{ ...a, name: 'Edited offline' }]);
  const server = fakeServer({ items: [a, item('their-item')], cables: [] });
  server.state.refuse = true;
  await act(async () => { await useApp.getState().loadLibrary(); });
  expect(server.put).toHaveBeenCalledTimes(2);
  expect(useApp.getState().libraryDirty).toBe(true);
  expect(localStorage.getItem(DIRTY_KEY)).toBe('1');
  expect(useApp.getState().toast).toMatchObject({ kind: 'error' });
  expect(useApp.getState().toast?.text).toMatch(/changed on the server while it was being saved — nothing was saved/);
});

it('a save carries the revision it is made on (If-Match), as a project save carries its base revision', async () => {
  const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify({ items: [], cables: [], revision: 'rev-9' }), { status: 200, headers: { 'content-type': 'application/json' } }));
  const headers = (call: number) => (fetchMock.mock.calls[call][1] as RequestInit).headers as Record<string, string>;
  await api.putCatalogLibrary({ items: [], cables: [] }, 'proj-a', 'rev-8');
  expect(headers(0)['if-match']).toBe('"rev-8"');
  await api.putCatalogLibrary({ items: [], cables: [] }, 'proj-a');
  expect(headers(1)).not.toHaveProperty('if-match');
});

it('the push is made on the revision the cached library says it came from: a page opened anew knows no other', async () => {
  const a = item('a-item');
  await loaded([a]);
  // the browser's library — edited offline — says it came from the server's at rev-7 (the one in memory here is another)
  const cached = JSON.parse(localStorage.getItem(CACHE_KEY) ?? '{}');
  localStorage.setItem(CACHE_KEY, JSON.stringify({ ...cached, revision: 'rev-7' }));
  localStorage.setItem(DIRTY_KEY, '1');
  useApp.setState({ libraryDirty: true });
  const server = fakeServer({ items: [a, item('offline-item')], cables: [] });
  server.state.revision = 'rev-7';                                              // the server's library is still that one
  await act(async () => { await useApp.getState().loadLibrary(); });
  expect(revisions(server)).toEqual(['rev-7']);                                 // made as it is: no refusal, no merge
  expect(useApp.getState().libraryDirty).toBe(false);
});
