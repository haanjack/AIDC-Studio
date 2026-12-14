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
