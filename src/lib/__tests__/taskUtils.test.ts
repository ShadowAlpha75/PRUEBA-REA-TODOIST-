import { describe, expect, it } from 'vitest';
import { createSeedData } from '../../data/seedData';
import { makeTask } from '../../test/testUtils';
import { getDescendantTaskIds, groupTasks, sortTasks } from '../taskUtils';

describe('taskUtils', () => {
  const fixedNow = new Date(2026, 11, 22, 10, 0, 0);
  const data = createSeedData(fixedNow);

  it('ordena tareas con los 6 modos de sortTasks', () => {
    const tA = makeTask({
      id: 'a',
      title: 'Beta',
      order: 2,
      priority: 3,
      dueDate: '2026-12-24',
      dueTime: '10:00',
      deadline: '2026-12-30',
      createdAt: '2026-12-20T09:00:00.000Z',
    });
    const tB = makeTask({
      id: 'b',
      title: 'Alfa',
      order: 1,
      priority: 1,
      dueDate: '2026-12-23',
      dueTime: '08:00',
      deadline: '2026-12-25',
      createdAt: '2026-12-22T09:00:00.000Z',
    });
    const tC = makeTask({
      id: 'c',
      title: 'Gamma',
      order: 0,
      priority: 2,
      dueDate: null,
      deadline: null,
      createdAt: '2026-12-21T09:00:00.000Z',
    });
    const list = [tA, tB, tC];

    expect(sortTasks(list, 'manual').map((t) => t.id)).toEqual(['c', 'b', 'a']);
    expect(sortTasks(list, 'name').map((t) => t.id)).toEqual(['b', 'a', 'c']);
    expect(sortTasks(list, 'priority').map((t) => t.id)).toEqual(['b', 'c', 'a']);
    expect(sortTasks(list, 'date').map((t) => t.id)).toEqual(['b', 'a', 'c']);
    expect(sortTasks(list, 'deadline').map((t) => t.id)).toEqual(['b', 'a', 'c']);
    expect(sortTasks(list, 'createdAt').map((t) => t.id)).toEqual(['b', 'c', 'a']);
  });

  it('agrupa tareas en los 5 modos de groupTasks incluyendo etiquetas huérfanas', () => {
    const tasks = [
      makeTask({
        id: 't1',
        projectId: 'proj_work',
        sectionId: 'sec_work_todo',
        priority: 1,
        dueDate: '2026-12-21',
        labelIds: ['lbl_urgente'],
      }),
      makeTask({
        id: 't2',
        projectId: 'proj_work',
        sectionId: null,
        priority: 3,
        dueDate: '2026-12-22',
        labelIds: ['lbl_deleted_orphan'],
      }),
      makeTask({
        id: 't3',
        projectId: 'inbox',
        sectionId: null,
        priority: 4,
        dueDate: null,
        labelIds: [],
      }),
    ];

    const byDefault = groupTasks(tasks.slice(0, 2), 'default', data, 'proj_work', fixedNow);
    expect(byDefault.some((g) => g.key === 'sec:none')).toBe(true);
    expect(byDefault.some((g) => g.key === 'sec:sec_work_todo')).toBe(true);

    const byPriority = groupTasks(tasks, 'priority', data, undefined, fixedNow);
    expect(byPriority.map((g) => g.key)).toEqual(['p1', 'p3', 'p4']);

    const byProject = groupTasks(tasks, 'project', data, undefined, fixedNow);
    expect(byProject.map((g) => g.key)).toEqual(['proj:proj_work', 'proj:inbox']);

    const byLabel = groupTasks(tasks, 'label', data, undefined, fixedNow);
    const urgentGroup = byLabel.find((g) => g.key === 'lbl:lbl_urgente');
    const noneGroup = byLabel.find((g) => g.key === 'lbl:none');
    expect(urgentGroup?.tasks.map((t) => t.id)).toEqual(['t1']);
    expect(noneGroup?.tasks.map((t) => t.id)).toEqual(['t2', 't3']);

    const byDate = groupTasks(tasks, 'date', data, undefined, fixedNow);
    expect(byDate.map((g) => g.key)).toEqual(['date:overdue', 'date:2026-12-22', 'date:none']);
  });

  it('obtiene descendientes recursivos y resiste ciclos de parentId', () => {
    const tasks = [
      makeTask({ id: 'root', parentId: null }),
      makeTask({ id: 'child', parentId: 'root' }),
      makeTask({ id: 'grand', parentId: 'child' }),
      makeTask({ id: 'cycA', parentId: 'cycB' }),
      makeTask({ id: 'cycB', parentId: 'cycA' }),
    ];

    const tree = getDescendantTaskIds(['root'], tasks);
    expect(Array.from(tree).sort()).toEqual(['child', 'grand']);

    const cycle = getDescendantTaskIds(['cycA'], tasks);
    expect(Array.from(cycle)).toEqual(['cycB']);
  });
});
