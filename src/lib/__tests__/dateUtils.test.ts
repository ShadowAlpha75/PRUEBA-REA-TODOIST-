import { describe, expect, it } from 'vitest';
import {
  addMonths,
  diffCalendarDays,
  getMonthGridDates,
  getNextMondayDate,
  getWeekendDate,
  isOverdue,
} from '../dateUtils';

describe('dateUtils', () => {
  it('ajusta fin de mes en addMonths para 31 de enero y años bisiestos', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2024-01-31', 1)).toBe('2024-02-29');
    expect(addMonths('2026-03-31', 1)).toBe('2026-04-30');
    expect(addMonths('2026-11-15', 2)).toBe('2027-01-15');
  });

  it('calcula diffCalendarDays sin desfase por cambios DST', () => {
    expect(diffCalendarDays('2026-03-28', '2026-03-30')).toBe(2);
    expect(diffCalendarDays('2026-10-24', '2026-10-26')).toBe(2);
    expect(diffCalendarDays('2026-12-25', '2026-12-22')).toBe(-3);
  });

  it('evalúa isOverdue correctamente para fechas con y sin hora', () => {
    const now = new Date(2026, 11, 22, 14, 30, 0);
    expect(isOverdue(null, null, now)).toBe(false);
    expect(isOverdue('2026-12-21', null, now)).toBe(true);
    expect(isOverdue('2026-12-22', null, now)).toBe(false);
    expect(isOverdue('2026-12-22', '14:00', now)).toBe(true);
    expect(isOverdue('2026-12-22', '14:30', now)).toBe(false);
    expect(isOverdue('2026-12-22', '15:00', now)).toBe(false);
    expect(isOverdue('2026-12-23', '00:01', now)).toBe(false);
  });

  it('genera cuadrícula mensual empezando en lunes y múltiplo de 7', () => {
    const grid = getMonthGridDates(2026, 11); // Diciembre 2026
    expect(grid.length % 7).toBe(0);
    expect(grid.length).toBeGreaterThanOrEqual(35);
    expect(grid[0]).toBe('2026-11-30');
    expect(grid).toContain('2026-12-01');
    expect(grid).toContain('2026-12-31');
  });

  it('resuelve getWeekendDate y getNextMondayDate en distintos días', () => {
    const tue = new Date(2026, 11, 22, 10, 0, 0); // Martes
    const sat = new Date(2026, 11, 26, 10, 0, 0); // Sábado
    const sun = new Date(2026, 11, 27, 10, 0, 0); // Domingo

    expect(getWeekendDate(tue)).toBe('2026-12-26');
    expect(getWeekendDate(sat)).toBe('2026-12-26');
    expect(getWeekendDate(sun)).toBe('2027-01-02');

    expect(getNextMondayDate(tue)).toBe('2026-12-28');
    expect(getNextMondayDate(sun)).toBe('2026-12-28');
  });
});
