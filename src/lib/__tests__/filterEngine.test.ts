import { describe, expect, it } from 'vitest';
import {
  assistFilterFromSpanish,
  evaluateFilterQuery,
  matchGlob,
  validateFilterQuery,
} from '../filterEngine';
import { getUpcomingTasks, wouldCreateProjectCycle } from '../projectUtils';
import { sanitizeExternalUrl } from '../../services/googleDrive';
import { createSeedData } from '../../data/seedData';

describe('filterEngine y utilidades V2', () => {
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
    expect(ids).toContain('task_1');
    expect(ids).toContain('task_2');
    expect(ids).toContain('task_3');
    expect(ids).not.toContain('task_5');
  });

  it('evalúa consultas multilista separadas por coma', () => {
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
    expect(exact).not.toContain('task_3');
    expect(deep).toContain('task_1');
    expect(deep).toContain('task_3');
  });

  it('soporta comodines *, secciones /, subtareas y buscar: en comentarios', () => {
    const byWildcard = evaluateFilterQuery('@urg*', data, fixedNow)[0].tasks;
    expect(byWildcard.length).toBeGreaterThan(0);

    const bySection = evaluateFilterQuery('/Revisión', data, fixedNow)[0].tasks.map((t) => t.id);
    expect(bySection).toContain('task_4');

    const noSubtasks = evaluateFilterQuery('sin fecha & !subtarea', data, fixedNow)[0].tasks;
    expect(noSubtasks.every((t) => t.parentId === null && t.dueDate === null)).toBe(true);

    const dataWithComment = {
      ...data,
      tasks: data.tasks.map((t) =>
        t.id === 'task_2'
          ? {
              ...t,
              comments: [
                {
                  id: 'c_test',
                  author: 'Ana',
                  text: 'Revisar factura especial',
                  createdAt: fixedNow.toISOString(),
                },
              ],
            }
          : t
      ),
    };
    const searchComment = evaluateFilterQuery('buscar: factura especial', dataWithComment, fixedNow)[0].tasks.map((t) => t.id);
    expect(searchComment).toContain('task_2');
  });

  it('detecta ciclos en jerarquía de proyectos y unifica getUpcomingTasks', () => {
    // proj_launch es hijo de proj_work
    expect(wouldCreateProjectCycle('proj_work', 'proj_work', data.projects)).toBe(true);
    expect(wouldCreateProjectCycle('proj_work', 'proj_launch', data.projects)).toBe(true);
    expect(wouldCreateProjectCycle('proj_work', 'proj_personal', data.projects)).toBe(false);

    const upcoming = getUpcomingTasks(data.tasks, false);
    expect(upcoming.every((t) => t.dueDate !== null && !t.completed)).toBe(true);
  });

  it('sanitiza URLs externas permitiendo solo http/https', () => {
    expect(sanitizeExternalUrl('https://docs.google.com/document/d/123')).toBe(
      'https://docs.google.com/document/d/123'
    );
    expect(sanitizeExternalUrl('javascript:alert(1)')).toBeNull();
    expect(sanitizeExternalUrl('data:text/html,<script>alert(1)</script>')).toBeNull();
    expect(sanitizeExternalUrl('')).toBeNull();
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

  it('evalúa matchGlob sin ReDoS, operadores fecha/plazo/creado y escapa nombres especiales en assistFilterFromSpanish', () => {
    const start = Date.now();
    expect(matchGlob('*a*a*a*a*a*a*a*a*a*a*b', `${'a'.repeat(30)}c`)).toBe(false);
    expect(Date.now() - start).toBeLessThan(100);
    expect(matchGlob('lanz*q1', 'Lanzamiento Q1')).toBe(true);

    const beforeDue = evaluateFilterQuery('fecha antes de: hoy', data, fixedNow)[0].tasks;
    expect(beforeDue.some((t) => t.id === 'task_1')).toBe(true);
    expect(beforeDue.every((t) => t.dueDate !== null && t.dueDate < '2026-12-22')).toBe(true);

    const withDeadline = evaluateFilterQuery('plazo: mañana', data, fixedNow)[0].tasks;
    expect(withDeadline.some((t) => t.id === 'task_1')).toBe(true);

    const createdAfter = evaluateFilterQuery('creado despues de: 2026-12-20', data, fixedNow)[0].tasks;
    expect(createdAfter.every((t) => t.createdAt.slice(0, 10) >= '2026-12-20')).toBe(true);

    const specialData = {
      ...data,
      projects: [
        ...data.projects,
        {
          id: 'proj_special',
          name: 'I+D (Q1 & Q2)',
          color: '#1d4ed8',
          icon: 'hash',
          parentId: null,
          isFavorite: false,
          isInbox: false,
          viewLayout: 'list' as const,
          sortBy: 'manual' as const,
          groupBy: 'default' as const,
          showCompleted: false,
          order: 99,
          archived: false,
          createdAt: fixedNow.toISOString(),
        },
      ],
    };
    const assisted = assistFilterFromSpanish('urgentes en I+D (Q1 & Q2)', specialData);
    expect(assisted.query).toContain('\\(');
    expect(assisted.query).toContain('\\&');
    expect(validateFilterQuery(assisted.query).valid).toBe(true);
  });
});
