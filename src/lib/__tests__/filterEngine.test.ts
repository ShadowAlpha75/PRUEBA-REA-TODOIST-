import { describe, expect, it } from 'vitest';
import {
  assistFilterFromSpanish,
  evaluateFilterQuery,
  validateFilterQuery,
} from '../filterEngine';
import { createSeedData } from '../../data/seedData';

describe('filterEngine', () => {
  const fixedNow = new Date(2026, 11, 22, 10, 0, 0);
  const data = createSeedData(fixedNow);

  it('valida consultas válidas y detecta errores de sintaxis', () => {
    expect(validateFilterQuery('(hoy | vencidas) & (p1 | p2)').valid).toBe(true);
    expect(validateFilterQuery('p1, p2, p3, p4').segments.length).toBe(4);
    expect(validateFilterQuery('').valid).toBe(false);
    expect(validateFilterQuery('(hoy & p1').valid).toBe(false);
    expect(validateFilterQuery('hoy &').valid).toBe(false);
  });

  it('evalúa operadores booleanos &, |, ! y paréntesis', () => {
    const segs = evaluateFilterQuery('(hoy | vencidas) & (p1 | p2)', data, fixedNow);
    expect(segs.length).toBe(1);
    const ids = segs[0].tasks.map((t) => t.id);
    expect(ids).toContain('task_1'); // vencida p1
    expect(ids).toContain('task_2'); // hoy p2
    expect(ids).toContain('task_3'); // hoy p1
    expect(ids).not.toContain('task_5'); // hoy p4
  });

  it('evalúa consultas multilista separadas por coma (Matriz de Eisenhower)', () => {
    const segs = evaluateFilterQuery('p1, p2, p3, p4', data, fixedNow);
    expect(segs.length).toBe(4);
    expect(segs[0].tasks.every((t) => t.priority === 1)).toBe(true);
    expect(segs[1].tasks.every((t) => t.priority === 2)).toBe(true);
    expect(segs[2].tasks.every((t) => t.priority === 3)).toBe(true);
    expect(segs[3].tasks.every((t) => t.priority === 4)).toBe(true);
  });

  it('distingue #Proyecto exacto de ##Proyecto con subproyectos', () => {
    const exact = evaluateFilterQuery('#Trabajo', data, fixedNow)[0].tasks.map((t) => t.id);
    const deep = evaluateFilterQuery('##Trabajo', data, fixedNow)[0].tasks.map((t) => t.id);

    expect(exact).toContain('task_1');
    expect(exact).not.toContain('task_3'); // está en subproyecto Lanzamiento Q1
    expect(deep).toContain('task_1');
    expect(deep).toContain('task_3'); // subproyecto incluido
  });

  it('soporta comodines *, secciones /, subtareas y buscar:', () => {
    const byWildcard = evaluateFilterQuery('@urg*', data, fixedNow)[0].tasks;
    expect(byWildcard.length).toBeGreaterThan(0);

    const bySection = evaluateFilterQuery('/Revisión', data, fixedNow)[0].tasks.map((t) => t.id);
    expect(bySection).toContain('task_4');

    const noSubtasks = evaluateFilterQuery('sin fecha & !subtarea', data, fixedNow)[0].tasks;
    expect(noSubtasks.every((t) => t.parentId === null && t.dueDate === null)).toBe(true);

    const search = evaluateFilterQuery('buscar: presupuesto', data, fixedNow)[0].tasks.map((t) => t.id);
    expect(search).toContain('task_1');
  });

  it('genera consultas válidas con el Asistente de filtros en español', () => {
    const a1 = assistFilterFromSpanish('tareas urgentes de hoy en Trabajo', data);
    expect(validateFilterQuery(a1.query).valid).toBe(true);
    expect(a1.query).toContain('hoy');
    expect(a1.query).toContain('p1');
    expect(a1.query).toContain('#Trabajo');

    const a2 = assistFilterFromSpanish('matriz eisenhower', data);
    expect(a2.query).toBe('p1, p2, p3, p4');
  });
});
