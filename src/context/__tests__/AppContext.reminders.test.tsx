import React from 'react';
import { act, fireEvent, render } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProvider } from '../../context/AppContext';
import { useToastList } from '../../context/ToastContext';
import { useWorkspaceActions, useWorkspaceData } from '../../context/WorkspaceContext';
import { hasLocalWorkspaceModifications } from '../../services/dataRepository';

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

const ReminderProbe: React.FC = () => {
  const { data } = useWorkspaceData();
  const { addTask, updateTask } = useWorkspaceActions();
  const { toasts } = useToastList();
  const overdueTask = data.tasks.find((t) => t.title === 'Aviso vencido');
  const shiftTask = data.tasks.find((t) => t.title === 'Aviso móvil');

  return (
    <div>
      <button
        id="add-overdue-rem"
        type="button"
        onClick={() =>
          addTask({
            title: 'Aviso vencido',
            projectId: 'inbox',
            dueDate: '2026-12-22',
            reminders: [{ id: 'rem_due_1', date: '2026-12-22', time: '09:00', notified: false }],
          })
        }
      >
        Añadir vencido
      </button>
      <button
        id="add-shift-rem"
        type="button"
        onClick={() =>
          addTask({
            title: 'Aviso móvil',
            projectId: 'inbox',
            dueDate: '2026-12-23',
            reminders: [{ id: 'rem_shift_1', date: '2026-12-23', time: '15:00', notified: false }],
          })
        }
      >
        Añadir móvil
      </button>
      <button
        id="shift-due-date"
        type="button"
        onClick={() => {
          if (shiftTask) updateTask(shiftTask.id, { dueDate: '2026-12-27' });
        }}
      >
        Mover fecha
      </button>
      <div data-testid="toasts">{JSON.stringify(toasts.map((t) => t.message))}</div>
      <div data-testid="overdue-notified">
        {String(overdueTask?.reminders[0]?.notified ?? '')}
      </div>
      <div data-testid="shift-date">{shiftTask?.reminders[0]?.date ?? ''}</div>
    </div>
  );
};

describe('AppContext reminders (Prove-It)', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 22, 10, 30, 0));
  });

  it('mantiene hasLocalWorkspaceModifications() en false al arrancar después de las 09:15 con seed', () => {
    render(
      <AppProvider>
        <ReminderProbe />
      </AppProvider>
    );
    expect(hasLocalWorkspaceModifications()).toBe(false);
  });

  it('dispara recordatorios vencidos una sola vez y traslada recordatorios no notificados al cambiar dueDate', () => {
    const { container, getByTestId } = render(
      <AppProvider>
        <ReminderProbe />
      </AppProvider>
    );

    fireEvent.click(container.querySelector('#add-overdue-rem')!);
    fireEvent.click(container.querySelector('#add-shift-rem')!);

    act(() => {
      vi.advanceTimersByTime(21_000);
    });
    expect(getByTestId('overdue-notified').textContent).toBe('true');

    const toasts1: string[] = JSON.parse(getByTestId('toasts').textContent || '[]');
    expect(toasts1.filter((m) => m.includes('Aviso vencido')).length).toBe(1);

    act(() => {
      vi.advanceTimersByTime(21_000);
    });
    const toasts2: string[] = JSON.parse(getByTestId('toasts').textContent || '[]');
    expect(toasts2.filter((m) => m.includes('Aviso vencido')).length).toBe(1);

    fireEvent.click(container.querySelector('#shift-due-date')!);
    expect(getByTestId('shift-date').textContent).toBe('2026-12-27');
  });
});
