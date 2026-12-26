import { create } from 'zustand';

export type ShortcutScope = 'global' | 'home' | 'viewport' | 'view2d' | 'view3d' | 'drawings';
const define = <T extends Record<string, { scope: ShortcutScope; keys: string[] }>>(value: T) => value;
export const SHORTCUTS = define({
  undo: { scope: 'global', keys: ['Mod+KeyZ'] },
  redo: { scope: 'global', keys: ['Mod+Shift+KeyZ', 'Mod+KeyY'] },
  save: { scope: 'global', keys: ['Mod+KeyS'] },
  delete: { scope: 'global', keys: ['Delete', 'Backspace'] },
  rotate: { scope: 'global', keys: ['KeyR'] },
  focus: { scope: 'global', keys: ['KeyF'] },
  quickFind: { scope: 'global', keys: ['Mod+KeyK'] },
  panel: { scope: 'global', keys: ['Mod+Shift+KeyL'] },
  help: { scope: 'global', keys: ['Shift+Slash'] },
  settings: { scope: 'global', keys: ['Mod+Comma'] },
  'viewport.3d': { scope: 'viewport', keys: ['Digit1'] },
  'viewport.plan': { scope: 'viewport', keys: ['Digit2'] },
  'viewport.section': { scope: 'viewport', keys: ['Digit3'] },
  'viewport.elevation': { scope: 'viewport', keys: ['Digit4'] },
  'viewport.split': { scope: 'viewport', keys: ['Digit5'] },
  'view2d.select': { scope: 'view2d', keys: ['KeyV'] },
  'view2d.pan': { scope: 'view2d', keys: ['KeyH'] },
  'view2d.measure': { scope: 'view2d', keys: ['KeyM'] },
  'view2d.cut': { scope: 'view2d', keys: ['KeyC'] },
  'view2d.flip': { scope: 'view2d', keys: ['KeyX'] },
  'view2d.nudge-': { scope: 'view2d', keys: ['Comma'] },
  'view2d.nudge+': { scope: 'view2d', keys: ['Period'] },
  'view2d.fine-': { scope: 'view2d', keys: ['Alt+Comma'] },
  'view2d.fine+': { scope: 'view2d', keys: ['Alt+Period'] },
  'view2d.prev': { scope: 'view2d', keys: ['BracketLeft'] },
  'view2d.next': { scope: 'view2d', keys: ['BracketRight'] },
  'view2d.layers': { scope: 'view2d', keys: ['KeyL'] },
  'view2d.annotations': { scope: 'view2d', keys: ['KeyT'] },
  'view2d.snap': { scope: 'view2d', keys: ['KeyG'] },
  'view2d.fit': { scope: 'view2d', keys: ['Digit0', 'Numpad0'] },
  'view2d.zoomIn': { scope: 'view2d', keys: ['Equal', 'NumpadAdd'] },
  'view2d.zoomOut': { scope: 'view2d', keys: ['Minus', 'NumpadSubtract'] },
  'view3d.forward': { scope: 'view3d', keys: ['KeyW', 'ArrowUp'] },
  'view3d.back': { scope: 'view3d', keys: ['KeyS', 'ArrowDown'] },
  'view3d.left': { scope: 'view3d', keys: ['KeyA', 'ArrowLeft'] },
  'view3d.right': { scope: 'view3d', keys: ['KeyD', 'ArrowRight'] },
  'view3d.yawLeft': { scope: 'view3d', keys: ['KeyQ'] },
  'view3d.yawRight': { scope: 'view3d', keys: ['KeyE'] },
  'view3d.lookUp': { scope: 'view3d', keys: ['KeyR'] },
  'view3d.lookDown': { scope: 'view3d', keys: ['KeyF'] },
  'drawings.prev': { scope: 'drawings', keys: ['BracketLeft', 'PageUp'] },
  'drawings.next': { scope: 'drawings', keys: ['BracketRight', 'PageDown'] },
  'drawings.first': { scope: 'drawings', keys: ['Home'] },
  'drawings.last': { scope: 'drawings', keys: ['End'] },
  'drawings.fit': { scope: 'drawings', keys: ['Digit0', 'Numpad0'] },
  'drawings.width': { scope: 'drawings', keys: ['Digit9', 'Numpad9'] },
  'drawings.actual': { scope: 'drawings', keys: ['Digit1', 'Numpad1'] },
  'drawings.zoomIn': { scope: 'drawings', keys: ['Equal', 'NumpadAdd'] },
  'drawings.zoomOut': { scope: 'drawings', keys: ['Minus', 'NumpadSubtract'] },
  'drawings.search': { scope: 'drawings', keys: ['Slash'] },
  // Home screen. The browser keeps Mod+N for itself, so these are single keys while the start screen has the focus.
  'home.new': { scope: 'home', keys: ['KeyN'] },
  'home.openFile': { scope: 'home', keys: ['KeyO'] },
  'drawings.collapse': { scope: 'drawings', keys: ['KeyF'] },
});
export type ShortcutId = keyof typeof SHORTCUTS;
export type ShortcutOverrides = Partial<Record<ShortcutId, string[]>>;
export interface ShortcutEvent {
  code?: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  isComposing?: boolean;
  defaultPrevented?: boolean;
  target?: unknown;
}
export const SHORTCUT_STORAGE_KEY = 'aidc:shortcuts:v1';
const KEY_CODE = /^(Key[A-Z]|Digit[0-9]|Numpad[0-9]|F([1-9]|1[0-9]|2[0-4])|Arrow(Up|Down|Left|Right)|Comma|Period|Slash|Backslash|Semicolon|Quote|BracketLeft|BracketRight|Backquote|Minus|Equal|Space|Delete|Backspace|Home|End|PageUp|PageDown|NumpadAdd|NumpadSubtract)$/;

export function eventChord(e: ShortcutEvent): string | null {
  if (e.isComposing || !e.code || !KEY_CODE.test(e.code)) return null;
  return [e.ctrlKey || e.metaKey ? 'Mod' : '', e.altKey ? 'Alt' : '', e.shiftKey ? 'Shift' : '', e.code].filter(Boolean).join('+');
}
export function validChord(chord: string): boolean {
  const parts = chord.split('+');
  const code = parts.pop();
  return !!code && KEY_CODE.test(code) && chord === eventChord({ code, ctrlKey: parts.includes('Mod'), altKey: parts.includes('Alt'), shiftKey: parts.includes('Shift') });
}
export function reservedChord(chord: string, scope?: ShortcutScope): boolean {
  return chord === 'Space' || (scope === 'drawings' && /Arrow(Up|Down|Left|Right)$/.test(chord)) || /^Mod\+(?:Shift\+)?(?:Key[RLWTNQ]|Tab|F4)$/.test(chord) || chord === 'Alt+F4';
}
export const shortcutKeys = (id: ShortcutId, overrides: ShortcutOverrides = useShortcuts.getState().overrides): string[] => overrides[id] ?? SHORTCUTS[id].keys;

export function scopesOverlap(a: ShortcutScope, b: ShortcutScope): boolean {
  return a === b || a === 'global' || b === 'global' || (a === 'viewport' && (b === 'view2d' || b === 'view3d')) || (b === 'viewport' && (a === 'view2d' || a === 'view3d'));
}
const WALK_LOOK_COMMANDS = ['view3d.lookUp', 'view3d.lookDown'] as const;
const isWalkLook = (id: ShortcutId) => WALK_LOOK_COMMANDS.some((command) => id === command);
const disabledWhileWalking = (id: ShortcutId) => id === 'rotate' || id === 'focus';

export function shortcutConflict(id: ShortcutId, keys: string[], overrides: ShortcutOverrides): ShortcutId | null {
  for (const other of Object.keys(SHORTCUTS) as ShortcutId[]) {
    if (other === id || !scopesOverlap(SHORTCUTS[id].scope, SHORTCUTS[other].scope)) continue;
    // The drawing list only handles F when no equipment is selected; otherwise focus handles it.
    if ([id, other].includes('focus') && [id, other].includes('drawings.collapse')) continue;
    // Walkthrough pitch keys share defaults with equipment actions that are disabled in walkthrough.
    if ((isWalkLook(id) && disabledWhileWalking(other)) || (isWalkLook(other) && disabledWhileWalking(id))) continue;
    if (keys.some((key) => shortcutKeys(other, overrides).includes(key))) return other;
    // Shift modifies the same movement key (vertical movement / speed), so it is reserved in the 3D scope too.
    if (SHORTCUTS[id].scope === 'view3d' && keys.some((key) => shortcutKeys(other, overrides).includes(`Shift+${key}`))) return other;
    if (SHORTCUTS[other].scope === 'view3d' && keys.some((key) => key.startsWith('Shift+') && shortcutKeys(other, overrides).includes(key.slice(6)))) return other;
  }
  return null;
}
export function parseShortcuts(raw: string | null): ShortcutOverrides {
  try {
    const value: unknown = JSON.parse(raw ?? '{}');
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    const proposed: ShortcutOverrides = {};
    for (const [id, keys] of Object.entries(value)) {
      if (!Object.hasOwn(SHORTCUTS, id) || !Array.isArray(keys) || keys.length > 4 || !keys.every((k) => typeof k === 'string' && validChord(k) && !reservedChord(k, SHORTCUTS[id as ShortcutId].scope))) continue;
      if (SHORTCUTS[id as ShortcutId].scope === 'view3d' && keys.some((key) => key.includes('+'))) continue;
      proposed[id as ShortcutId] = [...new Set(keys)];
    }
    // Retain a saved binding if it already uses a newly added default key.
    for (const id of [...WALK_LOOK_COMMANDS, 'quickFind'] as const) {
      if (!proposed[id] && shortcutConflict(id, SHORTCUTS[id].keys, proposed)) proposed[id] = [];
    }
    // Never activate a corrupt or conflicting keymap. Validate against the complete map so swaps survive reload.
    if ((Object.keys(proposed) as ShortcutId[]).some((id) => shortcutConflict(id, proposed[id]!, proposed))) return {};
    return proposed;
  } catch { return {}; }
}
function readShortcuts(): ShortcutOverrides {
  try { return parseShortcuts(localStorage.getItem(SHORTCUT_STORAGE_KEY)); } catch { return {}; }
}
function persist(overrides: ShortcutOverrides) {
  try { localStorage.setItem(SHORTCUT_STORAGE_KEY, JSON.stringify(overrides)); } catch { /* memory-only when storage is blocked */ }
}
export const useShortcuts = create<{
  overrides: ShortcutOverrides;
  assign(id: ShortcutId, keys: string[]): boolean;
  restore(id?: ShortcutId): ShortcutId | null;
}>((set, get) => ({
  overrides: readShortcuts(),
  assign(id, keys) {
    if (keys.some((key) => !validChord(key) || reservedChord(key, SHORTCUTS[id].scope)) || (SHORTCUTS[id].scope === 'view3d' && keys.some((key) => key.includes('+'))) || shortcutConflict(id, keys, get().overrides)) return false;
    const overrides = { ...get().overrides, [id]: keys };
    persist(overrides);
    set({ overrides });
    return true;
  },
  restore(id) {
    const overrides = { ...get().overrides };
    if (id) {
      delete overrides[id];
      const conflict = shortcutConflict(id, SHORTCUTS[id].keys, overrides);
      if (conflict) return conflict;
    }
    const next = id ? overrides : {};
    persist(next);
    set({ overrides: next });
    return null;
  },
}));

export function shortcutBlocked(e: ShortcutEvent): boolean {
  const el = e.target as { tagName?: string; isContentEditable?: boolean; closest?: (selector: string) => unknown } | null;
  return !!(e.defaultPrevented || e.isComposing || el?.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el?.tagName ?? '') || el?.closest?.('[role="dialog"], [role="menu"], [role="listbox"]'));
}
export function matchesShortcut(id: ShortcutId, e: ShortcutEvent): boolean {
  if (shortcutBlocked(e)) return false;
  const target = e.target as { closest?: (selector: string) => unknown } | null;
  if ((id === 'settings' || id === 'help' || id === 'quickFind' || id === 'panel') && target?.closest?.('[data-analysis-window]')) return false;
  const chord = eventChord(e);
  return !!chord && shortcutKeys(id).includes(chord);
}
const KEY_LABELS: Record<string, string> = { Comma: ',', Period: '.', Slash: '/', Backslash: '\\', Semicolon: ';', Quote: "'", BracketLeft: '[', BracketRight: ']', Backquote: '`', Minus: '−', Equal: '=', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', NumpadAdd: 'Num +', NumpadSubtract: 'Num −' };
export function formatChord(chord: string): string {
  const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent);
  return chord.split('+').map((part) => part === 'Mod' ? (mac ? '⌘' : 'Ctrl') : KEY_LABELS[part] ?? part.replace(/^Key|^Digit/, '').replace(/^Numpad/, 'Num ')).join('+');
}
export const shortcutLabel = (id: ShortcutId, overrides?: ShortcutOverrides) => shortcutKeys(id, overrides).map(formatChord).join(' / ') || '—';
