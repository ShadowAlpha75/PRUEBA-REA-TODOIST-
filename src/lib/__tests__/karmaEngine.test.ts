import { describe, expect, it } from 'vitest';
import {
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

  it('calcula progreso de 7 días, 4 semanas y tareas completadas hoy', () => {
    const data = createSeedData(fixedNow);
    const stats = computeProductivityStats(data, fixedNow);
    expect(stats.last7Days.length).toBe(7);
    expect(stats.last4Weeks.length).toBe(4);
    expect(stats.completedToday).toBeGreaterThanOrEqual(2);
    expect(stats.totalCompleted).toBeGreaterThan(stats.completedToday);
    expect(stats.karmaTrend.length).toBe(7);
  });

  it('suma puntos al completar y respeta modo vacaciones y días de descanso', () => {
    const data = createSeedData(fixedNow);
    const before = data.settings.karmaPoints;
    const afterComplete = applyKarmaForEvent(data.settings, 'task_completed', true, fixedNow);
    expect(afterComplete.karmaPoints).toBe(before + 8);

    // Modo vacaciones: no altera puntos
    const vacation = { ...data.settings, vacationMode: true };
    const afterVacation = applyKarmaForEvent(vacation, 'task_completed', true, fixedNow);
    expect(afterVacation.karmaPoints).toBe(before);

    // Sábado (día 6) está en daysOff
    const saturday = new Date(2026, 11, 26, 10, 0, 0);
    const afterDayOff = applyKarmaForEvent(data.settings, 'task_completed', false, saturday);
    expect(afterDayOff.karmaPoints).toBe(before);
  });
});
