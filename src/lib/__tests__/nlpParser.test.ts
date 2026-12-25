import { describe, expect, it } from 'vitest';
import {
  computeNextRecurrenceDate,
  parseQuickAddInput,
  parseSingleDateExpression,
} from '../nlpParser';
import { createSeedData } from '../../data/seedData';
import { isReminderDue, toLocalDateFromIso } from '../dateUtils';

describe('nlpParser', () => {
  const fixedNow = new Date(2026, 11, 22, 10, 0, 0); // Martes 22 dic 2026 10:00
  const seed = createSeedData(fixedNow);
  const ctx = {
    projects: seed.projects,
    sections: seed.sections,
    labels: seed.labels,
    now: fixedNow,
  };

  it('parsea una entrada compleja en español con fecha, hora, duración, recurrencia, prioridad, proyecto, etiqueta y plazo', () => {
    const res = parseQuickAddInput(
      'Preparar entrega mañana a las 10:00 durante 1h cada lunes p1 #Trabajo @urgente {31 dic}',
      ctx
    );

    expect(res.cleanTitle).toBe('Preparar entrega');
    expect(res.dueDate).toBe('2026-12-23');
    expect(res.dueTime).toBe('10:00');
    expect(res.durationMinutes).toBe(60);
    expect(res.recurrence?.frequency).toBe('weekly');
    expect(res.recurrence?.weekday).toBe(1);
    expect(res.recurrence?.label).toBe('cada lunes');
    expect(res.priority).toBe(1);
    expect(res.projectId).toBe('proj_work');
    expect(res.labelIds).toContain('lbl_urgente');
    expect(res.deadline).toBe('2026-12-31');
  });

  it('soporta proyectos con espacios (#Lanzamiento Q1) y "a las 3 de la tarde"', () => {
    const res = parseQuickAddInput(
      'Presentar avance mañana a las 3 de la tarde #Lanzamiento Q1',
      ctx
    );
    expect(res.dueDate).toBe('2026-12-23');
    expect(res.dueTime).toBe('15:00');
    expect(res.projectId).toBe('proj_launch');
    expect(res.cleanTitle).toBe('Presentar avance');
  });

  it('soporta "por la tarde" y "por la noche"', () => {
    const afternoon = parseQuickAddInput('Llamar al dentista hoy por la tarde', ctx);
    expect(afternoon.dueTime).toBe('16:00');

    const evening = parseQuickAddInput('Leer capítulo hoy por la noche', ctx);
    expect(evening.dueTime).toBe('20:00');
  });

  it('soporta duraciones en minutos y corchetes, además de secciones', () => {
    const res = parseQuickAddInput('Revisar PR hoy 16:30 [45m] p2 #Trabajo /Revisión', ctx);
    expect(res.cleanTitle).toBe('Revisar PR');
    expect(res.dueDate).toBe('2026-12-22');
    expect(res.dueTime).toBe('16:30');
    expect(res.durationMinutes).toBe(45);
    expect(res.priority).toBe(2);
    expect(res.projectId).toBe('proj_work');
    expect(res.sectionId).toBe('sec_work_review');
  });

  it('permite escapar un token para conservarlo literal en el título', () => {
    const initial = parseQuickAddInput('Enviar reporte anual hoy', ctx);
    const todayToken = initial.tokens.find((t) => t.kind === 'date');
    expect(todayToken).toBeDefined();

    const escaped = parseQuickAddInput(
      'Enviar reporte anual hoy',
      ctx,
      new Set([todayToken!.id])
    );
    expect(escaped.dueDate).toBeNull();
    expect(escaped.cleanTitle).toContain('hoy');

    const monthlyInit = parseQuickAddInput('Crear reporte mensual', ctx);
    const monthlyToken = monthlyInit.tokens.find((t) => t.kind === 'recurrence');
    expect(monthlyToken).toBeDefined();

    const monthlyEscaped = parseQuickAddInput(
      'Crear reporte mensual',
      ctx,
      new Set([monthlyToken!.id])
    );
    expect(monthlyEscaped.recurrence).toBeNull();
    expect(monthlyEscaped.dueDate).toBeNull();
    expect(monthlyEscaped.cleanTitle).toBe('Crear reporte mensual');
  });

  it('soporta inglés (tomorrow 6pm for 30m p3 @newlabel)', () => {
    const res = parseQuickAddInput('Call client tomorrow 6pm for 30m p3 @followup', ctx);
    expect(res.cleanTitle).toBe('Call client');
    expect(res.dueDate).toBe('2026-12-23');
    expect(res.dueTime).toBe('18:00');
    expect(res.durationMinutes).toBe(30);
    expect(res.priority).toBe(3);
    expect(res.newLabelNames).toContain('followup');
  });

  it('calcula correctamente la siguiente ocurrencia de recurrencia incluyendo fines de semana', () => {
    expect(
      computeNextRecurrenceDate('2026-12-22', { frequency: 'daily', interval: 2, label: 'cada 2 días' }, fixedNow)
    ).toBe('2026-12-24');

    expect(
      computeNextRecurrenceDate('2026-12-25', { frequency: 'workdays', interval: 1, label: 'cada día laboral' }, fixedNow)
    ).toBe('2026-12-28');

    expect(
      computeNextRecurrenceDate('2026-12-22', { frequency: 'weekends', interval: 1, label: 'fines de semana' }, fixedNow)
    ).toBe('2026-12-26');

    expect(
      computeNextRecurrenceDate(
        '2026-12-22',
        { frequency: 'weekly', interval: 1, weekday: 1, label: 'cada lunes' },
        fixedNow
      )
    ).toBe('2026-12-28');
  });

  it('evalúa fechas locales y vencimiento de recordatorios', () => {
    const localIso = new Date(2026, 11, 22, 23, 45, 0).toISOString();
    expect(toLocalDateFromIso(localIso)).toBe('2026-12-22');
    expect(isReminderDue('2026-12-22', '09:30', fixedNow)).toBe(true);
    expect(isReminderDue('2026-12-22', '10:30', fixedNow)).toBe(false);
    expect(isReminderDue('2026-12-21', '23:59', fixedNow)).toBe(true);
  });

  it('maneja recurrencia semanal con weekday inválido sin bucles infinitos', () => {
    expect(
      computeNextRecurrenceDate(
        '2026-12-22',
        { frequency: 'weekly', interval: 1, weekday: null as unknown as number, label: 'semanal' },
        fixedNow
      )
    ).toBe('2026-12-29');
    expect(
      computeNextRecurrenceDate(
        '2026-12-22',
        { frequency: 'weekly', interval: 1, weekday: 7, label: 'semanal' },
        fixedNow
      )
    ).toBe('2026-12-29');
    expect(
      computeNextRecurrenceDate(
        '2026-12-22',
        { frequency: 'weekly', interval: 1, weekday: -1, label: 'semanal' },
        fixedNow
      )
    ).toBe('2026-12-29');
  });

  it('rechaza fechas inválidas y soporta meses en inglés, medianoche y Unicode NFD', () => {
    const badSlash = parseQuickAddInput('Revisar documento 15/20', ctx);
    expect(badSlash.dueDate).toBeNull();

    const badFeb = parseQuickAddInput('Reunión 31 feb', ctx);
    expect(badFeb.dueDate).toBeNull();

    const enMonth = parseQuickAddInput('Conference 15 september', ctx);
    expect(enMonth.dueDate).toBe('2027-09-15');
    expect(parseSingleDateExpression('september 15', fixedNow)).toBe('2027-09-15');

    const midnight = parseQuickAddInput('Cierre hoy a las 12 de la noche', ctx);
    expect(midnight.dueDate).toBe('2026-12-22');
    expect(midnight.dueTime).toBe('00:00');

    const nfd = parseQuickAddInput('Comprar leche man\u0303ana', ctx);
    expect(nfd.dueDate).toBe('2026-12-23');
    expect(nfd.cleanTitle).toBe('Comprar leche');
  });
});
