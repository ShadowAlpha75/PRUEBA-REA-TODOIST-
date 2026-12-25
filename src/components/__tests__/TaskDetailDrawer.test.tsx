import React from 'react';
import { act, fireEvent, render } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProvider } from '../../context/AppContext';
import { useUiModalActions } from '../../context/UiModalContext';
import { useWorkspaceActions, useWorkspaceData } from '../../context/WorkspaceContext';
import { TaskDetailDrawer } from '../TaskDetailDrawer';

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

const DrawerHarness: React.FC = () => {
  const { setSelectedTaskId } = useUiModalActions();
  const { updateTask } = useWorkspaceActions();
  const { data } = useWorkspaceData();
  const exists1 = data.tasks.some((t) => t.id === 'task_1');
  return (
    <div>
      <button id="open-t1" type="button" onClick={() => setSelectedTaskId('task_1')}>
        Open 1
      </button>
      <button id="open-t2" type="button" onClick={() => setSelectedTaskId('task_2')}>
        Open 2
      </button>
      <button
        id="ext-update-t2"
        type="button"
        onClick={() => updateTask('task_2', { title: 'Actualizado externamente' })}
      >
        External Update 2
      </button>
      <div data-testid="t1-exists">{String(exists1)}</div>
      <TaskDetailDrawer />
    </div>
  );
};

describe('TaskDetailDrawer', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
  });

  it('no dispara updateTask tras eliminar la tarea y sincroniza cambios externos si no hay foco', () => {
    const { container, getByTestId } = render(
      <AppProvider>
        <DrawerHarness />
      </AppProvider>
    );

    fireEvent.click(container.querySelector('#open-t1')!);
    const titleInput = container.querySelector<HTMLInputElement>('.drawer-panel input.quick-add-title-input')!;
    fireEvent.change(titleInput, { target: { value: 'Borrador antes de borrar' } });

    const deleteBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Eliminar tarea"]')!;
    fireEvent.click(deleteBtn);

    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(getByTestId('t1-exists').textContent).toBe('false');

    fireEvent.click(container.querySelector('#open-t2')!);
    fireEvent.click(container.querySelector('#ext-update-t2')!);
    const titleInput2 = container.querySelector<HTMLInputElement>('.drawer-panel input.quick-add-title-input')!;
    expect(titleInput2.value).toBe('Actualizado externamente');
  });
});
