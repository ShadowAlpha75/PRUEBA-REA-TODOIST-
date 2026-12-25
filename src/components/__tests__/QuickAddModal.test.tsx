import { fireEvent, render, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProvider } from '../../context/AppContext';
import { useUiModalActions } from '../../context/UiModalContext';
import { useWorkspaceData } from '../../context/WorkspaceContext';
import { addDays, getTodayStr } from '../../lib/dateUtils';
import { QuickAddModal } from '../QuickAddModal';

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

const Probe: React.FC<{ defaultDueDate?: string }> = ({ defaultDueDate }) => {
  const { data } = useWorkspaceData();
  const { openQuickAdd } = useUiModalActions();
  return (
    <div>
      <button
        id="open-qa"
        type="button"
        onClick={() => openQuickAdd(defaultDueDate ? { dueDate: defaultDueDate } : undefined)}
      >
        Open
      </button>
      <div data-testid="task-count">{data.tasks.length}</div>
      <div data-testid="label-count">{data.labels.length}</div>
      <div data-testid="tasks-json">{JSON.stringify(data.tasks)}</div>
      <div data-testid="labels-json">{JSON.stringify(data.labels)}</div>
    </div>
  );
};

describe('QuickAddModal', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('crea tarea con NLP y etiqueta existente al pulsar Enter sin crear etiquetas basura', async () => {
    const { container, getByTestId } = render(
      <AppProvider>
        <Probe />
        <QuickAddModal />
      </AppProvider>
    );

    const initialTasks = Number(getByTestId('task-count').textContent);
    const initialLabels = Number(getByTestId('label-count').textContent);

    fireEvent.click(container.querySelector('#open-qa')!);
    const input = await waitFor(() => container.querySelector<HTMLInputElement>('#quick-add-title-input')!);

    fireEvent.change(input, { target: { value: 'Llamar @urgente mañana' } });
    fireEvent.submit(input.closest('form')!);

    await waitFor(() => {
      expect(Number(getByTestId('task-count').textContent)).toBe(initialTasks + 1);
    });
    expect(Number(getByTestId('label-count').textContent)).toBe(initialLabels);

    const tasks = JSON.parse(getByTestId('tasks-json').textContent || '[]');
    const created = tasks[tasks.length - 1];
    expect(created.title).toBe('Llamar');
    expect(created.labelIds).toContain('lbl_urgente');
    expect(created.dueDate).toBe(addDays(getTodayStr(), 1));
  });

  it('no duplica etiqueta existente con espacios (@muy urgente) y permite escapar pill NLP', async () => {
    const { container, getByTestId } = render(
      <AppProvider>
        <Probe />
        <QuickAddModal />
      </AppProvider>
    );

    fireEvent.click(container.querySelector('#open-qa')!);
    const input = await waitFor(() => container.querySelector<HTMLInputElement>('#quick-add-title-input')!);

    // Crear @muy urgente por primera vez
    fireEvent.change(input, { target: { value: 'Tarea A @muy urgente' } });
    fireEvent.submit(input.closest('form')!);

    const labelsAfterFirst = JSON.parse(getByTestId('labels-json').textContent || '[]');
    const countAfterFirst = labelsAfterFirst.length;

    // Reabrir y volver a usar @muy urgente -> no debe duplicar
    fireEvent.click(container.querySelector('#open-qa')!);
    const input2 = await waitFor(() => container.querySelector<HTMLInputElement>('#quick-add-title-input')!);
    fireEvent.change(input2, { target: { value: 'Tarea B @muy urgente' } });
    fireEvent.submit(input2.closest('form')!);

    const labelsAfterSecond = JSON.parse(getByTestId('labels-json').textContent || '[]');
    expect(labelsAfterSecond.length).toBe(countAfterFirst);

    // Escapar etiqueta NLP pulsando su botón en el selector de etiquetas
    fireEvent.click(container.querySelector('#open-qa')!);
    const input3 = await waitFor(() => container.querySelector<HTMLInputElement>('#quick-add-title-input')!);
    fireEvent.change(input3, { target: { value: 'Revisar @urgente' } });
    const labelsToggle = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
      b.textContent?.includes('etiquetas')
    );
    expect(labelsToggle).toBeDefined();
    fireEvent.click(labelsToggle!);

    const urgentPill = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.getAttribute('aria-pressed') === 'true' && b.textContent?.includes('urgente')
    );
    expect(urgentPill).toBeDefined();
    fireEvent.click(urgentPill!);
    fireEvent.submit(input3.closest('form')!);

    const tasks = JSON.parse(getByTestId('tasks-json').textContent || '[]');
    const last = tasks[tasks.length - 1];
    expect(last.labelIds).not.toContain('lbl_urgente');
    expect(last.title).toContain('@urgente');
  });

  it('Shift+Enter mantiene el modal abierto y conserva la fecha por defecto', async () => {
    const defaultDate = addDays(getTodayStr(), 3);
    const { container, getByTestId } = render(
      <AppProvider>
        <Probe defaultDueDate={defaultDate} />
        <QuickAddModal />
      </AppProvider>
    );

    const initialTasks = Number(getByTestId('task-count').textContent);
    fireEvent.click(container.querySelector('#open-qa')!);
    const input = await waitFor(() => container.querySelector<HTMLInputElement>('#quick-add-title-input')!);

    fireEvent.change(input, { target: { value: 'Primera rápida' } });
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });

    await waitFor(() => {
      expect(Number(getByTestId('task-count').textContent)).toBe(initialTasks + 1);
    });
    expect(container.querySelector('#quick-add-title-input')).not.toBeNull();

    fireEvent.change(input, { target: { value: 'Segunda rápida' } });
    fireEvent.submit(input.closest('form')!);

    const tasks = JSON.parse(getByTestId('tasks-json').textContent || '[]');
    const second = tasks[tasks.length - 1];
    const first = tasks[tasks.length - 2];
    expect(first.dueDate).toBe(defaultDate);
    expect(second.dueDate).toBe(defaultDate);
  });
});
