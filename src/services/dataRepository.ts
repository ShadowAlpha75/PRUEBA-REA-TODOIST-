import {
  Firestore,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  ActivityEvent,
  CustomFilter,
  Label,
  Project,
  Section,
  Task,
  UserSettings,
  WorkspaceData,
} from '../types/models';
import { createSeedData } from '../data/seedData';
import { getFirebaseServices } from './firebase';

const STORAGE_KEY = 'tasks_done_workspace_v1';

export function loadLocalWorkspace(): WorkspaceData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const seed = createSeedData();
      saveLocalWorkspace(seed);
      return seed;
    }
    const parsed = JSON.parse(raw) as Partial<WorkspaceData>;
    const seed = createSeedData();
    return {
      projects: Array.isArray(parsed.projects) && parsed.projects.length > 0 ? parsed.projects : seed.projects,
      sections: Array.isArray(parsed.sections) ? parsed.sections : seed.sections,
      tasks: Array.isArray(parsed.tasks) ? parsed.tasks : seed.tasks,
      labels: Array.isArray(parsed.labels) ? parsed.labels : seed.labels,
      filters: Array.isArray(parsed.filters) ? parsed.filters : seed.filters,
      activity: Array.isArray(parsed.activity) ? parsed.activity : seed.activity,
      settings: parsed.settings ? { ...seed.settings, ...parsed.settings } : seed.settings,
    };
  } catch {
    return createSeedData();
  }
}

export function saveLocalWorkspace(data: WorkspaceData): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Silenciar si el navegador bloquea storage o excede cuota
  }
}

export function resetLocalWorkspace(): WorkspaceData {
  const seed = createSeedData();
  saveLocalWorkspace(seed);
  return seed;
}

function getDbOrNull(): Firestore | null {
  return getFirebaseServices().db;
}

type CollectionKey = 'projects' | 'sections' | 'tasks' | 'labels' | 'filters' | 'activity';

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
  await setDoc(doc(db, 'users', uid, col, item.id), stripUndefined(item));
}

export async function cloudDeleteItem(
  uid: string,
  col: CollectionKey,
  itemId: string
): Promise<void> {
  const db = getDbOrNull();
  if (!db) return;
  await deleteDoc(doc(db, 'users', uid, col, itemId));
}

export async function cloudSaveSettings(uid: string, settings: UserSettings): Promise<void> {
  const db = getDbOrNull();
  if (!db) return;
  await setDoc(doc(db, 'users', uid, 'settings', 'profile'), stripUndefined(settings));
}

/**
 * Sube un WorkspaceData completo a Firestore (usado en migración local -> nube y al restaurar desde Google Drive).
 */
export async function cloudUploadFullWorkspace(uid: string, data: WorkspaceData): Promise<void> {
  const db = getDbOrNull();
  if (!db) return;

  const ops: Array<{ col: CollectionKey; item: { id: string } }> = [
    ...data.projects.map((item) => ({ col: 'projects' as const, item })),
    ...data.sections.map((item) => ({ col: 'sections' as const, item })),
    ...data.tasks.map((item) => ({ col: 'tasks' as const, item })),
    ...data.labels.map((item) => ({ col: 'labels' as const, item })),
    ...data.filters.map((item) => ({ col: 'filters' as const, item })),
    ...data.activity.slice(0, 200).map((item) => ({ col: 'activity' as const, item })),
  ];

  // Firestore permite hasta 500 operaciones por batch
  for (let i = 0; i < ops.length; i += 400) {
    const batch = writeBatch(db);
    for (const op of ops.slice(i, i + 400)) {
      batch.set(doc(db, 'users', uid, op.col, op.item.id), stripUndefined(op.item));
    }
    await batch.commit();
  }

  await cloudSaveSettings(uid, data.settings);
}

export interface CloudListeners {
  onUpdate: (partial: Partial<WorkspaceData>) => void;
  onInitialEmpty: () => void;
  onError: (err: Error) => void;
}

export function subscribeToCloudWorkspace(uid: string, handlers: CloudListeners): () => void {
  const db = getDbOrNull();
  if (!db) return () => {};

  const unsubs: (() => void)[] = [];
  let projectsChecked = false;

  unsubs.push(
    onSnapshot(
      collection(db, 'users', uid, 'projects'),
      (snap) => {
        if (!projectsChecked) {
          projectsChecked = true;
          if (snap.empty) {
            handlers.onInitialEmpty();
            return;
          }
        }
        const projects = snap.docs.map((d) => d.data() as Project).sort((a, b) => a.order - b.order);
        handlers.onUpdate({ projects });
      },
      (err) => handlers.onError(err)
    )
  );

  unsubs.push(
    onSnapshot(
      collection(db, 'users', uid, 'sections'),
      (snap) => {
        const sections = snap.docs.map((d) => d.data() as Section).sort((a, b) => a.order - b.order);
        handlers.onUpdate({ sections });
      },
      (err) => handlers.onError(err)
    )
  );

  unsubs.push(
    onSnapshot(
      collection(db, 'users', uid, 'tasks'),
      (snap) => {
        const tasks = snap.docs.map((d) => d.data() as Task).sort((a, b) => a.order - b.order);
        handlers.onUpdate({ tasks });
      },
      (err) => handlers.onError(err)
    )
  );

  unsubs.push(
    onSnapshot(
      collection(db, 'users', uid, 'labels'),
      (snap) => {
        const labels = snap.docs.map((d) => d.data() as Label).sort((a, b) => a.order - b.order);
        handlers.onUpdate({ labels });
      },
      (err) => handlers.onError(err)
    )
  );

  unsubs.push(
    onSnapshot(
      collection(db, 'users', uid, 'filters'),
      (snap) => {
        const filters = snap.docs.map((d) => d.data() as CustomFilter).sort((a, b) => a.order - b.order);
        handlers.onUpdate({ filters });
      },
      (err) => handlers.onError(err)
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
      (err) => handlers.onError(err)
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
      (err) => handlers.onError(err)
    )
  );

  return () => {
    unsubs.forEach((fn) => fn());
  };
}
