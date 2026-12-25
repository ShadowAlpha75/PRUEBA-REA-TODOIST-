import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import type { Firestore } from 'firebase/firestore';
import type {
  ActivityEvent,
  ActivityEventType,
  CompletionRecord,
  CustomFilter,
  DriveAttachment,
  DriveFileKind,
  GoogleDriveSettings,
  GroupBy,
  KarmaDayPoint,
  Label,
  Priority,
  Project,
  RecurrenceFrequency,
  RecurrenceRule,
  Reminder,
  Section,
  SortBy,
  Task,
  TaskComment,
  ThemeMode,
  UserSettings,
  ViewLayout,
  ViewPreference,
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
const LAST_UID_KEY = 'tasks_done_last_uid_v1';

const VALID_ID_RE = /^[a-zA-Z0-9_-]{1,120}$/;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const DEFAULT_ACCENT_COLOR = '#1d4ed8';

const VIEW_LAYOUTS = new Set<ViewLayout>(['list', 'board', 'calendar']);
const SORT_MODES = new Set<SortBy>(['manual', 'name', 'date', 'deadline', 'priority', 'createdAt']);
const GROUP_MODES = new Set<GroupBy>(['default', 'date', 'priority', 'project', 'label']);
const RECURRENCE_FREQS = new Set<RecurrenceFrequency>([
  'daily',
  'workdays',
  'weekends',
  'weekly',
  'monthly',
]);
const DRIVE_KINDS = new Set<DriveFileKind>([
  'doc',
  'sheet',
  'slide',
  'form',
  'pdf',
  'folder',
  'file',
]);
const ACTIVITY_TYPES = new Set<ActivityEventType>([
  'task_added',
  'task_edited',
  'task_completed',
  'task_uncompleted',
  'task_deleted',
  'comment_added',
  'comment_deleted',
]);
const THEME_MODES = new Set<ThemeMode>(['light', 'dark', 'system']);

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

export function getLastCloudUid(): string | null {
  try {
    const val = localStorage.getItem(LAST_UID_KEY);
    return val && val.trim().length > 0 ? val : null;
  } catch {
    return null;
  }
}

export function setLastCloudUid(uid: string): void {
  try {
    localStorage.setItem(LAST_UID_KEY, uid);
  } catch {
    // Silenciar si el almacenamiento está restringido
  }
}

export function clearLocalWorkspaceStorage(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(LOCAL_DIRTY_KEY);
    localStorage.removeItem(LAST_UID_KEY);
  } catch {
    // Silenciar si el almacenamiento está restringido
  }
}

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function sanitizeId(val: unknown): string | null {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  return VALID_ID_RE.test(trimmed) ? trimmed : null;
}

function sanitizeHexColor(val: unknown, fallback = DEFAULT_ACCENT_COLOR): string {
  if (typeof val === 'string' && HEX_COLOR_RE.test(val.trim())) {
    return val.trim();
  }
  return fallback;
}

function sanitizeString(val: unknown, maxLen: number, fallback = ''): string {
  if (typeof val !== 'string') return fallback;
  return val.slice(0, maxLen);
}

function sanitizeRequiredString(val: unknown, maxLen: number): string | null {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim().slice(0, maxLen);
  return trimmed.length > 0 ? trimmed : null;
}

function sanitizeOptionalString(val: unknown, maxLen: number): string | undefined {
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim().slice(0, maxLen);
  return trimmed.length > 0 ? trimmed : undefined;
}

function sanitizeNullableString(val: unknown, maxLen: number): string | null {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim().slice(0, maxLen);
  return trimmed.length > 0 ? trimmed : null;
}

function clampNumber(val: unknown, min: number, max: number, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, val));
}

function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  return Math.round(clampNumber(val, min, max, fallback));
}

function sanitizeTimestamp(val: unknown, fallback: string): string {
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (trimmed.length >= 1 && trimmed.length <= 64) return trimmed;
  }
  return fallback;
}

function sanitizeViewLayout(val: unknown, fallback: ViewLayout = 'list'): ViewLayout {
  return typeof val === 'string' && VIEW_LAYOUTS.has(val as ViewLayout)
    ? (val as ViewLayout)
    : fallback;
}

function sanitizeSortBy(val: unknown, fallback: SortBy = 'manual'): SortBy {
  return typeof val === 'string' && SORT_MODES.has(val as SortBy) ? (val as SortBy) : fallback;
}

function sanitizeGroupBy(val: unknown, fallback: GroupBy = 'default'): GroupBy {
  return typeof val === 'string' && GROUP_MODES.has(val as GroupBy) ? (val as GroupBy) : fallback;
}

function sanitizeProject(raw: unknown, nowIso: string): Project | null {
  if (!isPlainRecord(raw)) return null;
  const id = sanitizeId(raw.id);
  const name = sanitizeRequiredString(raw.name, 120);
  if (!id || !name) return null;
  const icon = sanitizeRequiredString(raw.icon, 40) ?? 'hash';
  const parentId = sanitizeId(raw.parentId);
  return {
    id,
    name,
    color: sanitizeHexColor(raw.color),
    icon,
    parentId: parentId && parentId !== id ? parentId : null,
    isFavorite: Boolean(raw.isFavorite),
    isInbox: Boolean(raw.isInbox),
    viewLayout: sanitizeViewLayout(raw.viewLayout, 'list'),
    sortBy: sanitizeSortBy(raw.sortBy, 'manual'),
    groupBy: sanitizeGroupBy(raw.groupBy, 'default'),
    showCompleted: Boolean(raw.showCompleted),
    order: clampNumber(raw.order, -10000, 1000000, 0),
    archived: Boolean(raw.archived),
    createdAt: sanitizeTimestamp(raw.createdAt, nowIso),
  };
}

function sanitizeSection(raw: unknown, nowIso: string): Section | null {
  if (!isPlainRecord(raw)) return null;
  const id = sanitizeId(raw.id);
  const projectId = sanitizeId(raw.projectId);
  const name = sanitizeRequiredString(raw.name, 120);
  if (!id || !projectId || !name) return null;
  return {
    id,
    projectId,
    name,
    order: clampNumber(raw.order, -10000, 1000000, 0),
    collapsed: Boolean(raw.collapsed),
    createdAt: sanitizeTimestamp(raw.createdAt, nowIso),
  };
}

function sanitizeRecurrence(raw: unknown): RecurrenceRule | null {
  if (!isPlainRecord(raw)) return null;
  if (
    typeof raw.frequency !== 'string' ||
    !RECURRENCE_FREQS.has(raw.frequency as RecurrenceFrequency)
  ) {
    return null;
  }
  const interval = clampInt(raw.interval, 1, 365, 1);
  const label = sanitizeString(raw.label, 120, '').trim();
  const rule: RecurrenceRule = {
    frequency: raw.frequency as RecurrenceFrequency,
    interval,
    label: label || 'recurrente',
  };
  if (
    typeof raw.weekday === 'number' &&
    Number.isInteger(raw.weekday) &&
    raw.weekday >= 0 &&
    raw.weekday <= 6
  ) {
    rule.weekday = raw.weekday;
  }
  if (
    typeof raw.dayOfMonth === 'number' &&
    Number.isInteger(raw.dayOfMonth) &&
    raw.dayOfMonth >= 1 &&
    raw.dayOfMonth <= 31
  ) {
    rule.dayOfMonth = raw.dayOfMonth;
  }
  return rule;
}

function sanitizeReminder(raw: unknown, idx: number): Reminder | null {
  if (!isPlainRecord(raw)) return null;
  const id = sanitizeId(raw.id) ?? `rem_${idx}`;
  const date = sanitizeRequiredString(raw.date, 32);
  const time = sanitizeRequiredString(raw.time, 16);
  if (!date || !time) return null;
  return {
    id,
    date,
    time,
    notified: Boolean(raw.notified),
  };
}

function sanitizeAttachment(raw: unknown, nowIso: string, idx: number): DriveAttachment | null {
  if (!isPlainRecord(raw)) return null;
  const safeUrl = sanitizeExternalUrl(String(raw.url ?? ''));
  if (!safeUrl) return null;
  const id = sanitizeId(raw.id) ?? `att_${idx}`;
  const name = sanitizeRequiredString(raw.name, 200) ?? 'Enlace externo';
  const kind: DriveFileKind =
    typeof raw.kind === 'string' && DRIVE_KINDS.has(raw.kind as DriveFileKind)
      ? (raw.kind as DriveFileKind)
      : 'file';
  const driveFileId = sanitizeOptionalString(raw.driveFileId, 120);
  const out: DriveAttachment = {
    id,
    name,
    url: safeUrl,
    kind,
    addedAt: sanitizeTimestamp(raw.addedAt, nowIso),
  };
  if (driveFileId) out.driveFileId = driveFileId;
  return out;
}

function sanitizeComment(raw: unknown, nowIso: string, idx: number): TaskComment | null {
  if (!isPlainRecord(raw)) return null;
  const text = sanitizeRequiredString(raw.text, 5000);
  if (!text) return null;
  const id = sanitizeId(raw.id) ?? `cmt_${idx}`;
  const author = sanitizeRequiredString(raw.author, 120) ?? 'Tú';
  return {
    id,
    author,
    text,
    createdAt: sanitizeTimestamp(raw.createdAt, nowIso),
  };
}

function sanitizeTask(raw: unknown, nowIso: string): Task | null {
  if (!isPlainRecord(raw)) return null;
  const id = sanitizeId(raw.id);
  const title = sanitizeRequiredString(raw.title, 500);
  if (!id || !title) return null;
  const projectId = sanitizeId(raw.projectId) ?? 'inbox';
  const sectionId = sanitizeId(raw.sectionId);
  const rawParentId = sanitizeId(raw.parentId);
  const parentId = rawParentId && rawParentId !== id ? rawParentId : null;
  const priority = clampInt(raw.priority, 1, 4, 4) as Priority;

  let durationMinutes: number | null = null;
  if (
    typeof raw.durationMinutes === 'number' &&
    Number.isFinite(raw.durationMinutes) &&
    raw.durationMinutes >= 1 &&
    raw.durationMinutes <= 1440
  ) {
    durationMinutes = Math.round(raw.durationMinutes);
  }

  const labelIds = Array.isArray(raw.labelIds)
    ? Array.from(
        new Set(raw.labelIds.map((l) => sanitizeId(l)).filter((l): l is string => l !== null))
      ).slice(0, 50)
    : [];

  const reminders = Array.isArray(raw.reminders)
    ? raw.reminders
        .slice(0, 25)
        .map((r, i) => sanitizeReminder(r, i))
        .filter((r): r is Reminder => r !== null)
    : [];

  const attachments = Array.isArray(raw.attachments)
    ? raw.attachments
        .slice(0, 50)
        .map((a, i) => sanitizeAttachment(a, nowIso, i))
        .filter((a): a is DriveAttachment => a !== null)
    : [];

  const comments = Array.isArray(raw.comments)
    ? raw.comments
        .slice(0, 200)
        .map((c, i) => sanitizeComment(c, nowIso, i))
        .filter((c): c is TaskComment => c !== null)
    : [];

  const completed = Boolean(raw.completed);
  const completedAt = completed ? sanitizeNullableString(raw.completedAt, 64) ?? nowIso : null;

  return {
    id,
    title,
    description: sanitizeString(raw.description, 5000, ''),
    projectId,
    sectionId,
    parentId,
    priority,
    dueDate: sanitizeNullableString(raw.dueDate, 32),
    dueTime: sanitizeNullableString(raw.dueTime, 16),
    durationMinutes,
    recurrence: sanitizeRecurrence(raw.recurrence),
    deadline: sanitizeNullableString(raw.deadline, 32),
    labelIds,
    reminders,
    attachments,
    comments,
    completed,
    completedAt,
    order: clampNumber(raw.order, -10000, 1000000, 0),
    createdAt: sanitizeTimestamp(raw.createdAt, nowIso),
    updatedAt: sanitizeTimestamp(raw.updatedAt, nowIso),
  };
}

function sanitizeLabel(raw: unknown): Label | null {
  if (!isPlainRecord(raw)) return null;
  const id = sanitizeId(raw.id);
  const name = sanitizeRequiredString(raw.name, 80);
  if (!id || !name) return null;
  return {
    id,
    name,
    color: sanitizeHexColor(raw.color),
    isFavorite: Boolean(raw.isFavorite),
    order: clampNumber(raw.order, -10000, 1000000, 0),
  };
}

function sanitizeFilter(raw: unknown): CustomFilter | null {
  if (!isPlainRecord(raw)) return null;
  const id = sanitizeId(raw.id);
  const name = sanitizeRequiredString(raw.name, 120);
  const query = sanitizeRequiredString(raw.query, 500);
  if (!id || !name || !query) return null;
  return {
    id,
    name,
    query,
    description: sanitizeString(raw.description, 500, ''),
    color: sanitizeHexColor(raw.color),
    isFavorite: Boolean(raw.isFavorite),
    order: clampNumber(raw.order, -10000, 1000000, 0),
  };
}

function sanitizeActivity(raw: unknown, nowIso: string): ActivityEvent | null {
  if (!isPlainRecord(raw)) return null;
  const id = sanitizeId(raw.id);
  const taskId = sanitizeId(raw.taskId);
  const projectId = sanitizeId(raw.projectId);
  if (
    !id ||
    !taskId ||
    !projectId ||
    typeof raw.type !== 'string' ||
    !ACTIVITY_TYPES.has(raw.type as ActivityEventType)
  ) {
    return null;
  }
  const event: ActivityEvent = {
    id,
    type: raw.type as ActivityEventType,
    taskId,
    taskTitle: sanitizeString(raw.taskTitle, 500, ''),
    projectId,
    projectName: sanitizeString(raw.projectName, 120, ''),
    timestamp: sanitizeTimestamp(raw.timestamp, nowIso),
  };
  const details = sanitizeOptionalString(raw.details, 1000);
  if (details !== undefined) event.details = details;
  return event;
}

function sanitizeCompletion(raw: unknown, nowIso: string): CompletionRecord | null {
  if (!isPlainRecord(raw)) return null;
  const id = sanitizeId(raw.id);
  const taskId = sanitizeId(raw.taskId);
  const projectId = sanitizeId(raw.projectId);
  if (!id || !taskId || !projectId) return null;
  return {
    id,
    taskId,
    projectId,
    completedAt: sanitizeTimestamp(raw.completedAt, nowIso),
    karmaDelta: clampNumber(raw.karmaDelta, -100, 100, 0),
    isRecurring: Boolean(raw.isRecurring),
  };
}

function sanitizeKarmaDayPoint(raw: unknown): KarmaDayPoint | null {
  if (!isPlainRecord(raw)) return null;
  const date = sanitizeRequiredString(raw.date, 32);
  if (!date) return null;
  return {
    date,
    points: clampNumber(raw.points, 0, 10000000, 0),
    added: clampInt(raw.added, 0, 10000, 0),
    completed: clampInt(raw.completed, 0, 10000, 0),
    advanced: clampInt(raw.advanced, 0, 10000, 0),
    goalReached: Boolean(raw.goalReached),
  };
}

function sanitizeGoogleDriveSettings(
  raw: unknown,
  preserveClientId: boolean
): GoogleDriveSettings {
  if (!isPlainRecord(raw)) {
    return { autoBackup: false };
  }
  const out: GoogleDriveSettings = {
    autoBackup: Boolean(raw.autoBackup),
  };
  if (preserveClientId) {
    const clientId = sanitizeOptionalString(raw.clientId, 200);
    if (clientId) out.clientId = clientId;
  }
  const folderId = sanitizeOptionalString(raw.folderId, 120);
  if (folderId) out.folderId = folderId;
  const backupFileId = sanitizeOptionalString(raw.backupFileId, 120);
  if (backupFileId) out.backupFileId = backupFileId;
  const lastSyncAt = sanitizeOptionalString(raw.lastSyncAt, 64);
  if (lastSyncAt) out.lastSyncAt = lastSyncAt;
  const lastSyncEmail = sanitizeOptionalString(raw.lastSyncEmail, 200);
  if (lastSyncEmail) out.lastSyncEmail = lastSyncEmail;
  return out;
}

function sanitizeViewPrefs(raw: unknown): Record<string, ViewPreference> {
  const result: Record<string, ViewPreference> = {};
  if (!isPlainRecord(raw)) return result;
  let count = 0;
  for (const key of Object.keys(raw)) {
    if (count >= 100) break;
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    if (key.length === 0 || key.length > 140) continue;
    const entry = raw[key];
    if (!isPlainRecord(entry)) continue;
    result[key] = {
      viewLayout: sanitizeViewLayout(entry.viewLayout, 'list'),
      sortBy: sanitizeSortBy(entry.sortBy, 'priority'),
      groupBy: sanitizeGroupBy(entry.groupBy, 'default'),
      showCompleted: Boolean(entry.showCompleted),
    };
    count++;
  }
  return result;
}

function sanitizeSettings(
  raw: unknown,
  fallback: UserSettings,
  preserveClientId: boolean
): UserSettings {
  if (!isPlainRecord(raw)) {
    return {
      ...fallback,
      googleDrive: sanitizeGoogleDriveSettings(fallback.googleDrive, preserveClientId),
    };
  }

  const karmaHistory = Array.isArray(raw.karmaHistory)
    ? raw.karmaHistory
        .slice(-35)
        .map((pt) => sanitizeKarmaDayPoint(pt))
        .filter((pt): pt is KarmaDayPoint => pt !== null)
    : fallback.karmaHistory;

  const daysOff = Array.isArray(raw.daysOff)
    ? Array.from(
        new Set(
          raw.daysOff
            .filter(
              (d): d is number => typeof d === 'number' && Number.isInteger(d) && d >= 0 && d <= 6
            )
        )
      ).slice(0, 7)
    : fallback.daysOff;

  const theme: ThemeMode =
    typeof raw.theme === 'string' && THEME_MODES.has(raw.theme as ThemeMode)
      ? (raw.theme as ThemeMode)
      : fallback.theme;

  const lastOverduePenaltyDate = sanitizeOptionalString(raw.lastOverduePenaltyDate, 32);
  const vacationStartedAt = sanitizeOptionalString(raw.vacationStartedAt, 32);

  const settings: UserSettings = {
    displayName: sanitizeString(raw.displayName, 120, fallback.displayName),
    dailyGoal: clampNumber(raw.dailyGoal, 0, 500, fallback.dailyGoal),
    weeklyGoal: clampNumber(raw.weeklyGoal, 0, 5000, fallback.weeklyGoal),
    karmaEnabled: typeof raw.karmaEnabled === 'boolean' ? raw.karmaEnabled : fallback.karmaEnabled,
    karmaPoints: clampNumber(raw.karmaPoints, 0, 10000000, fallback.karmaPoints),
    karmaHistory,
    daysOff,
    vacationMode: typeof raw.vacationMode === 'boolean' ? raw.vacationMode : fallback.vacationMode,
    celebrationsEnabled:
      typeof raw.celebrationsEnabled === 'boolean'
        ? raw.celebrationsEnabled
        : fallback.celebrationsEnabled,
    soundEnabled: typeof raw.soundEnabled === 'boolean' ? raw.soundEnabled : fallback.soundEnabled,
    hapticsEnabled:
      typeof raw.hapticsEnabled === 'boolean' ? raw.hapticsEnabled : fallback.hapticsEnabled,
    currentDailyStreak: clampNumber(raw.currentDailyStreak, 0, 100000, fallback.currentDailyStreak),
    longestDailyStreak: clampNumber(raw.longestDailyStreak, 0, 100000, fallback.longestDailyStreak),
    currentWeeklyStreak: clampNumber(
      raw.currentWeeklyStreak,
      0,
      20000,
      fallback.currentWeeklyStreak
    ),
    longestWeeklyStreak: clampNumber(
      raw.longestWeeklyStreak,
      0,
      20000,
      fallback.longestWeeklyStreak
    ),
    theme,
    googleDrive: sanitizeGoogleDriveSettings(raw.googleDrive, preserveClientId),
    viewPrefs: isPlainRecord(raw.viewPrefs) ? sanitizeViewPrefs(raw.viewPrefs) : fallback.viewPrefs,
    joinedAt: sanitizeTimestamp(raw.joinedAt, fallback.joinedAt),
  };

  if (lastOverduePenaltyDate) {
    settings.lastOverduePenaltyDate = lastOverduePenaltyDate;
  }
  if (vacationStartedAt) {
    settings.vacationStartedAt = vacationStartedAt;
  }

  return settings;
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

export function sanitizeWorkspaceImport(raw: unknown, preserveClientId = false): WorkspaceData {
  if (!isPlainRecord(raw)) {
    throw new Error('El archivo no contiene un respaldo válido de Tasks Done.');
  }
  if (!Array.isArray(raw.projects) || !Array.isArray(raw.tasks)) {
    throw new Error('El respaldo debe contener las listas de proyectos y tareas.');
  }

  const nowIso = new Date().toISOString();
  const seed = createSeedData();

  const projectsRaw = raw.projects
    .slice(0, 200)
    .map((p) => sanitizeProject(p, nowIso))
    .filter((p): p is Project => p !== null);

  const projects = projectsRaw.length > 0 ? projectsRaw : seed.projects;
  if (!projects.some((p) => p.isInbox || p.id === 'inbox')) {
    const seedInbox = seed.projects.find((p) => p.isInbox);
    if (seedInbox) projects.unshift(seedInbox);
  }

  const sections = Array.isArray(raw.sections)
    ? raw.sections
        .slice(0, 500)
        .map((s) => sanitizeSection(s, nowIso))
        .filter((s): s is Section => s !== null)
    : [];

  const tasks = raw.tasks
    .slice(0, 5000)
    .map((t) => sanitizeTask(t, nowIso))
    .filter((t): t is Task => t !== null);

  const labels = Array.isArray(raw.labels)
    ? raw.labels
        .slice(0, 200)
        .map((l) => sanitizeLabel(l))
        .filter((l): l is Label => l !== null)
    : [];

  const filters = Array.isArray(raw.filters)
    ? raw.filters
        .slice(0, 100)
        .map((f) => sanitizeFilter(f))
        .filter((f): f is CustomFilter => f !== null)
    : [];

  const activity = Array.isArray(raw.activity)
    ? raw.activity
        .slice(0, 400)
        .map((a) => sanitizeActivity(a, nowIso))
        .filter((a): a is ActivityEvent => a !== null)
    : [];

  const parsedCompletions = Array.isArray(raw.completions)
    ? raw.completions
        .slice(-2000)
        .map((c) => sanitizeCompletion(c, nowIso))
        .filter((c): c is CompletionRecord => c !== null)
    : [];

  const settings = sanitizeSettings(raw.settings, seed.settings, preserveClientId);

  return {
    projects,
    sections,
    tasks,
    labels,
    filters,
    activity,
    completions: backfillCompletions(tasks, parsedCompletions),
    settings,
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
    return sanitizeWorkspaceImport(parsed, true);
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

export type CloudBatchOp =
  | { type: 'set'; col: CollectionKey; item: { id: string } }
  | { type: 'delete'; col: CollectionKey; id: string };

export async function cloudBatchWrite(uid: string, ops: CloudBatchOp[]): Promise<void> {
  if (ops.length === 0) return;
  const db = getDbOrNull();
  if (!db) return;
  try {
    for (let i = 0; i < ops.length; i += 400) {
      const batch = writeBatch(db);
      for (const op of ops.slice(i, i + 400)) {
        if (op.type === 'set') {
          batch.set(doc(db, 'users', uid, op.col, op.item.id), stripUndefined(op.item));
        } else {
          batch.delete(doc(db, 'users', uid, op.col, op.id));
        }
      }
      await batch.commit();
    }
  } catch (err) {
    if (isPermissionError(err)) {
      handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
    }
    throw err;
  }
}

function sanitizeTaskFromCloud(raw: Task): Task {
  const nowIso = new Date().toISOString();
  const attachments = Array.isArray(raw.attachments)
    ? raw.attachments
        .slice(0, 50)
        .map((a, i) => sanitizeAttachment(a, nowIso, i))
        .filter((a): a is DriveAttachment => a !== null)
    : [];
  const comments = Array.isArray(raw.comments)
    ? raw.comments
        .slice(0, 200)
        .map((c, i) => sanitizeComment(c, nowIso, i))
        .filter((c): c is TaskComment => c !== null)
    : [];
  return { ...raw, attachments, comments };
}

function sanitizeColoredFromCloud<T extends { color: string }>(raw: T): T {
  return { ...raw, color: sanitizeHexColor(raw.color) };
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
        getDocs(
          query(collection(db, 'users', uid, 'activity'), orderBy('timestamp', 'desc'), limit(400))
        ),
        getDocs(
          query(
            collection(db, 'users', uid, 'completions'),
            orderBy('completedAt', 'desc'),
            limit(2000)
          )
        ),
        getDoc(doc(db, 'users', uid, 'settings', 'profile')),
      ]);

    if (
      projSnap.empty &&
      secSnap.empty &&
      taskSnap.empty &&
      lblSnap.empty &&
      fltSnap.empty &&
      actSnap.empty &&
      cmpSnap.empty &&
      !setSnap.exists()
    ) {
      return null;
    }

    const seed = createSeedData();
    const tasks = taskSnap.docs
      .map((d) => sanitizeTaskFromCloud(d.data() as Task))
      .sort((a, b) => a.order - b.order);
    const completions = cmpSnap.docs.map((d) => d.data() as CompletionRecord);

    return {
      projects: projSnap.docs
        .map((d) => sanitizeColoredFromCloud(d.data() as Project))
        .sort((a, b) => a.order - b.order),
      sections: secSnap.docs.map((d) => d.data() as Section).sort((a, b) => a.order - b.order),
      tasks,
      labels: lblSnap.docs
        .map((d) => sanitizeColoredFromCloud(d.data() as Label))
        .sort((a, b) => a.order - b.order),
      filters: fltSnap.docs
        .map((d) => sanitizeColoredFromCloud(d.data() as CustomFilter))
        .sort((a, b) => a.order - b.order),
      activity: actSnap.docs
        .map((d) => d.data() as ActivityEvent)
        .sort((a, b) => b.timestamp.localeCompare(a.timestamp)),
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
 * Para proyectos/secciones/etiquetas/filtros/ajustes sin `updatedAt`, la nube prevalece en
 * colisiones de ID; las entidades exclusivas locales se preservan y Karma/historial se alinean.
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

  const useLocalKarma = local.settings.karmaPoints >= cloud.settings.karmaPoints;
  const karmaByDate = new Map<string, KarmaDayPoint>();
  const secondaryHistory = useLocalKarma
    ? cloud.settings.karmaHistory
    : local.settings.karmaHistory;
  const primaryHistory = useLocalKarma
    ? local.settings.karmaHistory
    : cloud.settings.karmaHistory;
  for (const pt of secondaryHistory) karmaByDate.set(pt.date, pt);
  for (const pt of primaryHistory) karmaByDate.set(pt.date, pt);
  const mergedKarmaHistory = Array.from(karmaByDate.values())
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-30);

  return {
    projects: mergeById(local.projects, cloud.projects),
    sections: mergeById(local.sections, cloud.sections),
    tasks: Array.from(taskMap.values()),
    labels: mergeById(local.labels, cloud.labels),
    filters: mergeById(local.filters, cloud.filters),
    activity: mergeById(local.activity, cloud.activity)
      .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
      .slice(0, 400),
    completions: mergeById(local.completions, cloud.completions),
    settings: {
      ...cloud.settings,
      karmaPoints: useLocalKarma ? local.settings.karmaPoints : cloud.settings.karmaPoints,
      karmaHistory: mergedKarmaHistory,
      longestDailyStreak: Math.max(
        local.settings.longestDailyStreak,
        cloud.settings.longestDailyStreak
      ),
      longestWeeklyStreak: Math.max(
        local.settings.longestWeeklyStreak,
        cloud.settings.longestWeeklyStreak
      ),
    },
  };
}

function hasImmutableConflict(
  col: CollectionKey,
  remote: Record<string, unknown>,
  incoming: Record<string, unknown>
): boolean {
  if (col === 'projects' || col === 'sections' || col === 'tasks') {
    return (
      typeof incoming.createdAt === 'string' &&
      typeof remote.createdAt === 'string' &&
      remote.createdAt !== incoming.createdAt
    );
  }
  if (col === 'activity') {
    return (
      remote.type !== incoming.type ||
      remote.taskId !== incoming.taskId ||
      remote.taskTitle !== incoming.taskTitle ||
      remote.projectId !== incoming.projectId ||
      remote.projectName !== incoming.projectName ||
      (remote.details ?? null) !== (incoming.details ?? null) ||
      remote.timestamp !== incoming.timestamp
    );
  }
  if (col === 'completions') {
    return (
      remote.taskId !== incoming.taskId ||
      remote.projectId !== incoming.projectId ||
      remote.completedAt !== incoming.completedAt ||
      remote.karmaDelta !== incoming.karmaDelta ||
      remote.isRecurring !== incoming.isRecurring
    );
  }
  return false;
}

/**
 * Sube un WorkspaceData completo a Firestore validado previamente.
 * Cuando `replaceAll = true`, primero escribe los documentos nuevos/actualizados y solo al final
 * elimina los huérfanos para evitar pérdida de datos ante errores de red o reglas.
 */
export async function cloudUploadFullWorkspace(
  uid: string,
  data: WorkspaceData,
  replaceAll = false
): Promise<void> {
  const db = getDbOrNull();
  if (!db) return;

  // Validar/normalizar todo el payload antes de emitir cualquier operación en Firestore
  const clean = sanitizeWorkspaceImport(data, true);

  const collections: Array<{ col: CollectionKey; items: Array<{ id: string }> }> = [
    { col: 'projects', items: clean.projects },
    { col: 'sections', items: clean.sections },
    { col: 'tasks', items: clean.tasks },
    { col: 'labels', items: clean.labels },
    { col: 'filters', items: clean.filters },
    { col: 'activity', items: clean.activity.slice(0, 400) },
    { col: 'completions', items: clean.completions.slice(-2000) },
  ];

  try {
    const recreateDeleteOps: Array<{ col: CollectionKey; id: string }> = [];
    const orphanDeleteOps: Array<{ col: CollectionKey; id: string }> = [];

    if (replaceAll) {
      for (const entry of collections) {
        const incomingById = new Map(entry.items.map((x) => [x.id, x]));
        const snap = await getDocs(collection(db, 'users', uid, entry.col));
        snap.docs.forEach((d) => {
          const incoming = incomingById.get(d.id);
          if (!incoming) {
            orphanDeleteOps.push({ col: entry.col, id: d.id });
          } else if (
            hasImmutableConflict(
              entry.col,
              (d.data() ?? {}) as Record<string, unknown>,
              incoming as unknown as Record<string, unknown>
            )
          ) {
            recreateDeleteOps.push({ col: entry.col, id: d.id });
          }
        });
      }
    }

    // 1. Solo eliminar antes los documentos con colisión de ID cuyos campos inmutables cambiaron
    for (let i = 0; i < recreateDeleteOps.length; i += 400) {
      const batch = writeBatch(db);
      for (const op of recreateDeleteOps.slice(i, i + 400)) {
        batch.delete(doc(db, 'users', uid, op.col, op.id));
      }
      await batch.commit();
    }

    // 2. Escribir todos los documentos entrantes antes de borrar huérfanos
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

    // 3. Guardar settings/profile respetando la inmutabilidad de joinedAt
    const settingsRef = doc(db, 'users', uid, 'settings', 'profile');
    const existingSettingsSnap = await getDoc(settingsRef);
    let settingsToSave = clean.settings;
    if (existingSettingsSnap.exists()) {
      const remoteJoinedAt = existingSettingsSnap.data()?.joinedAt;
      if (typeof remoteJoinedAt === 'string' && remoteJoinedAt !== clean.settings.joinedAt) {
        if (replaceAll) {
          await deleteDoc(settingsRef);
        } else {
          settingsToSave = { ...clean.settings, joinedAt: remoteJoinedAt };
        }
      }
    }
    await cloudSaveSettings(uid, settingsToSave);

    // 4. Eliminar huérfanos únicamente cuando toda la escritura previa tuvo éxito
    for (let i = 0; i < orphanDeleteOps.length; i += 400) {
      const batch = writeBatch(db);
      for (const op of orphanDeleteOps.slice(i, i + 400)) {
        batch.delete(doc(db, 'users', uid, op.col, op.id));
      }
      await batch.commit();
    }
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

  const defaultSettings = createSeedData().settings;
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
        const projects = snap.docs
          .map((d) => sanitizeColoredFromCloud(d.data() as Project))
          .sort((a, b) => a.order - b.order);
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
        const tasks = snap.docs
          .map((d) => sanitizeTaskFromCloud(d.data() as Task))
          .sort((a, b) => a.order - b.order);
        handlers.onUpdate({ tasks });
      },
      (err) => reportError(OperationType.LIST, `users/${uid}/tasks`, err)
    )
  );

  unsubs.push(
    onSnapshot(
      collection(db, 'users', uid, 'labels'),
      (snap) => {
        const labels = snap.docs
          .map((d) => sanitizeColoredFromCloud(d.data() as Label))
          .sort((a, b) => a.order - b.order);
        handlers.onUpdate({ labels });
      },
      (err) => reportError(OperationType.LIST, `users/${uid}/labels`, err)
    )
  );

  unsubs.push(
    onSnapshot(
      collection(db, 'users', uid, 'filters'),
      (snap) => {
        const filters = snap.docs
          .map((d) => sanitizeColoredFromCloud(d.data() as CustomFilter))
          .sort((a, b) => a.order - b.order);
        handlers.onUpdate({ filters });
      },
      (err) => reportError(OperationType.LIST, `users/${uid}/filters`, err)
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'users', uid, 'activity'), orderBy('timestamp', 'desc'), limit(400)),
      (snap) => {
        const activity = snap.docs
          .map((d) => d.data() as ActivityEvent)
          .sort((a, b) => b.timestamp.localeCompare(a.timestamp));
        handlers.onUpdate({ activity });
      },
      (err) => reportError(OperationType.LIST, `users/${uid}/activity`, err)
    )
  );

  unsubs.push(
    onSnapshot(
      query(
        collection(db, 'users', uid, 'completions'),
        orderBy('completedAt', 'desc'),
        limit(2000)
      ),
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
          handlers.onUpdate({
            settings: { ...defaultSettings, ...(snap.data() as Partial<UserSettings>) },
          });
        }
      },
      (err) => reportError(OperationType.GET, `users/${uid}/settings/profile`, err)
    )
  );

  return () => {
    unsubs.forEach((fn) => fn());
  };
}

export async function deleteAllCloudUserData(uid: string): Promise<void> {
  const db = getDbOrNull();
  if (!db) return;

  const colKeys: CollectionKey[] = [
    'projects',
    'sections',
    'tasks',
    'labels',
    'filters',
    'activity',
    'completions',
  ];

  try {
    const deleteRefs: Array<ReturnType<typeof doc>> = [];
    for (const col of colKeys) {
      const snap = await getDocs(collection(db, 'users', uid, col));
      snap.docs.forEach((d) => {
        deleteRefs.push(doc(db, 'users', uid, col, d.id));
      });
    }
    deleteRefs.push(doc(db, 'users', uid, 'settings', 'profile'));

    for (let i = 0; i < deleteRefs.length; i += 400) {
      const batch = writeBatch(db);
      for (const ref of deleteRefs.slice(i, i + 400)) {
        batch.delete(ref);
      }
      await batch.commit();
    }
  } catch (err) {
    if (isPermissionError(err)) {
      handleFirestoreError(err, OperationType.DELETE, `users/${uid}`);
    }
    throw err;
  }
}
