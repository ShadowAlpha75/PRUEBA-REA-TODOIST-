import type { GroupBy, SortBy, Task, WorkspaceData } from '../types/models';
import { formatRelativeDate, getTodayStr } from './dateUtils';

export function sortTasks(tasks: Task[], sortBy: SortBy): Task[] {
  const copy = [...tasks];
  switch (sortBy) {
    case 'name':
      return copy.sort((a, b) => a.title.localeCompare(b.title, 'es'));
    case 'priority':
      return copy.sort((a, b) => {
        if (a.priority !== b.priority) return a.priority - b.priority;
        if (a.dueDate !== b.dueDate) return (a.dueDate || '9999').localeCompare(b.dueDate || '9999');
        return a.order - b.order;
      });
    case 'date':
      return copy.sort((a, b) => {
        const da = a.dueDate ? `${a.dueDate}T${a.dueTime || '23:59'}` : '9999-99-99';
        const db = b.dueDate ? `${b.dueDate}T${b.dueTime || '23:59'}` : '9999-99-99';
        if (da !== db) return da.localeCompare(db);
        return a.priority - b.priority;
      });
    case 'deadline':
      return copy.sort((a, b) => {
        const da = a.deadline || '9999-99-99';
        const db = b.deadline || '9999-99-99';
        if (da !== db) return da.localeCompare(db);
        return a.priority - b.priority;
      });
    case 'createdAt':
      return copy.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    case 'manual':
    default:
      return copy.sort((a, b) => a.order - b.order);
  }
}

export interface TaskGroup {
  key: string;
  label: string;
  color?: string;
  sectionId?: string | null;
  tasks: Task[];
}

/**
 * Devuelve todos los IDs de subtareas descendientes (sin incluir las raíces),
 * con protección frente a ciclos en datos importados.
 */
export function getDescendantTaskIds(rootIds: Iterable<string>, tasks: Task[]): Set<string> {
  const childrenByParent = new Map<string, string[]>();
  for (const t of tasks) {
    if (!t.parentId) continue;
    const arr = childrenByParent.get(t.parentId);
    if (arr) arr.push(t.id);
    else childrenByParent.set(t.parentId, [t.id]);
  }

  const roots = new Set<string>(rootIds);
  const visited = new Set<string>(roots);
  const descendants = new Set<string>();
  const queue = Array.from(roots);

  while (queue.length > 0) {
    const cur = queue.shift()!;
    const kids = childrenByParent.get(cur);
    if (!kids) continue;
    for (const kid of kids) {
      if (visited.has(kid)) continue;
      visited.add(kid);
      descendants.add(kid);
      queue.push(kid);
    }
  }

  return descendants;
}

export function groupTasks(
  tasks: Task[],
  groupBy: GroupBy,
  data: WorkspaceData,
  projectIdForSections?: string,
  now: Date = new Date()
): TaskGroup[] {
  const today = getTodayStr(now);

  if (groupBy === 'priority') {
    const levels: Array<{ p: 1 | 2 | 3 | 4; label: string; color: string }> = [
      { p: 1, label: 'Prioridad 1 (Urgente)', color: 'var(--p1)' },
      { p: 2, label: 'Prioridad 2 (Alta)', color: 'var(--p2)' },
      { p: 3, label: 'Prioridad 3 (Media)', color: 'var(--p3)' },
      { p: 4, label: 'Prioridad 4 (Normal)', color: 'var(--p4)' },
    ];
    return levels
      .map((l) => ({
        key: `p${l.p}`,
        label: l.label,
        color: l.color,
        tasks: tasks.filter((t) => t.priority === l.p),
      }))
      .filter((g) => g.tasks.length > 0 || Boolean(projectIdForSections));
  }

  if (groupBy === 'project') {
    const map = new Map<string, Task[]>();
    for (const t of tasks) {
      const arr = map.get(t.projectId) ?? [];
      arr.push(t);
      map.set(t.projectId, arr);
    }
    return Array.from(map.entries()).map(([projId, list]) => {
      const proj = data.projects.find((p) => p.id === projId);
      return {
        key: `proj:${projId}`,
        label: proj?.name ?? 'Buzón',
        color: proj?.color,
        tasks: list,
      };
    });
  }

  if (groupBy === 'label') {
    const out: TaskGroup[] = [];
    const validLabelIds = new Set(data.labels.map((l) => l.id));
    for (const lbl of data.labels) {
      const matching = tasks.filter((t) => t.labelIds.includes(lbl.id));
      if (matching.length > 0) {
        out.push({ key: `lbl:${lbl.id}`, label: `@${lbl.name}`, color: lbl.color, tasks: matching });
      }
    }
    const unlabeled = tasks.filter(
      (t) => t.labelIds.length === 0 || !t.labelIds.some((id) => validLabelIds.has(id))
    );
    if (unlabeled.length > 0) {
      out.push({ key: 'lbl:none', label: 'Sin etiquetas', tasks: unlabeled });
    }
    return out;
  }

  if (groupBy === 'date') {
    const overdue = tasks.filter((t) => !t.completed && t.dueDate && t.dueDate < today);
    const byDate = new Map<string, Task[]>();
    const undated: Task[] = [];
    for (const t of tasks) {
      if (!t.dueDate) undated.push(t);
      else if (t.dueDate < today && !t.completed) continue;
      else {
        const arr = byDate.get(t.dueDate) ?? [];
        arr.push(t);
        byDate.set(t.dueDate, arr);
      }
    }
    const out: TaskGroup[] = [];
    if (overdue.length > 0) {
      out.push({ key: 'date:overdue', label: 'Vencidas', color: 'var(--date-overdue)', tasks: overdue });
    }
    Array.from(byDate.keys())
      .sort()
      .forEach((dStr) => {
        out.push({
          key: `date:${dStr}`,
          label: formatRelativeDate(dStr, null, now),
          tasks: byDate.get(dStr) ?? [],
        });
      });
    if (undated.length > 0) {
      out.push({ key: 'date:none', label: 'Sin fecha', tasks: undated });
    }
    return out;
  }

  // default: por secciones si estamos dentro de un proyecto
  if (projectIdForSections) {
    const projSections = data.sections
      .filter((s) => s.projectId === projectIdForSections)
      .sort((a, b) => a.order - b.order);

    if (projSections.length > 0) {
      const noSection = tasks.filter(
        (t) => !t.sectionId || !projSections.some((s) => s.id === t.sectionId)
      );
      const groups: TaskGroup[] = [];
      if (noSection.length > 0) {
        groups.push({ key: 'sec:none', label: 'Sin sección', sectionId: null, tasks: noSection });
      }
      for (const s of projSections) {
        groups.push({
          key: `sec:${s.id}`,
          label: s.name,
          sectionId: s.id,
          tasks: tasks.filter((t) => t.sectionId === s.id),
        });
      }
      return groups;
    }
  }

  return [{ key: 'all', label: '', sectionId: null, tasks }];
}
