import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createSeedData } from '../../data/seedData';
import { makeTask } from '../../test/testUtils';

const batchSetSpy = vi.fn();
const batchDeleteSpy = vi.fn();
const batchCommitSpy = vi.fn().mockResolvedValue(undefined);
const writeBatchSpy = vi.fn(() => ({
  set: batchSetSpy,
  delete: batchDeleteSpy,
  commit: batchCommitSpy,
}));
const docSpy = vi.fn((_db: unknown, ...segments: string[]) => segments.join('/'));

vi.mock('firebase/firestore', () => ({
  collection: vi.fn(),
  deleteDoc: vi.fn(),
  doc: (...args: Parameters<typeof docSpy>) => docSpy(...args),
  getDoc: vi.fn(),
  getDocs: vi.fn(),
  limit: vi.fn(),
  onSnapshot: vi.fn(),
  orderBy: vi.fn(),
  query: vi.fn(),
  setDoc: vi.fn(),
  writeBatch: () => writeBatchSpy(),
}));

const mockDb = { __fakeDb: true };
vi.mock('../firebase', () => ({
  OperationType: {
    CREATE: 'create',
    UPDATE: 'update',
    DELETE: 'delete',
    LIST: 'list',
    GET: 'get',
    WRITE: 'write',
  },
  getFirebaseServices: () => ({
    configured: true,
    app: {},
    auth: {},
    db: mockDb,
  }),
  handleFirestoreError: vi.fn(),
  isPermissionError: () => false,
}));

import {
  clearLocalWorkspaceModified,
  clearLocalWorkspaceStorage,
  cloudBatchWrite,
  getLastCloudUid,
  hasLocalWorkspaceModifications,
  markLocalWorkspaceModified,
  mergeWorkspaces,
  sanitizeWorkspaceImport,
  setLastCloudUid,
} from '../dataRepository';
import type { CloudBatchOp } from '../dataRepository';

describe('dataRepository', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it('sanitiza importaciones: colores inválidos, IDs con /, durationMinutes=0, claves extra, clientId, googleDrive=null y URLs inseguras', () => {
    const raw = {
      projects: [
        {
          id: 'bad/id',
          name: 'Proyecto inválido',
          color: 'url(javascript:alert(1))',
          icon: 'hash',
          parentId: null,
          isFavorite: false,
          isInbox: false,
          order: 0,
          archived: false,
          createdAt: '2026-12-20T10:00:00.000Z',
        },
        {
          id: 'proj_ok',
          name: 'Proyecto válido',
          color: 'url(https://evil.test/x)',
          icon: 'hash',
          parentId: null,
          isFavorite: false,
          isInbox: false,
          order: 1,
          archived: false,
          createdAt: '2026-12-20T10:00:00.000Z',
          extraKey: 'ignored',
        },
      ],
      tasks: [
        {
          id: 'task_bad_slash/1',
          title: 'Debe descartarse',
          projectId: 'inbox',
        },
        {
          id: 'task_ok',
          title: 'Tarea limpia',
          projectId: 'proj_ok',
          durationMinutes: 0,
          priority: 1,
          recurrence: { frequency: 'weekly', interval: 1, label: 'semanal', evil: true },
          attachments: [
            {
              id: 'att_js',
              name: 'Bad JS',
              url: 'javascript:alert(1)',
              kind: 'file',
              addedAt: '2026-12-20T10:00:00.000Z',
            },
            {
              id: 'att_data',
              name: 'Bad Data',
              url: 'data:text/html,<script>alert(1)</script>',
              kind: 'file',
              addedAt: '2026-12-20T10:00:00.000Z',
            },
            {
              id: 'att_ok',
              name: 'Doc',
              url: 'https://docs.google.com/document/d/abc123456789/edit',
              kind: 'doc',
              addedAt: '2026-12-20T10:00:00.000Z',
            },
          ],
          extraTaskField: 123,
        },
      ],
      labels: [
        { id: 'lbl_bad', name: 'malo', color: 'expression(alert(1))', isFavorite: false, order: 0 },
      ],
      filters: [
        {
          id: 'flt_bad',
          name: 'filtro',
          query: 'hoy',
          description: '',
          color: 'red',
          isFavorite: false,
          order: 0,
        },
      ],
      settings: {
        displayName: 'Ana',
        dailyGoal: 9999,
        weeklyGoal: -10,
        googleDrive: null,
        extraSetting: 'strip',
      },
    };

    const clean = sanitizeWorkspaceImport(raw, false);

    expect(clean.projects.some((p) => p.id === 'bad/id')).toBe(false);
    expect(clean.projects.some((p) => p.id === 'inbox')).toBe(true);
    const projOk = clean.projects.find((p) => p.id === 'proj_ok');
    expect(projOk?.color).toMatch(/^#[0-9a-fA-F]{6}$/);
    expect('extraKey' in (projOk as unknown as Record<string, unknown>)).toBe(false);

    expect(clean.tasks.some((t) => t.id.includes('/'))).toBe(false);
    const taskOk = clean.tasks.find((t) => t.id === 'task_ok');
    expect(taskOk).toBeDefined();
    expect(taskOk?.durationMinutes).toBeNull();
    expect(taskOk?.attachments.map((a) => a.id)).toEqual(['att_ok']);
    expect('evil' in (taskOk?.recurrence as unknown as Record<string, unknown>)).toBe(false);
    expect('extraTaskField' in (taskOk as unknown as Record<string, unknown>)).toBe(false);

    expect(clean.labels[0].color).toMatch(/^#[0-9a-fA-F]{6}$/);
    expect(clean.filters[0].color).toMatch(/^#[0-9a-fA-F]{6}$/);
    expect(clean.settings.dailyGoal).toBe(500);
    expect(clean.settings.weeklyGoal).toBe(0);
    expect(clean.settings.googleDrive.clientId).toBeUndefined();
    expect('extraSetting' in (clean.settings as unknown as Record<string, unknown>)).toBe(false);

    const withClient = sanitizeWorkspaceImport(
      {
        projects: raw.projects,
        tasks: raw.tasks,
        settings: { googleDrive: { clientId: '123456.apps.googleusercontent.com' } },
      },
      true
    );
    expect(withClient.settings.googleDrive.clientId).toBe('123456.apps.googleusercontent.com');

    const withoutClient = sanitizeWorkspaceImport(
      {
        projects: raw.projects,
        tasks: raw.tasks,
        settings: { googleDrive: { clientId: '123456.apps.googleusercontent.com' } },
      },
      false
    );
    expect(withoutClient.settings.googleDrive.clientId).toBeUndefined();
  });

  it('recorta colecciones importadas a los límites configurados', () => {
    const manyFilters = Array.from({ length: 130 }, (_, i) => ({
      id: `flt_${i}`,
      name: `Filtro ${i}`,
      query: 'hoy',
      description: '',
      color: '#1d4ed8',
      isFavorite: false,
      order: i,
    }));
    const clean = sanitizeWorkspaceImport({
      projects: [],
      tasks: [],
      filters: manyFilters,
    });
    expect(clean.filters.length).toBe(100);
  });

  it('fusiona workspaces conservando createdAt remoto, updatedAt más reciente y máximo Karma', () => {
    const base = createSeedData(new Date(2026, 11, 22, 10, 0, 0));
    const localTask = makeTask({
      id: 'shared_1',
      title: 'Versión local nueva',
      createdAt: '2026-12-20T00:00:00.000Z',
      updatedAt: '2026-12-22T12:00:00.000Z',
    });
    const cloudTask = makeTask({
      id: 'shared_1',
      title: 'Versión nube vieja',
      createdAt: '2026-12-19T00:00:00.000Z',
      updatedAt: '2026-12-21T12:00:00.000Z',
    });
    const localOnly = makeTask({ id: 'local_only', title: 'Exclusiva local' });
    const cloudOnly = makeTask({ id: 'cloud_only', title: 'Exclusiva nube' });

    const merged = mergeWorkspaces(
      {
        ...base,
        tasks: [localTask, localOnly],
        settings: { ...base.settings, karmaPoints: 500, longestDailyStreak: 12 },
      },
      {
        ...base,
        tasks: [cloudTask, cloudOnly],
        settings: { ...base.settings, karmaPoints: 300, longestDailyStreak: 4 },
      }
    );

    const shared = merged.tasks.find((t) => t.id === 'shared_1');
    expect(shared?.title).toBe('Versión local nueva');
    expect(shared?.createdAt).toBe('2026-12-19T00:00:00.000Z');
    expect(merged.tasks.some((t) => t.id === 'local_only')).toBe(true);
    expect(merged.tasks.some((t) => t.id === 'cloud_only')).toBe(true);
    expect(merged.settings.karmaPoints).toBe(500);
    expect(merged.settings.longestDailyStreak).toBe(12);
  });

  it('gestiona flags LOCAL_DIRTY_KEY, LAST_UID_KEY y limpieza total de almacenamiento', () => {
    expect(hasLocalWorkspaceModifications()).toBe(false);
    expect(getLastCloudUid()).toBeNull();

    markLocalWorkspaceModified();
    setLastCloudUid('uid_abc');
    expect(hasLocalWorkspaceModifications()).toBe(true);
    expect(getLastCloudUid()).toBe('uid_abc');

    clearLocalWorkspaceModified();
    expect(hasLocalWorkspaceModifications()).toBe(false);
    expect(getLastCloudUid()).toBe('uid_abc');

    markLocalWorkspaceModified();
    clearLocalWorkspaceStorage();
    expect(hasLocalWorkspaceModifications()).toBe(false);
    expect(getLastCloudUid()).toBeNull();
  });

  it('divide cloudBatchWrite en lotes de <= 400 operaciones', async () => {
    const ops: CloudBatchOp[] = Array.from({ length: 450 }, (_, i) =>
      i % 2 === 0
        ? { type: 'set', col: 'tasks', item: { id: `t_${i}` } }
        : { type: 'delete', col: 'tasks', id: `t_${i}` }
    );

    await cloudBatchWrite('uid_test', ops);
    expect(writeBatchSpy).toHaveBeenCalledTimes(2);
    expect(batchCommitSpy).toHaveBeenCalledTimes(2);
    expect(batchSetSpy.mock.calls.length + batchDeleteSpy.mock.calls.length).toBe(450);
  });
});
