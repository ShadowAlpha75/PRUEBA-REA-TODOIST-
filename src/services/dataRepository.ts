import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import type { Firestore } from 'firebase/firestore';
import type {
  ActivityEvent,
  CompletionRecord,
  CustomFilter,
  Label,
  Project,
  Section,
  Task,
  UserSettings,
  WorkspaceData,
} from '../types/models';
import { createSeedData } from '../data/seedData';
import {
  OperationType,
  getFirebaseServices,
  handleFirestoreError,
  isPermissionError,
} from './firebase';
import { sanitizeExternalUrl } from './googleDrive';

const STORAGE_KEY = 'tasks_done_workspace_v1';
const LOCAL_DIRTY_KEY = 'tasks_done_local_modified_v1';

export type CollectionKey =
  | 'projects'
  | 'sections'
  | 'tasks'
  | 'labels'
  | 'filters'
  | 'activity'
  | 'completions';

export function markLocalWorkspaceModified(): void {
  try {
    localStorage.setItem(LOCAL_DIRTY_KEY, '1');
  } catch {
    // Silenciar si el almacenamiento está restringido
  }
}

export function hasLocalWorkspaceModifications(): boolean {
  try {
    return localStorage.getItem(LOCAL_DIRTY_KEY) === '1';
  } catch {
    return false;
  }
}

export function clearLocalWorkspaceModified(): void {
  try {
    localStorage.removeItem(LOCAL_DIRTY_KEY);
  } catch {
    // Silenciar si el almacenamiento está restringido
  }
}

function backfillCompletions(tasks: Task[], existing?: CompletionRecord[]): CompletionRecord[] {
  if (Array.isArray(existing) && existing.length > 0) return existing;
  return tasks
    .filter((t) => t.completed && t.completedAt)
    .map((t, i) => ({
      id: `cmp_bf_${i}_${t.id}`.slice(0, 120),
      taskId: t.id,
      projectId: t.projectId,
      completedAt: t.completedAt!,
      karmaDelta: 6 + (t.labelIds.length > 0 ? 2 : 0),
      isRecurring: Boolean(t.recurrence),
    }));
}

export function sanitizeWorkspaceImport(raw: unknown): WorkspaceData {
  if (!raw || typeof raw !== 'object') {
    throw new Error('El archivo no contiene un respaldo válido de Tasks Done.');
  }
  const parsed = raw as Partial<WorkspaceData>;
  if (!Array.isArray(parsed.projects) || !Array.isArray(parsed.tasks)) {
    throw new Error('El respaldo debe contener las listas de proyectos y tareas.');
  }
  const seed = createSeedData();
  const tasks: Task[] = parsed.tasks.map((t) => ({
    ...t,
    attachments: Array.isArray(t.attachments)
      ? t.attachments.filter((a) => Boolean(a && sanitizeExternalUrl(String(a.url || ''))))
      : [],
    comments: Array.isArray(t.comments) ? t.comments : [],
    reminders: Array.isArray(t.reminders) ? t.reminders : [],
    labelIds: Array.isArray(t.labelIds) ? t.labelIds : [],
  }));

  return {
    projects: parsed.projects.length > 0 ? parsed.projects : seed.projects,
    sections: Array.isArray(parsed.sections) ? parsed.sections : [],
    tasks,
    labels: Array.isArray(parsed.labels) ? parsed.labels : [],
    filters: Array.isArray(parsed.filters) ? parsed.filters : [],
    activity: Array.isArray(parsed.activity) ? parsed.activity : [],
    completions: backfillCompletions(tasks, parsed.completions),
    settings: parsed.settings ? { ...seed.settings, ...parsed.settings } : seed.settings,
  };
}

export function loadLocalWorkspace(): WorkspaceData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const seed = createSeedData();
      saveLocalWorkspace(seed);
      return seed;
    }
    const parsed = JSON.parse(raw) as unknown;
    return sanitizeWorkspaceImport(parsed);
  } catch {
    return createSeedData();
  }
}

export function saveLocalWorkspace(data: WorkspaceData): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Silenciar si el almacenamiento está restringido
  }
}

export function resetLocalWorkspace(): WorkspaceData {
  const seed = createSeedData();
  saveLocalWorkspace(seed);
  clearLocalWorkspaceModified();
  return seed;
}

function getDbOrNull(): Firestore | null {
  return getFirebaseServices().db;
}

function stripUndefined<T>(obj: T): T {
  return JSON.parse(JSON.stringify(obj)) as T;
}

export async function cloudUpsertItem<T extends { id: string }>(
  uid: string,
  col: CollectionKey,
  item: T
): Promise<void> {
  const db = getDbOrNull();
  if (!db) return;
  const path = `users/${uid}/${col}/${item.id}`;
  try {
    await setDoc(doc(db, 'users', uid, col, item.id), stripUndefined(item));
  } catch (err) {
    if (isPermissionError(err)) {
      handleFirestoreError(err, OperationType.WRITE, path);
    }
    throw err;
  }
}

export async function cloudDeleteItem(
  uid: string,
  col: CollectionKey,
  itemId: string
): Promise<void> {
  const db = getDbOrNull();
  if (!db) return;
  const path = `users/${uid}/${col}/${itemId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, col, itemId));
  } catch (err) {
    if (isPermissionError(err)) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
    throw err;
  }
}

export async function cloudSaveSettings(uid: string, settings: UserSettings): Promise<void> {
  const db = getDbOrNull();
  if (!db) return;
  const path = `users/${uid}/settings/profile`;
  try {
    await setDoc(doc(db, 'users', uid, 'settings', 'profile'), stripUndefined(settings));
  } catch (err) {
    if (isPermissionError(err)) {
      handleFirestoreError(err, OperationType.WRITE, path);
    }
    throw err;
  }
}

export async function fetchCloudSnapshot(uid: string): Promise<WorkspaceData | null> {
  const db = getDbOrNull();
  if (!db) return null;

  try {
    const [projSnap, secSnap, taskSnap, lblSnap, fltSnap, actSnap, cmpSnap, setSnap] =
      await Promise.all([
        getDocs(collection(db, 'users', uid, 'projects')),
        getDocs(collection(db, 'users', uid, 'sections')),
        getDocs(collection(db, 'users', uid, 'tasks')),
        getDocs(collection(db, 'users', uid, 'labels')),
        getDocs(collection(db, 'users', uid, 'filters')),
        getDocs(collection(db, 'users', uid, 'activity')),
        getDocs(collection(db, 'users', uid, 'completions')),
        getDoc(doc(db, 'users', uid, 'settings', 'profile')),
      ]);

    if (projSnap.empty && taskSnap.empty) {
      return null;
    }

    const seed = createSeedData();
    const tasks = taskSnap.docs.map((d) => d.data() as Task).sort((a, b) => a.order - b.order);
    const completions = cmpSnap.docs.map((d) => d.data() as CompletionRecord);

    return {
      projects: projSnap.docs.map((d) => d.data() as Project).sort((a, b) => a.order - b.order),
      sections: secSnap.docs.map((d) => d.data() as Section).sort((a, b) => a.order - b.order),
      tasks,
      labels: lblSnap.docs.map((d) => d.data() as Label).sort((a, b) => a.order - b.order),
      filters: fltSnap.docs.map((d) => d.data() as CustomFilter).sort((a, b) => a.order - b.order),
      activity: actSnap.docs
        .map((d) => d.data() as ActivityEvent)
        .sort((a, b) => (a.timestamp < b.timestamp ? 1 : -1)),
      completions: backfillCompletions(tasks, completions),
      settings: setSnap.exists()
        ? { ...seed.settings, ...(setSnap.data() as Partial<UserSettings>) }
        : seed.settings,
    };
  } catch (err) {
    if (isPermissionError(err)) {
      handleFirestoreError(err, OperationType.GET, `users/${uid}`);
    }
    throw err;
  }
}

function mergeById<T extends { id: string }>(local: T[], cloud: T[]): T[] {
  const map = new Map<string, T>();
  for (const item of cloud) map.set(item.id, item);
  for (const item of local) {
    if (!map.has(item.id)) map.set(item.id, item);
  }
  return Array.from(map.values());
}

/**
 * Fusiona datos locales y de la nube conservando la versión más reciente de cada tarea.
 */
export function mergeWorkspaces(local: WorkspaceData, cloud: WorkspaceData): WorkspaceData {
  const taskMap = new Map<string, Task>();
  for (const t of cloud.tasks) taskMap.set(t.id, t);
  for (const t of local.tasks) {
    const existing = taskMap.get(t.id);
    if (!existing || t.updatedAt > existing.updatedAt) {
      taskMap.set(t.id, existing ? { ...t, createdAt: existing.createdAt } : t);
    }
  }

  return {
    projects: mergeById(local.projects, cloud.projects),
    sections: mergeById(local.sections, cloud.sections),
    tasks: Array.from(taskMap.values()),
    labels: mergeById(local.labels, cloud.labels),
    filters: mergeById(local.filters, cloud.filters),
    activity: mergeById(local.activity, cloud.activity)
      .sort((a, b) => (a.timestamp < b.timestamp ? 1 : -1))
      .slice(0, 400),
    completions: mergeById(local.completions, cloud.completions),
    settings: {
      ...cloud.settings,
      karmaPoints: Math.max(local.settings.karmaPoints, cloud.settings.karmaPoints),
    },
  };
}

/**
 * Sube un WorkspaceData completo a Firestore.
 * Cuando `replaceAll = true`, elimina documentos huérfanos en la nube para evitar zombis.
 */
export async function cloudUploadFullWorkspace(
  uid: string,
  data: WorkspaceData,
  replaceAll = false
): Promise<void> {
  const db = getDbOrNull();
  if (!db) return;

  const collections: Array<{ col: CollectionKey; items: Array<{ id: string; createdAt?: string }> }> = [
    { col: 'projects', items: data.projects },
    { col: 'sections', items: data.sections },
    { col: 'tasks', items: data.tasks },
    { col: 'labels', items: data.labels },
    { col: 'filters', items: data.filters },
    { col: 'activity', items: data.activity.slice(0, 200) },
    { col: 'completions', items: data.completions.slice(-400) },
  ];

  try {
    const deleteOps: Array<{ col: CollectionKey; id: string }> = [];
    if (replaceAll) {
      for (const entry of collections) {
        const incomingById = new Map(entry.items.map((x) => [x.id, x]));
        const snap = await getDocs(collection(db, 'users', uid, entry.col));
        snap.docs.forEach((d) => {
          const incoming = incomingById.get(d.id);
          const remoteCreatedAt = d.data()?.createdAt;
          if (
            !incoming ||
            (typeof incoming.createdAt === 'string' &&
              typeof remoteCreatedAt === 'string' &&
              remoteCreatedAt !== incoming.createdAt)
          ) {
            deleteOps.push({ col: entry.col, id: d.id });
          }
        });
      }
    }

    for (let i = 0; i < deleteOps.length; i += 400) {
      const batch = writeBatch(db);
      for (const op of deleteOps.slice(i, i + 400)) {
        batch.delete(doc(db, 'users', uid, op.col, op.id));
      }
      await batch.commit();
    }

    const setOps: Array<{ col: CollectionKey; item: { id: string } }> = [];
    for (const entry of collections) {
      for (const item of entry.items) {
        setOps.push({ col: entry.col, item });
      }
    }

    for (let i = 0; i < setOps.length; i += 400) {
      const batch = writeBatch(db);
      for (const op of setOps.slice(i, i + 400)) {
        batch.set(doc(db, 'users', uid, op.col, op.item.id), stripUndefined(op.item));
      }
      await batch.commit();
    }

    await cloudSaveSettings(uid, data.settings);
  } catch (err) {
    if (isPermissionError(err)) {
      handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
    }
    throw err;
  }
}

export interface CloudListeners {
  onUpdate: (partial: Partial<WorkspaceData>) => void;
  onError: (err: Error) => void;
}

export function subscribeToCloudWorkspace(uid: string, handlers: CloudListeners): () => void {
  const db = getDbOrNull();
  if (!db) return () => {};

  const unsubs: (() => void)[] = [];
  const reportError = (op: OperationType, path: string, err: Error) => {
    if (isPermissionError(err)) {
      try {
        handleFirestoreError(err, op, path);
      } catch (wrapped) {
        handlers.onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
        return;
      }
    }
    handlers.onError(err);
  };

  unsubs.push(
    onSnapshot(
      collection(db, 'users', uid, 'projects'),
      (snap) => {
        const projects = snap.docs.map((d) => d.data() as Project).sort((a, b) => a.order - b.order);
        handlers.onUpdate({ projects });
      },
      (err) => reportError(OperationType.LIST, `users/${uid}/projects`, err)
    )
  );

  unsubs.push(
    onSnapshot(
      collection(db, 'users', uid, 'sections'),
      (snap) => {
        const sections = snap.docs.map((d) => d.data() as Section).sort((a, b) => a.order - b.order);
        handlers.onUpdate({ sections });
      },
      (err) => reportError(OperationType.LIST, `users/${uid}/sections`, err)
    )
  );

  unsubs.push(
    onSnapshot(
      collection(db, 'users', uid, 'tasks'),
      (snap) => {
        const tasks = snap.docs.map((d) => d.data() as Task).sort((a, b) => a.order - b.order);
        handlers.onUpdate({ tasks });
      },
      (err) => reportError(OperationType.LIST, `users/${uid}/tasks`, err)
    )
  );

  unsubs.push(
    onSnapshot(
      collection(db, 'users', uid, 'labels'),
      (snap) => {
        const labels = snap.docs.map((d) => d.data() as Label).sort((a, b) => a.order - b.order);
        handlers.onUpdate({ labels });
      },
      (err) => reportError(OperationType.LIST, `users/${uid}/labels`, err)
    )
  );

  unsubs.push(
    onSnapshot(
      collection(db, 'users', uid, 'filters'),
      (snap) => {
        const filters = snap.docs.map((d) => d.data() as CustomFilter).sort((a, b) => a.order - b.order);
        handlers.onUpdate({ filters });
      },
      (err) => reportError(OperationType.LIST, `users/${uid}/filters`, err)
    )
  );

  unsubs.push(
    onSnapshot(
      collection(db, 'users', uid, 'activity'),
      (snap) => {
        const activity = snap.docs
          .map((d) => d.data() as ActivityEvent)
          .sort((a, b) => (a.timestamp < b.timestamp ? 1 : -1));
        handlers.onUpdate({ activity });
      },
      (err) => reportError(OperationType.LIST, `users/${uid}/activity`, err)
    )
  );

  unsubs.push(
    onSnapshot(
      collection(db, 'users', uid, 'completions'),
      (snap) => {
        const completions = snap.docs.map((d) => d.data() as CompletionRecord);
        handlers.onUpdate({ completions });
      },
      (err) => reportError(OperationType.LIST, `users/${uid}/completions`, err)
    )
  );

  unsubs.push(
    onSnapshot(
      doc(db, 'users', uid, 'settings', 'profile'),
      (snap) => {
        if (snap.exists()) {
          handlers.onUpdate({ settings: snap.data() as UserSettings });
        }
      },
      (err) => reportError(OperationType.GET, `users/${uid}/settings/profile`, err)
    )
  );

  return () => {
    unsubs.forEach((fn) => fn());
  };
}
