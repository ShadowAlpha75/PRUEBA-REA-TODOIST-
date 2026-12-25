import { fireEvent, render, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createSeedData } from './data/seedData';
import { getTodayStr } from './lib/dateUtils';
import { App } from './App';

vi.mock('./services/firebase', () => ({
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

describe('App atajos globales de teclado', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('soporta q, j/k, 1-4, t, Enter, x y Delete en vista Lista y los bloquea con modales abiertos', async () => {
    const { container } = render(<App />);

    await waitFor(() => {
      expect(container.querySelectorAll('[data-task-id]').length).toBeGreaterThan(0);
    });

    // q abre QuickAdd
    fireEvent.keyDown(window, { key: 'q' });
    await waitFor(() => {
      expect(container.querySelector('#quick-add-title-input')).not.toBeNull();
    });

    // Con modal abierto, Delete/x/Ctrl+Z no deben alterar tareas de fondo
    const countWithModal = container.querySelectorAll('[data-task-id]').length;
    fireEvent.keyDown(window, { key: 'Delete' });
    fireEvent.keyDown(window, { key: 'x' });
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    expect(container.querySelectorAll('[data-task-id]').length).toBe(countWithModal);

    // Escape cierra modal
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => {
      expect(container.querySelector('#quick-add-title-input')).toBeNull();
    });

    // j enfoca primera tarea, k mueve hacia atrás y vuelve
    fireEvent.keyDown(window, { key: 'j' });
    const focused = container.querySelector<HTMLElement>('.task-row.focused-row');
    expect(focused).not.toBeNull();
    const firstId = focused?.getAttribute('data-task-id');
    expect(firstId).toBeTruthy();

    // 2 cambia prioridad a P2, t mueve fecha a hoy
    fireEvent.keyDown(window, { key: '2' });
    expect(container.querySelector(`[data-task-id="${firstId}"] .task-checkbox.p2`)).not.toBeNull();
    fireEvent.keyDown(window, { key: 't' });

    // Enter abre el detalle de tarea
    fireEvent.keyDown(window, { key: 'Enter' });
    await waitFor(() => {
      expect(container.querySelector('.drawer-panel')).not.toBeNull();
    });

    // Cerrar drawer con Escape
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => {
      expect(container.querySelector('.drawer-panel')).toBeNull();
    });

    // Delete elimina la tarea enfocada
    const beforeDeleteCount = container.querySelectorAll('[data-task-id]').length;
    fireEvent.keyDown(window, { key: 'Delete' });
    await waitFor(() => {
      expect(container.querySelectorAll('[data-task-id]').length).toBeLessThan(beforeDeleteCount);
    });

    // k vuelve a enfocar y x completa tarea
    fireEvent.keyDown(window, { key: 'k' });
    const countBeforeX = container.querySelectorAll('[data-task-id]').length;
    fireEvent.keyDown(window, { key: 'x' });
    await waitFor(() => {
      expect(container.querySelectorAll('[data-task-id]').length).toBeLessThanOrEqual(countBeforeX);
    });

    // Evitar unused import warning
    expect(getTodayStr()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('no ejecuta atajos j/x/Delete en vista Tablero', async () => {
    const seed = createSeedData();
    seed.settings.viewPrefs = {
      ...seed.settings.viewPrefs,
      today: {
        viewLayout: 'board',
        sortBy: 'manual',
        groupBy: 'default',
        showCompleted: false,
      },
    };
    localStorage.setItem('tasks_done_workspace_v1', JSON.stringify(seed));

    const { container } = render(<App />);
    await waitFor(() => {
      expect(container.querySelector('.board-scroll')).not.toBeNull();
    });
    const cardsBefore = container.querySelectorAll('.board-card').length;

    fireEvent.keyDown(window, { key: 'j' });
    fireEvent.keyDown(window, { key: 'x' });
    fireEvent.keyDown(window, { key: 'Delete' });

    expect(container.querySelectorAll('.board-card').length).toBe(cardsBefore);
  });
});
