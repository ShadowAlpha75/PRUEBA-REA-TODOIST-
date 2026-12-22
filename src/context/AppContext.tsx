import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  ActivityEvent,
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
import { generateId, getTodayStr } from '../lib/dateUtils';
import { computeNextRecurrenceDate } from '../lib/nlpParser';
import { applyKarmaForEvent } from '../lib/karmaEngine';
import { isFirebaseConfigured, logoutFirebase, subscribeToAuth } from '../services/firebase';
import {
  cloudDeleteItem,
  cloudSaveSettings,
  cloudUploadFullWorkspace,
  cloudUpsertItem,
  loadLocalWorkspace,
  resetLocalWorkspace,
  saveLocalWorkspace,
  subscribeToCloudWorkspace,
} from '../services/dataRepository';

export interface ToastItem {
  id: string;
  message: string;
  undoLabel?: string;
  onUndo?: () => void;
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

export interface AppContextValue {
  data: WorkspaceData;
  nav: NavTarget;
  setNav: (target: NavTarget) => void;
  selectedTaskId: string | null;
  setSelectedTaskId: (id: string | null) => void;

  // Modales globales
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

  // Estado nube Firebase
  firebaseConfigured: boolean;
  cloudUser: User | null;
  cloudSyncing: boolean;
  cloudError: string | null;
  migrateLocalToCloud: () => Promise<void>;
  signOutCloud: () => Promise<void>;

  // Google Drive token en memoria (OAuth sesión)
  driveToken: string | null;
  setDriveToken: (token: string | null) => void;

  // CRUD Tareas
  addTask: (payload: CreateTaskPayload) => Task;
  updateTask: (taskId: string, patch: Partial<Task>, logEdit?: boolean) => void;
  toggleCompleteTask: (taskId: string) => void;
  deleteTask: (taskId: string) => void;
  rescheduleOverdueTo: (dateStr: string) => void;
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

const LABEL_AUTO_COLORS = ['#D1453B', '#EB8909', '#299438', '#158FAD', '#246FE0', '#6E56CF', '#B8256F'];

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [data, setData] = useState<WorkspaceData>(() => loadLocalWorkspace());
  const [nav, setNav] = useState<NavTarget>({ kind: 'today' });
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);

  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [quickAddDefaults, setQuickAddDefaults] = useState<Partial<CreateTaskPayload> | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [cloudModalOpen, setCloudModalOpen] = useState(false);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);

  const firebaseConfigured = isFirebaseConfigured();
  const [cloudUser, setCloudUser] = useState<User | null>(null);
  const [cloudSyncing, setCloudSyncing] = useState(false);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [driveToken, setDriveToken] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dataRef = useRef(data);
  dataRef.current = data;
  const userRef = useRef<User | null>(cloudUser);
  userRef.current = cloudUser;

  // Persistir siempre copia local (caché instantánea)
  useEffect(() => {
    saveLocalWorkspace(data);
  }, [data]);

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

  // Escuchar autenticación de Firebase y suscribirse a Firestore
  useEffect(() => {
    if (!firebaseConfigured) return undefined;
    let unsubCloud: (() => void) | null = null;

    const unsubAuth = subscribeToAuth((user) => {
      setCloudUser(user);
      setCloudError(null);
      if (unsubCloud) {
        unsubCloud();
        unsubCloud = null;
      }
      if (user) {
        setCloudSyncing(true);
        unsubCloud = subscribeToCloudWorkspace(user.uid, {
          onUpdate: (partial) => {
            setData((prev) => ({ ...prev, ...partial }));
            setCloudSyncing(false);
          },
          onInitialEmpty: () => {
            setCloudSyncing(false);
            void cloudUploadFullWorkspace(user.uid, dataRef.current).catch((err: Error) => {
              setCloudError(err.message);
            });
          },
          onError: (err) => {
            setCloudError(err.message);
            setCloudSyncing(false);
          },
        });
      } else {
        setCloudSyncing(false);
      }
    });

    return () => {
      unsubAuth();
      if (unsubCloud) unsubCloud();
    };
  }, [firebaseConfigured]);

  const pushToast = useCallback((message: string, undoLabel?: string, onUndo?: () => void) => {
    const id = generateId('toast');
    setToasts((prev) => [...prev.slice(-2), { id, message, undoLabel, onUndo }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5200);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const syncUpsert = useCallback(
    <T extends { id: string }>(
      col: 'projects' | 'sections' | 'tasks' | 'labels' | 'filters' | 'activity',
      item: T
    ) => {
      const uid = userRef.current?.uid;
      if (uid) {
        void cloudUpsertItem(uid, col, item).catch((err: Error) => setCloudError(err.message));
      }
    },
    []
  );

  const syncDelete = useCallback(
    (col: 'projects' | 'sections' | 'tasks' | 'labels' | 'filters' | 'activity', id: string) => {
      const uid = userRef.current?.uid;
      if (uid) {
        void cloudDeleteItem(uid, col, id).catch((err: Error) => setCloudError(err.message));
      }
    },
    []
  );

  const syncSettings = useCallback((settings: UserSettings) => {
    const uid = userRef.current?.uid;
    if (uid) {
      void cloudSaveSettings(uid, settings).catch((err: Error) => setCloudError(err.message));
    }
  }, []);

  const logActivity = useCallback(
    (
      type: ActivityEvent['type'],
      task: Pick<Task, 'id' | 'title' | 'projectId'>,
      details?: string,
      advanced = false
    ) => {
      const proj = dataRef.current.projects.find((p) => p.id === task.projectId);
      const event: ActivityEvent = {
        id: generateId('act'),
        type,
        taskId: task.id,
        taskTitle: task.title,
        projectId: task.projectId,
        projectName: proj?.name ?? 'Buzón',
        details,
        timestamp: new Date().toISOString(),
      };
      setData((prev) => {
        const nextSettings = applyKarmaForEvent(prev.settings, type, advanced);
        syncSettings(nextSettings);
        return {
          ...prev,
          activity: [event, ...prev.activity].slice(0, 400),
          settings: nextSettings,
        };
      });
      syncUpsert('activity', event);
    },
    [syncSettings, syncUpsert]
  );

  // Revisión periódica de recordatorios en la sesión activa
  useEffect(() => {
    const timer = window.setInterval(() => {
      const now = new Date();
      const today = getTodayStr(now);
      const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      for (const task of dataRef.current.tasks) {
        if (task.completed) continue;
        for (const rem of task.reminders) {
          if (!rem.notified && rem.date === today && rem.time === hhmm) {
            pushToast(`Recordatorio: ${task.title}`);
            const nextReminders = task.reminders.map((r) =>
              r.id === rem.id ? { ...r, notified: true } : r
            );
            const updated = { ...task, reminders: nextReminders, updatedAt: new Date().toISOString() };
            setData((prev) => ({
              ...prev,
              tasks: prev.tasks.map((t) => (t.id === task.id ? updated : t)),
            }));
            syncUpsert('tasks', updated);
          }
        }
      }
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [pushToast, syncUpsert]);

  const openQuickAdd = useCallback((defaults?: Partial<CreateTaskPayload>) => {
    setQuickAddDefaults(defaults ?? null);
    setQuickAddOpen(true);
  }, []);

  const closeQuickAdd = useCallback(() => {
    setQuickAddOpen(false);
    setQuickAddDefaults(null);
  }, []);

  const addLabel = useCallback(
    (name: string, color: string, isFavorite = false): Label => {
      const clean = name.trim().replace(/^@/, '');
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
              color: LABEL_AUTO_COLORS[(dataRef.current.labels.length + i) % LABEL_AUTO_COLORS.length],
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
      const task: Task = {
        id: generateId('task'),
        title: payload.title.trim(),
        description: (payload.description ?? '').trim(),
        projectId,
        sectionId: payload.sectionId ?? null,
        parentId: payload.parentId ?? null,
        priority: payload.priority ?? 4,
        dueDate: payload.dueDate ?? null,
        dueTime: payload.dueTime ?? null,
        durationMinutes: payload.durationMinutes ?? null,
        recurrence: payload.recurrence ?? null,
        deadline: payload.deadline ?? null,
        labelIds: Array.from(new Set([...(payload.labelIds ?? []), ...extraLabelIds])),
        reminders: payload.reminders ?? [],
        attachments: payload.attachments ?? [],
        comments: [],
        completed: false,
        completedAt: null,
        order: dataRef.current.tasks.length,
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
      const updated: Task = { ...existing, ...patch, updatedAt: new Date().toISOString() };
      setData((prev) => ({
        ...prev,
        tasks: prev.tasks.map((t) => (t.id === taskId ? updated : t)),
      }));
      syncUpsert('tasks', updated);
      if (logEdit) {
        logActivity('task_edited', updated);
      }
    },
    [logActivity, syncUpsert]
  );

  const toggleCompleteTask = useCallback(
    (taskId: string) => {
      const existing = dataRef.current.tasks.find((t) => t.id === taskId);
      if (!existing) return;

      // Tarea recurrente: avanzar a la siguiente fecha en lugar de archivarla
      if (!existing.completed && existing.recurrence) {
        const nextDate = computeNextRecurrenceDate(existing.dueDate, existing.recurrence);
        const prevSnapshot = { ...existing };
        const updated: Task = {
          ...existing,
          dueDate: nextDate,
          updatedAt: new Date().toISOString(),
        };
        setData((prev) => ({
          ...prev,
          tasks: prev.tasks.map((t) => (t.id === taskId ? updated : t)),
        }));
        syncUpsert('tasks', updated);
        logActivity('task_completed', existing, `Reprogramada para ${nextDate}`, true);
        pushToast(`Completada · siguiente vez: ${nextDate}`, 'Deshacer', () => {
          setData((prev) => ({
            ...prev,
            tasks: prev.tasks.map((t) => (t.id === taskId ? prevSnapshot : t)),
          }));
          syncUpsert('tasks', prevSnapshot);
        });
        return;
      }

      const completing = !existing.completed;
      const updated: Task = {
        ...existing,
        completed: completing,
        completedAt: completing ? new Date().toISOString() : null,
        updatedAt: new Date().toISOString(),
      };

      setData((prev) => ({
        ...prev,
        tasks: prev.tasks.map((t) => (t.id === taskId ? updated : t)),
      }));
      syncUpsert('tasks', updated);
      logActivity(
        completing ? 'task_completed' : 'task_uncompleted',
        updated,
        undefined,
        completing && (existing.labelIds.length > 0 || Boolean(existing.deadline))
      );

      if (completing) {
        pushToast(`1 tarea completada`, 'Deshacer', () => {
          const reverted: Task = { ...updated, completed: false, completedAt: null };
          setData((prev) => ({
            ...prev,
            tasks: prev.tasks.map((t) => (t.id === taskId ? reverted : t)),
          }));
          syncUpsert('tasks', reverted);
          logActivity('task_uncompleted', reverted);
        });

        // Celebración opcional si se alcanza la meta diaria
        if (dataRef.current.settings.celebrationsEnabled && dataRef.current.settings.dailyGoal > 0) {
          const today = getTodayStr();
          const doneToday =
            dataRef.current.tasks.filter(
              (t) => t.completed && t.completedAt && getTodayStr(new Date(t.completedAt)) === today
            ).length + 1;
          if (doneToday === dataRef.current.settings.dailyGoal) {
            pushToast(`Meta diaria alcanzada (${doneToday}/${doneToday}). Buen trabajo.`);
          }
        }
      }
    },
    [logActivity, pushToast, syncUpsert]
  );

  const deleteTask = useCallback(
    (taskId: string) => {
      const target = dataRef.current.tasks.find((t) => t.id === taskId);
      if (!target) return;
      const removed = dataRef.current.tasks.filter((t) => t.id === taskId || t.parentId === taskId);
      const removedIds = new Set(removed.map((t) => t.id));

      setData((prev) => ({
        ...prev,
        tasks: prev.tasks.filter((t) => !removedIds.has(t.id)),
      }));
      if (selectedTaskId && removedIds.has(selectedTaskId)) {
        setSelectedTaskId(null);
      }
      removed.forEach((t) => syncDelete('tasks', t.id));
      logActivity('task_deleted', target);

      pushToast(`Tarea eliminada`, 'Deshacer', () => {
        setData((prev) => ({
          ...prev,
          tasks: [...prev.tasks, ...removed],
        }));
        removed.forEach((t) => syncUpsert('tasks', t));
      });
    },
    [logActivity, pushToast, selectedTaskId, syncDelete, syncUpsert]
  );

  const rescheduleOverdueTo = useCallback(
    (dateStr: string) => {
      const now = new Date();
      const today = getTodayStr(now);
      const updatedTasks: Task[] = [];
      setData((prev) => ({
        ...prev,
        tasks: prev.tasks.map((t) => {
          if (!t.completed && t.dueDate && t.dueDate < today) {
            const u = { ...t, dueDate: dateStr, updatedAt: now.toISOString() };
            updatedTasks.push(u);
            return u;
          }
          return t;
        }),
      }));
      updatedTasks.forEach((t) => syncUpsert('tasks', t));
      if (updatedTasks.length > 0) {
        pushToast(`${updatedTasks.length} tarea(s) reprogramadas para ${dateStr}`);
      }
    },
    [pushToast, syncUpsert]
  );

  const addComment = useCallback(
    (taskId: string, text: string) => {
      const clean = text.trim();
      if (!clean) return;
      const task = dataRef.current.tasks.find((t) => t.id === taskId);
      if (!task) return;
      const comment = {
        id: generateId('cmt'),
        author: dataRef.current.settings.displayName || 'Tú',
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
      logActivity('comment_added', updated, clean);
    },
    [logActivity, syncUpsert]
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
    [syncUpsert]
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
      const clean = name.trim();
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
        name: payload.name.trim(),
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
        'project-tracking': ['Backlog', 'En progreso', 'Bloqueado', 'Listo'],
        'weekly-planning': ['Lunes–Miércoles', 'Jueves–Viernes', 'Fin de semana'],
        'product-launch': ['Investigación', 'Diseño y desarrollo', 'QA y lanzamiento'],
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
      const updated = { ...existing, ...patch };
      setData((prev) => ({
        ...prev,
        projects: prev.projects.map((p) => (p.id === projectId ? updated : p)),
      }));
      syncUpsert('projects', updated);
    },
    [syncUpsert]
  );

  const deleteProject = useCallback(
    (projectId: string) => {
      const target = dataRef.current.projects.find((p) => p.id === projectId);
      if (!target || target.isInbox) return;
      const delIds = new Set<string>([projectId]);
      let changed = true;
      while (changed) {
        changed = false;
        for (const p of dataRef.current.projects) {
          if (p.parentId && delIds.has(p.parentId) && !delIds.has(p.id)) {
            delIds.add(p.id);
            changed = true;
          }
        }
      }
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
      setNav({ kind: 'today' });
      pushToast(`Proyecto "${target.name}" eliminado`);
    },
    [pushToast, syncDelete]
  );

  const updateSection = useCallback(
    (sectionId: string, patch: Partial<Section>) => {
      const existing = dataRef.current.sections.find((s) => s.id === sectionId);
      if (!existing) return;
      const updated = { ...existing, ...patch };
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
      setData((prev) => ({
        ...prev,
        sections: prev.sections.filter((s) => s.id !== sectionId),
        tasks: prev.tasks.map((t) => (t.sectionId === sectionId ? { ...t, sectionId: null } : t)),
      }));
      syncDelete('sections', sectionId);
      dataRef.current.tasks
        .filter((t) => t.sectionId === sectionId)
        .forEach((t) => syncUpsert('tasks', { ...t, sectionId: null }));
    },
    [syncDelete, syncUpsert]
  );

  const updateLabel = useCallback(
    (labelId: string, patch: Partial<Label>) => {
      const existing = dataRef.current.labels.find((l) => l.id === labelId);
      if (!existing) return;
      const updated = { ...existing, ...patch };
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
    },
    [syncDelete]
  );

  const addFilter = useCallback(
    (payload: Omit<CustomFilter, 'id' | 'order'>): CustomFilter => {
      const filter: CustomFilter = {
        ...payload,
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
      const updated = { ...existing, ...patch };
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
      setData((prev) => ({ ...prev, filters: prev.filters.filter((f) => f.id !== filterId) }));
      syncDelete('filters', filterId);
      if (nav.kind === 'filter' && nav.filterId === filterId) {
        setNav({ kind: 'filters-hub' });
      }
    },
    [nav, syncDelete]
  );

  const updateSettings = useCallback(
    (patch: Partial<UserSettings>) => {
      setData((prev) => {
        const next = { ...prev.settings, ...patch };
        syncSettings(next);
        return { ...prev, settings: next };
      });
    },
    [syncSettings]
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
      setData((prev) => {
        const current = prev.settings.viewPrefs[viewKey] ?? {
          viewLayout: viewKey === 'upcoming' ? 'calendar' : 'list',
          sortBy: 'priority',
          groupBy: 'default',
          showCompleted: false,
        };
        const nextSettings: UserSettings = {
          ...prev.settings,
          viewPrefs: {
            ...prev.settings.viewPrefs,
            [viewKey]: { ...current, ...patch },
          },
        };
        syncSettings(nextSettings);
        return { ...prev, settings: nextSettings };
      });
    },
    [syncSettings, updateProject]
  );

  const replaceWorkspaceData = useCallback(
    async (nextData: WorkspaceData, syncCloud = true) => {
      setData(nextData);
      saveLocalWorkspace(nextData);
      if (syncCloud && userRef.current?.uid) {
        await cloudUploadFullWorkspace(userRef.current.uid, nextData);
      }
    },
    []
  );

  const resetDemoData = useCallback(() => {
    const fresh = resetLocalWorkspace();
    setData(fresh);
    setSelectedTaskId(null);
    setNav({ kind: 'today' });
    pushToast('Datos de demostración restablecidos');
  }, [pushToast]);

  const migrateLocalToCloud = useCallback(async () => {
    const uid = userRef.current?.uid;
    if (!uid) return;
    setCloudSyncing(true);
    try {
      await cloudUploadFullWorkspace(uid, dataRef.current);
      pushToast('Datos locales sincronizados en Firebase correctamente');
    } catch (err) {
      setCloudError(err instanceof Error ? err.message : 'Error al subir datos a Firebase.');
    } finally {
      setCloudSyncing(false);
    }
  }, [pushToast]);

  const signOutCloud = useCallback(async () => {
    await logoutFirebase();
    setCloudUser(null);
    pushToast('Sesión cerrada. Trabajando en modo local.');
  }, [pushToast]);

  const value = useMemo<AppContextValue>(
    () => ({
      data,
      nav,
      setNav,
      selectedTaskId,
      setSelectedTaskId,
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
      firebaseConfigured,
      cloudUser,
      cloudSyncing,
      cloudError,
      migrateLocalToCloud,
      signOutCloud,
      driveToken,
      setDriveToken,
      addTask,
      updateTask,
      toggleCompleteTask,
      deleteTask,
      rescheduleOverdueTo,
      addComment,
      deleteComment,
      addAttachment,
      removeAttachment,
      addProject,
      updateProject,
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
      quickAddOpen,
      quickAddDefaults,
      openQuickAdd,
      closeQuickAdd,
      searchOpen,
      cloudModalOpen,
      settingsModalOpen,
      firebaseConfigured,
      cloudUser,
      cloudSyncing,
      cloudError,
      migrateLocalToCloud,
      signOutCloud,
      driveToken,
      addTask,
      updateTask,
      toggleCompleteTask,
      deleteTask,
      rescheduleOverdueTo,
      addComment,
      deleteComment,
      addAttachment,
      removeAttachment,
      addProject,
      updateProject,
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
