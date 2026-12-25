import React, { useRef } from 'react';
import { act, fireEvent, render } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProvider } from '../../context/AppContext';
import { useCloudSync } from '../../context/CloudSyncContext';
import { useSelectionActions, useSelectionState } from '../../context/SelectionContext';
import { useToastActions } from '../../context/ToastContext';
import { useWorkspaceActions, useWorkspaceData } from '../../context/WorkspaceContext';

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

const DataRenderCounter: React.FC = () => {
  const { data } = useWorkspaceData();
  const renders = useRef(0);
  renders.current += 1;
  return (
    <div>
      <div data-testid="ws-renders">{renders.current}</div>
      <div data-testid="ws-tasks">{JSON.stringify(data.tasks)}</div>
      <div data-testid="ws-projects">{JSON.stringify(data.projects)}</div>
      <div data-testid="ws-settings">{JSON.stringify(data.settings)}</div>
    </div>
  );
};

const CrudProbe: React.FC = () => {
  const { data, canUndo } = useWorkspaceData();
  const {
    addTask,
    updateTask,
    deleteTask,
    toggleCompleteTask,
    batchUpdateTasks,
    batchCompleteTasks,
    deleteProject,
    archiveProject,
    updateProject,
    updateSettings,
    undoLastAction,
  } = useWorkspaceActions();
  const { signOutCloud } = useCloudSync();
  const { selectedTaskIds } = useSelectionState();
  const { setSelectionMode, toggleSelectTask } = useSelectionActions();
  const { pushToast } = useToastActions();

  const root = data.tasks.find((t) => t.title === 'Root 3L');
  const child = data.tasks.find((t) => t.title === 'Child 3L');
  const grand = data.tasks.find((t) => t.title === 'Grand 3L');
  const recA = data.tasks.find((t) => t.title === 'Rec A');
  const recB = data.tasks.find((t) => t.title === 'Rec B');

  return (
    <div>
      <button
        id="btn-select-and-batch-update"
        type="button"
        onClick={() => {
          setSelectionMode(true);
          toggleSelectTask('task_1');
          toggleSelectTask('task_5');
        }}
      >
        Select 2
      </button>
      <button id="btn-batch-p1" type="button" onClick={() => batchUpdateTasks({ priority: 1 })}>
        Batch P1
      </button>
      <button
        id="btn-seed-3level"
        type="button"
        onClick={() => {
          const r = addTask({
            title: 'Root 3L',
            projectId: 'proj_work',
            sectionId: 'sec_work_todo',
          });
          const c = addTask({
            title: 'Child 3L',
            projectId: 'proj_work',
            sectionId: 'sec_work_todo',
            parentId: r.id,
          });
          addTask({
            title: 'Grand 3L',
            projectId: 'proj_work',
            sectionId: 'sec_work_todo',
            parentId: c.id,
          });
        }}
      >
        Seed 3L
      </button>
      <button
        id="btn-move-root"
        type="button"
        onClick={() => {
          if (root) updateTask(root.id, { projectId: 'proj_personal', sectionId: null });
        }}
      >
        Move Root
      </button>
      <button
        id="btn-delete-root"
        type="button"
        onClick={() => {
          if (root) deleteTask(root.id);
        }}
      >
        Delete Root
      </button>
      <button id="btn-undo" type="button" onClick={() => undoLastAction()}>
        Undo
      </button>
      <button
        id="btn-seed-rec"
        type="button"
        onClick={() => {
          addTask({
            title: 'Rec A',
            projectId: 'inbox',
            dueDate: '2026-12-22',
            recurrence: { frequency: 'daily', interval: 1, label: 'cada día' },
          });
          addTask({
            title: 'Rec B',
            projectId: 'inbox',
            dueDate: '2026-12-22',
            recurrence: { frequency: 'daily', interval: 1, label: 'cada día' },
          });
        }}
      >
        Seed Rec
      </button>
      <button
        id="btn-toggle-rec-a"
        type="button"
        onClick={() => {
          if (recA) toggleCompleteTask(recA.id);
        }}
      >
        Toggle Rec A
      </button>
      <button
        id="btn-select-rec-b"
        type="button"
        onClick={() => {
          if (recB) {
            setSelectionMode(true);
            toggleSelectTask(recB.id);
          }
        }}
      >
        Select Rec B
      </button>
      <button id="btn-batch-complete" type="button" onClick={() => batchCompleteTasks()}>
        Batch Complete
      </button>
      <button
        id="btn-enable-vacation"
        type="button"
        onClick={() => updateSettings({ vacationMode: true, vacationStartedAt: '2026-12-22' })}
      >
        Vacation
      </button>
      <button
        id="btn-select-study-task"
        type="button"
        onClick={() => {
          const st = data.tasks.find((t) => t.projectId === 'proj_study');
          if (st) {
            setSelectionMode(true);
            toggleSelectTask(st.id);
          }
        }}
      >
        Select Study
      </button>
      <button id="btn-del-study" type="button" onClick={() => deleteProject('proj_study')}>
        Delete Study
      </button>
      <button id="btn-arch-personal" type="button" onClick={() => archiveProject('proj_personal')}>
        Archive Personal
      </button>
      <button
        id="btn-unarch-personal"
        type="button"
        onClick={() => updateProject('proj_personal', { archived: false })}
      >
        Unarchive Personal
      </button>
      <button id="btn-toast" type="button" onClick={() => pushToast('Hola aislado')}>
        Toast
      </button>
      <button id="btn-signout" type="button" onClick={() => void signOutCloud()}>
        SignOut
      </button>
      <div data-testid="can-undo">{String(canUndo)}</div>
      <div data-testid="sel-count">{selectedTaskIds.size}</div>
      <div data-testid="child-proj">{child?.projectId ?? ''}</div>
      <div data-testid="child-sec">{String(child?.sectionId)}</div>
      <div data-testid="grand-proj">{grand?.projectId ?? ''}</div>
      <div data-testid="root-exists">{String(Boolean(root))}</div>
      <div data-testid="child-exists">{String(Boolean(child))}</div>
      <div data-testid="grand-exists">{String(Boolean(grand))}</div>
    </div>
  );
};

describe('AppContext CRUD, StrictMode, Karma protection y aislamiento', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('batchUpdateTasks bajo StrictMode, propagación de projectId y delete/undo recursivo de 3 niveles', () => {
    const { container, getByTestId } = render(
      <React.StrictMode>
        <AppProvider>
          <DataRenderCounter />
          <CrudProbe />
        </AppProvider>
      </React.StrictMode>
    );

    fireEvent.click(container.querySelector('#btn-select-and-batch-update')!);
    fireEvent.click(container.querySelector('#btn-batch-p1')!);
    const afterBatch = JSON.parse(getByTestId('ws-tasks').textContent || '[]');
    expect(afterBatch.find((t: { id: string }) => t.id === 'task_1').priority).toBe(1);
    expect(afterBatch.find((t: { id: string }) => t.id === 'task_5').priority).toBe(1);

    fireEvent.click(container.querySelector('#btn-seed-3level')!);
    fireEvent.click(container.querySelector('#btn-move-root')!);
    expect(getByTestId('child-proj').textContent).toBe('proj_personal');
    expect(getByTestId('child-sec').textContent).toBe('null');
    expect(getByTestId('grand-proj').textContent).toBe('proj_personal');

    fireEvent.click(container.querySelector('#btn-delete-root')!);
    expect(getByTestId('root-exists').textContent).toBe('false');
    expect(getByTestId('child-exists').textContent).toBe('false');
    expect(getByTestId('grand-exists').textContent).toBe('false');

    fireEvent.click(container.querySelector('#btn-undo')!);
    expect(getByTestId('root-exists').textContent).toBe('true');
    expect(getByTestId('child-exists').textContent).toBe('true');
    expect(getByTestId('grand-exists').textContent).toBe('true');
  });

  it('paridad batchCompleteTasks con toggleCompleteTask y protección de Karma en vacaciones', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 22, 11, 0, 0));

    const { container, getByTestId } = render(
      <AppProvider>
        <DataRenderCounter />
        <CrudProbe />
      </AppProvider>
    );

    fireEvent.click(container.querySelector('#btn-enable-vacation')!);
    const initialKarma = JSON.parse(getByTestId('ws-settings').textContent || '{}').karmaPoints;

    fireEvent.click(container.querySelector('#btn-seed-rec')!);
    fireEvent.click(container.querySelector('#btn-toggle-rec-a')!);
    fireEvent.click(container.querySelector('#btn-select-rec-b')!);
    fireEvent.click(container.querySelector('#btn-batch-complete')!);

    const tasks = JSON.parse(getByTestId('ws-tasks').textContent || '[]');
    const a = tasks.find((t: { title: string }) => t.title === 'Rec A');
    const b = tasks.find((t: { title: string }) => t.title === 'Rec B');
    expect(a.dueDate).toBe('2026-12-23');
    expect(b.dueDate).toBe('2026-12-23');

    const karmaAfterComplete = JSON.parse(getByTestId('ws-settings').textContent || '{}').karmaPoints;
    expect(karmaAfterComplete).toBe(initialKarma);

    fireEvent.click(container.querySelector('#btn-undo')!);
    const karmaAfterUndo = JSON.parse(getByTestId('ws-settings').textContent || '{}').karmaPoints;
    expect(karmaAfterUndo).toBe(initialKarma);
  });

  it('deleteProject limpia selección, archiveProject hace round-trip y pushToast no re-renderiza useWorkspaceData', async () => {
    vi.useFakeTimers();
    const { container, getByTestId } = render(
      <AppProvider>
        <DataRenderCounter />
        <CrudProbe />
      </AppProvider>
    );

    const rendersBeforeToast = Number(getByTestId('ws-renders').textContent);
    fireEvent.click(container.querySelector('#btn-toast')!);
    expect(Number(getByTestId('ws-renders').textContent)).toBe(rendersBeforeToast);

    fireEvent.click(container.querySelector('#btn-select-study-task')!);
    expect(Number(getByTestId('sel-count').textContent)).toBeGreaterThanOrEqual(1);
    fireEvent.click(container.querySelector('#btn-del-study')!);
    expect(Number(getByTestId('sel-count').textContent)).toBe(0);

    fireEvent.click(container.querySelector('#btn-arch-personal')!);
    let projects = JSON.parse(getByTestId('ws-projects').textContent || '[]');
    expect(projects.find((p: { id: string }) => p.id === 'proj_personal').archived).toBe(true);

    fireEvent.click(container.querySelector('#btn-unarch-personal')!);
    projects = JSON.parse(getByTestId('ws-projects').textContent || '[]');
    expect(projects.find((p: { id: string }) => p.id === 'proj_personal').archived).toBe(false);

    // signOutCloud limpia almacenamiento y cancela el guardado local debounced
    await act(async () => {
      fireEvent.click(container.querySelector('#btn-signout')!);
      await Promise.resolve();
    });
    expect(getByTestId('can-undo').textContent).toBe('false');
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(localStorage.getItem('tasks_done_workspace_v1')).toBeNull();
  });
});
