import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, Check, Clock, HardDrive, Plus, Repeat, Trash2 } from 'lucide-react';
import { useToastActions } from '../context/ToastContext';
import { useUiModalActions } from '../context/UiModalContext';
import { useWorkspaceActions, useWorkspaceData } from '../context/WorkspaceContext';
import { formatDuration, getDateBadgeMeta } from '../lib/dateUtils';
import { groupTasks, sortTasks } from '../lib/taskUtils';
import { getReadableAccentColor } from '../types/models';
import type { GroupBy, Priority, SortBy, Task } from '../types/models';

const EMPTY_TASKS: Task[] = [];

interface BoardViewProps {
  tasks: Task[];
  projectIdForSections?: string;
  sortBy: SortBy;
  groupBy: GroupBy;
  showCompleted: boolean;
}

interface BoardDragState {
  task: Task;
  sourceGroupKey: string;
  startX: number;
  startY: number;
  offsetX: number;
  offsetY: number;
  curX: number;
  curY: number;
  active: boolean;
  targetColKey: string | null;
}

export const BoardView: React.FC<BoardViewProps> = ({
  tasks,
  projectIdForSections,
  sortBy,
  groupBy,
  showCompleted,
}) => {
  const { data, subtasksByParentId, resolvedTheme } = useWorkspaceData();
  const { addTask, addSection, deleteSection, updateTask, toggleCompleteTask } =
    useWorkspaceActions();
  const { setSelectedTaskId } = useUiModalActions();
  const { pushToast } = useToastActions();

  const [addingCol, setAddingCol] = useState(false);
  const [newColName, setNewColName] = useState('');
  const [inlineColKey, setInlineColKey] = useState<string | null>(null);
  const [inlineTitle, setInlineTitle] = useState('');
  const inlineInputRef = useRef<HTMLInputElement>(null);

  const [dragState, setDragState] = useState<BoardDragState | null>(null);
  const dragRef = useRef<BoardDragState | null>(null);
  const suppressClickRef = useRef(false);
  const isDragging = Boolean(dragState);

  const effectiveGroup: GroupBy =
    groupBy === 'default' && !projectIdForSections ? 'priority' : groupBy;

  const groups = useMemo(() => {
    const presentIds = new Set(tasks.map((t) => t.id));
    const filtered = tasks.filter(
      (t) => (!t.parentId || !presentIds.has(t.parentId)) && (showCompleted || !t.completed)
    );
    const sorted = sortTasks(filtered, sortBy);
    return groupTasks(sorted, effectiveGroup, data, projectIdForSections);
  }, [tasks, showCompleted, sortBy, effectiveGroup, data, projectIdForSections]);

  const applyDrop = (task: Task, targetKey: string, sourceKey: string) => {
    const col = groups.find((g) => g.key === targetKey);
    if (!col || targetKey === sourceKey) return;

    if (effectiveGroup === 'default' && col.sectionId !== undefined) {
      updateTask(task.id, { sectionId: col.sectionId });
    } else if (effectiveGroup === 'priority' && targetKey.startsWith('p')) {
      const p = Number(targetKey[1]) as Priority;
      if (p >= 1 && p <= 4) updateTask(task.id, { priority: p });
    } else if (effectiveGroup === 'project' && targetKey.startsWith('proj:')) {
      updateTask(task.id, { projectId: targetKey.slice(5), sectionId: null });
    } else if (effectiveGroup === 'date' && targetKey.startsWith('date:')) {
      const val = targetKey.slice(5);
      if (val === 'none') {
        updateTask(task.id, { dueDate: null });
      } else if (val === 'overdue') {
        pushToast('No se puede mover una tarea a la columna de vencidas.');
      } else {
        updateTask(task.id, { dueDate: val });
      }
    } else if (effectiveGroup === 'label' && targetKey.startsWith('lbl:')) {
      const targetLbl = targetKey.slice(4);
      const oldLbl = sourceKey.startsWith('lbl:') ? sourceKey.slice(4) : null;
      let nextIds = oldLbl ? task.labelIds.filter((id) => id !== oldLbl) : [...task.labelIds];
      if (targetLbl !== 'none' && !nextIds.includes(targetLbl)) {
        nextIds = [...nextIds, targetLbl];
      } else if (targetLbl === 'none') {
        nextIds = [];
      }
      updateTask(task.id, { labelIds: nextIds });
    }
  };

  const applyDropRef = useRef(applyDrop);
  applyDropRef.current = applyDrop;

  useEffect(() => {
    if (!isDragging) return undefined;

    const onMove = (e: PointerEvent) => {
      const cur = dragRef.current;
      if (!cur) return;
      const dist = Math.hypot(e.clientX - cur.startX, e.clientY - cur.startY);
      const active = cur.active || dist >= 10;
      let targetColKey: string | null = null;
      if (active) {
        const el = document.elementFromPoint(e.clientX, e.clientY);
        const colEl = el?.closest<HTMLElement>('[data-board-col-key]');
        targetColKey = colEl?.dataset.boardColKey || null;
      }
      const next: BoardDragState = {
        ...cur,
        curX: e.clientX,
        curY: e.clientY,
        active,
        targetColKey,
      };
      dragRef.current = next;
      setDragState(next);
    };

    const onUp = () => {
      const cur = dragRef.current;
      dragRef.current = null;
      setDragState(null);
      if (!cur || !cur.active) return;
      suppressClickRef.current = true;
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 60);
      if (cur.targetColKey) {
        applyDropRef.current(cur.task, cur.targetColKey, cur.sourceGroupKey);
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [isDragging]);

  const startCardDrag = (e: React.PointerEvent, task: Task, sourceGroupKey: string) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button')) return;
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const initial: BoardDragState = {
      task,
      sourceGroupKey,
      startX: e.clientX,
      startY: e.clientY,
      offsetX: e.clientX - rect.left,
      offsetY: e.clientY - rect.top,
      curX: e.clientX,
      curY: e.clientY,
      active: false,
      targetColKey: null,
    };
    dragRef.current = initial;
    setDragState(initial);
  };

  const handleInlineAdd = (e: React.FormEvent, colKey: string, sectionId?: string | null) => {
    e.preventDefault();
    const clean = inlineTitle.trim();
    if (!clean) return;
    addTask({
      title: clean,
      projectId:
        effectiveGroup === 'project' && colKey.startsWith('proj:')
          ? colKey.slice(5)
          : projectIdForSections ?? 'inbox',
      sectionId: effectiveGroup === 'default' ? sectionId ?? null : null,
      dueDate:
        effectiveGroup === 'date' &&
        colKey.startsWith('date:') &&
        colKey !== 'date:none' &&
        colKey !== 'date:overdue'
          ? colKey.slice(5)
          : null,
      priority:
        effectiveGroup === 'priority' && colKey.startsWith('p')
          ? (Number(colKey[1]) as Priority)
          : 4,
      labelIds:
        effectiveGroup === 'label' && colKey.startsWith('lbl:') && colKey !== 'lbl:none'
          ? [colKey.slice(4)]
          : [],
    });
    setInlineTitle('');
    window.requestAnimationFrame(() => inlineInputRef.current?.focus());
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
        const isDropTarget = dragState?.active && dragState.targetColKey === col.key;

        return (
          <section
            key={col.key}
            data-board-col-key={col.key}
            className={`board-column ${isDropTarget ? 'drop-target-active' : ''}`}
          >
            <div className="board-column-header">
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 7,
                  color: col.color?.startsWith('#')
                    ? getReadableAccentColor(col.color, resolvedTheme)
                    : col.color || 'var(--text-primary)',
                }}
              >
                {col.label || 'Tareas'}
                <span className="section-count tabular-nums">{col.tasks.length}</span>
              </span>
              {isSection && col.sectionId && (
                <button
                  type="button"
                  className="icon-btn sm"
                  aria-label="Eliminar sección"
                  title="Eliminar sección"
                  onClick={() => deleteSection(col.sectionId!)}
                >
                  <Trash2 size={14} />
                </button>
              )}
            </div>

            <div className="board-column-cards">
              {col.tasks.map((task) => {
                const dateMeta = task.dueDate ? getDateBadgeMeta(task.dueDate, task.dueTime) : null;
                const subs = subtasksByParentId.get(task.id) ?? EMPTY_TASKS;
                const doneSubs = subs.filter((s) => s.completed).length;
                const isDraggingSource = dragState?.active && dragState.task.id === task.id;

                return (
                  <article
                    key={task.id}
                    role="button"
                    tabIndex={0}
                    className={`board-card ${task.completed ? 'completed' : ''} ${
                      isDraggingSource ? 'is-dragging-source' : ''
                    }`}
                    onPointerDown={(e) => startCardDrag(e, task, col.key)}
                    onClick={() => {
                      if (suppressClickRef.current) return;
                      setSelectedTaskId(task.id);
                    }}
                    onKeyDown={(e) => {
                      if (e.target !== e.currentTarget) return;
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedTaskId(task.id);
                      }
                    }}
                  >
                    <button
                      type="button"
                      className={`task-checkbox p${task.priority} ${task.completed ? 'checked' : ''}`}
                      aria-label={task.completed ? 'Marcar pendiente' : `Completar ${task.title}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleCompleteTask(task.id);
                      }}
                    >
                      <Check size={12} strokeWidth={3} className="check-icon" />
                    </button>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div
                        style={{
                          fontSize: 'var(--text-body)',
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
                            <Calendar size={12} aria-hidden="true" />
                            {dateMeta.label}
                            {task.recurrence && <Repeat size={11} aria-hidden="true" />}
                          </span>
                        )}
                        {task.durationMinutes && (
                          <span className="meta-pill tabular-nums">
                            <Clock size={12} aria-hidden="true" /> {formatDuration(task.durationMinutes)}
                          </span>
                        )}
                        {subs.length > 0 && (
                          <span className="meta-pill tabular-nums">
                            {doneSubs}/{subs.length}
                          </span>
                        )}
                        {task.attachments.length > 0 && (
                          <span className="meta-pill" style={{ color: 'var(--info)' }}>
                            <HardDrive size={12} aria-hidden="true" /> {task.attachments.length}
                          </span>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>

            {inlineColKey === col.key ? (
              <form
                onSubmit={(e) => handleInlineAdd(e, col.key, col.sectionId)}
                style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 6 }}
              >
                <input
                  ref={inlineInputRef}
                  autoFocus
                  className="input"
                  aria-label="Nueva tarea en columna"
                  maxLength={500}
                  value={inlineTitle}
                  onChange={(e) => setInlineTitle(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      setInlineColKey(null);
                      setInlineTitle('');
                    }
                  }}
                  placeholder="Título y Enter para añadir..."
                />
                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    type="submit"
                    className="btn btn-primary btn-sm"
                    disabled={!inlineTitle.trim()}
                  >
                    Añadir
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => {
                      setInlineColKey(null);
                      setInlineTitle('');
                    }}
                  >
                    Cerrar
                  </button>
                </div>
              </form>
            ) : (
              <button
                type="button"
                className="inline-add-btn"
                style={{ marginTop: 8 }}
                onClick={() => {
                  setInlineColKey(col.key);
                  setInlineTitle('');
                }}
              >
                <Plus size={15} color="var(--accent)" aria-hidden="true" />
                Añadir tarea
              </button>
            )}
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
                aria-label="Nombre de nueva sección"
                maxLength={120}
                value={newColName}
                onChange={(e) => setNewColName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setAddingCol(false);
                    setNewColName('');
                  }
                }}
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
              <Plus size={15} aria-hidden="true" /> Añadir sección
            </button>
          )}
        </div>
      )}

      {dragState?.active && (
        <div
          className="drag-ghost"
          style={{
            left: dragState.curX - dragState.offsetX,
            top: dragState.curY - dragState.offsetY,
          }}
        >
          {dragState.task.title}
        </div>
      )}
    </div>
  );
};
