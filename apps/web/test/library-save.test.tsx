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
