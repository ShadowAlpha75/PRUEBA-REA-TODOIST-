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
  CompletionRecord,
  CustomFilter,
  DriveAttachment,
  Label,
  NavTarget,
  Priority,
  Project,
  RecurrenceRule,
  Reminder,
  Section,
  Task,
  UserSettings,
  ViewPreference,
  WorkspaceData,
} from '../types/models';
import {
  generateId,
  getTodayStr,
  isReminderDue,
  toLocalDateFromIso,
} from '../lib/dateUtils';
import { computeNextRecurrenceDate } from '../lib/nlpParser';
import {
  applyDailyOverduePenaltyIfNeeded,
  applyKarmaDelta,
  applyKarmaForEvent,
  clampGoal,
  computeCompletionKarmaDelta,
} from '../lib/karmaEngine';
import { getDescendantProjectIds, wouldCreateProjectCycle } from '../lib/projectUtils';
import { playSubtleCompletionFeedback } from '../lib/physics';
import {
  applyPwaUpdate as triggerPwaUpdate,
  isIosDevice,
  isStandalonePwa,
  readInitialPwaAction,
  registerServiceWorker,
} from '../lib/pwa';
import type { BeforeInstallPromptEvent } from '../lib/pwa';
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
import {
  revokeDriveAccessToken,
  setDriveUnauthorizedHandler,
} from '../services/googleDrive';
import type { CollectionKey } from '../services/dataRepository';

export interface ToastItem {
  id: string;
  message: string;
  undoLabel?: string;
  onUndo?: () => void;
}

export interface ConfirmDialogState {
  title: string;
  message: string;
  confirmLabel: string;
  secondaryLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onSecondary?: () => void;
}

export interface PendingCloudMerge {
  uid: string;
  cloudData: WorkspaceData;
}

export interface CreateTaskPayload {
  title: string;
  description?: string;
  projectId?: string;
  sectionId?: string | null;
  parentId?: string | null;
  priority?: Priority;
  dueDate?: string | null;
  dueTime?: string | null;
  durationMinutes?: number | null;
  recurrence?: RecurrenceRule | null;
  deadline?: string | null;
  labelIds?: string[];
  newLabelNames?: string[];
  reminders?: Reminder[];
  attachments?: DriveAttachment[];
}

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

export interface AppContextValue {
  data: WorkspaceData;
  nav: NavTarget;
  setNav: (target: NavTarget) => void;
  selectedTaskId: string | null;
  setSelectedTaskId: (id: string | null) => void;

  // Selección por lotes
  selectedTaskIds: Set<string>;
  toggleSelectTask: (taskId: string, shiftKey?: boolean) => void;
  clearSelection: () => void;
  batchUpdateTasks: (patch: Partial<Task>) => void;
  batchCompleteTasks: () => void;
  batchDeleteTasks: () => void;

  // Modales globales y confirmación
  quickAddOpen: boolean;
  quickAddDefaults: Partial<CreateTaskPayload> | null;
  openQuickAdd: (defaults?: Partial<CreateTaskPayload>) => void;
  closeQuickAdd: () => void;
  searchOpen: boolean;
  setSearchOpen: (open: boolean) => void;
  cloudModalOpen: boolean;
  setCloudModalOpen: (open: boolean) => void;
  settingsModalOpen: boolean;
  setSettingsModalOpen: (open: boolean) => void;
  installModalOpen: boolean;
  setInstallModalOpen: (open: boolean) => void;
  confirmDialog: ConfirmDialogState | null;
  requestConfirm: (dialog: ConfirmDialogState) => void;
  closeConfirmDialog: () => void;

  // Pila de Escape y Deshacer global
  pushEscapeHandler: (fn: () => void) => () => void;
  handleTopEscape: () => boolean;
  undoLastAction: () => boolean;
  canUndo: boolean;

  // Estado nube Firebase
  firebaseConfigured: boolean;
  cloudUser: User | null;
  cloudSyncing: boolean;
  cloudError: string | null;
  clearCloudError: () => void;
  pendingCloudMerge: PendingCloudMerge | null;
  resolveCloudMerge: (choice: 'merge' | 'cloud' | 'local') => Promise<void>;
  migrateLocalToCloud: () => Promise<void>;
  signOutCloud: () => Promise<void>;
  deleteCloudAccountAndData: () => Promise<void>;

  // Google Drive token en memoria (OAuth sesión)
  driveToken: string | null;
  driveTokenExpiresAt: number | null;
  setDriveToken: (token: string | null) => void;
  setDriveSession: (token: string | null, expiresAt: number | null) => void;

  // PWA
  canInstallPwa: boolean;
  isInstalledPwa: boolean;
  isIos: boolean;
  isOffline: boolean;
  pwaUpdateReady: boolean;
  installPwa: () => Promise<'accepted' | 'dismissed' | 'unavailable'>;
  applyPwaUpdate: () => void;

  // CRUD Tareas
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

  // CRUD Proyectos y Secciones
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

  // CRUD Etiquetas y Filtros
  addLabel: (name: string, color: string, isFavorite?: boolean) => Label;
  updateLabel: (labelId: string, patch: Partial<Label>) => void;
  deleteLabel: (labelId: string) => void;
  addFilter: (payload: Omit<CustomFilter, 'id' | 'order'>) => CustomFilter;
  updateFilter: (filterId: string, patch: Partial<CustomFilter>) => void;
  deleteFilter: (filterId: string) => void;

  // Ajustes y preferencias de vista
  updateSettings: (patch: Partial<UserSettings>) => void;
  getViewPref: (viewKey: string) => ViewPreference;
  updateViewPref: (viewKey: string, patch: Partial<ViewPreference>) => void;
  replaceWorkspaceData: (nextData: WorkspaceData, syncCloud?: boolean) => Promise<void>;
  resetDemoData: () => void;

  // Toasts
  toasts: ToastItem[];
  pushToast: (message: string, undoLabel?: string, onUndo?: () => void) => void;
  dismissToast: (id: string) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

const LABEL_AUTO_COLORS = [
  '#c9382e',
  '#b45309',
  '#047857',
  '#0e7490',
  '#1d4ed8',
  '#4338ca',
  '#be123c',
];

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [data, setData] = useState<WorkspaceData>(() => loadLocalWorkspace());
  const [nav, setNav] = useState<NavTarget>({ kind: 'today' });
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [selectedTaskIds, setSelectedTaskIds] = useState<Set<string>>(() => new Set());

  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [quickAddDefaults, setQuickAddDefaults] = useState<Partial<CreateTaskPayload> | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [cloudModalOpen, setCloudModalOpen] = useState(false);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [installModalOpen, setInstallModalOpen] = useState(false);
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null);

  const firebaseConfigured = isFirebaseConfigured();
  const [cloudUser, setCloudUser] = useState<User | null>(null);
  const [cloudSyncing, setCloudSyncing] = useState(false);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [pendingCloudMerge, setPendingCloudMerge] = useState<PendingCloudMerge | null>(null);
  const [driveToken, setDriveTokenState] = useState<string | null>(null);
  const [driveTokenExpiresAt, setDriveTokenExpiresAt] = useState<number | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  // Estado PWA
  const [installPromptEvent, setInstallPromptEvent] = useState<BeforeInstallPromptEvent | null>(
    null
  );
  const [isInstalledPwa, setIsInstalledPwa] = useState<boolean>(() => isStandalonePwa());
  const [isOffline, setIsOffline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );
  const [pwaUpdateReady, setPwaUpdateReady] = useState(false);
  const isIos = useMemo(() => isIosDevice(), []);

  // Pila de Undo global y pila de capas Escape
  const undoStackRef = useRef<UndoEntry[]>([]);
  const [canUndo, setCanUndo] = useState(false);
  const escapeStackRef = useRef<Array<{ id: string; fn: () => void }>>([]);

  const dataRef = useRef(data);
  dataRef.current = data;
  const userRef = useRef<User | null>(cloudUser);
  userRef.current = cloudUser;
  const unsubCloudRef = useRef<(() => void) | null>(null);
  const cloudSyncReadyRef = useRef(false);
  const skipNextLocalSaveRef = useRef(false);
  const overduePenaltyCheckedRef = useRef(false);

  const commitData = useCallback((next: WorkspaceData) => {
    dataRef.current = next;
    setData(next);
  }, []);

  // Persistir copia local instantánea (saltar durante limpieza explícita de cierre de sesión)
  useEffect(() => {
    if (skipNextLocalSaveRef.current) {
      skipNextLocalSaveRef.current = false;
      return;
    }
    saveLocalWorkspace(data);
  }, [data]);

  // Limpiar selección si cambia la vista principal
  useEffect(() => {
    setSelectedTaskIds(new Set());
  }, [nav]);

  // Aplicar tema claro/oscuro/sistema en <html>
  useEffect(() => {
    const apply = () => {
      const mode = data.settings.theme;
      const isDark =
        mode === 'dark' ||
        (mode === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
      document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light');
    };
    apply();
    if (data.settings.theme === 'system') {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      mq.addEventListener('change', apply);
      return () => mq.removeEventListener('change', apply);
    }
    return undefined;
  }, [data.settings.theme]);

  // Registro de Service Worker, eventos de instalación PWA, estado offline y accesos directos
  useEffect(() => {
    const cleanupSw = registerServiceWorker(() => setPwaUpdateReady(true));

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPromptEvent(e as BeforeInstallPromptEvent);
    };
    const onAppInstalled = () => {
      setIsInstalledPwa(true);
      setInstallPromptEvent(null);
      setInstallModalOpen(false);
    };
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);

    const standaloneMq = window.matchMedia('(display-mode: standalone)');
    const onDisplayModeChange = () => setIsInstalledPwa(isStandalonePwa());

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onAppInstalled);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    standaloneMq.addEventListener('change', onDisplayModeChange);

    // Leer accesos directos del manifiesto (?action=quick-add, ?view=today|upcoming|inbox)
    const initialAction = readInitialPwaAction();
    if (initialAction.view) {
      setNav({ kind: initialAction.view });
    }
    if (initialAction.openQuickAdd) {
      setQuickAddOpen(true);
    }
    if (initialAction.view || initialAction.openQuickAdd) {
      try {
        window.history.replaceState({}, '', window.location.pathname);
      } catch {
        // Ignorar si history.replaceState no está permitido
      }
    }

    return () => {
      cleanupSw();
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onAppInstalled);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      standaloneMq.removeEventListener('change', onDisplayModeChange);
    };
  }, []);

  const installPwa = useCallback(async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    if (!installPromptEvent) return 'unavailable';
    try {
      await installPromptEvent.prompt();
      const { outcome } = await installPromptEvent.userChoice;
      if (outcome === 'accepted') {
        setInstallPromptEvent(null);
        setIsInstalledPwa(true);
      }
      return outcome;
    } catch {
      return 'unavailable';
    }
  }, [installPromptEvent]);

  const applyPwaUpdate = useCallback(() => {
    triggerPwaUpdate();
  }, []);

  const pushEscapeHandler = useCallback((fn: () => void) => {
    const id = generateId('esc');
    escapeStackRef.current.push({ id, fn });
    return () => {
      escapeStackRef.current = escapeStackRef.current.filter((entry) => entry.id !== id);
    };
  }, []);

  const handleTopEscape = useCallback((): boolean => {
    const stack = escapeStackRef.current;
    if (stack.length === 0) return false;
    const top = stack[stack.length - 1];
    top.fn();
    return true;
  }, []);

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

  const pushToast = useCallback((message: string, undoLabel?: string, onUndo?: () => void) => {
    const id = generateId('toast');
    setToasts((prev) => [...prev.slice(-2), { id, message, undoLabel, onUndo }]);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const undoLastAction = useCallback((): boolean => {
    const last = undoStackRef.current[undoStackRef.current.length - 1];
    if (!last) return false;
    last.undo();
    pushToast(`Deshecho: ${last.label}`);
    return true;
  }, [pushToast]);

  const requestConfirm = useCallback((dialog: ConfirmDialogState) => {
    setConfirmDialog(dialog);
  }, []);

  const closeConfirmDialog = useCallback(() => {
    setConfirmDialog(null);
  }, []);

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

  const syncSettings = useCallback((settings: UserSettings, markDirty = true) => {
    const uid = userRef.current?.uid;
    if (uid) {
      if (!cloudSyncReadyRef.current) return;
      void cloudSaveSettings(uid, settings).catch((err: Error) => setCloudError(err.message));
    } else if (markDirty) {
      markLocalWorkspaceModified();
    }
  }, []);

  // Aplicar penalización diaria idempotente por tareas con 5+ días de retraso
  useEffect(() => {
    if (overduePenaltyCheckedRef.current) return;
    overduePenaltyCheckedRef.current = true;
    const res = applyDailyOverduePenaltyIfNeeded(dataRef.current);
    if (res.updated) {
      commitData({ ...dataRef.current, settings: res.settings });
      syncSettings(res.settings, false);
      if (res.penaltyApplied > 0) {
        pushToast(`Karma ajustado (-${res.penaltyApplied}) por tareas con 5 o más días de retraso`);
      }
    }
  }, [commitData, pushToast, syncSettings]);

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

  // Escuchar sesión de Google y sincronizar sin sobrescribir cambios locales ni filtrar entre cuentas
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
              // Usuario B nuevo en el mismo dispositivo: nunca subir datos locales del Usuario A
              const cleanSeed = createSeedData();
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
            setCloudSyncing(false);
            pushToast('Cuenta de Google conectada. Tus datos están sincronizados.');
            return;
          }
          if (switchedAccount || !hasLocalWorkspaceModifications()) {
            commitData(snapshot);
            saveLocalWorkspace(snapshot);
            clearLocalWorkspaceModified();
            setLastCloudUid(user.uid);
            setPendingCloudMerge(null);
            startCloudSubscription(user.uid);
            cloudSyncReadyRef.current = true;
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
  }, [clearUndoStack, commitData, firebaseConfigured, pushToast, startCloudSubscription, stopCloudSubscription]);

  const resolveCloudMerge = useCallback(
    async (choice: 'merge' | 'cloud' | 'local') => {
      const pending = pendingCloudMerge;
      if (!pending) return;
      setCloudSyncing(true);
      setCloudError(null);
      cloudSyncReadyRef.current = false;
      clearUndoStack();
      try {
        if (choice === 'cloud') {
          commitData(pending.cloudData);
          saveLocalWorkspace(pending.cloudData);
          pushToast('Datos cargados desde tu cuenta de Google');
        } else if (choice === 'merge') {
          const merged = mergeWorkspaces(dataRef.current, pending.cloudData);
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
      } catch (err) {
        setCloudError(err instanceof Error ? err.message : 'No se pudo sincronizar la fusión.');
      } finally {
        setCloudSyncing(false);
      }
    },
    [clearUndoStack, commitData, pendingCloudMerge, pushToast, startCloudSubscription, stopCloudSubscription]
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
        updatedTasks.forEach((t) => syncUpsert('tasks', t, false));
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
  }, [pushToast, syncUpsert]);

  const openQuickAdd = useCallback((defaults?: Partial<CreateTaskPayload>) => {
    setQuickAddDefaults(defaults ?? null);
    setQuickAddOpen(true);
  }, []);

  const closeQuickAdd = useCallback(() => {
    setQuickAddOpen(false);
    setQuickAddDefaults(null);
  }, []);

  const toggleSelectTask = useCallback((taskId: string, shiftKey = false) => {
    setSelectedTaskIds((prev) => {
      const next = new Set(prev);
      if (!shiftKey && prev.size === 0) {
        next.add(taskId);
        return next;
      }
      if (next.has(taskId)) next.delete(taskId);
      else next.add(taskId);
      return next;
    });
  }, []);

  const clearSelection = useCallback(() => {
    setSelectedTaskIds(new Set());
  }, []);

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
            syncUpsert('labels', lbl);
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

      setData((prev) => ({
        ...prev,
        labels: createdLabels.length > 0 ? [...prev.labels, ...createdLabels] : prev.labels,
        tasks: [...prev.tasks, task],
      }));
      syncUpsert('tasks', task);

      const usedAdvanced =
        task.labelIds.length > 0 ||
        Boolean(task.recurrence) ||
        Boolean(task.deadline) ||
        task.reminders.length > 0;
      logActivity('task_added', task, undefined, usedAdvanced);
      return task;
    },
    [logActivity, syncUpsert]
  );

  const updateTask = useCallback(
    (taskId: string, patch: Partial<Task>, logEdit = false) => {
      const existing = dataRef.current.tasks.find((t) => t.id === taskId);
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

      // Si cambia la fecha de vencimiento, trasladar recordatorios aún no notificados
      let nextReminders = safePatch.reminders ?? existing.reminders;
      if (
        safePatch.dueDate !== undefined &&
        safePatch.dueDate !== null &&
        safePatch.dueDate !== existing.dueDate &&
        safePatch.reminders === undefined &&
        existing.reminders.length > 0
      ) {
        nextReminders = existing.reminders.map((r) =>
          !r.notified && (!existing.dueDate || r.date === existing.dueDate)
            ? { ...r, date: safePatch.dueDate as string }
            : r
        );
      }

      const updated: Task = {
        ...existing,
        ...safePatch,
        reminders: nextReminders,
        updatedAt: new Date().toISOString(),
      };
      setData((prev) => ({
        ...prev,
        tasks: prev.tasks.map((t) => (t.id === taskId ? updated : t)),
      }));
      syncUpsert('tasks', updated);
      if (logEdit) {
        logActivity('task_edited', updated);
      }
    },
    [logActivity, pushToast, syncUpsert]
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

      const sorted = [...all].sort((a, b) => a.order - b.order).filter((t) => t.id !== taskId);
      const targetIdx = sorted.findIndex((t) => t.id === targetTaskId);
      if (targetIdx < 0) return;

      const insertIdx = position === 'before' ? targetIdx : targetIdx + 1;
      const movedTask: Task = {
        ...dragged,
        ...(patch ?? {}),
        updatedAt: new Date().toISOString(),
      };
      sorted.splice(insertIdx, 0, movedTask);

      const changed: Task[] = [];
      const reindexed = sorted.map((t, idx) => {
        if (t.id === taskId || t.order !== idx) {
          const next = { ...t, order: idx };
          changed.push(next);
          return next;
        }
        return t;
      });

      setData((prev) => ({ ...prev, tasks: reindexed }));
      changed.forEach((t) => syncUpsert('tasks', t));
    },
    [syncUpsert]
  );

  const checkGoalReachedAndUpdate = useCallback(
    (completedAtIso: string, dailyGoal: number, settingsNow: UserSettings) => {
      const today = toLocalDateFromIso(completedAtIso);
      const doneTodayCount =
        dataRef.current.completions.filter((c) => toLocalDateFromIso(c.completedAt) === today)
          .length + 1;
      const reached = dailyGoal > 0 && doneTodayCount >= dailyGoal;
      return {
        settings: applyKarmaDelta(settingsNow, 0, { goalReached: reached }, new Date(), true),
        celebrate: settingsNow.celebrationsEnabled && dailyGoal > 0 && doneTodayCount === dailyGoal,
        doneTodayCount,
      };
    },
    []
  );

  const toggleCompleteTask = useCallback(
    (taskId: string) => {
      const existing = dataRef.current.tasks.find((t) => t.id === taskId);
      if (!existing) return;

      const now = new Date();
      const nowIso = now.toISOString();
      const { soundEnabled, hapticsEnabled, dailyGoal } = dataRef.current.settings;

      // Tarea recurrente: avanzar fecha, desplazar recordatorios, reiniciar subtareas y registrar CompletionRecord
      if (!existing.completed && existing.recurrence) {
        playSubtleCompletionFeedback(soundEnabled, hapticsEnabled);
        const nextDate = computeNextRecurrenceDate(existing.dueDate, existing.recurrence);
        const prevTaskSnapshot: Task = {
          ...existing,
          reminders: existing.reminders.map((r) => ({ ...r })),
        };
        const completedSubtasks = dataRef.current.tasks.filter(
          (t) => t.parentId === existing.id && t.completed
        );
        const prevSubtaskSnapshots = completedSubtasks.map((s) => ({ ...s }));
        const resetSubtasks = completedSubtasks.map((s) => ({
          ...s,
          completed: false,
          completedAt: null,
          updatedAt: nowIso,
        }));
        const resetIds = new Set(resetSubtasks.map((s) => s.id));

        const nextReminders = existing.reminders.map((r) => ({
          ...r,
          date: nextDate,
          notified: false,
        }));
        const updatedTask: Task = {
          ...existing,
          dueDate: nextDate,
          reminders: nextReminders,
          updatedAt: nowIso,
        };

        const karmaDelta = computeCompletionKarmaDelta(true);
        const compRec: CompletionRecord = {
          id: generateId('cmp'),
          taskId: existing.id,
          projectId: existing.projectId,
          completedAt: nowIso,
          karmaDelta,
          isRecurring: true,
        };

        const proj = dataRef.current.projects.find((p) => p.id === existing.projectId);
        const actEvent: ActivityEvent = {
          id: generateId('act'),
          type: 'task_completed',
          taskId: existing.id,
          taskTitle: existing.title,
          projectId: existing.projectId,
          projectName: proj?.name ?? 'Buzón',
          details: `Reprogramada para ${nextDate}`,
          timestamp: nowIso,
        };

        const withKarma = applyKarmaDelta(
          dataRef.current.settings,
          karmaDelta,
          { completedInc: 1, advancedInc: 1 },
          now
        );
        const goalRes = checkGoalReachedAndUpdate(nowIso, dailyGoal, withKarma);

        setData((prev) => ({
          ...prev,
          tasks: prev.tasks.map((t) => {
            if (t.id === taskId) return updatedTask;
            if (resetIds.has(t.id)) {
              return resetSubtasks.find((s) => s.id === t.id) ?? t;
            }
            return t;
          }),
          completions: [...prev.completions, compRec],
          activity: [actEvent, ...prev.activity].slice(0, 400),
          settings: goalRes.settings,
        }));

        syncSettings(goalRes.settings);
        syncUpsert('tasks', updatedTask);
        resetSubtasks.forEach((s) => syncUpsert('tasks', s));
        syncUpsert('completions', compRec);
        syncUpsert('activity', actEvent);
        if (goalRes.celebrate) {
          pushToast(`Meta diaria alcanzada (${goalRes.doneTodayCount}/${dailyGoal}). Buen trabajo.`);
        }

        const undoFn = pushUndo(`completar "${existing.title}"`, () => {
          const subMap = new Map(prevSubtaskSnapshots.map((s) => [s.id, s]));
          const current = dataRef.current;
          const revertedSettings = applyKarmaDelta(
            current.settings,
            -karmaDelta,
            { completedInc: -1, advancedInc: -1 },
            now,
            true
          );
          commitData({
            ...current,
            tasks: current.tasks.map((t) => {
              if (t.id === taskId) return prevTaskSnapshot;
              return subMap.get(t.id) ?? t;
            }),
            completions: current.completions.filter((c) => c.id !== compRec.id),
            activity: current.activity.filter((a) => a.id !== actEvent.id),
            settings: revertedSettings,
          });
          syncSettings(revertedSettings);
          syncUpsert('tasks', prevTaskSnapshot);
          prevSubtaskSnapshots.forEach((s) => syncUpsert('tasks', s));
          syncDelete('completions', compRec.id);
          syncDelete('activity', actEvent.id);
        });

        pushToast(`Completada. Siguiente vez: ${nextDate}`, 'Deshacer', undoFn);
        return;
      }

      const completing = !existing.completed;
      if (completing) {
        playSubtleCompletionFeedback(soundEnabled, hapticsEnabled);
      }

      const updated: Task = {
        ...existing,
        completed: completing,
        completedAt: completing ? nowIso : null,
        updatedAt: nowIso,
      };

      const usedAdvanced =
        completing && (existing.labelIds.length > 0 || Boolean(existing.deadline));
      const karmaDelta = completing ? computeCompletionKarmaDelta(usedAdvanced) : 0;

      if (completing) {
        const compRec: CompletionRecord = {
          id: generateId('cmp'),
          taskId: existing.id,
          projectId: existing.projectId,
          completedAt: nowIso,
          karmaDelta,
          isRecurring: false,
        };
        const proj = dataRef.current.projects.find((p) => p.id === existing.projectId);
        const actEvent: ActivityEvent = {
          id: generateId('act'),
          type: 'task_completed',
          taskId: existing.id,
          taskTitle: existing.title,
          projectId: existing.projectId,
          projectName: proj?.name ?? 'Buzón',
          timestamp: nowIso,
        };

        const withKarma = applyKarmaDelta(
          dataRef.current.settings,
          karmaDelta,
          { completedInc: 1, advancedInc: usedAdvanced ? 1 : 0 },
          now
        );
        const goalRes = checkGoalReachedAndUpdate(nowIso, dailyGoal, withKarma);

        setData((prev) => ({
          ...prev,
          tasks: prev.tasks.map((t) => (t.id === taskId ? updated : t)),
          completions: [...prev.completions, compRec],
          activity: [actEvent, ...prev.activity].slice(0, 400),
          settings: goalRes.settings,
        }));

        syncSettings(goalRes.settings);
        syncUpsert('tasks', updated);
        syncUpsert('completions', compRec);
        syncUpsert('activity', actEvent);
        if (goalRes.celebrate) {
          pushToast(`Meta diaria alcanzada (${goalRes.doneTodayCount}/${dailyGoal}). Buen trabajo.`);
        }

        const undoFn = pushUndo(`completar "${existing.title}"`, () => {
          const reverted: Task = {
            ...updated,
            completed: false,
            completedAt: null,
            updatedAt: new Date().toISOString(),
          };
          const revertedSettings = applyKarmaDelta(
            dataRef.current.settings,
            -karmaDelta,
            { completedInc: -1, advancedInc: usedAdvanced ? -1 : 0 },
            now,
            true
          );
          setData((prev) => ({
            ...prev,
            tasks: prev.tasks.map((t) => (t.id === taskId ? reverted : t)),
            completions: prev.completions.filter((c) => c.id !== compRec.id),
            activity: prev.activity.filter((a) => a.id !== actEvent.id),
            settings: revertedSettings,
          }));
          syncSettings(revertedSettings);
          syncUpsert('tasks', reverted);
          syncDelete('completions', compRec.id);
          syncDelete('activity', actEvent.id);
        });

        pushToast('1 tarea completada', 'Deshacer', undoFn);
      } else {
        // Reabrir tarea manualmente: revertir el último CompletionRecord exacto
        const lastRecord = [...dataRef.current.completions]
          .reverse()
          .find((c) => c.taskId === taskId);
        const exactUndoDelta = lastRecord?.karmaDelta ?? computeCompletionKarmaDelta(false);

        setData((prev) => ({
          ...prev,
          tasks: prev.tasks.map((t) => (t.id === taskId ? updated : t)),
          completions: lastRecord
            ? prev.completions.filter((c) => c.id !== lastRecord.id)
            : prev.completions,
        }));
        syncUpsert('tasks', updated);
        if (lastRecord) syncDelete('completions', lastRecord.id);
        logActivity('task_uncompleted', updated, undefined, false, exactUndoDelta);
      }
    },
    [
      checkGoalReachedAndUpdate,
      commitData,
      logActivity,
      pushToast,
      pushUndo,
      syncDelete,
      syncSettings,
      syncUpsert,
    ]
  );

  const deleteTask = useCallback(
    (taskId: string) => {
      const target = dataRef.current.tasks.find((t) => t.id === taskId);
      if (!target) return;
      const removed = dataRef.current.tasks.filter(
        (t) => t.id === taskId || t.parentId === taskId
      );
      const removedIds = new Set(removed.map((t) => t.id));

      setData((prev) => ({
        ...prev,
        tasks: prev.tasks.filter((t) => !removedIds.has(t.id)),
      }));
      setSelectedTaskIds((prev) => {
        const next = new Set(prev);
        removedIds.forEach((id) => next.delete(id));
        return next;
      });
      if (selectedTaskId && removedIds.has(selectedTaskId)) {
        setSelectedTaskId(null);
      }
      removed.forEach((t) => syncDelete('tasks', t.id));
      logActivity('task_deleted', target);

      const undoFn = pushUndo(`eliminar "${target.title}"`, () => {
        setData((prev) => ({
          ...prev,
          tasks: [...prev.tasks, ...removed],
        }));
        removed.forEach((t) => syncUpsert('tasks', t));
      });
      pushToast('Tarea eliminada', 'Deshacer', undoFn);
    },
    [logActivity, pushToast, pushUndo, selectedTaskId, syncDelete, syncUpsert]
  );

  const batchUpdateTasks = useCallback(
    (patch: Partial<Task>) => {
      const ids = Array.from(selectedTaskIds);
      if (ids.length === 0) return;
      const idSet = new Set(ids);
      const current = dataRef.current;
      const prevSnapshots = current.tasks
        .filter((t) => idSet.has(t.id))
        .map((t) => ({ ...t }));
      const nowIso = new Date().toISOString();
      const updatedList: Task[] = [];
      const nextTasks = current.tasks.map((t) => {
        if (!idSet.has(t.id)) return t;
        const next = { ...t, ...patch, updatedAt: nowIso };
        updatedList.push(next);
        return next;
      });

      commitData({
        ...current,
        tasks: nextTasks,
      });
      updatedList.forEach((t) => syncUpsert('tasks', t));

      const undoFn = pushUndo(`editar ${ids.length} tareas`, () => {
        const map = new Map(prevSnapshots.map((t) => [t.id, t]));
        const latest = dataRef.current;
        commitData({
          ...latest,
          tasks: latest.tasks.map((t) => map.get(t.id) ?? t),
        });
        prevSnapshots.forEach((t) => syncUpsert('tasks', t));
      });
      pushToast(`${ids.length} tareas actualizadas`, 'Deshacer', undoFn);
      setSelectedTaskIds(new Set());
    },
    [commitData, pushToast, pushUndo, selectedTaskIds, syncUpsert]
  );

  const batchCompleteTasks = useCallback(() => {
    const ids = Array.from(selectedTaskIds);
    if (ids.length === 0) return;
    const idSet = new Set(ids);
    const current = dataRef.current;
    const prevSnapshots = current.tasks
      .filter((t) => idSet.has(t.id) && !t.completed)
      .map((t) => ({ ...t }));
    if (prevSnapshots.length === 0) {
      setSelectedTaskIds(new Set());
      return;
    }

    const now = new Date();
    const nowIso = now.toISOString();
    const { soundEnabled, hapticsEnabled } = current.settings;
    playSubtleCompletionFeedback(soundEnabled, hapticsEnabled);

    const addedCompletions: CompletionRecord[] = [];
    const updatedTasks: Task[] = [];
    let totalKarma = 0;

    for (const t of prevSnapshots) {
      if (t.recurrence) {
        const nextDate = computeNextRecurrenceDate(t.dueDate, t.recurrence);
        updatedTasks.push({
          ...t,
          dueDate: nextDate,
          reminders: t.reminders.map((r) => ({ ...r, date: nextDate, notified: false })),
          updatedAt: nowIso,
        });
      } else {
        updatedTasks.push({ ...t, completed: true, completedAt: nowIso, updatedAt: nowIso });
      }
      const delta = computeCompletionKarmaDelta(Boolean(t.recurrence) || t.labelIds.length > 0);
      totalKarma += delta;
      addedCompletions.push({
        id: generateId('cmp'),
        taskId: t.id,
        projectId: t.projectId,
        completedAt: nowIso,
        karmaDelta: delta,
        isRecurring: Boolean(t.recurrence),
      });
    }

    const updMap = new Map(updatedTasks.map((t) => [t.id, t]));
    const addedCmpIds = new Set(addedCompletions.map((c) => c.id));
    const nextSettings = applyKarmaDelta(
      current.settings,
      totalKarma,
      { completedInc: addedCompletions.length },
      now
    );

    commitData({
      ...current,
      tasks: current.tasks.map((t) => updMap.get(t.id) ?? t),
      completions: [...current.completions, ...addedCompletions],
      settings: nextSettings,
    });
    syncSettings(nextSettings);
    updatedTasks.forEach((t) => syncUpsert('tasks', t));
    addedCompletions.forEach((c) => syncUpsert('completions', c));

    const undoFn = pushUndo(`completar ${updatedTasks.length} tareas`, () => {
      const snapMap = new Map(prevSnapshots.map((t) => [t.id, t]));
      const latest = dataRef.current;
      const revertedSettings = applyKarmaDelta(
        latest.settings,
        -totalKarma,
        { completedInc: -addedCompletions.length },
        now,
        true
      );
      commitData({
        ...latest,
        tasks: latest.tasks.map((t) => snapMap.get(t.id) ?? t),
        completions: latest.completions.filter((c) => !addedCmpIds.has(c.id)),
        settings: revertedSettings,
      });
      syncSettings(revertedSettings);
      prevSnapshots.forEach((t) => syncUpsert('tasks', t));
      addedCompletions.forEach((c) => syncDelete('completions', c.id));
    });

    pushToast(`${updatedTasks.length} tareas completadas`, 'Deshacer', undoFn);
    setSelectedTaskIds(new Set());
  }, [commitData, pushToast, pushUndo, selectedTaskIds, syncDelete, syncSettings, syncUpsert]);

  const batchDeleteTasks = useCallback(() => {
    const ids = Array.from(selectedTaskIds);
    if (ids.length === 0) return;
    const idSet = new Set(ids);
    const removed = dataRef.current.tasks.filter(
      (t) => idSet.has(t.id) || (t.parentId && idSet.has(t.parentId))
    );
    const removedIds = new Set(removed.map((t) => t.id));

    setData((prev) => ({
      ...prev,
      tasks: prev.tasks.filter((t) => !removedIds.has(t.id)),
    }));
    if (selectedTaskId && removedIds.has(selectedTaskId)) {
      setSelectedTaskId(null);
    }
    removed.forEach((t) => syncDelete('tasks', t.id));
    setSelectedTaskIds(new Set());

    const undoFn = pushUndo(`eliminar ${removed.length} tareas`, () => {
      setData((prev) => ({ ...prev, tasks: [...prev.tasks, ...removed] }));
      removed.forEach((t) => syncUpsert('tasks', t));
    });
    pushToast(`${removed.length} tareas eliminadas`, 'Deshacer', undoFn);
  }, [pushToast, pushUndo, selectedTaskId, selectedTaskIds, syncDelete, syncUpsert]);

  const rescheduleOverdueTo = useCallback(
    (dateStr: string, taskIds?: string[]) => {
      const now = new Date();
      const today = getTodayStr(now);
      const scope = taskIds ? new Set(taskIds) : null;
      const prevSnapshots: Task[] = [];
      const updatedTasks: Task[] = [];

      for (const t of dataRef.current.tasks) {
        if (t.completed || !t.dueDate || t.dueDate >= today) continue;
        if (scope && !scope.has(t.id)) continue;
        prevSnapshots.push({ ...t });
        updatedTasks.push({ ...t, dueDate: dateStr, updatedAt: now.toISOString() });
      }

      if (updatedTasks.length === 0) return;
      const updMap = new Map(updatedTasks.map((t) => [t.id, t]));
      setData((prev) => ({
        ...prev,
        tasks: prev.tasks.map((t) => updMap.get(t.id) ?? t),
      }));
      updatedTasks.forEach((t) => syncUpsert('tasks', t));

      const undoFn = pushUndo(`reprogramar ${updatedTasks.length} tareas`, () => {
        const snapMap = new Map(prevSnapshots.map((t) => [t.id, t]));
        setData((prev) => ({
          ...prev,
          tasks: prev.tasks.map((t) => snapMap.get(t.id) ?? t),
        }));
        prevSnapshots.forEach((t) => syncUpsert('tasks', t));
      });
      pushToast(`${updatedTasks.length} tareas reprogramadas para ${dateStr}`, 'Deshacer', undoFn);
    },
    [pushToast, pushUndo, syncUpsert]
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
      syncUpsert('projects', project);
      createdSections.forEach((s) => syncUpsert('sections', s));
      return project;
    },
    [syncUpsert]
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
      if (nextArchived && nav.kind === 'project' && nav.projectId === projectId) {
        setNav({ kind: 'today' });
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
    [nav, pushToast, pushUndo, syncUpsert]
  );

  const deleteProject = useCallback(
    (projectId: string) => {
      const target = dataRef.current.projects.find((p) => p.id === projectId);
      if (!target || target.isInbox) return;
      const delIds = getDescendantProjectIds(projectId, dataRef.current.projects);
      const delProjects = dataRef.current.projects.filter((p) => delIds.has(p.id));
      const delSections = dataRef.current.sections.filter((s) => delIds.has(s.projectId));
      const delTasks = dataRef.current.tasks.filter((t) => delIds.has(t.projectId));

      setData((prev) => ({
        ...prev,
        projects: prev.projects.filter((p) => !delIds.has(p.id)),
        sections: prev.sections.filter((s) => !delIds.has(s.projectId)),
        tasks: prev.tasks.filter((t) => !delIds.has(t.projectId)),
      }));
      delIds.forEach((id) => syncDelete('projects', id));
      delSections.forEach((s) => syncDelete('sections', s.id));
      delTasks.forEach((t) => syncDelete('tasks', t.id));
      if (nav.kind === 'project' && delIds.has(nav.projectId)) {
        setNav({ kind: 'today' });
      }

      const undoFn = pushUndo(`eliminar "${target.name}"`, () => {
        setData((prev) => ({
          ...prev,
          projects: [...prev.projects, ...delProjects],
          sections: [...prev.sections, ...delSections],
          tasks: [...prev.tasks, ...delTasks],
        }));
        delProjects.forEach((p) => syncUpsert('projects', p));
        delSections.forEach((s) => syncUpsert('sections', s));
        delTasks.forEach((t) => syncUpsert('tasks', t));
      });
      pushToast(`Proyecto "${target.name}" eliminado`, 'Deshacer', undoFn);
    },
    [nav, pushToast, pushUndo, syncDelete, syncUpsert]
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
      const affected = dataRef.current.tasks
        .filter((t) => t.sectionId === sectionId)
        .map((t) => ({ ...t }));
      const updatedAffected = affected.map((t) => ({ ...t, sectionId: null }));

      setData((prev) => ({
        ...prev,
        sections: prev.sections.filter((s) => s.id !== sectionId),
        tasks: prev.tasks.map((t) => (t.sectionId === sectionId ? { ...t, sectionId: null } : t)),
      }));
      syncDelete('sections', sectionId);
      updatedAffected.forEach((t) => syncUpsert('tasks', t));

      const undoFn = pushUndo(`eliminar sección "${existing.name}"`, () => {
        const snapMap = new Map(affected.map((t) => [t.id, t]));
        setData((prev) => ({
          ...prev,
          sections: [...prev.sections, existing],
          tasks: prev.tasks.map((t) => snapMap.get(t.id) ?? t),
        }));
        syncUpsert('sections', existing);
        affected.forEach((t) => syncUpsert('tasks', t));
      });
      pushToast(`Sección "${existing.name}" eliminada`, 'Deshacer', undoFn);
    },
    [pushToast, pushUndo, syncDelete, syncUpsert]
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
      const target = dataRef.current.labels.find((l) => l.id === labelId);
      if (!target) return;
      const affected = dataRef.current.tasks
        .filter((t) => t.labelIds.includes(labelId))
        .map((t) => ({ ...t, labelIds: [...t.labelIds] }));
      const updatedAffected = affected.map((t) => ({
        ...t,
        labelIds: t.labelIds.filter((id) => id !== labelId),
      }));

      setData((prev) => ({
        ...prev,
        labels: prev.labels.filter((l) => l.id !== labelId),
        tasks: prev.tasks.map((t) =>
          t.labelIds.includes(labelId)
            ? { ...t, labelIds: t.labelIds.filter((id) => id !== labelId) }
            : t
        ),
      }));
      syncDelete('labels', labelId);
      updatedAffected.forEach((t) => syncUpsert('tasks', t));
      if (nav.kind === 'label' && nav.labelId === labelId) {
        setNav({ kind: 'filters-hub' });
      }

      const undoFn = pushUndo(`eliminar etiqueta @${target.name}`, () => {
        const snapMap = new Map(affected.map((t) => [t.id, t]));
        setData((prev) => ({
          ...prev,
          labels: [...prev.labels, target],
          tasks: prev.tasks.map((t) => snapMap.get(t.id) ?? t),
        }));
        syncUpsert('labels', target);
        affected.forEach((t) => syncUpsert('tasks', t));
      });
      pushToast(`Etiqueta @${target.name} eliminada`, 'Deshacer', undoFn);
    },
    [nav, pushToast, pushUndo, syncDelete, syncUpsert]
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
      const target = dataRef.current.filters.find((f) => f.id === filterId);
      if (!target) return;
      setData((prev) => ({ ...prev, filters: prev.filters.filter((f) => f.id !== filterId) }));
      syncDelete('filters', filterId);
      if (nav.kind === 'filter' && nav.filterId === filterId) {
        setNav({ kind: 'filters-hub' });
      }
      const undoFn = pushUndo(`eliminar filtro "${target.name}"`, () => {
        setData((prev) => ({ ...prev, filters: [...prev.filters, target] }));
        syncUpsert('filters', target);
      });
      pushToast(`Filtro "${target.name}" eliminado`, 'Deshacer', undoFn);
    },
    [nav, pushToast, pushUndo, syncDelete, syncUpsert]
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

  const getViewPref = useCallback(
    (viewKey: string): ViewPreference => {
      if (viewKey.startsWith('project:')) {
        const projId = viewKey.slice('project:'.length);
        const proj = data.projects.find((p) => p.id === projId);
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
        data.settings.viewPrefs[viewKey] ?? {
          viewLayout: viewKey === 'upcoming' ? 'calendar' : 'list',
          sortBy: 'priority',
          groupBy: 'default',
          showCompleted: false,
        }
      );
    },
    [data.projects, data.settings.viewPrefs]
  );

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
      commitData(clean);
      saveLocalWorkspace(clean);
    },
    [clearUndoStack, commitData, runWithPausedCloudListeners]
  );

  const resetDemoData = useCallback(() => {
    requestConfirm({
      title: 'Restablecer datos de demostración',
      message:
        'Se reemplazarán tus tareas, proyectos y estadísticas actuales por los datos iniciales de ejemplo. Esta acción no se puede deshacer.',
      confirmLabel: 'Restablecer datos',
      danger: true,
      onConfirm: () => {
        const fresh = resetLocalWorkspace();
        clearUndoStack();
        commitData(fresh);
        setSelectedTaskId(null);
        setSelectedTaskIds(new Set());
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
  }, [clearUndoStack, commitData, pushToast, requestConfirm, runWithPausedCloudListeners]);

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
    if (driveToken) {
      revokeDriveAccessToken(driveToken);
      setDriveSession(null, null);
    }
    clearUndoStack();
    setSelectedTaskId(null);
    setSelectedTaskIds(new Set());
    setPendingCloudMerge(null);
    setCloudError(null);
    setCloudUser(null);
    await logoutFirebase();
    clearLocalWorkspaceStorage();
    const freshSeed = createSeedData();
    skipNextLocalSaveRef.current = true;
    commitData(freshSeed);
    await clearFirestoreLocalCache();
    pushToast('Sesión cerrada. Se limpiaron los datos locales de este dispositivo.');
  }, [clearUndoStack, commitData, driveToken, pushToast, setDriveSession, stopCloudSubscription]);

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
      if (driveToken) {
        revokeDriveAccessToken(driveToken);
        setDriveSession(null, null);
      }
      clearUndoStack();
      setSelectedTaskId(null);
      setSelectedTaskIds(new Set());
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
    clearUndoStack,
    commitData,
    driveToken,
    pushToast,
    setDriveSession,
    startCloudSubscription,
    stopCloudSubscription,
  ]);

  const value = useMemo<AppContextValue>(
    () => ({
      data,
      nav,
      setNav,
      selectedTaskId,
      setSelectedTaskId,
      selectedTaskIds,
      toggleSelectTask,
      clearSelection,
      batchUpdateTasks,
      batchCompleteTasks,
      batchDeleteTasks,
      quickAddOpen,
      quickAddDefaults,
      openQuickAdd,
      closeQuickAdd,
      searchOpen,
      setSearchOpen,
      cloudModalOpen,
      setCloudModalOpen,
      settingsModalOpen,
      setSettingsModalOpen,
      installModalOpen,
      setInstallModalOpen,
      confirmDialog,
      requestConfirm,
      closeConfirmDialog,
      pushEscapeHandler,
      handleTopEscape,
      undoLastAction,
      canUndo,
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
      canInstallPwa: Boolean(installPromptEvent),
      isInstalledPwa,
      isIos,
      isOffline,
      pwaUpdateReady,
      installPwa,
      applyPwaUpdate,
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
      toasts,
      pushToast,
      dismissToast,
    }),
    [
      data,
      nav,
      selectedTaskId,
      selectedTaskIds,
      toggleSelectTask,
      clearSelection,
      batchUpdateTasks,
      batchCompleteTasks,
      batchDeleteTasks,
      quickAddOpen,
      quickAddDefaults,
      openQuickAdd,
      closeQuickAdd,
      searchOpen,
      cloudModalOpen,
      settingsModalOpen,
      installModalOpen,
      confirmDialog,
      requestConfirm,
      closeConfirmDialog,
      pushEscapeHandler,
      handleTopEscape,
      undoLastAction,
      canUndo,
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
      installPromptEvent,
      isInstalledPwa,
      isIos,
      isOffline,
      pwaUpdateReady,
      installPwa,
      applyPwaUpdate,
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
      toasts,
      pushToast,
      dismissToast,
    ]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp debe usarse dentro de <AppProvider>');
  return ctx;
}
