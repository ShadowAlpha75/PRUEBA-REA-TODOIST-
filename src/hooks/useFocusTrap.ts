import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

const activeTrapStack: Array<RefObject<HTMLElement | null>> = [];

function isElementVisible(el: HTMLElement): boolean {
  if (el.hidden) return false;
  if (el.getAttribute('aria-hidden') === 'true') return false;
  if (el.closest('[hidden], [inert], [aria-hidden="true"]')) return false;

  if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
    let cur: HTMLElement | null = el;
    while (cur && cur !== document.body && cur !== document.documentElement) {
      const style = window.getComputedStyle(cur);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
      cur = cur.parentElement;
    }
    const bodyWidth =
      document.body && typeof document.body.getBoundingClientRect === 'function'
        ? document.body.getBoundingClientRect().width
        : 0;
    if (bodyWidth > 0) {
      const selfStyle = window.getComputedStyle(el);
      if (el.offsetParent === null && selfStyle.position !== 'fixed') return false;
    }
  }

  return true;
}

/**
 * Mantiene el foco dentro del contenedor superior de la pila mientras `active` sea true
 * y devuelve el foco al elemento previo al cerrarse.
 */
export function useFocusTrap(ref: RefObject<HTMLElement | null>, active: boolean): void {
  const prevFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!active) return undefined;
    prevFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    activeTrapStack.push(ref);

    const isTopTrap = () => activeTrapStack[activeTrapStack.length - 1] === ref;

    const focusFirst = () => {
      if (!isTopTrap()) return;
      const container = ref.current;
      if (!container) return;
      const auto = container.querySelector<HTMLElement>('[data-autofocus]');
      if (auto && isElementVisible(auto)) {
        auto.focus();
        return;
      }
      if (container.contains(document.activeElement)) return;
      const items = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
        isElementVisible
      );
      if (items.length > 0) {
        items[0].focus();
      } else {
        container.focus();
      }
    };

    const raf = window.requestAnimationFrame(focusFirst);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return;
      if (!isTopTrap()) return;
      const root = ref.current;
      if (!root) return;
      const items = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
        isElementVisible
      );
      if (items.length === 0) {
        e.preventDefault();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const current = document.activeElement as HTMLElement | null;

      if (e.shiftKey) {
        if (!current || !root.contains(current) || current === first) {
          e.preventDefault();
          last.focus();
        }
      } else if (!current || !root.contains(current) || current === last) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.cancelAnimationFrame(raf);
      document.removeEventListener('keydown', onKeyDown);
      const idx = activeTrapStack.lastIndexOf(ref);
      if (idx >= 0) activeTrapStack.splice(idx, 1);
      if (prevFocusRef.current && document.body.contains(prevFocusRef.current)) {
        prevFocusRef.current.focus();
      }
    };
  }, [ref, active]);
}
