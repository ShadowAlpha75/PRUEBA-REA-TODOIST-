import type { ActivityEvent, KarmaDayPoint, UserSettings, WorkspaceData } from '../types/models';
import {
  addDays,
  diffCalendarDays,
  getDayOfWeek,
  getTodayStr,
  startOfWeekMonday,
  WEEKDAYS_SHORT_ES,
  parseLocalDate,
} from './dateUtils';

export interface KarmaLevelDef {
  level: string;
  minPoints: number;
  maxPoints: number | null;
  color: string;
}

/**
 * Los 8 niveles oficiales de Karma inspirados en Todoist.
 */
export const KARMA_LEVELS: KarmaLevelDef[] = [
  { level: 'Principiante', minPoints: 0, maxPoints: 499, color: '#808080' },
  { level: 'Novato', minPoints: 500, maxPoints: 2499, color: '#299438' },
  { level: 'Intermedio', minPoints: 2500, maxPoints: 4999, color: '#158FAD' },
  { level: 'Profesional', minPoints: 5000, maxPoints: 7499, color: '#246FE0' },
  { level: 'Experto', minPoints: 7500, maxPoints: 9999, color: '#EB8909' },
  { level: 'Maestro', minPoints: 10000, maxPoints: 19999, color: '#D1453B' },
  { level: 'Gran Maestro', minPoints: 20000, maxPoints: 49999, color: '#B8256F' },
  { level: 'Iluminado', minPoints: 50000, maxPoints: null, color: '#CF9700' },
];

export interface KarmaLevelInfo {
  current: KarmaLevelDef;
  next: KarmaLevelDef | null;
  progressPercent: number;
  pointsToNext: number;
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

function getDateFromIso(iso: string): string {
  const d = new Date(iso);
  return getTodayStr(d);
}

function buildSegments(
  taskList: WorkspaceData['tasks'],
  projects: WorkspaceData['projects']
): ProjectBarSegment[] {
  const counts = new Map<string, number>();
  for (const t of taskList) {
    counts.set(t.projectId, (counts.get(t.projectId) ?? 0) + 1);
  }
  const out: ProjectBarSegment[] = [];
  counts.forEach((count, projectId) => {
    const p = projects.find((pr) => pr.id === projectId);
    out.push({
      projectId,
      projectName: p?.name ?? 'Otros',
      color: p?.color ?? '#808080',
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
  const completedTasks = data.tasks.filter((t) => t.completed && t.completedAt);

  // Agrupar completadas por día local
  const byDay = new Map<string, WorkspaceData['tasks']>();
  for (const t of completedTasks) {
    const dayKey = getDateFromIso(t.completedAt!);
    const arr = byDay.get(dayKey) ?? [];
    arr.push(t);
    byDay.set(dayKey, arr);
  }

  const completedToday = (byDay.get(today) ?? []).length;

  // Últimos 7 días (antiguo -> hoy)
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

  // Últimas 4 semanas (lunes -> domingo)
  const thisMonday = startOfWeekMonday(today);
  const last4Weeks: PeriodBarData[] = [];
  for (let w = 3; w >= 0; w--) {
    const weekStart = addDays(thisMonday, -w * 7);
    const weekEnd = addDays(weekStart, 6);
    const weekTasks = completedTasks.filter((t) => {
      const dStr = getDateFromIso(t.completedAt!);
      return dStr >= weekStart && dStr <= weekEnd;
    });
    last4Weeks.push({
      key: weekStart,
      label: w === 0 ? 'Actual' : `Sem -${w}`,
      total: weekTasks.length,
      segments: buildSegments(weekTasks, data.projects),
      isTodayOrCurrent: w === 0,
    });
  }

  const completedThisWeek = last4Weeks[last4Weeks.length - 1]?.total ?? 0;

  // Tareas con 5+ días de retraso (penalización Karma)
  const overduePenaltyCount = data.tasks.filter((t) => {
    if (t.completed || !t.dueDate) return false;
    return diffCalendarDays(t.dueDate, today) >= 5;
  }).length;

  // Rachas respetando días de descanso y modo vacaciones
  const { dailyGoal, weeklyGoal, daysOff, vacationMode } = data.settings;
  const dailyGoalMet = dailyGoal === 0 || completedToday >= dailyGoal;
  const weeklyGoalMet = weeklyGoal === 0 || completedThisWeek >= weeklyGoal;

  let streak = 0;
  if (dailyGoal > 0) {
    let cursor = today;
    for (let i = 0; i < 60; i++) {
      const dow = getDayOfWeek(cursor);
      const count = (byDay.get(cursor) ?? []).length;
      if (vacationMode || daysOff.includes(dow)) {
        cursor = addDays(cursor, -1);
        continue;
      }
      if (count >= dailyGoal) {
        streak++;
      } else if (i > 0) {
        break;
      }
      cursor = addDays(cursor, -1);
    }
  }
  const currentDailyStreak = Math.max(streak, data.settings.currentDailyStreak);
  const longestDailyStreak = Math.max(currentDailyStreak, data.settings.longestDailyStreak);

  // Tendencia Karma últimos 7 días
  const karmaByDay = new Map<string, KarmaDayPoint>();
  for (const pt of data.settings.karmaHistory) {
    karmaByDay.set(pt.date, pt);
  }
  const karmaTrend: KarmaDayPoint[] = [];
  let runningPts = data.settings.karmaPoints;
  for (let i = 6; i >= 0; i--) {
    const dk = addDays(today, -i);
    const existing = karmaByDay.get(dk);
    if (existing) {
      runningPts = existing.points;
      karmaTrend.push(existing);
    } else {
      karmaTrend.push({
        date: dk,
        points: runningPts,
        added: 0,
        completed: (byDay.get(dk) ?? []).length,
        advanced: 0,
        goalReached: dailyGoal > 0 && (byDay.get(dk) ?? []).length >= dailyGoal,
      });
    }
  }

  return {
    totalCompleted: completedTasks.length,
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
    currentWeeklyStreak: data.settings.currentWeeklyStreak,
    longestWeeklyStreak: data.settings.longestWeeklyStreak,
    overduePenaltyCount,
    karmaTrend,
  };
}

/**
 * Actualiza los puntos e historial de Karma tras un evento.
 */
export function applyKarmaForEvent(
  settings: UserSettings,
  eventType: ActivityEvent['type'],
  usedAdvancedFeature = false,
  now: Date = new Date()
): UserSettings {
  if (!settings.karmaEnabled || settings.vacationMode) return settings;
  const today = getTodayStr(now);
  if (settings.daysOff.includes(now.getDay())) return settings;

  let delta = 0;
  let addedInc = 0;
  let completedInc = 0;
  let advancedInc = usedAdvancedFeature ? 1 : 0;

  if (eventType === 'task_added') {
    delta = 2 + (usedAdvancedFeature ? 2 : 0);
    addedInc = 1;
  } else if (eventType === 'task_completed') {
    delta = 6 + (usedAdvancedFeature ? 2 : 0);
    completedInc = 1;
  } else if (eventType === 'task_uncompleted') {
    delta = -6;
  }

  const nextPoints = Math.max(0, settings.karmaPoints + delta);
  const history = [...settings.karmaHistory];
  const idx = history.findIndex((p) => p.date === today);

  if (idx >= 0) {
    const cur = history[idx];
    history[idx] = {
      ...cur,
      points: nextPoints,
      added: cur.added + addedInc,
      completed: Math.max(0, cur.completed + completedInc),
      advanced: cur.advanced + advancedInc,
    };
  } else {
    history.push({
      date: today,
      points: nextPoints,
      added: addedInc,
      completed: Math.max(0, completedInc),
      advanced: advancedInc,
      goalReached: false,
    });
  }

  return {
    ...settings,
    karmaPoints: nextPoints,
    karmaHistory: history.slice(-30),
  };
}
