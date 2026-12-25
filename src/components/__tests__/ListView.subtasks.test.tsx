import React from 'react';
import { fireEvent, render } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProvider } from '../../context/AppContext';
import { useUiModalState } from '../../context/UiModalContext';
import { useWorkspaceData } from '../../context/WorkspaceContext';
import { evaluateFilterQuery } from '../../lib/filterEngine';
import { ListView } from '../ListView';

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

const FilterListHarness: React.FC<{
  query?: string;
  groupBy?: 'default' | 'priority' | 'date' | 'label';
  defaultDueDate?: string | null;
}> = ({ query, groupBy = 'default', defaultDueDate = null }) => {
  const { data } = useWorkspaceData();
  const { selectedTaskId } = useUiModalState();
  const tasks = query
    ? evaluateFilterQuery(query, data, new Date(), false).flatMap((s) => s.tasks)
    : data.tasks;

  return (
    <div>
      <div data-testid="selected-task">{selectedTaskId ?? ''}</div>
      <div data-testid="tasks-json">{JSON.stringify(data.tasks)}</div>
      <ListView
        tasks={tasks}
        sortBy="manual"
        groupBy={groupBy}
        showCompleted={false}
        defaultDueDate={defaultDueDate}
        projectIdForSections={query ? undefined : 'proj_work'}
      />
    </div>
  );
};

describe('ListView subtareas, alta inline y teclado', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('muestra subtareas visibles en el filtro subtarea', () => {
    const { container } = render(
      <AppProvider>
        <FilterListHarness query="subtarea" />
      </AppProvider>
    );
    const rows = container.querySelectorAll('[data-task-id]');
    expect(rows.length).toBeGreaterThan(0);
  });

  it('añadir inline en grupo de prioridad hereda la prioridad y Enter/Space abre el detalle', () => {
    const { container, getByTestId } = render(
      <AppProvider>
        <FilterListHarness groupBy="priority" defaultDueDate="2026-12-29" />
      </AppProvider>
    );

    const addButtons = Array.from(container.querySelectorAll<HTMLButtonElement>('.inline-add-btn'));
    expect(addButtons.length).toBeGreaterThan(0);
    fireEvent.click(addButtons[0]);

    const input = container.querySelector<HTMLInputElement>('input[aria-label="Nueva tarea"]')!;
    fireEvent.change(input, { target: { value: 'Heredada P1' } });
    fireEvent.submit(input.closest('form')!);

    const tasks = JSON.parse(getByTestId('tasks-json').textContent || '[]');
    const created = tasks.find((t: { title: string }) => t.title === 'Heredada P1');
    expect(created).toBeDefined();
    expect(created.priority).toBe(1);
    expect(created.dueDate).toBe('2026-12-29');

    const rowBody = container.querySelector<HTMLElement>('.task-row-body')!;
    fireEvent.keyDown(rowBody, { key: 'Enter' });
    const firstSelected = getByTestId('selected-task').textContent;
    expect(firstSelected).not.toBe('');

    const rowBodies = container.querySelectorAll<HTMLElement>('.task-row-body');
    if (rowBodies.length > 1) {
      fireEvent.keyDown(rowBodies[1], { key: ' ' });
      expect(getByTestId('selected-task').textContent).not.toBe(firstSelected);
    }
  });
});
