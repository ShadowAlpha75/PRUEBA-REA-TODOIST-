import type { Project, Task } from '../types/models';

/**
 * Devuelve un conjunto con `projectId` y todos sus descendientes,
 * protegido contra posibles ciclos en datos importados.
 */
export function getDescendantProjectIds(projectId: string, projects: Project[]): Set<string> {
  const ids = new Set<string>([projectId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const p of projects) {
      if (p.parentId && ids.has(p.parentId) && !ids.has(p.id)) {
        ids.add(p.id);
        changed = true;
      }
    }
  }
  return ids;
}

export function getActiveProjectIds(projects: Project[]): Set<string> {
  return new Set(projects.filter((p) => !p.archived).map((p) => p.id));
}

/**
 * Comprueba si asignar `candidateParentId` como padre de `projectId` crearía un ciclo.
 */
export function wouldCreateProjectCycle(
  projectId: string,
  candidateParentId: string | null,
  projects: Project[]
): boolean {
  if (!candidateParentId) return false;
  if (candidateParentId === projectId) return true;
  const descendants = getDescendantProjectIds(projectId, projects);
  return descendants.has(candidateParentId);
}

/**
 * Selector único para la vista y el contador de "Próximo" (incluye todas las tareas con fecha).
 */
export function getUpcomingTasks(
  tasks: Task[],
  _todayStr: string,
  includeCompleted = false
): Task[] {
  return tasks.filter(
    (t) => t.dueDate !== null && (includeCompleted || !t.completed)
  );
}
