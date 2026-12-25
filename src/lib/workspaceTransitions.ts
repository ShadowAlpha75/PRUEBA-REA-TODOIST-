import type {
  ActivityEvent,
  CompletionRecord,
  Reminder,
  Task,
  UserSettings,
  WorkspaceData,
} from '../types/models';
import { generateId, getTodayStr, toLocalDateFromIso } from './dateUtils';
import {
  applyKarmaDelta,
  computeEffectiveCompletionKarmaDelta,
  computeProductivityStats,
  isKarmaProtectedDay,
} from './karmaEngine';
import { computeNextRecurrenceDate } from './nlpParser';
import { getDescendantTaskIds } from './taskUtils';

/**
 * Traslada recordatorios aún no notificados cuando cambia la fecha de vencimiento de una tarea.
 */
export function shiftUnnotifiedReminders(task: Task, nextDueDate: string | null): Reminder[] {
  if (!nextDueDate || task.reminders.length === 0 || nextDueDate === task.dueDate) {
    return task.reminders;
  }
  return task.reminders.map((r) =>
    !r.notified && (!task.dueDate || r.date === task.dueDate)
      ? { ...r, date: nextDueDate }
      : r
  );
}

/**
 * Recalcula si la meta diaria se alcanzó en `dayStr` usando el recuento real de completaciones.
 * Nunca muta `karmaHistory` en días protegidos (descanso, vacaciones o Karma desactivado).
 */
export function recomputeGoalReachedForDay(
  settings: UserSettings,
  completions: CompletionRecord[],
  now: Date
): { settings: UserSettings; reached: boolean; doneTodayCount: number } {
  const today = getTodayStr(now);
  const doneTodayCount = completions.filter((c) => toLocalDateFromIso(c.completedAt) === today).length;
  const reached = settings.dailyGoal > 0 && doneTodayCount >= settings.dailyGoal;
  if (isKarmaProtectedDay(settings, now)) {
    return { settings, reached, doneTodayCount };
  }
  const idx = settings.karmaHistory.findIndex((p) => p.date === today);
  if (idx < 0) {
    return { settings, reached, doneTodayCount };
  }
  const history = [...settings.karmaHistory];
  history[idx] = { ...history[idx], goalReached: reached };
  return {
    settings: { ...settings, karmaHistory: history },
    reached,
    doneTodayCount,
  };
}

export interface CompleteTasksTransitionResult {
  nextData: WorkspaceData;
  updatedTasks: Task[];
  resetSubtasks: Task[];
  prevTaskSnapshots: Task[];
  prevSubtaskSnapshots: Task[];
  addedCompletions: CompletionRecord[];
  addedActivities: ActivityEvent[];
  totalKarmaDelta: number;
  advancedCount: number;
  celebrate: boolean;
  doneTodayCount: number;
  recurringNextDates: Map<string, string>;
}

/**
 * Transición pura compartida entre `toggleCompleteTask` y `batchCompleteTasks`.
 * Avanza recurrencias, reinicia subtareas recursivamente, registra actividad/completaciones,
 * respeta días protegidos de Karma y actualiza récords de racha.
 */
export function applyCompleteTasksTransition(
  current: WorkspaceData,
  taskIds: Iterable<string>,
  now: Date = new Date()
): CompleteTasksTransitionResult | null {
  const idSet = new Set(taskIds);
  const targets = current.tasks.filter((t) => idSet.has(t.id) && !t.completed);
  if (targets.length === 0) return null;

  const nowIso = now.toISOString();
  const protectedDay = isKarmaProtectedDay(current.settings, now);
  const projectsById = new Map(current.projects.map((p) => [p.id, p]));

  const prevTaskSnapshots: Task[] = targets.map((t) => ({
    ...t,
    reminders: t.reminders.map((r) => ({ ...r })),
  }));
  const updatedTasks: Task[] = [];
  const resetSubtaskIds = new Set<string>();
  const addedCompletions: CompletionRecord[] = [];
  const addedActivities: ActivityEvent[] = [];
  const recurringNextDates = new Map<string, string>();
  let totalKarmaDelta = 0;
  let advancedCount = 0;

  for (const t of targets) {
    const usedAdvanced =
      Boolean(t.recurrence) ||
      t.labelIds.length > 0 ||
      Boolean(t.deadline) ||
      t.reminders.length > 0;
    const karmaDelta = computeEffectiveCompletionKarmaDelta(current.settings, usedAdvanced, now);
    totalKarmaDelta += karmaDelta;
    if (usedAdvanced) advancedCount += 1;

    let details: string | undefined;
    if (t.recurrence) {
      const nextDate = computeNextRecurrenceDate(t.dueDate, t.recurrence, now);
      recurringNextDates.set(t.id, nextDate);
      details = `Reprogramada para ${nextDate}`;

      const descendants = getDescendantTaskIds([t.id], current.tasks);
      for (const task of current.tasks) {
        if (descendants.has(task.id) && task.completed && !idSet.has(task.id)) {
          resetSubtaskIds.add(task.id);
        }
      }

      updatedTasks.push({
        ...t,
        dueDate: nextDate,
        reminders: t.reminders.map((r) => ({ ...r, date: nextDate, notified: false })),
        updatedAt: nowIso,
      });
    } else {
      updatedTasks.push({
        ...t,
        completed: true,
        completedAt: nowIso,
        updatedAt: nowIso,
      });
    }

    addedCompletions.push({
      id: generateId('cmp'),
      taskId: t.id,
      projectId: t.projectId,
      completedAt: nowIso,
      karmaDelta,
      isRecurring: Boolean(t.recurrence),
    });

    const proj = projectsById.get(t.projectId);
    addedActivities.push({
      id: generateId('act'),
      type: 'task_completed',
      taskId: t.id,
      taskTitle: t.title.slice(0, 500),
      projectId: t.projectId,
      projectName: (proj?.name ?? 'Buzón').slice(0, 120),
      details,
      timestamp: nowIso,
    });
  }

  const prevSubtaskSnapshots = current.tasks
    .filter((t) => resetSubtaskIds.has(t.id))
    .map((s) => ({ ...s }));
  const resetSubtasks = prevSubtaskSnapshots.map((s) => ({
    ...s,
    completed: false,
    completedAt: null,
    updatedAt: nowIso,
  }));

  const updMap = new Map(updatedTasks.map((t) => [t.id, t]));
  const resetMap = new Map(resetSubtasks.map((s) => [s.id, s]));
  const nextTasks = current.tasks.map((t) => updMap.get(t.id) ?? resetMap.get(t.id) ?? t);
  const nextCompletions = [...current.completions, ...addedCompletions];
  const nextActivity = [...addedActivities, ...current.activity].slice(0, 400);

  let nextSettings = protectedDay
    ? current.settings
    : applyKarmaDelta(
        current.settings,
        totalKarmaDelta,
        {
          completedInc: addedCompletions.length,
          advancedInc: advancedCount,
        },
        now
      );

  const prevTodayCount = current.completions.filter(
    (c) => toLocalDateFromIso(c.completedAt) === getTodayStr(now)
  ).length;
  const goalRes = recomputeGoalReachedForDay(nextSettings, nextCompletions, now);
  nextSettings = goalRes.settings;

  const statsAfter = computeProductivityStats(
    {
      ...current,
      tasks: nextTasks,
      completions: nextCompletions,
      activity: nextActivity,
      settings: nextSettings,
    },
    now
  );
  nextSettings = {
    ...nextSettings,
    currentDailyStreak: statsAfter.currentDailyStreak,
    longestDailyStreak: Math.max(nextSettings.longestDailyStreak, statsAfter.longestDailyStreak),
    currentWeeklyStreak: statsAfter.currentWeeklyStreak,
    longestWeeklyStreak: Math.max(nextSettings.longestWeeklyStreak, statsAfter.longestWeeklyStreak),
  };

  const celebrate =
    !protectedDay &&
    nextSettings.celebrationsEnabled &&
    nextSettings.dailyGoal > 0 &&
    prevTodayCount < nextSettings.dailyGoal &&
    goalRes.doneTodayCount >= nextSettings.dailyGoal;

  return {
    nextData: {
      ...current,
      tasks: nextTasks,
      completions: nextCompletions,
      activity: nextActivity,
      settings: nextSettings,
    },
    updatedTasks,
    resetSubtasks,
    prevTaskSnapshots,
    prevSubtaskSnapshots,
    addedCompletions,
    addedActivities,
    totalKarmaDelta,
    advancedCount,
    celebrate,
    doneTodayCount: goalRes.doneTodayCount,
    recurringNextDates,
  };
}
