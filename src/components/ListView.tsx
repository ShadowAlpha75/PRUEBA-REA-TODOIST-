import React, { useState } from 'react';
import { CalendarClock, CheckCircle2, ChevronDown, ChevronRight, Plus, Trash2 } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { addDays, getTodayStr } from '../lib/dateUtils';
import { groupTasks, sortTasks } from '../lib/taskUtils';
import { GroupBy, SortBy, Task } from '../types/models';
import { TaskRow } from './TaskRow';

interface ListViewProps {
  tasks: Task[];
  projectIdForSections?: string;
  sortBy: SortBy;
  groupBy: GroupBy;
  showCompleted: boolean;
  showOverdueSection?: boolean;
  showProjectBadge?: boolean;
  defaultDueDate?: string | null;
}

export const ListView: React.FC<ListViewProps> = ({
  tasks,
  projectIdForSections,
  sortBy,
  groupBy,
  showCompleted,
  showOverdueSection = false,
  showProjectBadge = true,
  defaultDueDate = null,
}) => {
  const {
    data,
    addSection,
    updateSection,
    deleteSection,
    updateTask,
    rescheduleOverdueTo,
    openQuickAdd,
  } = useApp();

  const [collapsedKeys, setCollapsedKeys] = useState<Set<string>>(new Set());
  const [addingSection, setAddingSection] = useState(false);
  const [sectionName, setSectionName] = useState('');
  const [rescheduleOpen, setRescheduleOpen] = useState(false);
  const [dropKey, setDropKey] = useState<string | null>(null);

  const todayStr = getTodayStr();

  const topTasks = tasks.filter((t) => t.parentId === null);
  const activeTasks = topTasks.filter((t) => !t.completed);
  const completedTasks = topTasks.filter((t) => t.completed);

  const overdueTasks = showOverdueSection
    ? sortTasks(
        activeTasks.filter((t) => t.dueDate && t.dueDate < todayStr),
        sortBy
      )
    : [];

  const mainTasks = showOverdueSection
    ? activeTasks.filter((t) => !t.dueDate || t.dueDate >= todayStr)
    : activeTasks;

  const sortedMain = sortTasks(mainTasks, sortBy);
  const groups = groupTasks(sortedMain, groupBy, data, projectIdForSections);

  const toggleKey = (key: string) => {
    setCollapsedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleDropOnGroup = (e: React.DragEvent, targetSectionId?: string | null) => {
    e.preventDefault();
    setDropKey(null);
    const taskId = e.dataTransfer.getData('text/task-id');
    if (!taskId || targetSectionId === undefined) return;
    updateTask(taskId, { sectionId: targetSectionId });
  };

  const handleCreateSection = (e: React.FormEvent) => {
    e.preventDefault();
    if (!projectIdForSections || !sectionName.trim()) return;
    addSection(projectIdForSections, sectionName.trim());
    setSectionName('');
    setAddingSection(false);
  };

  const hasAnyVisible =
    overdueTasks.length > 0 ||
    groups.some((g) => g.tasks.length > 0) ||
    (showCompleted && completedTasks.length > 0);

  return (
    <div>
      {/* Bloque Vencidas */}
      {overdueTasks.length > 0 && (
        <div className="task-section">
          <div className="task-section-header overdue">
            <button
              type="button"
              className="task-section-title-btn overdue"
              onClick={() => toggleKey('overdue')}
            >
              {collapsedKeys.has('overdue') ? <ChevronRight size={15} /> : <ChevronDown size={15} />}
              Vencidas <span className="section-count">{overdueTasks.length}</span>
            </button>
            <div className="popover-anchor">
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ color: 'var(--accent-text)' }}
                onClick={() => setRescheduleOpen((v) => !v)}
              >
                <CalendarClock size={14} /> Reprogramar
              </button>
              {rescheduleOpen && (
                <div className="popover-menu" style={{ minWidth: 190 }}>
                  <button
                    type="button"
                    className="nav-item"
                    onClick={() => {
                      rescheduleOverdueTo(todayStr);
                      setRescheduleOpen(false);
                    }}
                  >
                    Mover a hoy
                  </button>
                  <button
                    type="button"
                    className="nav-item"
                    onClick={() => {
                      rescheduleOverdueTo(addDays(todayStr, 1));
                      setRescheduleOpen(false);
                    }}
                  >
                    Mover a mañana
                  </button>
                  <button
                    type="button"
                    className="nav-item"
                    onClick={() => {
                      rescheduleOverdueTo(addDays(todayStr, 7));
                      setRescheduleOpen(false);
                    }}
                  >
                    Próxima semana (+7d)
                  </button>
                </div>
              )}
            </div>
          </div>
          {!collapsedKeys.has('overdue') &&
            overdueTasks.map((t) => (
              <TaskRow key={t.id} task={t} showProject={showProjectBadge} />
            ))}
        </div>
      )}

      {/* Grupos / Secciones */}
      {groups.map((group) => {
        const isSection = group.sectionId !== undefined && group.sectionId !== null;
        const secObj = isSection ? data.sections.find((s) => s.id === group.sectionId) : null;
        const isCollapsed = secObj ? secObj.collapsed : collapsedKeys.has(group.key);
        const showHeader = Boolean(group.label);

        return (
          <div
            key={group.key}
            className={`task-section ${dropKey === group.key ? 'drop-target-active' : ''}`}
            style={{ borderRadius: 6, transition: 'background 120ms ease' }}
            onDragOver={(e) => {
              if (groupBy === 'default' && projectIdForSections) {
                e.preventDefault();
                setDropKey(group.key);
              }
            }}
            onDragLeave={() => setDropKey((cur) => (cur === group.key ? null : cur))}
            onDrop={(e) => handleDropOnGroup(e, group.sectionId)}
          >
            {showHeader && (
              <div className="task-section-header">
                <button
                  type="button"
                  className="task-section-title-btn"
                  style={group.color ? { color: group.color } : undefined}
                  onClick={() => {
                    if (secObj) updateSection(secObj.id, { collapsed: !secObj.collapsed });
                    else toggleKey(group.key);
                  }}
                >
                  {isCollapsed ? <ChevronRight size={15} /> : <ChevronDown size={15} />}
                  {group.label}
                  <span className="section-count">{group.tasks.length}</span>
                </button>
                {secObj && (
                  <button
                    type="button"
                    className="icon-btn sm"
                    title="Eliminar sección"
                    onClick={() => deleteSection(secObj.id)}
                  >
                    <Trash2 size={13} />
                  </button>
                )}
              </div>
            )}

            {!isCollapsed && (
              <div>
                {group.tasks.map((task) => (
                  <TaskRow key={task.id} task={task} showProject={showProjectBadge} />
                ))}
                {(showHeader || projectIdForSections) && (
                  <button
                    type="button"
                    className="inline-add-btn"
                    onClick={() =>
                      openQuickAdd({
                        projectId: projectIdForSections,
                        sectionId: group.sectionId ?? null,
                        dueDate: defaultDueDate,
                      })
                    }
                  >
                    <Plus size={15} color="var(--accent)" />
                    Añadir tarea
                  </button>
                )}
              </div>
            )}
          </div>
        );
      })}

      {/* Botón Añadir tarea principal si no hay grupos con header */}
      {groups.length === 1 && !groups[0].label && !projectIdForSections && (
        <button
          type="button"
          className="inline-add-btn"
          onClick={() => openQuickAdd({ dueDate: defaultDueDate })}
        >
          <Plus size={15} color="var(--accent)" />
          Añadir tarea
        </button>
      )}

      {/* Añadir sección dentro de un proyecto */}
      {projectIdForSections && groupBy === 'default' && (
        <div style={{ marginTop: 8 }}>
          {addingSection ? (
            <form onSubmit={handleCreateSection} className="panel-card" style={{ padding: 12 }}>
              <input
                autoFocus
                className="input"
                value={sectionName}
                onChange={(e) => setSectionName(e.target.value)}
                placeholder="Nombre de la nueva sección (ej. Revisión QA)"
              />
              <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                <button type="submit" className="btn btn-primary btn-sm">
                  Añadir sección
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    setAddingSection(false);
                    setSectionName('');
                  }}
                >
                  Cancelar
                </button>
              </div>
            </form>
          ) : (
            <button
              type="button"
              id="btn-add-section-inline"
              className="add-section-divider"
              style={{ width: '100%' }}
              onClick={() => setAddingSection(true)}
            >
              Añadir sección
            </button>
          )}
        </div>
      )}

      {/* Completadas */}
      {showCompleted && completedTasks.length > 0 && (
        <div className="task-section" style={{ marginTop: 28 }}>
          <div className="task-section-header">
            <span className="task-section-title-btn" style={{ color: 'var(--text-secondary)' }}>
              Completadas <span className="section-count">{completedTasks.length}</span>
            </span>
          </div>
          {completedTasks.map((t) => (
            <TaskRow key={t.id} task={t} showProject={showProjectBadge} />
          ))}
        </div>
      )}

      {/* Empty state */}
      {!hasAnyVisible && (
        <div className="empty-state">
          <CheckCircle2 size={42} color="var(--success)" strokeWidth={1.6} />
          <h3>Todo al día</h3>
          <p>
            No hay tareas pendientes en esta vista. Usa <strong>Añadir tarea (Q)</strong> para capturar una nueva en lenguaje natural.
          </p>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() =>
              openQuickAdd({ projectId: projectIdForSections, dueDate: defaultDueDate })
            }
          >
            <Plus size={14} /> Añadir tarea
          </button>
        </div>
      )}
    </div>
  );
};
