import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { User } from 'firebase/auth';
import type {
  ActivityEvent,
  CustomFilter,
  DriveAttachment,
  Label,
  Project,
  Section,
  Task,
  UserSettings,
  ViewPreference,
  WorkspaceData,
} from '../types/models';
import { generateId, getTodayStr, isReminderDue } from '../lib/dateUtils';
import {
  applyDailyOverduePenaltyIfNeeded,
  applyKarmaDelta,
  applyKarmaForEvent,
  clampGoal,
  computeEffectiveCompletionKarmaDelta,
} from '../lib/karmaEngine';
import {
  getActiveProjectIds,
  getDescendantProjectIds,
  wouldCreateProjectCycle,
} from '../lib/projectUtils';
import { getDescendantTaskIds } from '../lib/taskUtils';
import {
  applyCompleteTasksTransition,
  recomputeGoalReachedForDay,
  shiftUnnotifiedReminders,
} from '../lib/workspaceTransitions';
import { playSubtleCompletionFeedback } from '../lib/physics';
import { createSeedData } from '../data/seedData';
import {
  clearFirestoreLocalCache,
  deleteCurrentFirebaseUser,
  isFirebaseConfigured,
  logoutFirebase,
  subscribeToAuth,
} from '../services/firebase';
import {
  clearLocalWorkspaceModified,
  clearLocalWorkspaceStorage,
  cloudBatchWrite,
  cloudDeleteItem,
  cloudSaveSettings,
  cloudUploadFullWorkspace,
  cloudUpsertItem,
  deleteAllCloudUserData,
  fetchCloudSnapshot,
  getLastCloudUid,
  hasLocalWorkspaceModifications,
  loadLocalWorkspace,
  markLocalWorkspaceModified,
  mergeWorkspaces,
  resetLocalWorkspace,
  sanitizeWorkspaceImport,
  saveLocalWorkspace,
  setLastCloudUid,
  subscribeToCloudWorkspace,
} from '../services/dataRepository';
import type { CloudBatchOp, CollectionKey } from '../services/dataRepository';
import {
  revokeDriveAccessToken,
  setDriveUnauthorizedHandler,
  uploadBackupToDrive,
} from '../services/googleDrive';
import { CloudSyncContext } from './CloudSyncContext';
import type { CloudSyncContextValue, PendingCloudMerge } from './CloudSyncContext';
import { useSelectionActions } from './SelectionContext';
import { useToastActions } from './ToastContext';
import { useUiModalActions } from './UiModalContext';
import type { CreateTaskPayload } from './UiModalContext';

export type ProjectTemplateKey =
  | 'blank'
  | 'project-tracking'
  | 'weekly-planning'
  | 'product-launch'
  | 'eisenhower';

export interface UndoEntry {
  id: string;
  label: string;
  undo: () => void;
}

export interface WorkspaceDataContextValue {
  data: WorkspaceData;
  canUndo: boolean;
  resolvedTheme: 'light' | 'dark';
  projectsById: Map<string, Project>;
  labelsById: Map<string, Label>;
  sectionsById: Map<string, Section>;
  activeProjectIds: Set<string>;
  subtasksByParentId: Map<string, Task[]>;
}

export interface WorkspaceActionsContextValue {
  undoLastAction: () => boolean;
  batchUpdateTasks: (patch: Partial<Task>) => void;
  batchCompleteTasks: () => void;
  batchDeleteTasks: () => void;
  addTask: (payload: CreateTaskPayload) => Task;
  updateTask: (taskId: string, patch: Partial<Task>, logEdit?: boolean) => void;
  reorderTask: (
    taskId: string,
    targetTaskId: string,
    position: 'before' | 'after',
    patch?: Partial<Task>
  ) => void;
  toggleCompleteTask: (taskId: string) => void;
  deleteTask: (taskId: string) => void;
  rescheduleOverdueTo: (dateStr: string, taskIds?: string[]) => void;
  addComment: (taskId: string, text: string) => void;
  deleteComment: (taskId: string, commentId: string) => void;
  addAttachment: (taskId: string, attachment: DriveAttachment) => void;
  removeAttachment: (taskId: string, attachmentId: string) => void;
  addProject: (
    payload: Pick<Project, 'name' | 'color' | 'icon' | 'parentId' | 'isFavorite' | 'viewLayout'>,
    template?: ProjectTemplateKey
  ) => Project;
  updateProject: (projectId: string, patch: Partial<Project>) => void;
  archiveProject: (projectId: string) => void;
  deleteProject: (projectId: string) => void;
  addSection: (projectId: string, name: string) => Section;
  updateSection: (sectionId: string, patch: Partial<Section>) => void;
  deleteSection: (sectionId: string) => void;
  addLabel: (name: string, color: string, isFavorite?: boolean) => Label;
  updateLabel: (labelId: string, patch: Partial<Label>) => void;
  deleteLabel: (labelId: string) => void;
  addFilter: (payload: Omit<CustomFilter, 'id' | 'order'>) => CustomFilter;
  updateFilter: (filterId: string, patch: Partial<CustomFilter>) => void;
  deleteFilter: (filterId: string) => void;
  updateSettings: (patch: Partial<UserSettings>) => void;
  getViewPref: (viewKey: string) => ViewPreference;
  updateViewPref: (viewKey: string, patch: Partial<ViewPreference>) => void;
  replaceWorkspaceData: (nextData: WorkspaceData, syncCloud?: boolean) => Promise<void>;
  resetDemoData: () => void;
}

const WorkspaceDataContext = createContext<WorkspaceDataContextValue | null>(null);
const WorkspaceActionsContext = createContext<WorkspaceActionsContextValue | null>(null);

const LABEL_AUTO_COLORS = [
  '#c9382e',
  '#b45309',
  '#047857',
  '#0e7490',
  '#1d4ed8',
  '#4338ca',
  '#be123c',
];

function computeSystemPrefersDark(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

function resolveTheme(mode: UserSettings['theme']): 'light' | 'dark' {
  if (mode === 'dark') return 'dark';
  if (mode === 'light') return 'light';
  return computeSystemPrefersDark() ? 'dark' : 'light';
}

const LOCAL_SAVE_DEBOUNCE_MS = 200;

export const WorkspaceCoreProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { pushToast } = useToastActions();
  const { setNav, setSelectedTaskId, setCloudModalOpen, requestConfirm } = useUiModalActions();
  const { getSelectedTaskIds, pruneSelection, clearSelection } = useSelectionActions();

  const [data, setData] = useState<WorkspaceData>(() => loadLocalWorkspace());
  const [resolvedTheme, setResolvedTheme] = useState<'light' | 'dark'>(() =>
    resolveTheme(data.settings.theme)
  );

  const firebaseConfigured = isFirebaseConfigured();
  const [cloudUser, setCloudUser] = useState<User | null>(null);
  const [cloudSyncing, setCloudSyncing] = useState(false);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [pendingCloudMerge, setPendingCloudMerge] = useState<PendingCloudMerge | null>(null);
  const [driveToken, setDriveTokenState] = useState<string | null>(null);
  const [driveTokenExpiresAt, setDriveTokenExpiresAt] = useState<number | null>(null);

  const undoStackRef = useRef<UndoEntry[]>([]);
  const [canUndo, setCanUndo] = useState(false);

  const dataRef = useRef(data);
  dataRef.current = data;
  const userRef = useRef<User | null>(cloudUser);
  userRef.current = cloudUser;
  const unsubCloudRef = useRef<(() => void) | null>(null);
  const cloudSyncReadyRef = useRef(false);
  const skipNextLocalSaveRef = useRef(false);
  const saveTimerRef = useRef<number | null>(null);
  const pendingSaveRef = useRef(false);
  const lastPenaltyDayRef = useRef<string | null>(null);
  const autoBackupTimerRef = useRef<number | null>(null);
  const autoBackupInitRef = useRef(false);
  const pendingMergeRef = useRef<PendingCloudMerge | null>(pendingCloudMerge);
  pendingMergeRef.current = pendingCloudMerge;
  const driveTokenRef = useRef<string | null>(driveToken);
  driveTokenRef.current = driveToken;

  const cancelPendingLocalSave = useCallback(() => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    pendingSaveRef.current = false;
  }, []);

  const flushLocalSave = useCallback(() => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    if (pendingSaveRef.current && !skipNextLocalSaveRef.current) {
      pendingSaveRef.current = false;
      saveLocalWorkspace(dataRef.current);
    }
  }, []);

  const commitData = useCallback((next: WorkspaceData) => {
    dataRef.current = next;
    setData(next);
  }, []);

  // Persistir copia local con debounce (~200 ms) y volcado en pagehide/beforeunload/unmount
  useEffect(() => {
    if (skipNextLocalSaveRef.current) {
      skipNextLocalSaveRef.current = false;
      cancelPendingLocalSave();
      return;
    }
    pendingSaveRef.current = true;
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
    }
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null;
      if (pendingSaveRef.current && !skipNextLocalSaveRef.current) {
        pendingSaveRef.current = false;
        saveLocalWorkspace(dataRef.current);
      }
    }, LOCAL_SAVE_DEBOUNCE_MS);
  }, [data, cancelPendingLocalSave]);

  useEffect(() => {
    const onFlush = () => flushLocalSave();
    window.addEventListener('pagehide', onFlush);
    window.addEventListener('beforeunload', onFlush);
    return () => {
      window.removeEventListener('pagehide', onFlush);
      window.removeEventListener('beforeunload', onFlush);
      flushLocalSave();
    };
  }, [flushLocalSave]);

  // Aplicar tema claro/oscuro/sistema único en <html> y exponer resolvedTheme
  useEffect(() => {
    const apply = () => {
      const next = resolveTheme(data.settings.theme);
      setResolvedTheme(next);
      document.documentElement.setAttribute('data-theme', next);
    };
    apply();
    if (
      data.settings.theme === 'system' &&
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function'
    ) {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      if (typeof mq.addEventListener === 'function') {
        mq.addEventListener('change', apply);
        return () => mq.removeEventListener('change', apply);
      }
      if (typeof mq.addListener === 'function') {
        mq.addListener(apply);
        return () => mq.removeListener(apply);
      }
    }
    return undefined;
  }, [data.settings.theme]);

  const clearUndoStack = useCallback(() => {
    undoStackRef.current = [];
    setCanUndo(false);
  }, []);

  const pushUndo = useCallback((label: string, undo: () => void): (() => void) => {
    const id = generateId('undo');
    let executed = false;
    const runOnce = () => {
      if (executed) return;
      executed = true;
      undoStackRef.current = undoStackRef.current.filter((entry) => entry.id !== id);
      setCanUndo(undoStackRef.current.length > 0);
      undo();
    };
    undoStackRef.current = [...undoStackRef.current.slice(-19), { id, label, undo: runOnce }];
    setCanUndo(true);
    return runOnce;
  }, []);

  const undoLastAction = useCallback((): boolean => {
    const last = undoStackRef.current[undoStackRef.current.length - 1];
    if (!last) return false;
    last.undo();
    pushToast(`Deshecho: ${last.label}`);
    return true;
  }, [pushToast]);

  const clearCloudError = useCallback(() => {
    setCloudError(null);
  }, []);

  const setDriveSession = useCallback((token: string | null, expiresAt: number | null) => {
    setDriveTokenState(token);
    setDriveTokenExpiresAt(token ? expiresAt : null);
  }, []);

  const setDriveToken = useCallback((token: string | null) => {
    setDriveTokenState(token);
    setDriveTokenExpiresAt(token ? Date.now() + 3600 * 1000 : null);
  }, []);

  useEffect(() => {
    setDriveUnauthorizedHandler(() => {
      setDriveTokenState(null);
      setDriveTokenExpiresAt(null);
      pushToast('Tu sesión de Google Drive ha caducado. Vuelve a conectar.');
    });
    return () => setDriveUnauthorizedHandler(null);
  }, [pushToast]);

  useEffect(() => {
    if (!driveToken || !driveTokenExpiresAt) return undefined;
    const remaining = driveTokenExpiresAt - Date.now();
    if (remaining <= 0) {
      setDriveTokenState(null);
      setDriveTokenExpiresAt(null);
      pushToast('Tu sesión de Google Drive ha caducado. Vuelve a conectar.');
      return undefined;
    }
    const timer = window.setTimeout(() => {
      setDriveTokenState(null);
      setDriveTokenExpiresAt(null);
      pushToast('Tu sesión de Google Drive ha caducado. Vuelve a conectar.');
    }, remaining);
    return () => window.clearTimeout(timer);
  }, [driveToken, driveTokenExpiresAt, pushToast]);

  const syncUpsert = useCallback(
    <T extends { id: string }>(col: CollectionKey, item: T, markDirty = true) => {
      const uid = userRef.current?.uid;
      if (uid) {
        if (!cloudSyncReadyRef.current) return;
        void cloudUpsertItem(uid, col, item).catch((err: Error) => setCloudError(err.message));
      } else if (markDirty) {
        markLocalWorkspaceModified();
      }
    },
    []
  );

  const syncDelete = useCallback((col: CollectionKey, id: string) => {
    const uid = userRef.current?.uid;
    if (uid) {
      if (!cloudSyncReadyRef.current) return;
      void cloudDeleteItem(uid, col, id).catch((err: Error) => setCloudError(err.message));
    } else {
      markLocalWorkspaceModified();
    }
  }, []);

  const syncBatch = useCallback((ops: CloudBatchOp[], markDirty = true) => {
    if (ops.length === 0) return;
    const uid = userRef.current?.uid;
    if (uid) {
      if (!cloudSyncReadyRef.current) return;
      void cloudBatchWrite(uid, ops).catch((err: Error) => setCloudError(err.message));
    } else if (markDirty) {
      markLocalWorkspaceModified();
    }
  }, []);

  const syncSettings = useCallback((settings: UserSettings, markDirty = true) => {
    const uid = userRef.current?.uid;
    if (uid) {
      if (!cloudSyncReadyRef.current) return;
      void cloudSaveSettings(uid, settings).catch((err: Error) => setCloudError(err.message));
    } else if (markDirty) {
      markLocalWorkspaceModified();
    }
  }, []);

  const runOverduePenaltyCheck = useCallback(
    (force = false) => {
      const today = getTodayStr();
      if (!force && lastPenaltyDayRef.current === today) return;
      lastPenaltyDayRef.current = today;
      const res = applyDailyOverduePenaltyIfNeeded(dataRef.current);
      if (res.updated) {
        commitData({ ...dataRef.current, settings: res.settings });
        syncSettings(res.settings, false);
        if (res.penaltyApplied > 0) {
          pushToast(`Karma ajustado (-${res.penaltyApplied}) por tareas con 5 o más días de retraso`);
        }
      }
    },
    [commitData, pushToast, syncSettings]
  );

  // Penalización diaria idempotente al montar y al volver a la pestaña en un día nuevo
  useEffect(() => {
    runOverduePenaltyCheck();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        runOverduePenaltyCheck();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [runOverduePenaltyCheck]);

  // Copia automática con debounce en Google Drive cuando autoBackup está activo
  useEffect(() => {
    if (!driveToken || !data.settings.googleDrive.autoBackup) {
      autoBackupInitRef.current = false;
      if (autoBackupTimerRef.current) {
        window.clearTimeout(autoBackupTimerRef.current);
        autoBackupTimerRef.current = null;
      }
      return undefined;
    }
    if (!autoBackupInitRef.current) {
      autoBackupInitRef.current = true;
      return undefined;
    }
    if (autoBackupTimerRef.current) {
      window.clearTimeout(autoBackupTimerRef.current);
    }
    autoBackupTimerRef.current = window.setTimeout(() => {
      autoBackupTimerRef.current = null;
      void uploadBackupToDrive(driveToken, dataRef.current)
        .then((res) => {
          const current = dataRef.current;
          const nextSettings: UserSettings = {
            ...current.settings,
            googleDrive: {
              ...current.settings.googleDrive,
              folderId: res.folderId,
              backupFileId: res.fileId,
              lastSyncAt: res.syncedAt,
            },
          };
          commitData({ ...current, settings: nextSettings });
          syncSettings(nextSettings, false);
        })
        .catch(() => {
          // Errores 401 ya son gestionados por setDriveUnauthorizedHandler
        });
    }, 3000);
    return () => {
      if (autoBackupTimerRef.current) {
        window.clearTimeout(autoBackupTimerRef.current);
        autoBackupTimerRef.current = null;
      }
    };
  }, [
    driveToken,
    data.settings.googleDrive.autoBackup,
    data.tasks,
    data.projects,
    data.sections,
    data.labels,
    data.filters,
    commitData,
    syncSettings,
  ]);

  const stopCloudSubscription = useCallback(() => {
    if (unsubCloudRef.current) {
      unsubCloudRef.current();
      unsubCloudRef.current = null;
    }
  }, []);

  const startCloudSubscription = useCallback(
    (uid: string) => {
      stopCloudSubscription();
      unsubCloudRef.current = subscribeToCloudWorkspace(uid, {
        onUpdate: (partial) => {
          setData((prev) => ({ ...prev, ...partial }));
          setCloudSyncing(false);
        },
        onError: (err) => {
          setCloudError(err.message);
          setCloudSyncing(false);
        },
      });
    },
    [stopCloudSubscription]
  );

  const runWithPausedCloudListeners = useCallback(
    async <T,>(uid: string, fn: () => Promise<T>): Promise<T> => {
      stopCloudSubscription();
      try {
        return await fn();
      } finally {
        if (userRef.current?.uid === uid && cloudSyncReadyRef.current) {
          startCloudSubscription(uid);
        }
      }
    },
    [startCloudSubscription, stopCloudSubscription]
  );

  useEffect(() => {
    if (!firebaseConfigured) return undefined;

    let disposed = false;
    let authRunId = 0;

    const unsubAuth = subscribeToAuth((user) => {
      const runId = ++authRunId;
      cloudSyncReadyRef.current = false;
      setCloudUser(user);
      setCloudError(null);
      stopCloudSubscription();
      if (!user) {
        clearUndoStack();
        setPendingCloudMerge(null);
        setCloudSyncing(false);
        return;
      }

      const previousUid = getLastCloudUid();
      const switchedAccount = Boolean(previousUid && previousUid !== user.uid);
      if (switchedAccount) {
        clearUndoStack();
      }

      setCloudSyncing(true);
      void (async () => {
        try {
          const snapshot = await fetchCloudSnapshot(user.uid);
          if (disposed || runId !== authRunId) return;
          if (!snapshot) {
            if (switchedAccount) {
              const cleanSeed = createSeedData();
              cancelPendingLocalSave();
              skipNextLocalSaveRef.current = true;
              commitData(cleanSeed);
              saveLocalWorkspace(cleanSeed);
              clearLocalWorkspaceModified();
              setLastCloudUid(user.uid);
              setPendingCloudMerge(null);
              await cloudUploadFullWorkspace(user.uid, cleanSeed, false);
              if (disposed || runId !== authRunId) return;
              startCloudSubscription(user.uid);
              cloudSyncReadyRef.current = true;
              setCloudSyncing(false);
              pushToast('Cuenta de Google conectada con un espacio limpio.');
              return;
            }
            await cloudUploadFullWorkspace(user.uid, dataRef.current, false);
            if (disposed || runId !== authRunId) return;
            clearLocalWorkspaceModified();
            setLastCloudUid(user.uid);
            setPendingCloudMerge(null);
            startCloudSubscription(user.uid);
            cloudSyncReadyRef.current = true;
            runOverduePenaltyCheck(true);
            setCloudSyncing(false);
            pushToast('Cuenta de Google conectada. Tus datos están sincronizados.');
            return;
          }
          if (switchedAccount || !hasLocalWorkspaceModifications()) {
            cancelPendingLocalSave();
            skipNextLocalSaveRef.current = true;
            commitData(snapshot);
            saveLocalWorkspace(snapshot);
            clearLocalWorkspaceModified();
            setLastCloudUid(user.uid);
            setPendingCloudMerge(null);
            startCloudSubscription(user.uid);
            cloudSyncReadyRef.current = true;
            runOverduePenaltyCheck(true);
            setCloudSyncing(false);
            pushToast('Datos sincronizados desde tu cuenta de Google.');
          } else {
            cloudSyncReadyRef.current = false;
            setPendingCloudMerge({ uid: user.uid, cloudData: snapshot });
            setCloudModalOpen(true);
            setCloudSyncing(false);
          }
        } catch (err) {
          if (disposed || runId !== authRunId) return;
          setCloudError(err instanceof Error ? err.message : 'Error al conectar con la nube.');
          setCloudSyncing(false);
        }
      })();
    });

    return () => {
      disposed = true;
      cloudSyncReadyRef.current = false;
      unsubAuth();
      stopCloudSubscription();
    };
  }, [
    cancelPendingLocalSave,
    clearUndoStack,
    commitData,
    firebaseConfigured,
    pushToast,
    runOverduePenaltyCheck,
    setCloudModalOpen,
    startCloudSubscription,
    stopCloudSubscription,
  ]);

  const resolveCloudMerge = useCallback(
    async (choice: 'merge' | 'cloud' | 'local') => {
      const pending = pendingMergeRef.current;
      if (!pending) return;
      setCloudSyncing(true);
      setCloudError(null);
      cloudSyncReadyRef.current = false;
      clearUndoStack();
      try {
        if (choice === 'cloud') {
          cancelPendingLocalSave();
          skipNextLocalSaveRef.current = true;
          commitData(pending.cloudData);
          saveLocalWorkspace(pending.cloudData);
          pushToast('Datos cargados desde tu cuenta de Google');
        } else if (choice === 'merge') {
          const merged = mergeWorkspaces(dataRef.current, pending.cloudData);
          cancelPendingLocalSave();
          skipNextLocalSaveRef.current = true;
          commitData(merged);
          saveLocalWorkspace(merged);
          await cloudUploadFullWorkspace(pending.uid, merged, false);
          pushToast('Datos locales y de la nube combinados correctamente');
        } else {
          stopCloudSubscription();
          await cloudUploadFullWorkspace(pending.uid, dataRef.current, true);
          pushToast('Tus datos locales se han subido a tu cuenta de Google');
        }
        clearLocalWorkspaceModified();
        setLastCloudUid(pending.uid);
        setPendingCloudMerge(null);
        startCloudSubscription(pending.uid);
        cloudSyncReadyRef.current = true;
        runOverduePenaltyCheck(true);
      } catch (err) {
        setCloudError(err instanceof Error ? err.message : 'No se pudo sincronizar la fusión.');
      } finally {
        setCloudSyncing(false);
      }
    },
    [
      cancelPendingLocalSave,
      clearUndoStack,
      commitData,
      pushToast,
      runOverduePenaltyCheck,
      startCloudSubscription,
      stopCloudSubscription,
    ]
  );

  const logActivity = useCallback(
    (
      type: ActivityEvent['type'],
      task: Pick<Task, 'id' | 'title' | 'projectId'>,
      details?: string,
      advanced = false,
      exactUndoDelta?: number
    ) => {
      const current = dataRef.current;
      const proj = current.projects.find((p) => p.id === task.projectId);
      const event: ActivityEvent = {
        id: generateId('act'),
        type,
        taskId: task.id,
        taskTitle: task.title.slice(0, 500),
        projectId: task.projectId,
        projectName: (proj?.name ?? 'Buzón').slice(0, 120),
        details: details !== undefined ? details.slice(0, 1000) : undefined,
        timestamp: new Date().toISOString(),
      };
      const nextSettings = applyKarmaForEvent(
        current.settings,
        type,
        advanced,
        new Date(),
        exactUndoDelta
      );
      commitData({
        ...current,
        activity: [event, ...current.activity].slice(0, 400),
        settings: nextSettings,
      });
      syncSettings(nextSettings);
      syncUpsert('activity', event);
      return event;
    },
    [commitData, syncSettings, syncUpsert]
  );

  // Revisión de recordatorios vencidos al abrir, cada 20 s y al volver a la pestaña
  useEffect(() => {
    const checkReminders = () => {
      const now = new Date();
      const updatedTasks: Task[] = [];

      for (const task of dataRef.current.tasks) {
        if (task.completed || task.reminders.length === 0) continue;
        let touched = false;
        const nextReminders = task.reminders.map((rem) => {
          if (!rem.notified && isReminderDue(rem.date, rem.time, now)) {
            touched = true;
            pushToast(`Recordatorio: ${task.title}`);
            if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
              try {
                new Notification('Tasks Done', {
                  body: task.title,
                  tag: `rem-${task.id}-${rem.id}`,
                });
              } catch {
                // Silenciar si el navegador bloquea notificaciones fuera de SW
              }
            }
            return { ...rem, notified: true };
          }
          return rem;
        });
        if (touched) {
          updatedTasks.push({
            ...task,
            reminders: nextReminders,
            updatedAt: now.toISOString(),
          });
        }
      }

      if (updatedTasks.length > 0) {
        const map = new Map(updatedTasks.map((t) => [t.id, t]));
        setData((prev) => ({
          ...prev,
          tasks: prev.tasks.map((t) => map.get(t.id) ?? t),
        }));
        syncBatch(
          updatedTasks.map((t) => ({ type: 'set', col: 'tasks', item: t })),
          false
        );
      }
    };

    checkReminders();
    const timer = window.setInterval(checkReminders, 20_000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') checkReminders();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [pushToast, syncBatch]);

  const addLabel = useCallback(
    (name: string, color: string, isFavorite = false): Label => {
      const clean = name.trim().replace(/^@/, '').slice(0, 80);
      const label: Label = {
        id: generateId('lbl'),
        name: clean,
        color,
        isFavorite,
        order: dataRef.current.labels.length,
      };
      setData((prev) => ({ ...prev, labels: [...prev.labels, label] }));
      syncUpsert('labels', label);
      return label;
    },
    [syncUpsert]
  );

  const addTask = useCallback(
    (payload: CreateTaskPayload): Task => {
      const nowIso = new Date().toISOString();
      const createdLabels: Label[] = [];
      const extraLabelIds: string[] = [];

      if (payload.newLabelNames && payload.newLabelNames.length > 0) {
        payload.newLabelNames.forEach((rawName, i) => {
          const clean = rawName.trim().replace(/^@/, '');
          if (!clean) return;
          const existing = dataRef.current.labels.find(
            (l) => l.name.toLowerCase() === clean.toLowerCase()
          );
          if (existing) {
            extraLabelIds.push(existing.id);
          } else {
            const lbl: Label = {
              id: generateId('lbl'),
              name: clean,
              color:
                LABEL_AUTO_COLORS[(dataRef.current.labels.length + i) % LABEL_AUTO_COLORS.length],
              isFavorite: false,
              order: dataRef.current.labels.length + i,
            };
            createdLabels.push(lbl);
            extraLabelIds.push(lbl.id);
          }
        });
      }

      const projectId = payload.projectId || 'inbox';
      const maxOrder = dataRef.current.tasks.reduce((acc, t) => Math.max(acc, t.order), -1);
      const task: Task = {
        id: generateId('task'),
        title: payload.title.trim().slice(0, 500),
        description: (payload.description ?? '').trim().slice(0, 5000),
        projectId,
        sectionId: payload.sectionId ?? null,
        parentId: payload.parentId ?? null,
        priority: payload.priority ?? 4,
        dueDate: payload.dueDate ?? null,
        dueTime: payload.dueTime ?? null,
        durationMinutes: payload.durationMinutes ?? null,
        recurrence: payload.recurrence ?? null,
        deadline: payload.deadline ?? null,
        labelIds: Array.from(new Set([...(payload.labelIds ?? []), ...extraLabelIds])).slice(0, 50),
        reminders: (payload.reminders ?? []).slice(0, 25),
        attachments: (payload.attachments ?? []).slice(0, 50),
        comments: [],
        completed: false,
        completedAt: null,
        order: maxOrder + 1,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      const nextData: WorkspaceData = {
        ...dataRef.current,
        labels:
          createdLabels.length > 0
            ? [...dataRef.current.labels, ...createdLabels]
            : dataRef.current.labels,
        tasks: [...dataRef.current.tasks, task],
      };
      commitData(nextData);
      if (createdLabels.length > 0) {
        syncBatch([
          ...createdLabels.map((l) => ({ type: 'set' as const, col: 'labels' as const, item: l })),
          { type: 'set', col: 'tasks', item: task },
        ]);
      } else {
        syncUpsert('tasks', task);
      }

      const usedAdvanced =
        task.labelIds.length > 0 ||
        Boolean(task.recurrence) ||
        Boolean(task.deadline) ||
        task.reminders.length > 0;
      logActivity('task_added', task, undefined, usedAdvanced);
      return task;
    },
    [commitData, logActivity, syncBatch, syncUpsert]
  );

  const updateTask = useCallback(
    (taskId: string, patch: Partial<Task>, logEdit = false) => {
      const current = dataRef.current;
      const existing = current.tasks.find((t) => t.id === taskId);
      if (!existing) return;

      const safePatch: Partial<Task> = { ...patch };
      if (safePatch.title !== undefined) {
        safePatch.title = safePatch.title.slice(0, 500);
      }
      if (safePatch.description !== undefined) {
        safePatch.description = safePatch.description.slice(0, 5000);
      }
      if (safePatch.labelIds && safePatch.labelIds.length > 50) {
        pushToast('Máximo 50 etiquetas por tarea.');
        safePatch.labelIds = safePatch.labelIds.slice(0, 50);
      }
      if (safePatch.reminders && safePatch.reminders.length > 25) {
        pushToast('Máximo 25 recordatorios por tarea.');
        safePatch.reminders = safePatch.reminders.slice(0, 25);
      }
      if (safePatch.attachments && safePatch.attachments.length > 50) {
        pushToast('Máximo 50 archivos vinculados por tarea.');
        safePatch.attachments = safePatch.attachments.slice(0, 50);
      }
      if (safePatch.comments && safePatch.comments.length > 200) {
        pushToast('Máximo 200 comentarios por tarea.');
        safePatch.comments = safePatch.comments.slice(0, 200);
      }

      const nowIso = new Date().toISOString();
      const projectChanged =
        safePatch.projectId !== undefined && safePatch.projectId !== existing.projectId;
      let nextParentId = safePatch.parentId !== undefined ? safePatch.parentId : existing.parentId;
      if (projectChanged && nextParentId) {
        const parentTask = current.tasks.find((t) => t.id === nextParentId);
        if (parentTask && parentTask.projectId !== safePatch.projectId) {
          nextParentId = null;
        }
      }

      const nextReminders =
        safePatch.reminders !== undefined
          ? safePatch.reminders
          : safePatch.dueDate !== undefined
            ? shiftUnnotifiedReminders(existing, safePatch.dueDate)
            : existing.reminders;

      const updated: Task = {
        ...existing,
        ...safePatch,
        parentId: nextParentId,
        reminders: nextReminders,
        updatedAt: nowIso,
      };

      const descendantIds = projectChanged
        ? getDescendantTaskIds([taskId], current.tasks)
        : new Set<string>();
      const movedDescendants: Task[] = [];
      const nextTasks = current.tasks.map((t) => {
        if (t.id === taskId) return updated;
        if (projectChanged && descendantIds.has(t.id)) {
          const nextDesc: Task = {
            ...t,
            projectId: safePatch.projectId as string,
            sectionId: null,
            updatedAt: nowIso,
          };
          movedDescendants.push(nextDesc);
          return nextDesc;
        }
        return t;
      });

      commitData({ ...current, tasks: nextTasks });
      if (movedDescendants.length > 0) {
        syncBatch([
          { type: 'set', col: 'tasks', item: updated },
          ...movedDescendants.map((d) => ({ type: 'set' as const, col: 'tasks' as const, item: d })),
        ]);
      } else {
        syncUpsert('tasks', updated);
      }
      if (logEdit) {
        logActivity('task_edited', updated);
      }
    },
    [commitData, logActivity, pushToast, syncBatch, syncUpsert]
  );

  const reorderTask = useCallback(
    (
      taskId: string,
      targetTaskId: string,
      position: 'before' | 'after',
      patch?: Partial<Task>
    ) => {
      if (taskId === targetTaskId) return;
      const all = dataRef.current.tasks;
      const dragged = all.find((t) => t.id === taskId);
      const target = all.find((t) => t.id === targetTaskId);
      if (!dragged || !target) return;

      const nowIso = new Date().toISOString();
      const sorted = [...all].sort((a, b) => a.order - b.order).filter((t) => t.id !== taskId);
      const targetIdx = sorted.findIndex((t) => t.id === targetTaskId);
      if (targetIdx < 0) return;

      const insertIdx = position === 'before' ? targetIdx : targetIdx + 1;
      const prevTask = sorted[insertIdx - 1];
      const nextTask = sorted[insertIdx];

      // Intentar ordenamiento por punto medio para actualizar una única tarea
      let candidateOrder: number | null = null;
      if (!prevTask && !nextTask) {
        candidateOrder = 0;
      } else if (!prevTask) {
        candidateOrder = nextTask.order - 1;
      } else if (!nextTask) {
        candidateOrder = prevTask.order + 1;
      } else if (nextTask.order - prevTask.order >= 1e-6) {
        candidateOrder = (prevTask.order + nextTask.order) / 2;
      }

      const midpointValid =
        candidateOrder !== null &&
        Number.isFinite(candidateOrder) &&
        candidateOrder >= -10000 &&
        candidateOrder <= 1000000 &&
        (!prevTask || candidateOrder > prevTask.order) &&
        (!nextTask || candidateOrder < nextTask.order);

      if (midpointValid && candidateOrder !== null) {
        const movedTask: Task = {
          ...dragged,
          ...(patch ?? {}),
          order: candidateOrder,
          updatedAt: nowIso,
        };
        const nextTasks = all.map((t) => (t.id === taskId ? movedTask : t));
        commitData({ ...dataRef.current, tasks: nextTasks });
        syncUpsert('tasks', movedTask);
        return;
      }

      // Fallback: reindexar solo las tareas cuyo orden cambie en un único writeBatch
      const movedTask: Task = {
        ...dragged,
        ...(patch ?? {}),
        updatedAt: nowIso,
      };
      sorted.splice(insertIdx, 0, movedTask);

      const changed: Task[] = [];
      const reindexed = sorted.map((t, idx) => {
        if (t.id === taskId || t.order !== idx) {
          const next = { ...t, order: idx, updatedAt: nowIso };
          changed.push(next);
          return next;
        }
        return t;
      });

      commitData({ ...dataRef.current, tasks: reindexed });
      syncBatch(changed.map((t) => ({ type: 'set', col: 'tasks', item: t })));
    },
    [commitData, syncBatch, syncUpsert]
  );

  const toggleCompleteTask = useCallback(
    (taskId: string) => {
      const current = dataRef.current;
      const existing = current.tasks.find((t) => t.id === taskId);
      if (!existing) return;

      const now = new Date();
      const nowIso = now.toISOString();
      const { soundEnabled, hapticsEnabled, dailyGoal } = current.settings;

      if (!existing.completed) {
        const res = applyCompleteTasksTransition(current, [taskId], now);
        if (!res) return;
        playSubtleCompletionFeedback(soundEnabled, hapticsEnabled);
        commitData(res.nextData);
        syncSettings(res.nextData.settings);
        syncBatch([
          ...res.updatedTasks.map((t) => ({ type: 'set' as const, col: 'tasks' as const, item: t })),
          ...res.resetSubtasks.map((s) => ({ type: 'set' as const, col: 'tasks' as const, item: s })),
          ...res.addedCompletions.map((c) => ({
            type: 'set' as const,
            col: 'completions' as const,
            item: c,
          })),
          ...res.addedActivities.map((a) => ({
            type: 'set' as const,
            col: 'activity' as const,
            item: a,
          })),
        ]);

        if (res.celebrate) {
          pushToast(`Meta diaria alcanzada (${res.doneTodayCount}/${dailyGoal}). Buen trabajo.`);
        }

        const undoFn = pushUndo(`completar "${existing.title}"`, () => {
          const snapMap = new Map(res.prevTaskSnapshots.map((t) => [t.id, t]));
          const subMap = new Map(res.prevSubtaskSnapshots.map((s) => [s.id, s]));
          const cmpIds = new Set(res.addedCompletions.map((c) => c.id));
          const actIds = new Set(res.addedActivities.map((a) => a.id));
          const latest = dataRef.current;
          const nextCompletions = latest.completions.filter((c) => !cmpIds.has(c.id));
          const withKarma =
            res.totalKarmaDelta !== 0 || res.advancedCount !== 0
              ? applyKarmaDelta(
                  latest.settings,
                  -res.totalKarmaDelta,
                  { completedInc: -res.addedCompletions.length, advancedInc: -res.advancedCount },
                  now,
                  true
                )
              : latest.settings;
          const revertedSettings = recomputeGoalReachedForDay(
            withKarma,
            nextCompletions,
            now
          ).settings;

          commitData({
            ...latest,
            tasks: latest.tasks.map((t) => snapMap.get(t.id) ?? subMap.get(t.id) ?? t),
            completions: nextCompletions,
            activity: latest.activity.filter((a) => !actIds.has(a.id)),
            settings: revertedSettings,
          });
          syncSettings(revertedSettings);
          syncBatch([
            ...res.prevTaskSnapshots.map((t) => ({
              type: 'set' as const,
              col: 'tasks' as const,
              item: t,
            })),
            ...res.prevSubtaskSnapshots.map((s) => ({
              type: 'set' as const,
              col: 'tasks' as const,
              item: s,
            })),
            ...res.addedCompletions.map((c) => ({
              type: 'delete' as const,
              col: 'completions' as const,
              id: c.id,
            })),
            ...res.addedActivities.map((a) => ({
              type: 'delete' as const,
              col: 'activity' as const,
              id: a.id,
            })),
          ]);
        });

        const nextDate = res.recurringNextDates.get(taskId);
        pushToast(
          nextDate ? `Completada. Siguiente vez: ${nextDate}` : '1 tarea completada',
          'Deshacer',
          undoFn
        );
        return;
      }

      // Reabrir tarea manualmente: revertir el último CompletionRecord exacto y recalcular meta diaria
      const updated: Task = {
        ...existing,
        completed: false,
        completedAt: null,
        updatedAt: nowIso,
      };
      const lastRecord = [...current.completions].reverse().find((c) => c.taskId === taskId);
      const exactUndoDelta =
        lastRecord?.karmaDelta ??
        computeEffectiveCompletionKarmaDelta(current.settings, false, now);
      const nextCompletions = lastRecord
        ? current.completions.filter((c) => c.id !== lastRecord.id)
        : current.completions;
      const proj = current.projects.find((p) => p.id === updated.projectId);
      const event: ActivityEvent = {
        id: generateId('act'),
        type: 'task_uncompleted',
        taskId: updated.id,
        taskTitle: updated.title.slice(0, 500),
        projectId: updated.projectId,
        projectName: (proj?.name ?? 'Buzón').slice(0, 120),
        timestamp: nowIso,
      };
      const withKarma =
        exactUndoDelta !== 0
          ? applyKarmaForEvent(current.settings, 'task_uncompleted', false, now, exactUndoDelta)
          : current.settings;
      const nextSettings = recomputeGoalReachedForDay(withKarma, nextCompletions, now).settings;

      commitData({
        ...current,
        tasks: current.tasks.map((t) => (t.id === taskId ? updated : t)),
        completions: nextCompletions,
        activity: [event, ...current.activity].slice(0, 400),
        settings: nextSettings,
      });
      syncSettings(nextSettings);
      const ops: CloudBatchOp[] = [
        { type: 'set', col: 'tasks', item: updated },
        { type: 'set', col: 'activity', item: event },
      ];
      if (lastRecord) {
        ops.push({ type: 'delete', col: 'completions', id: lastRecord.id });
      }
      syncBatch(ops);
    },
    [commitData, pushToast, pushUndo, syncBatch, syncSettings]
  );

  const deleteTask = useCallback(
    (taskId: string) => {
      const current = dataRef.current;
      const target = current.tasks.find((t) => t.id === taskId);
      if (!target) return;
      const descendantIds = getDescendantTaskIds([taskId], current.tasks);
      const removedIds = new Set<string>([taskId, ...descendantIds]);
      const removed = current.tasks.filter((t) => removedIds.has(t.id));

      commitData({
        ...current,
        tasks: current.tasks.filter((t) => !removedIds.has(t.id)),
      });
      pruneSelection(removedIds);
      setSelectedTaskId((prev) => (prev && removedIds.has(prev) ? null : prev));
      syncBatch(removed.map((t) => ({ type: 'delete', col: 'tasks', id: t.id })));
      logActivity('task_deleted', target);

      const undoFn = pushUndo(`eliminar "${target.title}"`, () => {
        setData((prev) => ({
          ...prev,
          tasks: [...prev.tasks, ...removed],
        }));
        syncBatch(removed.map((t) => ({ type: 'set', col: 'tasks', item: t })));
      });
      pushToast('Tarea eliminada', 'Deshacer', undoFn);
    },
    [commitData, logActivity, pruneSelection, pushToast, pushUndo, setSelectedTaskId, syncBatch]
  );

  const batchUpdateTasks = useCallback(
    (patch: Partial<Task>) => {
      const ids = Array.from(getSelectedTaskIds());
      if (ids.length === 0) return;
      const idSet = new Set(ids);
      const current = dataRef.current;
      const prevSnapshots = current.tasks.filter((t) => idSet.has(t.id)).map((t) => ({ ...t }));
      const nowIso = new Date().toISOString();
      const updatedList: Task[] = [];
      const nextTasks = current.tasks.map((t) => {
        if (!idSet.has(t.id)) return t;
        const nextReminders =
          patch.reminders !== undefined
            ? patch.reminders
            : patch.dueDate !== undefined
              ? shiftUnnotifiedReminders(t, patch.dueDate)
              : t.reminders;
        const next = { ...t, ...patch, reminders: nextReminders, updatedAt: nowIso };
        updatedList.push(next);
        return next;
      });

      commitData({ ...current, tasks: nextTasks });
      syncBatch(updatedList.map((t) => ({ type: 'set', col: 'tasks', item: t })));

      const undoFn = pushUndo(`editar ${ids.length} tareas`, () => {
        const map = new Map(prevSnapshots.map((t) => [t.id, t]));
        const latest = dataRef.current;
        commitData({
          ...latest,
          tasks: latest.tasks.map((t) => map.get(t.id) ?? t),
        });
        syncBatch(prevSnapshots.map((t) => ({ type: 'set', col: 'tasks', item: t })));
      });
      pushToast(`${ids.length} tareas actualizadas`, 'Deshacer', undoFn);
      clearSelection();
    },
    [clearSelection, commitData, getSelectedTaskIds, pushToast, pushUndo, syncBatch]
  );

  const batchCompleteTasks = useCallback(() => {
    const ids = Array.from(getSelectedTaskIds());
    if (ids.length === 0) return;
    const current = dataRef.current;
    const now = new Date();
    const res = applyCompleteTasksTransition(current, ids, now);
    if (!res) {
      clearSelection();
      return;
    }

    const { soundEnabled, hapticsEnabled, dailyGoal } = current.settings;
    playSubtleCompletionFeedback(soundEnabled, hapticsEnabled);

    commitData(res.nextData);
    syncSettings(res.nextData.settings);
    syncBatch([
      ...res.updatedTasks.map((t) => ({ type: 'set' as const, col: 'tasks' as const, item: t })),
      ...res.resetSubtasks.map((s) => ({ type: 'set' as const, col: 'tasks' as const, item: s })),
      ...res.addedCompletions.map((c) => ({
        type: 'set' as const,
        col: 'completions' as const,
        item: c,
      })),
      ...res.addedActivities.map((a) => ({
        type: 'set' as const,
        col: 'activity' as const,
        item: a,
      })),
    ]);

    if (res.celebrate) {
      pushToast(`Meta diaria alcanzada (${res.doneTodayCount}/${dailyGoal}). Buen trabajo.`);
    }

    const undoFn = pushUndo(`completar ${res.updatedTasks.length} tareas`, () => {
      const snapMap = new Map(res.prevTaskSnapshots.map((t) => [t.id, t]));
      const subMap = new Map(res.prevSubtaskSnapshots.map((s) => [s.id, s]));
      const cmpIds = new Set(res.addedCompletions.map((c) => c.id));
      const actIds = new Set(res.addedActivities.map((a) => a.id));
      const latest = dataRef.current;
      const nextCompletions = latest.completions.filter((c) => !cmpIds.has(c.id));
      const withKarma =
        res.totalKarmaDelta !== 0 || res.advancedCount !== 0
          ? applyKarmaDelta(
              latest.settings,
              -res.totalKarmaDelta,
              { completedInc: -res.addedCompletions.length, advancedInc: -res.advancedCount },
              now,
              true
            )
          : latest.settings;
      const revertedSettings = recomputeGoalReachedForDay(
        withKarma,
        nextCompletions,
        now
      ).settings;

      commitData({
        ...latest,
        tasks: latest.tasks.map((t) => snapMap.get(t.id) ?? subMap.get(t.id) ?? t),
        completions: nextCompletions,
        activity: latest.activity.filter((a) => !actIds.has(a.id)),
        settings: revertedSettings,
      });
      syncSettings(revertedSettings);
      syncBatch([
        ...res.prevTaskSnapshots.map((t) => ({
          type: 'set' as const,
          col: 'tasks' as const,
          item: t,
        })),
        ...res.prevSubtaskSnapshots.map((s) => ({
          type: 'set' as const,
          col: 'tasks' as const,
          item: s,
        })),
        ...res.addedCompletions.map((c) => ({
          type: 'delete' as const,
          col: 'completions' as const,
          id: c.id,
        })),
        ...res.addedActivities.map((a) => ({
          type: 'delete' as const,
          col: 'activity' as const,
          id: a.id,
        })),
      ]);
    });

    const n = res.updatedTasks.length;
    pushToast(n === 1 ? '1 tarea completada' : `${n} tareas completadas`, 'Deshacer', undoFn);
    clearSelection();
  }, [clearSelection, commitData, getSelectedTaskIds, pushToast, pushUndo, syncBatch, syncSettings]);

  const batchDeleteTasks = useCallback(() => {
    const ids = Array.from(getSelectedTaskIds());
    if (ids.length === 0) return;
    const current = dataRef.current;
    const descendantIds = getDescendantTaskIds(ids, current.tasks);
    const removedIds = new Set<string>([...ids, ...descendantIds]);
    const removed = current.tasks.filter((t) => removedIds.has(t.id));

    commitData({
      ...current,
      tasks: current.tasks.filter((t) => !removedIds.has(t.id)),
    });
    setSelectedTaskId((prev) => (prev && removedIds.has(prev) ? null : prev));
    syncBatch(removed.map((t) => ({ type: 'delete', col: 'tasks', id: t.id })));
    clearSelection();

    const undoFn = pushUndo(`eliminar ${removed.length} tareas`, () => {
      setData((prev) => ({ ...prev, tasks: [...prev.tasks, ...removed] }));
      syncBatch(removed.map((t) => ({ type: 'set', col: 'tasks', item: t })));
    });
    pushToast(
      removed.length === 1 ? '1 tarea eliminada' : `${removed.length} tareas eliminadas`,
      'Deshacer',
      undoFn
    );
  }, [clearSelection, commitData, getSelectedTaskIds, pushToast, pushUndo, setSelectedTaskId, syncBatch]);

  const rescheduleOverdueTo = useCallback(
    (dateStr: string, taskIds?: string[]) => {
      const now = new Date();
      const nowIso = now.toISOString();
      const today = getTodayStr(now);
      const scope = taskIds ? new Set(taskIds) : null;
      const prevSnapshots: Task[] = [];
      const updatedTasks: Task[] = [];

      for (const t of dataRef.current.tasks) {
        if (t.completed || !t.dueDate || t.dueDate >= today) continue;
        if (scope && !scope.has(t.id)) continue;
        prevSnapshots.push({ ...t, reminders: t.reminders.map((r) => ({ ...r })) });
        updatedTasks.push({
          ...t,
          dueDate: dateStr,
          reminders: shiftUnnotifiedReminders(t, dateStr),
          updatedAt: nowIso,
        });
      }

      if (updatedTasks.length === 0) return;
      const updMap = new Map(updatedTasks.map((t) => [t.id, t]));
      setData((prev) => ({
        ...prev,
        tasks: prev.tasks.map((t) => updMap.get(t.id) ?? t),
      }));
      syncBatch(updatedTasks.map((t) => ({ type: 'set', col: 'tasks', item: t })));

      const undoFn = pushUndo(`reprogramar ${updatedTasks.length} tareas`, () => {
        const snapMap = new Map(prevSnapshots.map((t) => [t.id, t]));
        setData((prev) => ({
          ...prev,
          tasks: prev.tasks.map((t) => snapMap.get(t.id) ?? t),
        }));
        syncBatch(prevSnapshots.map((t) => ({ type: 'set', col: 'tasks', item: t })));
      });
      pushToast(`${updatedTasks.length} tareas reprogramadas para ${dateStr}`, 'Deshacer', undoFn);
    },
    [pushToast, pushUndo, syncBatch]
  );

  const addComment = useCallback(
    (taskId: string, text: string) => {
      const clean = text.trim().slice(0, 5000);
      if (!clean) return;
      const task = dataRef.current.tasks.find((t) => t.id === taskId);
      if (!task) return;
      if (task.comments.length >= 200) {
        pushToast('Máximo 200 comentarios por tarea.');
        return;
      }
      const comment = {
        id: generateId('cmt'),
        author: (dataRef.current.settings.displayName || 'Tú').slice(0, 120),
        text: clean,
        createdAt: new Date().toISOString(),
      };
      const updated: Task = {
        ...task,
        comments: [...task.comments, comment],
        updatedAt: new Date().toISOString(),
      };
      setData((prev) => ({
        ...prev,
        tasks: prev.tasks.map((t) => (t.id === taskId ? updated : t)),
      }));
      syncUpsert('tasks', updated);
      logActivity('comment_added', updated, clean.slice(0, 1000));
    },
    [logActivity, pushToast, syncUpsert]
  );

  const deleteComment = useCallback(
    (taskId: string, commentId: string) => {
      const task = dataRef.current.tasks.find((t) => t.id === taskId);
      if (!task) return;
      const updated: Task = {
        ...task,
        comments: task.comments.filter((c) => c.id !== commentId),
        updatedAt: new Date().toISOString(),
      };
      setData((prev) => ({
        ...prev,
        tasks: prev.tasks.map((t) => (t.id === taskId ? updated : t)),
      }));
      syncUpsert('tasks', updated);
      logActivity('comment_deleted', updated);
    },
    [logActivity, syncUpsert]
  );

  const addAttachment = useCallback(
    (taskId: string, attachment: DriveAttachment) => {
      const task = dataRef.current.tasks.find((t) => t.id === taskId);
      if (!task) return;
      if (task.attachments.length >= 50) {
        pushToast('Máximo 50 archivos vinculados por tarea.');
        return;
      }
      const updated: Task = {
        ...task,
        attachments: [...task.attachments, attachment],
        updatedAt: new Date().toISOString(),
      };
      setData((prev) => ({
        ...prev,
        tasks: prev.tasks.map((t) => (t.id === taskId ? updated : t)),
      }));
      syncUpsert('tasks', updated);
    },
    [pushToast, syncUpsert]
  );

  const removeAttachment = useCallback(
    (taskId: string, attachmentId: string) => {
      const task = dataRef.current.tasks.find((t) => t.id === taskId);
      if (!task) return;
      const updated: Task = {
        ...task,
        attachments: task.attachments.filter((a) => a.id !== attachmentId),
        updatedAt: new Date().toISOString(),
      };
      setData((prev) => ({
        ...prev,
        tasks: prev.tasks.map((t) => (t.id === taskId ? updated : t)),
      }));
      syncUpsert('tasks', updated);
    },
    [syncUpsert]
  );

  const addSection = useCallback(
    (projectId: string, name: string): Section => {
      const clean = name.trim().slice(0, 120);
      const count = dataRef.current.sections.filter((s) => s.projectId === projectId).length;
      const sec: Section = {
        id: generateId('sec'),
        projectId,
        name: clean,
        order: count,
        collapsed: false,
        createdAt: new Date().toISOString(),
      };
      setData((prev) => ({ ...prev, sections: [...prev.sections, sec] }));
      syncUpsert('sections', sec);
      return sec;
    },
    [syncUpsert]
  );

  const addProject = useCallback(
    (
      payload: Pick<Project, 'name' | 'color' | 'icon' | 'parentId' | 'isFavorite' | 'viewLayout'>,
      template: ProjectTemplateKey = 'blank'
    ): Project => {
      const project: Project = {
        id: generateId('proj'),
        name: payload.name.trim().slice(0, 120),
        color: payload.color,
        icon: payload.icon,
        parentId: payload.parentId ?? null,
        isFavorite: payload.isFavorite,
        isInbox: false,
        viewLayout: payload.viewLayout,
        sortBy: 'manual',
        groupBy: 'default',
        showCompleted: false,
        order: dataRef.current.projects.length,
        archived: false,
        createdAt: new Date().toISOString(),
      };

      const templateSections: Record<ProjectTemplateKey, string[]> = {
        blank: [],
        'project-tracking': ['Pendiente', 'En progreso', 'Bloqueado', 'Listo'],
        'weekly-planning': ['Lunes a miércoles', 'Jueves a viernes', 'Fin de semana'],
        'product-launch': ['Investigación', 'Diseño y desarrollo', 'Pruebas y lanzamiento'],
        eisenhower: ['Hacer ahora (P1)', 'Programar (P2)', 'Delegar (P3)', 'Eliminar (P4)'],
      };

      const secNames = templateSections[template] ?? [];
      const createdSections: Section[] = secNames.map((name, idx) => ({
        id: generateId('sec'),
        projectId: project.id,
        name,
        order: idx,
        collapsed: false,
        createdAt: new Date().toISOString(),
      }));

      setData((prev) => ({
        ...prev,
        projects: [...prev.projects, project],
        sections: [...prev.sections, ...createdSections],
      }));
      syncBatch([
        { type: 'set', col: 'projects', item: project },
        ...createdSections.map((s) => ({
          type: 'set' as const,
          col: 'sections' as const,
          item: s,
        })),
      ]);
      return project;
    },
    [syncBatch]
  );

  const updateProject = useCallback(
    (projectId: string, patch: Partial<Project>) => {
      const existing = dataRef.current.projects.find((p) => p.id === projectId);
      if (!existing) return;
      if (
        patch.parentId !== undefined &&
        wouldCreateProjectCycle(projectId, patch.parentId, dataRef.current.projects)
      ) {
        pushToast('No se puede mover un proyecto dentro de sí mismo o de un subproyecto.');
        return;
      }
      const safePatch =
        patch.name !== undefined ? { ...patch, name: patch.name.slice(0, 120) } : patch;
      const updated = { ...existing, ...safePatch };
      setData((prev) => ({
        ...prev,
        projects: prev.projects.map((p) => (p.id === projectId ? updated : p)),
      }));
      syncUpsert('projects', updated);
    },
    [pushToast, syncUpsert]
  );

  const archiveProject = useCallback(
    (projectId: string) => {
      const target = dataRef.current.projects.find((p) => p.id === projectId);
      if (!target || target.isInbox) return;
      const nextArchived = !target.archived;
      const updated = { ...target, archived: nextArchived };
      setData((prev) => ({
        ...prev,
        projects: prev.projects.map((p) => (p.id === projectId ? updated : p)),
      }));
      syncUpsert('projects', updated);
      if (nextArchived) {
        setNav((prev) => (prev.kind === 'project' && prev.projectId === projectId ? { kind: 'today' } : prev));
      }
      const undoFn = pushUndo(
        `${nextArchived ? 'archivar' : 'restaurar'} "${target.name}"`,
        () => {
          const reverted = { ...updated, archived: !nextArchived };
          setData((prev) => ({
            ...prev,
            projects: prev.projects.map((p) => (p.id === projectId ? reverted : p)),
          }));
          syncUpsert('projects', reverted);
        }
      );
      pushToast(
        nextArchived ? `Proyecto "${target.name}" archivado` : `Proyecto "${target.name}" restaurado`,
        'Deshacer',
        undoFn
      );
    },
    [pushToast, pushUndo, setNav, syncUpsert]
  );

  const deleteProject = useCallback(
    (projectId: string) => {
      const current = dataRef.current;
      const target = current.projects.find((p) => p.id === projectId);
      if (!target || target.isInbox) return;
      const delIds = getDescendantProjectIds(projectId, current.projects);
      const delProjects = current.projects.filter((p) => delIds.has(p.id));
      const delSections = current.sections.filter((s) => delIds.has(s.projectId));
      const delTasks = current.tasks.filter((t) => delIds.has(t.projectId));
      const delTaskIds = new Set(delTasks.map((t) => t.id));

      commitData({
        ...current,
        projects: current.projects.filter((p) => !delIds.has(p.id)),
        sections: current.sections.filter((s) => !delIds.has(s.projectId)),
        tasks: current.tasks.filter((t) => !delIds.has(t.projectId)),
      });
      setSelectedTaskId((prev) => (prev && delTaskIds.has(prev) ? null : prev));
      pruneSelection(delTaskIds);
      syncBatch([
        ...delProjects.map((p) => ({ type: 'delete' as const, col: 'projects' as const, id: p.id })),
        ...delSections.map((s) => ({ type: 'delete' as const, col: 'sections' as const, id: s.id })),
        ...delTasks.map((t) => ({ type: 'delete' as const, col: 'tasks' as const, id: t.id })),
      ]);
      setNav((prev) => (prev.kind === 'project' && delIds.has(prev.projectId) ? { kind: 'today' } : prev));

      const undoFn = pushUndo(`eliminar "${target.name}"`, () => {
        setData((prev) => ({
          ...prev,
          projects: [...prev.projects, ...delProjects],
          sections: [...prev.sections, ...delSections],
          tasks: [...prev.tasks, ...delTasks],
        }));
        syncBatch([
          ...delProjects.map((p) => ({ type: 'set' as const, col: 'projects' as const, item: p })),
          ...delSections.map((s) => ({ type: 'set' as const, col: 'sections' as const, item: s })),
          ...delTasks.map((t) => ({ type: 'set' as const, col: 'tasks' as const, item: t })),
        ]);
      });
      pushToast(`Proyecto "${target.name}" eliminado`, 'Deshacer', undoFn);
    },
    [commitData, pruneSelection, pushToast, pushUndo, setNav, setSelectedTaskId, syncBatch]
  );

  const updateSection = useCallback(
    (sectionId: string, patch: Partial<Section>) => {
      const existing = dataRef.current.sections.find((s) => s.id === sectionId);
      if (!existing) return;
      const safePatch =
        patch.name !== undefined ? { ...patch, name: patch.name.slice(0, 120) } : patch;
      const updated = { ...existing, ...safePatch };
      setData((prev) => ({
        ...prev,
        sections: prev.sections.map((s) => (s.id === sectionId ? updated : s)),
      }));
      syncUpsert('sections', updated);
    },
    [syncUpsert]
  );

  const deleteSection = useCallback(
    (sectionId: string) => {
      const existing = dataRef.current.sections.find((s) => s.id === sectionId);
      if (!existing) return;
      const nowIso = new Date().toISOString();
      const affected = dataRef.current.tasks
        .filter((t) => t.sectionId === sectionId)
        .map((t) => ({ ...t }));
      const updatedAffected = affected.map((t) => ({ ...t, sectionId: null, updatedAt: nowIso }));
      const updMap = new Map(updatedAffected.map((t) => [t.id, t]));

      setData((prev) => ({
        ...prev,
        sections: prev.sections.filter((s) => s.id !== sectionId),
        tasks: prev.tasks.map((t) => updMap.get(t.id) ?? t),
      }));
      syncBatch([
        { type: 'delete', col: 'sections', id: sectionId },
        ...updatedAffected.map((t) => ({ type: 'set' as const, col: 'tasks' as const, item: t })),
      ]);

      const undoFn = pushUndo(`eliminar sección "${existing.name}"`, () => {
        const snapMap = new Map(affected.map((t) => [t.id, t]));
        setData((prev) => ({
          ...prev,
          sections: [...prev.sections, existing],
          tasks: prev.tasks.map((t) => snapMap.get(t.id) ?? t),
        }));
        syncBatch([
          { type: 'set', col: 'sections', item: existing },
          ...affected.map((t) => ({ type: 'set' as const, col: 'tasks' as const, item: t })),
        ]);
      });
      pushToast(`Sección "${existing.name}" eliminada`, 'Deshacer', undoFn);
    },
    [pushToast, pushUndo, syncBatch]
  );

  const updateLabel = useCallback(
    (labelId: string, patch: Partial<Label>) => {
      const existing = dataRef.current.labels.find((l) => l.id === labelId);
      if (!existing) return;
      const safePatch =
        patch.name !== undefined ? { ...patch, name: patch.name.slice(0, 80) } : patch;
      const updated = { ...existing, ...safePatch };
      setData((prev) => ({
        ...prev,
        labels: prev.labels.map((l) => (l.id === labelId ? updated : l)),
      }));
      syncUpsert('labels', updated);
    },
    [syncUpsert]
  );

  const deleteLabel = useCallback(
    (labelId: string) => {
      const current = dataRef.current;
      const target = current.labels.find((l) => l.id === labelId);
      if (!target) return;
      const nowIso = new Date().toISOString();
      const affected = current.tasks
        .filter((t) => t.labelIds.includes(labelId))
        .map((t) => ({ ...t, labelIds: [...t.labelIds] }));
      const updatedAffected = affected.map((t) => ({
        ...t,
        labelIds: t.labelIds.filter((id) => id !== labelId),
        updatedAt: nowIso,
      }));
      const updMap = new Map(updatedAffected.map((t) => [t.id, t]));
      const prefKey = `label:${labelId}`;
      const hasViewPref = prefKey in current.settings.viewPrefs;
      const prevViewPref = current.settings.viewPrefs[prefKey];
      const nextViewPrefs = { ...current.settings.viewPrefs };
      delete nextViewPrefs[prefKey];
      const nextSettings: UserSettings = hasViewPref
        ? { ...current.settings, viewPrefs: nextViewPrefs }
        : current.settings;

      commitData({
        ...current,
        labels: current.labels.filter((l) => l.id !== labelId),
        tasks: current.tasks.map((t) => updMap.get(t.id) ?? t),
        settings: nextSettings,
      });
      syncBatch([
        { type: 'delete', col: 'labels', id: labelId },
        ...updatedAffected.map((t) => ({ type: 'set' as const, col: 'tasks' as const, item: t })),
      ]);
      if (hasViewPref) syncSettings(nextSettings);
      setNav((prev) => (prev.kind === 'label' && prev.labelId === labelId ? { kind: 'filters-hub' } : prev));

      const undoFn = pushUndo(`eliminar etiqueta @${target.name}`, () => {
        const snapMap = new Map(affected.map((t) => [t.id, t]));
        const latest = dataRef.current;
        const restoredSettings =
          hasViewPref && prevViewPref
            ? {
                ...latest.settings,
                viewPrefs: { ...latest.settings.viewPrefs, [prefKey]: prevViewPref },
              }
            : latest.settings;
        commitData({
          ...latest,
          labels: [...latest.labels, target],
          tasks: latest.tasks.map((t) => snapMap.get(t.id) ?? t),
          settings: restoredSettings,
        });
        syncBatch([
          { type: 'set', col: 'labels', item: target },
          ...affected.map((t) => ({ type: 'set' as const, col: 'tasks' as const, item: t })),
        ]);
        if (hasViewPref && prevViewPref) syncSettings(restoredSettings);
      });
      pushToast(`Etiqueta @${target.name} eliminada`, 'Deshacer', undoFn);
    },
    [commitData, pushToast, pushUndo, setNav, syncBatch, syncSettings]
  );

  const addFilter = useCallback(
    (payload: Omit<CustomFilter, 'id' | 'order'>): CustomFilter => {
      const filter: CustomFilter = {
        ...payload,
        name: payload.name.slice(0, 120),
        query: payload.query.slice(0, 500),
        description: payload.description.slice(0, 500),
        id: generateId('flt'),
        order: dataRef.current.filters.length,
      };
      setData((prev) => ({ ...prev, filters: [...prev.filters, filter] }));
      syncUpsert('filters', filter);
      return filter;
    },
    [syncUpsert]
  );

  const updateFilter = useCallback(
    (filterId: string, patch: Partial<CustomFilter>) => {
      const existing = dataRef.current.filters.find((f) => f.id === filterId);
      if (!existing) return;
      const safePatch: Partial<CustomFilter> = { ...patch };
      if (safePatch.name !== undefined) safePatch.name = safePatch.name.slice(0, 120);
      if (safePatch.query !== undefined) safePatch.query = safePatch.query.slice(0, 500);
      if (safePatch.description !== undefined) {
        safePatch.description = safePatch.description.slice(0, 500);
      }
      const updated = { ...existing, ...safePatch };
      setData((prev) => ({
        ...prev,
        filters: prev.filters.map((f) => (f.id === filterId ? updated : f)),
      }));
      syncUpsert('filters', updated);
    },
    [syncUpsert]
  );

  const deleteFilter = useCallback(
    (filterId: string) => {
      const current = dataRef.current;
      const target = current.filters.find((f) => f.id === filterId);
      if (!target) return;
      const prefKey = `filter:${filterId}`;
      const hasViewPref = prefKey in current.settings.viewPrefs;
      const prevViewPref = current.settings.viewPrefs[prefKey];
      const nextViewPrefs = { ...current.settings.viewPrefs };
      delete nextViewPrefs[prefKey];
      const nextSettings: UserSettings = hasViewPref
        ? { ...current.settings, viewPrefs: nextViewPrefs }
        : current.settings;

      commitData({
        ...current,
        filters: current.filters.filter((f) => f.id !== filterId),
        settings: nextSettings,
      });
      syncDelete('filters', filterId);
      if (hasViewPref) syncSettings(nextSettings);
      setNav((prev) =>
        prev.kind === 'filter' && prev.filterId === filterId ? { kind: 'filters-hub' } : prev
      );
      const undoFn = pushUndo(`eliminar filtro "${target.name}"`, () => {
        const latest = dataRef.current;
        const restoredSettings =
          hasViewPref && prevViewPref
            ? {
                ...latest.settings,
                viewPrefs: { ...latest.settings.viewPrefs, [prefKey]: prevViewPref },
              }
            : latest.settings;
        commitData({
          ...latest,
          filters: [...latest.filters, target],
          settings: restoredSettings,
        });
        syncUpsert('filters', target);
        if (hasViewPref && prevViewPref) syncSettings(restoredSettings);
      });
      pushToast(`Filtro "${target.name}" eliminado`, 'Deshacer', undoFn);
    },
    [commitData, pushToast, pushUndo, setNav, syncDelete, syncSettings, syncUpsert]
  );

  const updateSettings = useCallback(
    (patch: Partial<UserSettings>) => {
      const current = dataRef.current;
      const safePatch: Partial<UserSettings> = { ...patch };
      if (safePatch.dailyGoal !== undefined) {
        safePatch.dailyGoal = clampGoal(safePatch.dailyGoal, 500);
      }
      if (safePatch.weeklyGoal !== undefined) {
        safePatch.weeklyGoal = clampGoal(safePatch.weeklyGoal, 5000);
      }
      if (safePatch.displayName !== undefined) {
        safePatch.displayName = safePatch.displayName.slice(0, 120);
      }
      if (safePatch.googleDrive && typeof safePatch.googleDrive.clientId === 'string') {
        safePatch.googleDrive = {
          ...safePatch.googleDrive,
          clientId: safePatch.googleDrive.clientId.slice(0, 200),
        };
      }
      const next = { ...current.settings, ...safePatch };
      commitData({ ...current, settings: next });
      syncSettings(next);
    },
    [commitData, syncSettings]
  );

  const getViewPref = useCallback((viewKey: string): ViewPreference => {
    const current = dataRef.current;
    if (viewKey.startsWith('project:')) {
      const projId = viewKey.slice('project:'.length);
      const proj = current.projects.find((p) => p.id === projId);
      if (proj) {
        return {
          viewLayout: proj.viewLayout,
          sortBy: proj.sortBy,
          groupBy: proj.groupBy,
          showCompleted: proj.showCompleted,
        };
      }
    }
    return (
      current.settings.viewPrefs[viewKey] ?? {
        viewLayout: viewKey === 'upcoming' ? 'calendar' : 'list',
        sortBy: 'priority',
        groupBy: 'default',
        showCompleted: false,
      }
    );
  }, []);

  const updateViewPref = useCallback(
    (viewKey: string, patch: Partial<ViewPreference>) => {
      if (viewKey.startsWith('project:')) {
        const projId = viewKey.slice('project:'.length);
        updateProject(projId, patch);
        return;
      }
      const currentData = dataRef.current;
      const current = currentData.settings.viewPrefs[viewKey] ?? {
        viewLayout: viewKey === 'upcoming' ? 'calendar' : 'list',
        sortBy: 'priority',
        groupBy: 'default',
        showCompleted: false,
      };
      const nextSettings: UserSettings = {
        ...currentData.settings,
        viewPrefs: {
          ...currentData.settings.viewPrefs,
          [viewKey]: { ...current, ...patch },
        },
      };
      commitData({ ...currentData, settings: nextSettings });
      syncSettings(nextSettings);
    },
    [commitData, syncSettings, updateProject]
  );

  const replaceWorkspaceData = useCallback(
    async (nextData: WorkspaceData, syncCloud = true) => {
      const clean = sanitizeWorkspaceImport(nextData, true);
      const uid = userRef.current?.uid;
      if (uid && syncCloud) {
        await runWithPausedCloudListeners(uid, async () => {
          await cloudUploadFullWorkspace(uid, clean, true);
        });
        clearLocalWorkspaceModified();
      } else if (!uid) {
        markLocalWorkspaceModified();
      }
      clearUndoStack();
      cancelPendingLocalSave();
      skipNextLocalSaveRef.current = true;
      commitData(clean);
      saveLocalWorkspace(clean);
    },
    [cancelPendingLocalSave, clearUndoStack, commitData, runWithPausedCloudListeners]
  );

  const resetDemoData = useCallback(() => {
    requestConfirm({
      title: 'Restablecer datos de demostración',
      message:
        'Se reemplazarán tus tareas, proyectos y estadísticas actuales por los datos iniciales de ejemplo. Esta acción no se puede deshacer.',
      confirmLabel: 'Restablecer datos',
      danger: true,
      onConfirm: () => {
        cancelPendingLocalSave();
        const fresh = resetLocalWorkspace();
        clearUndoStack();
        skipNextLocalSaveRef.current = true;
        commitData(fresh);
        setSelectedTaskId(null);
        clearSelection();
        setNav({ kind: 'today' });
        const uid = userRef.current?.uid;
        if (uid) {
          void runWithPausedCloudListeners(uid, async () => {
            await cloudUploadFullWorkspace(uid, fresh, true);
          }).catch((err: Error) => {
            setCloudError(err.message);
          });
        }
        pushToast('Datos de demostración restablecidos');
      },
    });
  }, [
    cancelPendingLocalSave,
    clearSelection,
    clearUndoStack,
    commitData,
    pushToast,
    requestConfirm,
    runWithPausedCloudListeners,
    setNav,
    setSelectedTaskId,
  ]);

  const migrateLocalToCloud = useCallback(async () => {
    const uid = userRef.current?.uid;
    if (!uid) return;
    setCloudSyncing(true);
    try {
      await cloudUploadFullWorkspace(uid, dataRef.current, false);
      clearLocalWorkspaceModified();
      pushToast('Datos sincronizados con tu cuenta de Google');
    } catch (err) {
      setCloudError(err instanceof Error ? err.message : 'Error al subir datos a la nube.');
    } finally {
      setCloudSyncing(false);
    }
  }, [pushToast]);

  const signOutCloud = useCallback(async () => {
    stopCloudSubscription();
    cloudSyncReadyRef.current = false;
    cancelPendingLocalSave();
    skipNextLocalSaveRef.current = true;
    const token = driveTokenRef.current;
    if (token) {
      revokeDriveAccessToken(token);
      setDriveSession(null, null);
    }
    clearUndoStack();
    setSelectedTaskId(null);
    clearSelection();
    setPendingCloudMerge(null);
    setCloudError(null);
    setCloudUser(null);
    await logoutFirebase();
    cancelPendingLocalSave();
    clearLocalWorkspaceStorage();
    const freshSeed = createSeedData();
    skipNextLocalSaveRef.current = true;
    commitData(freshSeed);
    await clearFirestoreLocalCache();
    pushToast('Sesión cerrada. Se limpiaron los datos locales de este dispositivo.');
  }, [
    cancelPendingLocalSave,
    clearSelection,
    clearUndoStack,
    commitData,
    pushToast,
    setDriveSession,
    setSelectedTaskId,
    stopCloudSubscription,
  ]);

  const deleteCloudAccountAndData = useCallback(async () => {
    const uid = userRef.current?.uid;
    if (!uid) return;
    stopCloudSubscription();
    cloudSyncReadyRef.current = false;
    setCloudSyncing(true);
    setCloudError(null);
    try {
      await deleteAllCloudUserData(uid);
      await deleteCurrentFirebaseUser();
      cancelPendingLocalSave();
      skipNextLocalSaveRef.current = true;
      const token = driveTokenRef.current;
      if (token) {
        revokeDriveAccessToken(token);
        setDriveSession(null, null);
      }
      clearUndoStack();
      setSelectedTaskId(null);
      clearSelection();
      setPendingCloudMerge(null);
      setCloudError(null);
      setCloudUser(null);
      clearLocalWorkspaceStorage();
      const freshSeed = createSeedData();
      skipNextLocalSaveRef.current = true;
      commitData(freshSeed);
      await clearFirestoreLocalCache();
      pushToast('Tu cuenta y todos tus datos en la nube se eliminaron permanentemente.');
    } catch {
      if (userRef.current?.uid === uid) {
        cloudSyncReadyRef.current = true;
        startCloudSubscription(uid);
      }
      const msg =
        'No se pudo eliminar tu cuenta por completo. Vuelve a iniciar sesión e inténtalo de nuevo.';
      setCloudError(msg);
      pushToast(msg);
    } finally {
      setCloudSyncing(false);
    }
  }, [
    cancelPendingLocalSave,
    clearSelection,
    clearUndoStack,
    commitData,
    pushToast,
    setDriveSession,
    setSelectedTaskId,
    startCloudSubscription,
    stopCloudSubscription,
  ]);

  const projectsById = useMemo(
    () => new Map(data.projects.map((p) => [p.id, p])),
    [data.projects]
  );
  const labelsById = useMemo(() => new Map(data.labels.map((l) => [l.id, l])), [data.labels]);
  const sectionsById = useMemo(
    () => new Map(data.sections.map((s) => [s.id, s])),
    [data.sections]
  );
  const activeProjectIds = useMemo(() => getActiveProjectIds(data.projects), [data.projects]);
  const subtasksByParentId = useMemo(() => {
    const map = new Map<string, Task[]>();
    for (const t of data.tasks) {
      if (!t.parentId) continue;
      const list = map.get(t.parentId);
      if (list) list.push(t);
      else map.set(t.parentId, [t]);
    }
    map.forEach((list) => {
      list.sort((a, b) => a.order - b.order);
    });
    return map;
  }, [data.tasks]);

  const workspaceDataValue = useMemo<WorkspaceDataContextValue>(
    () => ({
      data,
      canUndo,
      resolvedTheme,
      projectsById,
      labelsById,
      sectionsById,
      activeProjectIds,
      subtasksByParentId,
    }),
    [
      data,
      canUndo,
      resolvedTheme,
      projectsById,
      labelsById,
      sectionsById,
      activeProjectIds,
      subtasksByParentId,
    ]
  );

  const workspaceActionsValue = useMemo<WorkspaceActionsContextValue>(
    () => ({
      undoLastAction,
      batchUpdateTasks,
      batchCompleteTasks,
      batchDeleteTasks,
      addTask,
      updateTask,
      reorderTask,
      toggleCompleteTask,
      deleteTask,
      rescheduleOverdueTo,
      addComment,
      deleteComment,
      addAttachment,
      removeAttachment,
      addProject,
      updateProject,
      archiveProject,
      deleteProject,
      addSection,
      updateSection,
      deleteSection,
      addLabel,
      updateLabel,
      deleteLabel,
      addFilter,
      updateFilter,
      deleteFilter,
      updateSettings,
      getViewPref,
      updateViewPref,
      replaceWorkspaceData,
      resetDemoData,
    }),
    [
      undoLastAction,
      batchUpdateTasks,
      batchCompleteTasks,
      batchDeleteTasks,
      addTask,
      updateTask,
      reorderTask,
      toggleCompleteTask,
      deleteTask,
      rescheduleOverdueTo,
      addComment,
      deleteComment,
      addAttachment,
      removeAttachment,
      addProject,
      updateProject,
      archiveProject,
      deleteProject,
      addSection,
      updateSection,
      deleteSection,
      addLabel,
      updateLabel,
      deleteLabel,
      addFilter,
      updateFilter,
      deleteFilter,
      updateSettings,
      getViewPref,
      updateViewPref,
      replaceWorkspaceData,
      resetDemoData,
    ]
  );

  const cloudSyncValue = useMemo<CloudSyncContextValue>(
    () => ({
      firebaseConfigured,
      cloudUser,
      cloudSyncing,
      cloudError,
      clearCloudError,
      pendingCloudMerge,
      resolveCloudMerge,
      migrateLocalToCloud,
      signOutCloud,
      deleteCloudAccountAndData,
      driveToken,
      driveTokenExpiresAt,
      setDriveToken,
      setDriveSession,
    }),
    [
      firebaseConfigured,
      cloudUser,
      cloudSyncing,
      cloudError,
      clearCloudError,
      pendingCloudMerge,
      resolveCloudMerge,
      migrateLocalToCloud,
      signOutCloud,
      deleteCloudAccountAndData,
      driveToken,
      driveTokenExpiresAt,
      setDriveToken,
      setDriveSession,
    ]
  );

  return (
    <CloudSyncContext.Provider value={cloudSyncValue}>
      <WorkspaceActionsContext.Provider value={workspaceActionsValue}>
        <WorkspaceDataContext.Provider value={workspaceDataValue}>
          {children}
        </WorkspaceDataContext.Provider>
      </WorkspaceActionsContext.Provider>
    </CloudSyncContext.Provider>
  );
};

export function useWorkspaceData(): WorkspaceDataContextValue {
  const ctx = useContext(WorkspaceDataContext);
  if (!ctx) throw new Error('useWorkspaceData debe usarse dentro de <AppProvider>');
  return ctx;
}

export function useWorkspaceActions(): WorkspaceActionsContextValue {
  const ctx = useContext(WorkspaceActionsContext);
  if (!ctx) throw new Error('useWorkspaceActions debe usarse dentro de <AppProvider>');
  return ctx;
}
