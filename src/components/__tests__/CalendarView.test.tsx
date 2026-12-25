import React from 'react';
import { fireEvent, render } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProvider } from '../../context/AppContext';
import { useUiModalState } from '../../context/UiModalContext';
import { useWorkspaceData } from '../../context/WorkspaceContext';
import { getTodayStr } from '../../lib/dateUtils';
import { makeTask } from '../../test/testUtils';
import { CalendarView, layoutDayEvents } from '../CalendarView';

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

const CalHarness: React.FC = () => {
  const { data } = useWorkspaceData();
  const { selectedTaskId } = useUiModalState();
  const today = getTodayStr();
  const lateTask = makeTask({
    id: 'cal_late',
    title: 'Evento nocturno',
    projectId: 'inbox',
    dueDate: today,
    dueTime: '23:30',
    durationMinutes: 20,
  });
  const unscheduledActive = makeTask({
    id: 'cal_unsched_inbox',
    title: 'Sin fecha inbox',
    projectId: 'inbox',
    dueDate: null,
  });
  const unscheduledOther = makeTask({
    id: 'cal_unsched_work',
    title: 'Sin fecha trabajo',
    projectId: 'proj_work',
    dueDate: null,
  });
  const allTasks = [...data.tasks, lateTask, unscheduledActive, unscheduledOther];

  return (
    <div>
      <div data-testid="selected-task">{selectedTaskId ?? ''}</div>
      <CalendarView
        tasks={allTasks}
        initialMode="day"
        showCompleted={false}
        projectIdDefault="inbox"
      />
    </div>
  );
};

describe('CalendarView y layoutDayEvents', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('layoutDayEvents separa en columnas los eventos solapados', () => {
    const a = makeTask({ id: 'a', dueDate: '2026-12-22', dueTime: '10:00', durationMinutes: 60 });
    const b = makeTask({ id: 'b', dueDate: '2026-12-22', dueTime: '10:30', durationMinutes: 60 });
    const laidOut = layoutDayEvents([a, b], null);
    expect(laidOut.length).toBe(2);
    expect(laidOut.every((e) => e.totalCols === 2)).toBe(true);
    expect(new Set(laidOut.map((e) => e.colIndex)).size).toBe(2);
  });

  it('acota Planificar al proyecto activo, soporta tablist con flechas y resize cancel sin abrir drawer', () => {
    const { container, getByTestId } = render(
      <AppProvider>
        <CalHarness />
      </AppProvider>
    );

    // Planificar muestra "Sin fecha inbox" y excluye "Sin fecha trabajo"
    expect(container.textContent).toContain('Sin fecha inbox');
    expect(container.textContent).not.toContain('Sin fecha trabajo');

    // Navegación con flechas en tablist Día -> Semana -> Mes
    const dayTab = container.querySelector<HTMLButtonElement>('#cal-tab-day')!;
    dayTab.focus();
    fireEvent.keyDown(dayTab, { key: 'ArrowRight' });
    expect(container.querySelector('#cal-tab-week')?.getAttribute('aria-selected')).toBe('true');

    // Resize sobre evento nocturno: clamp a 1440 - start (30 min max) y pointercancel no abre drawer
    fireEvent.keyDown(container.querySelector('#cal-tab-week')!, { key: 'ArrowLeft' });
    const handle = container.querySelector<HTMLElement>('.cal-resize-handle');
    expect(handle).not.toBeNull();
    fireEvent.pointerDown(handle!, { clientY: 100, button: 0 });
    fireEvent.pointerMove(window, { clientY: 600 });
    fireEvent.pointerCancel(window);
    expect(getByTestId('selected-task').textContent).toBe('');
  });
});
