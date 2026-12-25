import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProvider } from '../../context/AppContext';
import { useUiModalActions, useUiModalState } from '../../context/UiModalContext';
import { useWorkspaceActions } from '../../context/WorkspaceContext';
import { SearchModal } from '../SearchModal';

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

const SearchHarness: React.FC = () => {
  const { setSearchOpen } = useUiModalActions();
  const { searchOpen, selectedTaskId } = useUiModalState();
  const { addTask } = useWorkspaceActions();

  return (
    <div>
      <button id="open-search" type="button" onClick={() => setSearchOpen(true)}>
        Abrir búsqueda
      </button>
      <button
        id="seed-many"
        type="button"
        onClick={() => {
          for (let i = 0; i < 16; i++) {
            addTask({ title: `Item masivo ${i}`, projectId: 'inbox' });
          }
        }}
      >
        Sembrar
      </button>
      <div data-testid="search-open">{String(searchOpen)}</div>
      <div data-testid="selected-task">{selectedTaskId ?? ''}</div>
      <SearchModal />
    </div>
  );
};

describe('SearchModal', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('Enter en el botón Cerrar cierra el modal sin abrir resultados', async () => {
    const { container, getByTestId } = render(
      <AppProvider>
        <SearchHarness />
      </AppProvider>
    );

    fireEvent.click(container.querySelector('#open-search')!);
    const closeBtn = await waitFor(
      () => container.querySelector<HTMLButtonElement>('button[aria-label="Cerrar búsqueda"]')!
    );
    closeBtn.focus();
    fireEvent.keyDown(closeBtn, { key: 'Enter' });
    fireEvent.click(closeBtn);

    await waitFor(() => {
      expect(getByTestId('search-open').textContent).toBe('false');
    });
    expect(getByTestId('selected-task').textContent).toBe('');
  });

  it('busca sin acentos en comentarios y adjuntos de Drive y soporta "Mostrar más"', async () => {
    const { container, getByTestId } = render(
      <AppProvider>
        <SearchHarness />
      </AppProvider>
    );

    fireEvent.click(container.querySelector('#seed-many')!);
    fireEvent.click(container.querySelector('#open-search')!);
    const input = await waitFor(
      () => container.querySelector<HTMLInputElement>('input[aria-label="Buscar tareas, comentarios, archivos o proyectos"]')!
    );

    // Buscar comentario de task_1 sin acento ("descuento" / "revision")
    fireEvent.change(input, { target: { value: 'descuento del 10' } });
    expect(container.textContent).toContain('Enviar presupuesto actualizado al cliente');

    // Buscar adjunto de Drive de task_1
    fireEvent.change(input, { target: { value: 'presupuesto_q1_2027' } });
    expect(container.textContent).toContain('Enviar presupuesto actualizado al cliente');

    // Mostrar más (>12 resultados)
    fireEvent.change(input, { target: { value: 'masivo' } });
    const showMore = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
      b.textContent?.includes('Mostrar más')
    );
    expect(showMore).toBeDefined();
    fireEvent.click(showMore!);

    await waitFor(() => {
      expect(container.textContent).toContain('Item masivo 15');
    });
    expect(getByTestId('search-open').textContent).toBe('true');
  });
});
