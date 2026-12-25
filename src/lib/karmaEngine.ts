import type {
  ActivityEvent,
  CompletionRecord,
  KarmaDayPoint,
  UserSettings,
  WorkspaceData,
} from '../types/models';
import {
  addDays,
  diffCalendarDays,
  getDayOfWeek,
  getTodayStr,
  parseLocalDate,
  startOfWeekMonday,
  toLocalDateFromIso,
  WEEKDAYS_SHORT_ES,
} from './dateUtils';
import { getActiveProjectIds } from './projectUtils';

export interface KarmaLevelDef {
  level: string;
  minPoints: number;
  maxPoints: number | null;
  color: string;
  darkColor: string;
}

export const KARMA_LEVELS: KarmaLevelDef[] = [
  { level: 'Principiante', minPoints: 0, maxPoints: 499, color: '#64748b', darkColor: '#cbd5e1' },
  { level: 'Novato', minPoints: 500, maxPoints: 2499, color: '#047857', darkColor: '#34d399' },
  { level: 'Intermedio', minPoints: 2500, maxPoints: 4999, color: '#0e7490', darkColor: '#38bdf8' },
  { level: 'Profesional', minPoints: 5000, maxPoints: 7499, color: '#1d4ed8', darkColor: '#93c5fd' },
  { level: 'Experto', minPoints: 7500, maxPoints: 9999, color: '#b45309', darkColor: '#fbbf24' },
  { level: 'Maestro', minPoints: 10000, maxPoints: 19999, color: '#c9382e', darkColor: '#fca5a5' },
  { level: 'Gran Maestro', minPoints: 20000, maxPoints: 49999, color: '#be123c', darkColor: '#fda4af' },
  { level: 'Iluminado', minPoints: 50000, maxPoints: null, color: '#854d0e', darkColor: '#fde047' },
];

export function getKarmaLevelColor(
  level: KarmaLevelDef,
  resolvedTheme: 'light' | 'dark'
): string {
  return resolvedTheme === 'dark' ? level.darkColor : level.color;
}

export interface KarmaLevelInfo {
  current: KarmaLevelDef;
  next: KarmaLevelDef | null;
  progressPercent: number;
  pointsToNext: number;
}

export function clampGoal(raw: unknown, max: number): number {
  const n = Math.round(Number(raw));
  return Number.isFinite(n) ? Math.max(0, Math.min(max, n)) : 0;
}

export function getKarmaLevelInfo(points: number): KarmaLevelInfo {
  const safePts = Math.max(0, points);
  let idx = 0;
  for (let i = 0; i < KARMA_LEVELS.length; i++) {
    if (safePts >= KARMA_LEVELS[i].minPoints) idx = i;
  }
  const current = KARMA_LEVELS[idx];
  const next = KARMA_LEVELS[idx + 1] ?? null;
  if (!next) {
    return { current, next: null, progressPercent: 100, pointsToNext: 0 };
  }
  const span = next.minPoints - current.minPoints;
  const done = safePts - current.minPoints;
  return {
    current,
    next,
    progressPercent: Math.min(100, Math.max(0, Math.round((done / span) * 100))),
    pointsToNext: Math.max(0, next.minPoints - safePts),
  };
}

export interface ProjectBarSegment {
  projectId: string;
  projectName: string;
  color: string;
  count: number;
}

export interface PeriodBarData {
  key: string;
  label: string;
  total: number;
  segments: ProjectBarSegment[];
  isTodayOrCurrent: boolean;
}

export interface ProductivityStats {
  totalCompleted: number;
  completedToday: number;
  completedThisWeek: number;
  dailyGoal: number;
  weeklyGoal: number;
  dailyGoalMet: boolean;
  weeklyGoalMet: boolean;
  last7Days: PeriodBarData[];
  last4Weeks: PeriodBarData[];
  currentDailyStreak: number;
  longestDailyStreak: number;
  currentWeeklyStreak: number;
  longestWeeklyStreak: number;
  overduePenaltyCount: number;
  karmaTrend: KarmaDayPoint[];
}

export function computeCompletionKarmaDelta(usedAdvancedFeature: boolean): number {
  return 6 + (usedAdvancedFeature ? 2 : 0);
}

export function isKarmaProtectedDay(settings: UserSettings, now: Date = new Date()): boolean {
  return !settings.karmaEnabled || settings.vacationMode || settings.daysOff.includes(now.getDay());
}

export function computeEffectiveCompletionKarmaDelta(
  settings: UserSettings,
  usedAdvancedFeature: boolean,
  now: Date = new Date()
): number {
  if (isKarmaProtectedDay(settings, now)) return 0;
  return computeCompletionKarmaDelta(usedAdvancedFeature);
}

/**
 * Fuente unificada de completaciones: incluye tareas completadas normales y
 * ocurrencias registradas de tareas recurrentes.
 */
function getEffectiveCompletions(data: WorkspaceData): CompletionRecord[] {
  if (Array.isArray(data.completions) && data.completions.length > 0) {
    return data.completions;
  }
  return data.tasks
    .filter((t) => t.completed && t.completedAt)
    .map((t) => ({
      id: `fallback_${t.id}`,
      taskId: t.id,
      projectId: t.projectId,
      completedAt: t.completedAt!,
      karmaDelta: 6,
      isRecurring: Boolean(t.recurrence),
    }));
}

function buildSegments(
  items: CompletionRecord[],
  projects: WorkspaceData['projects']
): ProjectBarSegment[] {
  const counts = new Map<string, number>();
  for (const c of items) {
    counts.set(c.projectId, (counts.get(c.projectId) ?? 0) + 1);
  }
  const out: ProjectBarSegment[] = [];
  counts.forEach((count, projectId) => {
    const p = projects.find((pr) => pr.id === projectId);
    out.push({
      projectId,
      projectName: p?.name ?? 'Otros',
      color: p?.color ?? '#64748b',
      count,
    });
  });
  return out.sort((a, b) => b.count - a.count);
}

export function computeProductivityStats(
  data: WorkspaceData,
  now: Date = new Date()
): ProductivityStats {
  const today = getTodayStr(now);
  const activeProjectIds = getActiveProjectIds(data.projects);
  const completions = getEffectiveCompletions(data);

  const byDay = new Map<string, CompletionRecord[]>();
  for (const c of completions) {
    const dayKey = toLocalDateFromIso(c.completedAt);
    const arr = byDay.get(dayKey) ?? [];
    arr.push(c);
    byDay.set(dayKey, arr);
  }

  const completedToday = (byDay.get(today) ?? []).length;

  const last7Days: PeriodBarData[] = [];
  for (let i = 6; i >= 0; i--) {
    const dateKey = addDays(today, -i);
    const list = byDay.get(dateKey) ?? [];
    const wd = WEEKDAYS_SHORT_ES[parseLocalDate(dateKey).getDay()];
    last7Days.push({
      key: dateKey,
      label: i === 0 ? 'Hoy' : wd.charAt(0).toUpperCase() + wd.slice(1),
      total: list.length,
      segments: buildSegments(list, data.projects),
      isTodayOrCurrent: i === 0,
    });
  }

  const thisMonday = startOfWeekMonday(today);
  const last4Weeks: PeriodBarData[] = [];
  for (let w = 3; w >= 0; w--) {
    const weekStart = addDays(thisMonday, -w * 7);
    const weekEnd = addDays(weekStart, 6);
    const weekItems = completions.filter((c) => {
      const dStr = toLocalDateFromIso(c.completedAt);
      return dStr >= weekStart && dStr <= weekEnd;
    });
    last4Weeks.push({
      key: weekStart,
      label: w === 0 ? 'Actual' : `Sem -${w}`,
      total: weekItems.length,
      segments: buildSegments(weekItems, data.projects),
      isTodayOrCurrent: w === 0,
    });
  }

  const completedThisWeek = last4Weeks[last4Weeks.length - 1]?.total ?? 0;

  const overduePenaltyCount = data.tasks.filter((t) => {
    if (t.completed || !t.dueDate || !activeProjectIds.has(t.projectId)) return false;
    return diffCalendarDays(t.dueDate, today) >= 5;
  }).length;

  const { dailyGoal, weeklyGoal, daysOff, vacationMode, vacationStartedAt } = data.settings;
  const dailyGoalMet = dailyGoal === 0 || completedToday >= dailyGoal;
  const weeklyGoalMet = weeklyGoal === 0 || completedThisWeek >= weeklyGoal;

  // Racha diaria real respetando días libres y fecha de inicio de vacaciones
  let currentDailyStreak = 0;
  if (dailyGoal > 0) {
    let cursor = today;
    for (let i = 0; i < 90; i++) {
      const dow = getDayOfWeek(cursor);
      const count = (byDay.get(cursor) ?? []).length;
      if (count >= dailyGoal) {
        currentDailyStreak++;
      } else {
        const protectedVacationDay =
          vacationMode && (!vacationStartedAt || cursor >= vacationStartedAt);
        if (protectedVacationDay || daysOff.includes(dow)) {
          cursor = addDays(cursor, -1);
          continue;
        }
        if (i > 0) {
          break;
        }
      }
      cursor = addDays(cursor, -1);
    }
  }
  const longestDailyStreak = Math.max(currentDailyStreak, data.settings.longestDailyStreak);

  // Racha semanal real sobre semanas consecutivas (lunes a domingo)
  let currentWeeklyStreak = 0;
  if (weeklyGoal > 0) {
    for (let w = 0; w < 26; w++) {
      const weekStart = addDays(thisMonday, -w * 7);
      const weekEnd = addDays(weekStart, 6);
      const count = completions.filter((c) => {
        const dStr = toLocalDateFromIso(c.completedAt);
        return dStr >= weekStart && dStr <= weekEnd;
      }).length;
      if (count >= weeklyGoal) {
        currentWeeklyStreak++;
      } else if (w === 0) {
        continue;
      } else if (vacationMode && (!vacationStartedAt || weekEnd >= vacationStartedAt)) {
        continue;
      } else {
        break;
      }
    }
  }
  const longestWeeklyStreak = Math.max(currentWeeklyStreak, data.settings.longestWeeklyStreak);

  // Tendencia Karma: inicializar con el último punto histórico <= today - 6d (NO el de hoy)
  const startKey = addDays(today, -6);
  const sortedHistory = [...data.settings.karmaHistory].sort((a, b) => a.date.localeCompare(b.date));
  const karmaByDay = new Map<string, KarmaDayPoint>();
  for (const pt of sortedHistory) {
    karmaByDay.set(pt.date, pt);
  }
  const priorPoint = [...sortedHistory].reverse().find((p) => p.date <= startKey);
  let runningPts = priorPoint
    ? priorPoint.points
    : sortedHistory[0]?.points ?? data.settings.karmaPoints;

  const karmaTrend: KarmaDayPoint[] = [];
  for (let i = 6; i >= 0; i--) {
    const dk = addDays(today, -i);
    const existing = karmaByDay.get(dk);
    const dayCount = (byDay.get(dk) ?? []).length;
    if (existing) {
      runningPts = existing.points;
      karmaTrend.push({
        ...existing,
        completed: Math.max(existing.completed, dayCount),
        goalReached: dailyGoal > 0 && dayCount >= dailyGoal,
      });
    } else {
      karmaTrend.push({
        date: dk,
        points: runningPts,
        added: 0,
        completed: dayCount,
        advanced: 0,
        goalReached: dailyGoal > 0 && dayCount >= dailyGoal,
      });
    }
  }

  return {
    totalCompleted: completions.length,
    completedToday,
    completedThisWeek,
    dailyGoal,
    weeklyGoal,
    dailyGoalMet,
    weeklyGoalMet,
    last7Days,
    last4Weeks,
    currentDailyStreak,
    longestDailyStreak,
    currentWeeklyStreak,
    longestWeeklyStreak,
    overduePenaltyCount,
    karmaTrend,
  };
}

/**
 * Aplica un delta exacto de Karma (positivo o negativo) permitiendo reversión idempotente.
 */
export function applyKarmaDelta(
  settings: UserSettings,
  delta: number,
  meta: { addedInc?: number; completedInc?: number; advancedInc?: number; goalReached?: boolean },
  now: Date = new Date(),
  bypassProtection = false
): UserSettings {
  if (!settings.karmaEnabled) return settings;
  if (!bypassProtection && (settings.vacationMode || settings.daysOff.includes(now.getDay()))) {
    return settings;
  }

  const today = getTodayStr(now);
  const nextPoints = Math.max(0, settings.karmaPoints + delta);
  const history = [...settings.karmaHistory];
  const idx = history.findIndex((p) => p.date === today);

  if (idx >= 0) {
    const cur = history[idx];
    history[idx] = {
      ...cur,
      points: nextPoints,
      added: Math.max(0, cur.added + (meta.addedInc ?? 0)),
      completed: Math.max(0, cur.completed + (meta.completedInc ?? 0)),
      advanced: Math.max(0, cur.advanced + (meta.advancedInc ?? 0)),
      goalReached: meta.goalReached ?? cur.goalReached,
    };
  } else {
    history.push({
      date: today,
      points: nextPoints,
      added: Math.max(0, meta.addedInc ?? 0),
      completed: Math.max(0, meta.completedInc ?? 0),
      advanced: Math.max(0, meta.advancedInc ?? 0),
      goalReached: meta.goalReached ?? false,
    });
  }

  return {
    ...settings,
    karmaPoints: nextPoints,
    karmaHistory: history.slice(-30),
  };
}

export function applyKarmaForEvent(
  settings: UserSettings,
  eventType: ActivityEvent['type'],
  usedAdvancedFeature = false,
  now: Date = new Date(),
  exactUndoDelta?: number
): UserSettings {
  if (eventType === 'task_added') {
    return applyKarmaDelta(
      settings,
      2 + (usedAdvancedFeature ? 2 : 0),
      { addedInc: 1, advancedInc: usedAdvancedFeature ? 1 : 0 },
      now
    );
  }
  if (eventType === 'task_completed') {
    const delta = computeCompletionKarmaDelta(usedAdvancedFeature);
    return applyKarmaDelta(
      settings,
      delta,
      { completedInc: 1, advancedInc: usedAdvancedFeature ? 1 : 0 },
      now
    );
  }
  if (eventType === 'task_uncompleted') {
    const delta =
      exactUndoDelta !== undefined
        ? -Math.abs(exactUndoDelta)
        : -computeEffectiveCompletionKarmaDelta(settings, usedAdvancedFeature, now);
    return applyKarmaDelta(settings, delta, { completedInc: -1 }, now, true);
  }
  return settings;
}

/**
 * Penalización diaria idempotente por tareas con 5+ días de retraso en proyectos activos
 * (solo si Karma está activo y no es día de descanso ni modo vacaciones).
 */
export function applyDailyOverduePenaltyIfNeeded(
  data: WorkspaceData,
  now: Date = new Date()
): { updated: boolean; settings: UserSettings; penaltyApplied: number } {
  const today = getTodayStr(now);
  const { settings } = data;
  if (
    !settings.karmaEnabled ||
    settings.vacationMode ||
    settings.daysOff.includes(now.getDay()) ||
    settings.lastOverduePenaltyDate === today
  ) {
    return { updated: false, settings, penaltyApplied: 0 };
  }

  const activeProjectIds = getActiveProjectIds(data.projects);
  const overdueCount = data.tasks.filter(
    (t) =>
      !t.completed &&
      activeProjectIds.has(t.projectId) &&
      t.dueDate &&
      diffCalendarDays(t.dueDate, today) >= 5
  ).length;
  if (overdueCount === 0) {
    return {
      updated: true,
      settings: { ...settings, lastOverduePenaltyDate: today },
      penaltyApplied: 0,
    };
  }

  const penalty = Math.min(20, overdueCount * 2);
  const next = applyKarmaDelta({ ...settings, lastOverduePenaltyDate: today }, -penalty, {}, now);
  return { updated: true, settings: next, penaltyApplied: penalty };
}
