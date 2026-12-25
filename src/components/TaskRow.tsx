import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Calendar,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Flag,
  GitBranch,
  GripVertical,
  HardDrive,
  MessageSquare,
  Repeat,
  RotateCw,
  Target,
  Trash2,
} from 'lucide-react';
import { useSelectionActions, useSelectionState } from '../context/SelectionContext';
import { useUiModalActions } from '../context/UiModalContext';
import { useWorkspaceActions, useWorkspaceData } from '../context/WorkspaceContext';
import { useClickOutside } from '../hooks/useClickOutside';
import {
  addDays,
  formatDuration,
  formatShortDateES,
  getDateBadgeMeta,
  getNextMondayDate,
  getTodayStr,
  getWeekendDate,
} from '../lib/dateUtils';
import { computeNextRecurrenceDate } from '../lib/nlpParser';
import { SPRING_GESTURE, SPRING_UI } from '../lib/physics';
import { PRIORITY_META, getReadableAccentColor } from '../types/models';
import type { Task } from '../types/models';

const EMPTY_TASKS: Task[] = [];

interface TaskRowProps {
  task: Task;
  showProject?: boolean;
  reorderable?: boolean;
  focused?: boolean;
  dropIndicator?: 'before' | 'after' | null;
  onPointerDragStart?: (e: React.PointerEvent, task: Task) => void;
  orderedVisibleIds?: string[];
}

const TaskRowInner: React.FC<TaskRowProps> = ({
  task,
  showProject = true,
  reorderable = true,
  focused = false,
  dropIndicator = null,
  onPointerDragStart,
  orderedVisibleIds,
}) => {
  const { projectsById, labelsById, subtasksByParentId, resolvedTheme } = useWorkspaceData();
  const { toggleCompleteTask, deleteTask, updateTask } = useWorkspaceActions();
  const { setSelectedTaskId } = useUiModalActions();
  const { selectedTaskIds, selectionMode } = useSelectionState();
  const { toggleSelectTask } = useSelectionActions();

  const [subtasksExpanded, setSubtasksExpanded] = useState(false);
  const [completingVisual, setCompletingVisual] = useState(false);
  const [recurringPulseDate, setRecurringPulseDate] = useState<string | null>(null);
  const [dateMenuOpen, setDateMenuOpen] = useState(false);
  const completeTimerRef = useRef<number | null>(null);
  const pulseTimerRef = useRef<number | null>(null);
  const toggleCompleteRef = useRef(toggleCompleteTask);
  toggleCompleteRef.current = toggleCompleteTask;
  const taskIdRef = useRef(task.id);
  taskIdRef.current = task.id;
  const datePopoverRef = useRef<HTMLDivElement>(null);

  useClickOutside(datePopoverRef, () => setDateMenuOpen(false), dateMenuOpen);

  useEffect(() => {
    return () => {
      if (completeTimerRef.current !== null) {
        window.clearTimeout(completeTimerRef.current);
        completeTimerRef.current = null;
        toggleCompleteRef.current(taskIdRef.current);
      }
      if (pulseTimerRef.current !== null) {
        window.clearTimeout(pulseTimerRef.current);
        pulseTimerRef.current = null;
      }
    };
  }, []);

  const project = projectsById.get(task.projectId);
  const subtasks = subtasksByParentId.get(task.id) ?? EMPTY_TASKS;
  const doneSubtasks = subtasks.filter((t) => t.completed).length;
  const dateMeta = task.dueDate ? getDateBadgeMeta(task.dueDate, task.dueTime) : null;
  const isBatchSelected = selectedTaskIds.has(task.id);

  const taskLabels = task.labelIds
    .map((id) => labelsById.get(id))
    .filter((l): l is NonNullable<typeof l> => Boolean(l));

  const handleCompleteClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (task.completed) {
      toggleCompleteTask(task.id);
      return;
    }
    if (completeTimerRef.current) return;

    if (task.recurrence) {
      const nextDate = computeNextRecurrenceDate(task.dueDate, task.recurrence);
      setCompletingVisual(true);
      setRecurringPulseDate(nextDate);
      completeTimerRef.current = window.setTimeout(() => {
        completeTimerRef.current = null;
        toggleCompleteTask(task.id);
        setCompletingVisual(false);
        pulseTimerRef.current = window.setTimeout(() => {
          pulseTimerRef.current = null;
          setRecurringPulseDate(null);
        }, 900);
      }, 420);
      return;
    }

    setCompletingVisual(true);
    completeTimerRef.current = window.setTimeout(() => {
      completeTimerRef.current = null;
      toggleCompleteTask(task.id);
      setCompletingVisual(false);
    }, 420);
  };

  const activateRow = (shiftKey: boolean) => {
    if (shiftKey || selectionMode || selectedTaskIds.size > 0) {
      toggleSelectTask(task.id, shiftKey, orderedVisibleIds);
      return;
    }
    setSelectedTaskId(task.id);
  };

  const handleRowClick = (e: React.MouseEvent) => {
    if (e.shiftKey || selectionMode || selectedTaskIds.size > 0) {
      e.preventDefault();
    }
    activateRow(e.shiftKey);
  };

  const handleRowKeyDown = (e: React.KeyboardEvent) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      activateRow(e.shiftKey);
    }
  };

  const cyclePriority = (e: React.MouseEvent) => {
    e.stopPropagation();
    const next = task.priority === 4 ? 1 : ((task.priority + 1) as 1 | 2 | 3 | 4);
    updateTask(task.id, { priority: next }, true);
  };

  const today = getTodayStr();
  const quickDateChoices = [
    { label: 'Hoy', date: today },
    { label: 'Mañana', date: addDays(today, 1) },
    { label: 'Fin de semana', date: getWeekendDate() },
    { label: 'Próximo lunes', date: getNextMondayDate() },
    { label: 'Sin fecha', date: null },
  ];

  return (
    <div>
      <div
        data-task-id={task.id}
        className={`task-row ${task.completed ? 'completed' : ''} ${
          completingVisual ? 'completing' : ''
        } ${recurringPulseDate ? 'recurring-pulse' : ''} ${
          isBatchSelected ? 'selected-batch' : ''
        } ${focused ? 'focused-row' : ''} ${
          dropIndicator === 'before' ? 'drop-before' : dropIndicator === 'after' ? 'drop-after' : ''
        }`}
      >
        {reorderable && onPointerDragStart && (
          <button
            type="button"
            className="task-drag-handle"
            aria-label={`Mover ${task.title}`}
            title="Arrastrar para reordenar"
            onPointerDown={(e) => onPointerDragStart(e, task)}
          >
            <GripVertical size={15} />
          </button>
        )}

        <div className="task-checkbox-hit">
          <motion.button
            type="button"
            className={`task-checkbox p${task.priority} ${
              task.completed || completingVisual ? 'checked' : ''
            }`}
            aria-label={task.completed ? 'Marcar como pendiente' : `Completar ${task.title}`}
            whileTap={{ scale: 0.85 }}
            animate={completingVisual ? { scale: [1, 1.18, 1] } : { scale: 1 }}
            transition={SPRING_GESTURE}
            onClick={handleCompleteClick}
          >
            <Check size={12} strokeWidth={3} className="check-icon" />
          </motion.button>
        </div>

        <div
          className="task-row-body"
          role="button"
          tabIndex={0}
          onClick={handleRowClick}
          onKeyDown={handleRowKeyDown}
        >
          <div className="task-row-title">{task.title}</div>
          {task.description && <div className="task-row-desc">{task.description}</div>}

          {recurringPulseDate && (
            <div className="recurring-next-banner">
              <RotateCw size={13} aria-hidden="true" />
              Siguiente: {formatShortDateES(recurringPulseDate)}
            </div>
          )}

          <div className="task-row-meta">
            {subtasks.length > 0 && (
              <button
                type="button"
                className="meta-pill"
                aria-expanded={subtasksExpanded}
                style={{ color: 'var(--text-secondary)' }}
                onClick={(e) => {
                  e.stopPropagation();
                  setSubtasksExpanded((v) => !v);
                }}
              >
                {subtasksExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                <GitBranch size={12} aria-hidden="true" />
                <span className="tabular-nums">
                  {doneSubtasks}/{subtasks.length}
                </span>
              </button>
            )}

            {dateMeta && (
              <div
                className="popover-anchor"
                ref={datePopoverRef}
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  className="meta-date-btn"
                  aria-expanded={dateMenuOpen}
                  style={{ color: dateMeta.color, fontWeight: 500 }}
                  title="Cambiar fecha rápido"
                  onClick={() => setDateMenuOpen((v) => !v)}
                >
                  <Calendar size={12} aria-hidden="true" />
                  <span>{dateMeta.label}</span>
                  {task.recurrence && <Repeat size={12} aria-hidden="true" />}
                </button>
                <AnimatePresence>
                  {dateMenuOpen && (
                    <motion.div
                      className="popover-menu left"
                      style={{ minWidth: 190 }}
                      initial={{ opacity: 0, scale: 0.94, y: -4 }}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.94, y: -4 }}
                      transition={SPRING_UI}
                    >
                      {quickDateChoices.map((choice) => (
                        <button
                          key={choice.label}
                          type="button"
                          className="nav-item"
                          style={{ fontSize: 'var(--text-sm)', padding: '6px 8px' }}
                          onClick={() => {
                            updateTask(task.id, { dueDate: choice.date }, true);
                            setDateMenuOpen(false);
                          }}
                        >
                          <span>{choice.label}</span>
                          {choice.date && (
                            <span style={{ color: 'var(--text-tertiary)', fontSize: 'var(--text-sm)' }}>
                              {formatShortDateES(choice.date)}
                            </span>
                          )}
                        </button>
                      ))}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            )}

            {task.durationMinutes && (
              <span className="meta-pill tabular-nums">
                <Clock size={12} aria-hidden="true" />
                {formatDuration(task.durationMinutes)}
              </span>
            )}

            {task.deadline && (
              <span className="meta-pill" style={{ color: 'var(--warning)' }}>
                <Target size={12} aria-hidden="true" />
                Plazo {formatShortDateES(task.deadline)}
              </span>
            )}

            {task.attachments.length > 0 && (
              <span className="meta-pill" style={{ color: 'var(--info)' }}>
                <HardDrive size={12} aria-hidden="true" />
                {task.attachments.length} Drive
              </span>
            )}

            {task.comments.length > 0 && (
              <span className="meta-pill tabular-nums">
                <MessageSquare size={12} aria-hidden="true" />
                {task.comments.length}
              </span>
            )}

            {taskLabels.map((lbl) => (
              <span
                key={lbl.id}
                className="meta-pill"
                style={{ color: getReadableAccentColor(lbl.color, resolvedTheme), fontWeight: 500 }}
              >
                @{lbl.name}
              </span>
            ))}

            {showProject && project && (
              <span className="meta-project">
                <span>{project.name}</span>
                <span
                  className="project-dot"
                  style={{ background: getReadableAccentColor(project.color, resolvedTheme) }}
                />
              </span>
            )}
          </div>
        </div>

        <div className="task-row-actions">
          <button
            type="button"
            className="icon-btn sm"
            aria-label={`Cambiar prioridad (actual: ${PRIORITY_META[task.priority].short})`}
            title={`Cambiar prioridad (${PRIORITY_META[task.priority].short})`}
            onClick={cyclePriority}
          >
            <Flag size={14} color={PRIORITY_META[task.priority].color} />
          </button>
          <button
            type="button"
            className="icon-btn sm"
            aria-label="Eliminar tarea"
            title="Eliminar tarea"
            onClick={(e) => {
              e.stopPropagation();
              deleteTask(task.id);
            }}
          >
            <Trash2 size={14} />
          </button>
        </div>
      </div>

      <AnimatePresence initial={false}>
        {subtasksExpanded && subtasks.length > 0 && (
          <motion.div
            className="subtask-list"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={SPRING_UI}
            style={{ overflow: 'hidden' }}
          >
            {subtasks.map((sub) => (
              <TaskRow key={sub.id} task={sub} showProject={false} reorderable={false} />
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export const TaskRow = React.memo(TaskRowInner);
