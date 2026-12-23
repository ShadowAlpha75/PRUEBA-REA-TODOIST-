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

/**
 * Mantiene el foco dentro del contenedor mientras `active` sea true
 * y devuelve el foco al elemento previo al cerrarse.
 */
export function useFocusTrap(ref: RefObject<HTMLElement | null>, active: boolean): void {
  const prevFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!active) return undefined;
    prevFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const container = ref.current;
    const focusFirst = () => {
      if (!container) return;
      const auto = container.querySelector<HTMLElement>('[data-autofocus]');
      if (auto) {
        auto.focus();
        return;
      }
      if (container.contains(document.activeElement)) return;
      const items = container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR);
      if (items.length > 0) {
        items[0].focus();
      } else {
        container.focus();
      }
    };

    const raf = window.requestAnimationFrame(focusFirst);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return;
      const root = ref.current;
      if (!root) return;
      const items = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
        (el) => el.offsetParent !== null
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
      if (prevFocusRef.current && document.body.contains(prevFocusRef.current)) {
        prevFocusRef.current.focus();
      }
    };
  }, [ref, active]);
}
