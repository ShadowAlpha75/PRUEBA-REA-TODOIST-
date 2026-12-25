export type Priority = 1 | 2 | 3 | 4;

export type ViewLayout = 'list' | 'board' | 'calendar';

export type SortBy = 'manual' | 'name' | 'date' | 'deadline' | 'priority' | 'createdAt';

export type GroupBy = 'default' | 'date' | 'priority' | 'project' | 'label';

export type RecurrenceFrequency = 'daily' | 'workdays' | 'weekends' | 'weekly' | 'monthly';

export interface RecurrenceRule {
  frequency: RecurrenceFrequency;
  interval: number;
  /** 0=domingo, 1=lunes, ..., 6=sábado (solo para weekly con día específico) */
  weekday?: number;
  /** 1..31 para evitar deriva en recurrencias mensuales (ej. 31 ene -> 28 feb -> 31 mar) */
  dayOfMonth?: number;
  label: string;
}

export type DriveFileKind =
  | 'doc'
  | 'sheet'
  | 'slide'
  | 'form'
  | 'pdf'
  | 'folder'
  | 'file';

export interface DriveAttachment {
  id: string;
  name: string;
  url: string;
  kind: DriveFileKind;
  driveFileId?: string;
  addedAt: string;
}

export interface TaskComment {
  id: string;
  author: string;
  text: string;
  createdAt: string;
}

export interface Reminder {
  id: string;
  /** YYYY-MM-DD */
  date: string;
  /** HH:mm */
  time: string;
  notified?: boolean;
}

export interface Task {
  id: string;
  title: string;
  description: string;
  projectId: string;
  sectionId: string | null;
  /** Subtarea si no es null */
  parentId: string | null;
  priority: Priority;
  /** YYYY-MM-DD en zona horaria local */
  dueDate: string | null;
  /** HH:mm (24h) */
  dueTime: string | null;
  durationMinutes: number | null;
  recurrence: RecurrenceRule | null;
  /** Plazo límite independiente (YYYY-MM-DD) */
  deadline: string | null;
  labelIds: string[];
  reminders: Reminder[];
  attachments: DriveAttachment[];
  comments: TaskComment[];
  completed: boolean;
  completedAt: string | null;
  order: number;
  createdAt: string;
  updatedAt: string;
}

export interface CompletionRecord {
  id: string;
  taskId: string;
  projectId: string;
  completedAt: string;
  karmaDelta: number;
  isRecurring: boolean;
}

export interface Section {
  id: string;
  projectId: string;
  name: string;
  order: number;
  collapsed: boolean;
  createdAt: string;
}

export interface Project {
  id: string;
  name: string;
  color: string;
  icon: string;
  parentId: string | null;
  isFavorite: boolean;
  isInbox: boolean;
  viewLayout: ViewLayout;
  sortBy: SortBy;
  groupBy: GroupBy;
  showCompleted: boolean;
  order: number;
  archived: boolean;
  createdAt: string;
}

export interface Label {
  id: string;
  name: string;
  color: string;
  isFavorite: boolean;
  order: number;
}

export interface CustomFilter {
  id: string;
  name: string;
  query: string;
  description: string;
  color: string;
  isFavorite: boolean;
  order: number;
}

export type ActivityEventType =
  | 'task_added'
  | 'task_edited'
  | 'task_completed'
  | 'task_uncompleted'
  | 'task_deleted'
  | 'comment_added'
  | 'comment_deleted';

export interface ActivityEvent {
  id: string;
  type: ActivityEventType;
  taskId: string;
  taskTitle: string;
  projectId: string;
  projectName: string;
  details?: string;
  timestamp: string;
}

export interface KarmaDayPoint {
  /** YYYY-MM-DD */
  date: string;
  points: number;
  added: number;
  completed: number;
  advanced: number;
  goalReached: boolean;
}

export interface GoogleDriveSettings {
  clientId?: string;
  folderId?: string;
  backupFileId?: string;
  lastSyncAt?: string;
  lastSyncEmail?: string;
  autoBackup: boolean;
}

export interface ViewPreference {
  viewLayout: ViewLayout;
  sortBy: SortBy;
  groupBy: GroupBy;
  showCompleted: boolean;
}

export type ThemeMode = 'light' | 'dark' | 'system';

export interface UserSettings {
  displayName: string;
  dailyGoal: number;
  weeklyGoal: number;
  karmaEnabled: boolean;
  karmaPoints: number;
  karmaHistory: KarmaDayPoint[];
  /** 0=domingo, 6=sábado */
  daysOff: number[];
  vacationMode: boolean;
  /** YYYY-MM-DD local date when vacation mode was enabled */
  vacationStartedAt?: string;
  celebrationsEnabled: boolean;
  soundEnabled: boolean;
  hapticsEnabled: boolean;
  lastOverduePenaltyDate?: string;
  currentDailyStreak: number;
  longestDailyStreak: number;
  currentWeeklyStreak: number;
  longestWeeklyStreak: number;
  theme: ThemeMode;
  googleDrive: GoogleDriveSettings;
  viewPrefs: Record<string, ViewPreference>;
  joinedAt: string;
}

export interface WorkspaceData {
  projects: Project[];
  sections: Section[];
  tasks: Task[];
  labels: Label[];
  filters: CustomFilter[];
  activity: ActivityEvent[];
  completions: CompletionRecord[];
  settings: UserSettings;
}

export type NavTarget =
  | { kind: 'inbox' }
  | { kind: 'today' }
  | { kind: 'upcoming' }
  | { kind: 'project'; projectId: string }
  | { kind: 'filters-hub' }
  | { kind: 'filter'; filterId: string }
  | { kind: 'label'; labelId: string }
  | { kind: 'reports'; tab?: 'productivity' | 'karma' | 'activity' }
  | { kind: 'drive' };

export const PROJECT_COLORS: { name: string; hex: string; darkHex: string }[] = [
  { name: 'Azul cobalto', hex: '#1d4ed8', darkHex: '#93c5fd' },
  { name: 'Azul cielo', hex: '#0284c7', darkHex: '#7dd3fc' },
  { name: 'Cian', hex: '#0e7490', darkHex: '#67e8f9' },
  { name: 'Verde esmeralda', hex: '#047857', darkHex: '#6ee7b7' },
  { name: 'Verde', hex: '#15803d', darkHex: '#86efac' },
  { name: 'Verde oliva', hex: '#65a30d', darkHex: '#bef264' },
  { name: 'Ámbar', hex: '#b45309', darkHex: '#fcd34d' },
  { name: 'Naranja', hex: '#c2410c', darkHex: '#fdba74' },
  { name: 'Rojo señal', hex: '#c9382e', darkHex: '#fca5a5' },
  { name: 'Rosa intenso', hex: '#be123c', darkHex: '#fda4af' },
  { name: 'Magenta', hex: '#a21caf', darkHex: '#f0abfc' },
  { name: 'Índigo', hex: '#4338ca', darkHex: '#a5b4fc' },
  { name: 'Azul pizarra', hex: '#334155', darkHex: '#cbd5e1' },
  { name: 'Grafito', hex: '#52525b', darkHex: '#d4d4d8' },
  { name: 'Piedra', hex: '#57534e', darkHex: '#d6d3d1' },
  { name: 'Turquesa', hex: '#0f766e', darkHex: '#5eead4' },
  { name: 'Bronce', hex: '#854d0e', darkHex: '#fde047' },
  { name: 'Carbón', hex: '#3f3f46', darkHex: '#d4d4d8' },
];

const DARK_ACCENT_MAP = new Map<string, string>(
  PROJECT_COLORS.map((c) => [c.hex.toLowerCase(), c.darkHex])
);

function parseHexRgb(hex: string): [number, number, number] | null {
  const m = /^#([0-9a-fA-F]{6})$/.exec(hex.trim());
  if (!m) return null;
  const v = m[1];
  return [
    parseInt(v.slice(0, 2), 16),
    parseInt(v.slice(2, 4), 16),
    parseInt(v.slice(4, 6), 16),
  ];
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/**
 * Devuelve un color hex con contraste WCAG AA (>= 4.5:1) sobre la superficie activa.
 */
export function getReadableAccentColor(hex: string, resolvedTheme: 'light' | 'dark'): string {
  if (resolvedTheme !== 'dark') return hex;
  const key = hex.trim().toLowerCase();
  const mapped = DARK_ACCENT_MAP.get(key);
  if (mapped) return mapped;
  const rgb = parseHexRgb(hex);
  if (!rgb) return hex;
  // Aclarar colores personalizados oscuros hasta superar ~0.35 de luminancia relativa
  let [r, g, b] = rgb;
  for (let i = 0; i < 8 && relativeLuminance([r, g, b]) < 0.36; i++) {
    r = Math.round(r + (255 - r) * 0.28);
    g = Math.round(g + (255 - g) * 0.28);
    b = Math.round(b + (255 - b) * 0.28);
  }
  const toHex = (n: number) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export const PRIORITY_META: Record<
  Priority,
  { label: string; short: string; color: string; bg: string }
> = {
  1: { label: 'Prioridad 1 (Urgente)', short: 'P1', color: 'var(--p1)', bg: 'var(--danger-soft)' },
  2: { label: 'Prioridad 2 (Alta)', short: 'P2', color: 'var(--p2)', bg: 'var(--warning-soft)' },
  3: { label: 'Prioridad 3 (Media)', short: 'P3', color: 'var(--p3)', bg: 'var(--info-soft)' },
  4: { label: 'Prioridad 4 (Normal)', short: 'P4', color: 'var(--p4)', bg: 'var(--bg-surface-muted)' },
};
