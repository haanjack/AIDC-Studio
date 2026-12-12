// Shared modal focus-trap hook (Esc close, Tab cycling, focus restore). Extracted from ProjectMenu so
// other dialogs (folder browser, …) get identical keyboard behaviour.
import { useEffect, useRef, type RefObject } from 'react';

const modalStack: HTMLElement[] = [];

export function useModal(ref: RefObject<HTMLElement | null>, onClose: () => void) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    modalStack.push(root);
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusables = () =>
      [...root.querySelectorAll<HTMLElement>('button, input, select, textarea, [tabindex]:not([tabindex="-1"])')].filter((el) => !(el as HTMLButtonElement).disabled && el.getClientRects().length > 0);
    if (!root.contains(document.activeElement)) (root.querySelector<HTMLElement>('[data-autofocus]:not(:disabled)') ?? focusables()[0])?.focus();
    const onKey = (e: KeyboardEvent) => {
      const myIdx = modalStack.lastIndexOf(root);
      const eclipsed = modalStack.some((other, idx) => other !== root && (root.contains(other) || (!other.contains(root) && idx > myIdx)));
      if (eclipsed) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeRef.current();
        return;
      }
      if (e.key !== 'Tab') return;
      const f = focusables();
      if (!f.length) return e.preventDefault();
      const first = f[0];
      const last = f[f.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || !root.contains(active))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || !root.contains(active))) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      const idx = modalStack.lastIndexOf(root);
      if (idx >= 0) modalStack.splice(idx, 1);
      document.removeEventListener('keydown', onKey, true);
      if (!opener?.isConnected) return;
      opener.focus();
      // Closing by a mousedown on the backdrop moves focus to <body> after this cleanup has run (its target is gone by
      // then). Bring it back once that is over, unless something else has taken the focus meanwhile.
      const nextFrame = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (fn: () => void) => setTimeout(fn, 0);
      nextFrame(() => { if (!document.activeElement || document.activeElement === document.body) opener.focus(); });
    };
  }, [ref]);
}
