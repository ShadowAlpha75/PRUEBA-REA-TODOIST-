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
  celebrationsEnabled: boolean;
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

export const PROJECT_COLORS: { name: string; hex: string }[] = [
  { name: 'Rojo baya', hex: '#B8256F' },
  { name: 'Rojo bermellón', hex: '#D1453B' },
  { name: 'Naranja', hex: '#EB8909' },
  { name: 'Amarillo ocre', hex: '#CF9700' },
  { name: 'Verde oliva', hex: '#AFB83B' },
  { name: 'Verde lima', hex: '#7ECC49' },
  { name: 'Verde', hex: '#299438' },
  { name: 'Verde menta', hex: '#6ACCBC' },
  { name: 'Verde azulado', hex: '#158FAD' },
  { name: 'Azul cielo', hex: '#14AAF5' },
  { name: 'Azul claro', hex: '#96C3EB' },
  { name: 'Azul', hex: '#246FE0' },
  { name: 'Uva', hex: '#6E56CF' },
  { name: 'Ciruela', hex: '#884DFF' },
  { name: 'Lavanda', hex: '#AF38EB' },
  { name: 'Magenta', hex: '#E05194' },
  { name: 'Salmón', hex: '#FF8D85' },
  { name: 'Grafito', hex: '#808080' },
];

export const PRIORITY_META: Record<
  Priority,
  { label: string; short: string; color: string; bg: string }
> = {
  1: { label: 'Prioridad 1 (Urgente)', short: 'P1', color: '#D1453B', bg: 'rgba(209, 69, 59, 0.12)' },
  2: { label: 'Prioridad 2 (Alta)', short: 'P2', color: '#EB8909', bg: 'rgba(235, 137, 9, 0.12)' },
  3: { label: 'Prioridad 3 (Media)', short: 'P3', color: '#246FE0', bg: 'rgba(36, 111, 224, 0.12)' },
  4: { label: 'Prioridad 4 (Normal)', short: 'P4', color: '#808080', bg: 'rgba(128, 128, 128, 0.1)' },
};
