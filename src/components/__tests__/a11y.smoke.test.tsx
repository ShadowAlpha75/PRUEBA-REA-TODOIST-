import { fireEvent, render, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { KARMA_LEVELS } from '../../lib/karmaEngine';
import { blendHex, contrastRatio } from '../../test/testUtils';
import { PROJECT_COLORS } from '../../types/models';
import { App } from '../../App';

vi.mock('../../services/firebase', () => ({
  OperationType: {
    CREATE: 'create',
    UPDATE: 'update',
    DELETE: 'delete',
    LIST: 'list',
    GET: 'get',
    WRITE: 'write',
  },
  isFirebaseConfigured: () => false,
  subscribeToAuth: () => () => {},
  logoutFirebase: vi.fn().mockResolvedValue(undefined),
  clearFirestoreLocalCache: vi.fn().mockResolvedValue(undefined),
  deleteCurrentFirebaseUser: vi.fn().mockResolvedValue(undefined),
  getFirebaseServices: () => ({ configured: false, app: null, auth: null, db: null }),
  handleFirestoreError: vi.fn(),
  isPermissionError: () => false,
  getAuthErrorCode: () => '',
  isPopupFallbackError: () => false,
  isAndroidDevice: () => false,
  isInAppBrowser: () => false,
  getAndroidChromeIntentUrl: () => '#',
  isEmbeddedFrame: () => false,
  loginWithGoogle: vi.fn().mockResolvedValue(null),
  AppCloudError: class AppCloudError extends Error {},
}));

function hasAccessibleName(el: HTMLElement): boolean {
  const label = el.getAttribute('aria-label')?.trim();
  const labelledBy = el.getAttribute('aria-labelledby')?.trim();
  const text = el.textContent?.trim();
  const title = el.getAttribute('title')?.trim();
  return Boolean(label || labelledBy || text || title);
}

function assertA11yInvariants(container: HTMLElement): void {
  expect(container.querySelector('h1')).not.toBeNull();
  expect(container.querySelector('a.skip-link[href="#main-content"]')).not.toBeNull();
  expect(container.querySelector('main#main-content')).not.toBeNull();

  const ids = Array.from(container.querySelectorAll('[id]')).map((el) => el.id);
  const dupes = ids.filter((id, idx) => ids.indexOf(id) !== idx);
  expect(dupes).toEqual([]);

  const buttons = Array.from(container.querySelectorAll<HTMLButtonElement>('button'));
  const unlabeledButtons = buttons.filter((b) => !hasAccessibleName(b));
  expect(unlabeledButtons.length).toBe(0);

  const inputs = Array.from(
    container.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
      'input:not([type="hidden"]), select, textarea'
    )
  );
  const unlabeledInputs = inputs.filter((inp) => {
    if (hasAccessibleName(inp)) return false;
    if (inp.id && container.querySelector(`label[for="${inp.id}"]`)) return false;
    if (inp.closest('label')) return false;
    return true;
  });
  expect(unlabeledInputs.length).toBe(0);
}

describe('a11y smoke y ratios de contraste WCAG 2.2 AA', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('verifica skip link, h1, IDs únicos, nombres accesibles y roles de diálogo en vistas y modales principales', async () => {
    const { container } = render(<App />);

    await waitFor(() => {
      expect(container.querySelector('h1')).not.toBeNull();
    });
    assertA11yInvariants(container);

    // Filtros y etiquetas
    const filtersNav = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.textContent?.includes('Filtros y etiquetas')
    );
    expect(filtersNav).toBeDefined();
    fireEvent.click(filtersNav!);
    await waitFor(() => {
      expect(container.querySelector('h1')?.textContent).toContain('Filtros');
    });
    assertA11yInvariants(container);

    // Reportes (lazy)
    const reportsNav = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.textContent?.includes('Productividad') || b.textContent?.includes('Reportes')
    );
    if (reportsNav) {
      fireEvent.click(reportsNav);
      await waitFor(() => {
        expect(container.querySelector('h1')?.textContent).toContain('Reportes');
      });
      assertA11yInvariants(container);
    }

    // QuickAddModal
    fireEvent.keyDown(window, { key: 'q' });
    await waitFor(() => {
      const dlg = container.querySelector('[role="dialog"][aria-modal="true"]');
      expect(dlg).not.toBeNull();
    });
    assertA11yInvariants(container);
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => {
      expect(container.querySelector('[aria-label="Añadir tarea rápida"]')).toBeNull();
    });

    // SearchModal
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    await waitFor(() => {
      expect(container.querySelector('[aria-label="Buscar en Tasks Done"]')).not.toBeNull();
    });
    assertA11yInvariants(container);
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => {
      expect(container.querySelector('[aria-label="Buscar en Tasks Done"]')).toBeNull();
    });

    // SettingsModal
    const settingsBtn = container.querySelector<HTMLButtonElement>('#btn-open-settings');
    if (settingsBtn) {
      fireEvent.click(settingsBtn);
      await waitFor(() => {
        expect(container.querySelector('[aria-label="Ajustes de Tasks Done"]')).not.toBeNull();
      });
      assertA11yInvariants(container);
      fireEvent.keyDown(window, { key: 'Escape' });
      await waitFor(() => {
        expect(container.querySelector('[aria-label="Ajustes de Tasks Done"]')).toBeNull();
      });
    }
  });

  it('garantiza contraste WCAG 2.2 AA (>= 4.5:1) para Karma oscuro, PROJECT_COLORS oscuros y tokens de botón', () => {
    const darkSurfaces = ['#14171c', '#1b1f26', '#222730'];
    for (const lv of KARMA_LEVELS) {
      for (const bg of darkSurfaces) {
        expect(contrastRatio(lv.darkColor, bg)).toBeGreaterThanOrEqual(4.5);
      }
    }

    for (const pc of PROJECT_COLORS) {
      expect(contrastRatio(pc.darkHex, '#14171c')).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(pc.darkHex, '#1b1f26')).toBeGreaterThanOrEqual(4.5);
    }

    // Modo oscuro: --text-inverse (#0f172a) sobre rellenos primarios, peligro y éxito
    expect(contrastRatio('#0f172a', '#3b82f6')).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio('#0f172a', '#60a5fa')).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio('#0f172a', '#f87171')).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio('#0f172a', '#34d399')).toBeGreaterThanOrEqual(4.5);

    // Modo claro: --danger (#b42318) sobre blanco y sobre su tint al 10 %
    expect(contrastRatio('#b42318', '#ffffff')).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio('#b42318', blendHex('#b42318', '#ffffff', 0.1))).toBeGreaterThanOrEqual(
      4.5
    );
  });
});
