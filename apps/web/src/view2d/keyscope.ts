import { matchesShortcut, shortcutBlocked, type ShortcutId } from '../app/shortcuts.ts';

// r4 stream C (spec §3.3): keyboard scopes. Scope comes from the closest `[data-keyscope]` ancestor of the event target
// ('drawings' | 'view2d' | 'view3d'); an inner handler that consumes a key calls preventDefault (and stopPropagation). Guards
// works on anything with `closest` / `tagName` / `isContentEditable`, so node tests can pass plain objects.

export type KeyScope = 'drawings' | 'view2d' | 'view3d' | string;

interface ElLike {
  tagName?: string;
  isContentEditable?: boolean;
  closest?: (sel: string) => ElLike | null;
  getAttribute?: (name: string) => string | null;
}

interface KeyEventLike {
  code?: string;
  defaultPrevented?: boolean;
  target?: unknown;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  isComposing?: boolean;
}

export function isTypingTarget(t: unknown): boolean {
  const el = t as ElLike | null;
  const tag = el?.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el?.isContentEditable === true;
}

/** The innermost key scope containing the target, or null. */
export function keyScopeOf(t: unknown): KeyScope | null {
  const el = t as ElLike | null;
  if (!el || typeof el.closest !== 'function') return null;
  const s = el.closest('[data-keyscope]');
  return s?.getAttribute?.('data-keyscope') ?? null;
}

/**
 * CameraRig fly-key guard: fly keys are ignored when another handler consumed the key, when typing, or when the target sits inside
 * a key scope other than the 3D pane (2D pane, Drawings list / preview, splitter …).
 */
export function flyKeyAllowed(e: KeyEventLike): boolean {
  if (shortcutBlocked(e)) return false;
  if (isTypingTarget(e.target)) return false;
  const scope = keyScopeOf(e.target);
  return scope === null || scope === 'view3d';
}

export type ViewportKeyAction = { kind: 'mode'; mode: '3d' | 'plan' | 'section' | 'elevation' } | { kind: 'split' };

const MODE_KEYS: [ShortcutId, ViewportKeyAction][] = [
  ['viewport.3d', { kind: 'mode', mode: '3d' }],
  ['viewport.plan', { kind: 'mode', mode: 'plan' }],
  ['viewport.section', { kind: 'mode', mode: 'section' }],
  ['viewport.elevation', { kind: 'mode', mode: 'elevation' }],
  ['viewport.split', { kind: 'split' }],
];
const modeKey = (e: KeyEventLike) => MODE_KEYS.find(([id]) => matchesShortcut(id, e))?.[1] ?? null;

/** Current mode bindings only run in a viewport pane, outside typing or already consumed events. */
export function viewportKeyAction(e: KeyEventLike): ViewportKeyAction | null {
  if (shortcutBlocked(e)) return null;
  const scope = keyScopeOf(e.target);
  if (scope !== 'view2d' && scope !== 'view3d') return null;
  return modeKey(e);
}

/**
 * Current mode bindings also work over a hovered viewport while focus is outside every key scope.
 * Typing, dialogs, menus and trees keep their own keyboard behavior.
 */
export function hoverViewportKeyAction(e: KeyEventLike & { shiftKey?: boolean }): ViewportKeyAction | null {
  if (shortcutBlocked(e)) return null;
  if (keyScopeOf(e.target) !== null) return null;
  const el = e.target as ElLike | null;
  if (el?.closest?.('[role="dialog"], [role="menu"], [role="tree"], [role="listbox"]')) return null;
  return modeKey(e);
}

/** Current 2D bindings plus the fixed measure-chain and cancellation keys. */
export type Pane2DKey =
  | 'tool-select' | 'tool-pan' | 'tool-measure' | 'tool-cut' | 'flip' | 'nudge-' | 'nudge+' | 'nudge-fine-' | 'nudge-fine+' | 'prev' | 'next'
  | 'layers' | 'annotations' | 'snap' | 'fit-hall' | 'zoom-in' | 'zoom-out' | 'fit-selection' | 'escape' | 'measure-undo' | 'measure-end';

export function pane2DKey(e: KeyEventLike, measuring: boolean): Pane2DKey | null {
  if (shortcutBlocked(e) || keyScopeOf(e.target) !== 'view2d') return null;
  // Native editing/cancellation keys remain fixed and are listed in Settings.
  if (!e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
    if (e.code === 'Escape') return 'escape';
    if (measuring && e.code === 'Backspace') return 'measure-undo';
    if (measuring && (e.code === 'Enter' || e.code === 'NumpadEnter')) return 'measure-end';
  }
  const actions: [ShortcutId, Pane2DKey][] = [
    ['view2d.select', 'tool-select'], ['view2d.pan', 'tool-pan'], ['view2d.measure', 'tool-measure'], ['view2d.cut', 'tool-cut'],
    ['view2d.flip', 'flip'], ['view2d.nudge-', 'nudge-'], ['view2d.nudge+', 'nudge+'], ['view2d.fine-', 'nudge-fine-'], ['view2d.fine+', 'nudge-fine+'],
    ['view2d.prev', 'prev'], ['view2d.next', 'next'], ['view2d.layers', 'layers'], ['view2d.annotations', 'annotations'], ['view2d.snap', 'snap'],
    ['view2d.fit', 'fit-hall'], ['view2d.zoomIn', 'zoom-in'], ['view2d.zoomOut', 'zoom-out'], ['focus', 'fit-selection'],
  ];
  return actions.find(([id]) => matchesShortcut(id, e))?.[1] ?? null;
}
