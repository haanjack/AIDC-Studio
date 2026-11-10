import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  eventChord, matchesShortcut, parseShortcuts, reservedChord, SHORTCUTS, SHORTCUT_STORAGE_KEY,
  shortcutConflict, shortcutKeys, useShortcuts, validChord, type ShortcutId,
} from '../../web/src/app/shortcuts.ts';
import { pane2DKey, viewportKeyAction } from '../../web/src/view2d/keyscope.ts';

const target = (scope: string) => ({ tagName: 'DIV', closest: (sel: string) => sel === '[data-keyscope]' ? { getAttribute: () => scope } : null });
afterEach(() => { useShortcuts.setState({ overrides: {} }); vi.unstubAllGlobals(); });

describe('shortcut commands and persistence', () => {
  it('has no collisions between default commands that can run in the same scope', () => {
    for (const id of Object.keys(SHORTCUTS) as ShortcutId[]) expect(shortcutConflict(id, SHORTCUTS[id].keys, {}), id).toBeNull();
  });

  it('uses physical codes with exact modifiers, supports Ctrl/Cmd, and ignores composition', () => {
    expect(eventChord({ code: 'KeyZ', ctrlKey: true })).toBe('Mod+KeyZ');
    expect(matchesShortcut('undo', { code: 'KeyZ', metaKey: true })).toBe(true);
    expect(matchesShortcut('undo', { code: 'KeyZ', ctrlKey: true, shiftKey: true })).toBe(false);
    expect(matchesShortcut('redo', { code: 'KeyZ', metaKey: true, shiftKey: true })).toBe(true);
    expect(eventChord({ code: 'KeyZ', isComposing: true })).toBeNull();
    expect(validChord('Shift+Mod+KeyZ')).toBe(false);
    expect(validChord('Mod+KeyZ')).toBe(true);
    expect(reservedChord('Mod+KeyR')).toBe(true);
  });

  it('blocks consumed events, form fields, contenteditable, menus and dialogs', () => {
    expect(matchesShortcut('save', { code: 'KeyS', ctrlKey: true, defaultPrevented: true })).toBe(false);
    for (const tagName of ['INPUT', 'TEXTAREA', 'SELECT']) expect(matchesShortcut('rotate', { code: 'KeyR', target: { tagName } })).toBe(false);
    expect(matchesShortcut('rotate', { code: 'KeyR', target: { isContentEditable: true } })).toBe(false);
    expect(matchesShortcut('rotate', { code: 'KeyR', target: { closest: () => ({}) } })).toBe(false);
  });

  it('allows independent 2D and drawing commands but prevents global and viewport conflicts', () => {
    expect(shortcutConflict('drawings.fit', ['KeyM'], {})).toBeNull();
    expect(shortcutConflict('viewport.plan', ['KeyM'], {})).toBe('view2d.measure');
    expect(shortcutConflict('view2d.measure', ['Mod+KeyS'], {})).toBe('save');
    expect(shortcutConflict('save', ['Shift+KeyW'], {})).toBe('view3d.forward');
    expect(useShortcuts.getState().assign('view3d.forward', ['Shift+KeyU'])).toBe(false);
  });

  it('writes a remap, removes all old alternatives, disables it and restores defaults', () => {
    const writes = new Map<string, string>();
    vi.stubGlobal('localStorage', { setItem: (k: string, v: string) => writes.set(k, v) });
    expect(useShortcuts.getState().assign('redo', ['Mod+KeyU'])).toBe(true);
    expect(matchesShortcut('redo', { code: 'KeyY', ctrlKey: true })).toBe(false);
    expect(matchesShortcut('redo', { code: 'KeyU', ctrlKey: true })).toBe(true);
    expect(parseShortcuts(writes.get(SHORTCUT_STORAGE_KEY)!)).toEqual({ redo: ['Mod+KeyU'] });
    expect(useShortcuts.getState().assign('redo', [])).toBe(true);
    expect(shortcutKeys('redo')).toEqual([]);
    expect(useShortcuts.getState().restore('redo')).toBeNull();
    expect(shortcutKeys('redo')).toEqual(SHORTCUTS.redo.keys);
  });

  it('will not restore an occupied default and can restore the complete map', () => {
    useShortcuts.getState().assign('save', []);
    useShortcuts.getState().assign('undo', ['Mod+KeyS']);
    expect(useShortcuts.getState().restore('save')).toBe('undo');
    expect(shortcutKeys('save')).toEqual([]);
    useShortcuts.getState().restore();
    expect(shortcutKeys('save')).toEqual(['Mod+KeyS']);
  });

  it('loads valid complete swaps, discards unsafe data, and tolerates blocked storage', () => {
    expect(parseShortcuts('{bad')).toEqual({});
    expect(parseShortcuts('null')).toEqual({});
    expect(parseShortcuts(JSON.stringify({ save: ['Mod+KeyZ'], undo: ['Mod+KeyS'] }))).toEqual({ save: ['Mod+KeyZ'], undo: ['Mod+KeyS'] });
    expect(parseShortcuts(JSON.stringify({ save: ['Mod+KeyZ'] }))).toEqual({});
    expect(parseShortcuts(JSON.stringify({ missing: ['KeyU'], save: ['Mod+KeyR'], undo: 5 }))).toEqual({});
    expect(parseShortcuts(JSON.stringify({ 'view3d.forward': ['Mod+KeyU'] }))).toEqual({});
    vi.stubGlobal('localStorage', { setItem: () => { throw new Error('disabled'); } });
    expect(useShortcuts.getState().assign('save', ['Mod+KeyU'])).toBe(true);
  });

  it('dispatches customized viewport and 2D actions while retiring their previous keys', () => {
    expect(useShortcuts.getState().assign('viewport.plan', ['KeyU'])).toBe(true);
    expect(viewportKeyAction({ code: 'KeyU', target: target('view3d') })).toEqual({ kind: 'mode', mode: 'plan' });
    expect(viewportKeyAction({ code: 'Digit2', target: target('view3d') })).toBeNull();
    expect(useShortcuts.getState().assign('view2d.measure', ['KeyJ'])).toBe(true);
    expect(pane2DKey({ code: 'KeyJ', target: target('view2d') }, false)).toBe('tool-measure');
    expect(pane2DKey({ code: 'KeyM', target: target('view2d') }, false)).toBeNull();
    expect(pane2DKey({ code: 'KeyJ', target: target('drawings') }, false)).toBeNull();
  });
});
