import React, { useState } from 'react';
import { Calendar, Check, Clock, HardDrive, Plus, Repeat, Trash2 } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatDuration, getDateBadgeMeta } from '../lib/dateUtils';
import { groupTasks, sortTasks } from '../lib/taskUtils';
import { GroupBy, Priority, SortBy, Task } from '../types/models';

interface BoardViewProps {
  tasks: Task[];
  projectIdForSections?: string;
  sortBy: SortBy;
  groupBy: GroupBy;
  showCompleted: boolean;
}

export const BoardView: React.FC<BoardViewProps> = ({
  tasks,
  projectIdForSections,
  sortBy,
  groupBy,
  showCompleted,
}) => {
  const {
    data,
    addSection,
    deleteSection,
    updateTask,
    toggleCompleteTask,
    setSelectedTaskId,
    openQuickAdd,
  } = useApp();

  const [dragOverKey, setDragOverKey] = useState<string | null>(null);
  const [addingCol, setAddingCol] = useState(false);
  const [newColName, setNewColName] = useState('');

  const filtered = tasks.filter(
    (t) => t.parentId === null && (showCompleted || !t.completed)
  );
  const sorted = sortTasks(filtered, sortBy);
  const effectiveGroup: GroupBy =
    groupBy === 'default' && !projectIdForSections ? 'priority' : groupBy;
  const groups = groupTasks(sorted, effectiveGroup, data, projectIdForSections);

  const handleDropOnColumn = (e: React.DragEvent, groupKey: string, sectionId?: string | null) => {
    e.preventDefault();
    setDragOverKey(null);
    const taskId = e.dataTransfer.getData('text/task-id');
    if (!taskId) return;

    if (effectiveGroup === 'default' && sectionId !== undefined) {
      updateTask(taskId, { sectionId });
    } else if (effectiveGroup === 'priority' && groupKey.startsWith('p')) {
      const p = Number(groupKey[1]) as Priority;
      if (p >= 1 && p <= 4) updateTask(taskId, { priority: p });
    } else if (effectiveGroup === 'project' && groupKey.startsWith('proj:')) {
      updateTask(taskId, { projectId: groupKey.slice(5), sectionId: null });
    } else if (effectiveGroup === 'date' && groupKey.startsWith('date:')) {
      const val = groupKey.slice(5);
      if (val === 'none') updateTask(taskId, { dueDate: null });
      else if (val !== 'overdue') updateTask(taskId, { dueDate: val });
    }
  };

  const handleCreateCol = (e: React.FormEvent) => {
    e.preventDefault();
    if (!projectIdForSections || !newColName.trim()) return;
    addSection(projectIdForSections, newColName.trim());
    setNewColName('');
    setAddingCol(false);
  };

  return (
    <div className="board-scroll" aria-label="Vista de tablero Kanban">
      {groups.map((col) => {
        const isSection = col.sectionId !== undefined && col.sectionId !== null;
        return (
          <section
            key={col.key}
            className={`board-column ${dragOverKey === col.key ? 'drop-target-active' : ''}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOverKey(col.key);
            }}
            onDragLeave={() => setDragOverKey((cur) => (cur === col.key ? null : cur))}
            onDrop={(e) => handleDropOnColumn(e, col.key, col.sectionId)}
          >
            <div className="board-column-header">
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  color: col.color || 'var(--text-primary)',
                }}
              >
                {col.label || 'Tareas'}
                <span className="section-count">{col.tasks.length}</span>
              </span>
              {isSection && col.sectionId && (
                <button
                  type="button"
                  className="icon-btn sm"
                  title="Eliminar sección"
                  onClick={() => deleteSection(col.sectionId!)}
                >
                  <Trash2 size={13} />
                </button>
              )}
            </div>

            <div className="board-column-cards">
              {col.tasks.map((task) => {
                const dateMeta = task.dueDate ? getDateBadgeMeta(task.dueDate, task.dueTime) : null;
                const subs = data.tasks.filter((s) => s.parentId === task.id);
                const doneSubs = subs.filter((s) => s.completed).length;

                return (
                  <article
                    key={task.id}
                    className={`board-card ${task.completed ? 'completed' : ''}`}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData('text/task-id', task.id);
                      e.dataTransfer.effectAllowed = 'move';
                    }}
                    onClick={() => setSelectedTaskId(task.id)}
                  >
                    <button
                      type="button"
                      className={`task-checkbox p${task.priority} ${task.completed ? 'checked' : ''}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleCompleteTask(task.id);
                      }}
                    >
                      <Check size={11} strokeWidth={3} className="check-icon" />
                    </button>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div
                        style={{
                          fontSize: 13.5,
                          fontWeight: 500,
                          textDecoration: task.completed ? 'line-through' : 'none',
                        }}
                      >
                        {task.title}
                      </div>
                      {task.description && (
                        <div className="task-row-desc" style={{ marginTop: 3 }}>
                          {task.description}
                        </div>
                      )}
                      <div className="task-row-meta" style={{ marginTop: 6 }}>
                        {dateMeta && (
                          <span className="meta-pill" style={{ color: dateMeta.color }}>
                            <Calendar size={11} />
                            {dateMeta.label}
                            {task.recurrence && <Repeat size={10} />}
                          </span>
                        )}
                        {task.durationMinutes && (
                          <span className="meta-pill">
                            <Clock size={11} /> {formatDuration(task.durationMinutes)}
                          </span>
                        )}
                        {subs.length > 0 && (
                          <span className="meta-pill tabular-nums">
                            {doneSubs}/{subs.length}
                          </span>
                        )}
                        {task.attachments.length > 0 && (
                          <span className="meta-pill" style={{ color: 'var(--info)' }}>
                            <HardDrive size={11} /> {task.attachments.length}
                          </span>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>

            <button
              type="button"
              className="inline-add-btn"
              style={{ marginTop: 8 }}
              onClick={() =>
                openQuickAdd({
                  projectId: projectIdForSections,
                  sectionId: effectiveGroup === 'default' ? (col.sectionId ?? null) : null,
                  priority:
                    effectiveGroup === 'priority' && col.key.startsWith('p')
                      ? (Number(col.key[1]) as Priority)
                      : undefined,
                })
              }
            >
              <Plus size={14} color="var(--accent)" />
              Añadir tarea
            </button>
          </section>
        );
      })}

      {projectIdForSections && effectiveGroup === 'default' && (
        <div>
          {addingCol ? (
            <form
              onSubmit={handleCreateCol}
              className="board-column"
              style={{ gap: 8, padding: 12 }}
            >
              <input
                autoFocus
                className="input"
                value={newColName}
                onChange={(e) => setNewColName(e.target.value)}
                placeholder="Nombre de columna..."
              />
              <div style={{ display: 'flex', gap: 6 }}>
                <button type="submit" className="btn btn-primary btn-sm">
                  Añadir
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setAddingCol(false)}
                >
                  Cancelar
                </button>
              </div>
            </form>
          ) : (
            <button type="button" className="board-add-col" onClick={() => setAddingCol(true)}>
              <Plus size={15} /> Añadir sección
            </button>
          )}
        </div>
      )}
    </div>
  );
};
