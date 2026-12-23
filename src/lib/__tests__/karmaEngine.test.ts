import { describe, expect, it } from 'vitest';
import {
  applyDailyOverduePenaltyIfNeeded,
  applyKarmaForEvent,
  computeProductivityStats,
  getKarmaLevelInfo,
} from '../karmaEngine';
import { createSeedData } from '../../data/seedData';

describe('karmaEngine', () => {
  const fixedNow = new Date(2026, 11, 22, 10, 0, 0); // Martes

  it('clasifica correctamente los 8 niveles oficiales de Karma', () => {
    expect(getKarmaLevelInfo(0).current.level).toBe('Principiante');
    expect(getKarmaLevelInfo(1385).current.level).toBe('Novato');
    expect(getKarmaLevelInfo(2500).current.level).toBe('Intermedio');
    expect(getKarmaLevelInfo(5500).current.level).toBe('Profesional');
    expect(getKarmaLevelInfo(8000).current.level).toBe('Experto');
    expect(getKarmaLevelInfo(12000).current.level).toBe('Maestro');
    expect(getKarmaLevelInfo(25000).current.level).toBe('Gran Maestro');
    expect(getKarmaLevelInfo(60000).current.level).toBe('Iluminado');
    expect(getKarmaLevelInfo(60000).next).toBeNull();
  });

  it('calcula progreso de 7 días, 4 semanas, racha real y completaciones recurrentes', () => {
    const data = createSeedData(fixedNow);
    const withRecurring = {
      ...data,
      completions: [
        ...data.completions,
        {
          id: 'cmp_rec_test',
          taskId: 'task_5',
          projectId: 'proj_personal',
          completedAt: fixedNow.toISOString(),
          karmaDelta: 8,
          isRecurring: true,
        },
      ],
    };
    const stats = computeProductivityStats(withRecurring, fixedNow);
    expect(stats.last7Days.length).toBe(7);
    expect(stats.last4Weeks.length).toBe(4);
    expect(stats.completedToday).toBeGreaterThanOrEqual(3);
    expect(stats.totalCompleted).toBe(withRecurring.completions.length);
    expect(stats.karmaTrend.length).toBe(7);
  });

  it('permite que la racha diaria caiga a 0 cuando no se cumple el día anterior laborable', () => {
    const data = createSeedData(fixedNow);
    const emptyCompletions = {
      ...data,
      completions: [],
      tasks: data.tasks.map((t) => ({ ...t, completed: false, completedAt: null })),
      settings: { ...data.settings, dailyGoal: 3, vacationMode: false },
    };
    const stats = computeProductivityStats(emptyCompletions, fixedNow);
    expect(stats.currentDailyStreak).toBe(0);
    expect(stats.currentWeeklyStreak).toBe(0);
  });

  it('inicializa karmaTrend con el último punto histórico <= today - 6d', () => {
    const data = createSeedData(fixedNow);
    const custom = {
      ...data,
      settings: {
        ...data.settings,
        karmaPoints: 900,
        karmaHistory: [
          { date: '2026-12-10', points: 500, added: 0, completed: 0, advanced: 0, goalReached: false },
          { date: '2026-12-22', points: 900, added: 1, completed: 2, advanced: 0, goalReached: false },
        ],
      },
    };
    const stats = computeProductivityStats(custom, fixedNow);
    expect(stats.karmaTrend[0].points).toBe(500);
    expect(stats.karmaTrend[6].points).toBe(900);
  });

  it('suma y revierte puntos de Karma exactamente y respeta vacaciones y días libres', () => {
    const data = createSeedData(fixedNow);
    const before = data.settings.karmaPoints;
    const afterComplete = applyKarmaForEvent(data.settings, 'task_completed', true, fixedNow);
    expect(afterComplete.karmaPoints).toBe(before + 8);

    const afterExactUndo = applyKarmaForEvent(afterComplete, 'task_uncompleted', false, fixedNow, 8);
    expect(afterExactUndo.karmaPoints).toBe(before);

    const vacation = { ...data.settings, vacationMode: true };
    const afterVacation = applyKarmaForEvent(vacation, 'task_completed', true, fixedNow);
    expect(afterVacation.karmaPoints).toBe(before);

    const saturday = new Date(2026, 11, 26, 10, 0, 0);
    const afterDayOff = applyKarmaForEvent(data.settings, 'task_completed', false, saturday);
    expect(afterDayOff.karmaPoints).toBe(before);
  });

  it('aplica penalización diaria por retrasos una sola vez por día', () => {
    const data = createSeedData(fixedNow);
    const overdueData = {
      ...data,
      tasks: [
        {
          ...data.tasks[0],
          completed: false,
          dueDate: '2026-12-10', // 12 días de retraso
        },
      ],
      settings: { ...data.settings, lastOverduePenaltyDate: undefined, vacationMode: false },
    };
    const first = applyDailyOverduePenaltyIfNeeded(overdueData, fixedNow);
    expect(first.updated).toBe(true);
    expect(first.penaltyApplied).toBe(2);

    const second = applyDailyOverduePenaltyIfNeeded(
      { ...overdueData, settings: first.settings },
      fixedNow
    );
    expect(second.updated).toBe(false);
    expect(second.penaltyApplied).toBe(0);
  });
});
