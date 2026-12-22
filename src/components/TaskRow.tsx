import React, { useState } from 'react';
import {
  Calendar,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Flag,
  GitBranch,
  HardDrive,
  MessageSquare,
  Repeat,
  Target,
  Trash2,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatDuration, formatShortDateES, getDateBadgeMeta } from '../lib/dateUtils';
import { PRIORITY_META, Task } from '../types/models';

interface TaskRowProps {
  task: Task;
  showProject?: boolean;
  draggable?: boolean;
  onDragStart?: (e: React.DragEvent, taskId: string) => void;
}

export const TaskRow: React.FC<TaskRowProps> = ({
  task,
  showProject = true,
  draggable = true,
  onDragStart,
}) => {
  const { data, toggleCompleteTask, setSelectedTaskId, deleteTask, updateTask } = useApp();
  const [subtasksExpanded, setSubtasksExpanded] = useState(false);

  const project = data.projects.find((p) => p.id === task.projectId);
  const subtasks = data.tasks.filter((t) => t.parentId === task.id);
  const doneSubtasks = subtasks.filter((t) => t.completed).length;
  const dateMeta = task.dueDate ? getDateBadgeMeta(task.dueDate, task.dueTime) : null;

  const taskLabels = task.labelIds
    .map((id) => data.labels.find((l) => l.id === id))
    .filter((l): l is NonNullable<typeof l> => Boolean(l));

  const cyclePriority = (e: React.MouseEvent) => {
    e.stopPropagation();
    const next = task.priority === 4 ? 1 : ((task.priority + 1) as 1 | 2 | 3 | 4);
    updateTask(task.id, { priority: next }, true);
  };

  return (
    <div>
      <div
        className={`task-row ${task.completed ? 'completed' : ''}`}
        draggable={draggable}
        onDragStart={(e) => {
          e.dataTransfer.setData('text/task-id', task.id);
          e.dataTransfer.effectAllowed = 'move';
          onDragStart?.(e, task.id);
        }}
      >
        <button
          type="button"
          className={`task-checkbox p${task.priority} ${task.completed ? 'checked' : ''}`}
          aria-label={task.completed ? 'Marcar como pendiente' : `Completar ${task.title}`}
          onClick={(e) => {
            e.stopPropagation();
            toggleCompleteTask(task.id);
          }}
        >
          <Check size={11} strokeWidth={3} className="check-icon" />
        </button>

        <div className="task-row-body" onClick={() => setSelectedTaskId(task.id)}>
          <div className="task-row-title">{task.title}</div>
          {task.description && <div className="task-row-desc">{task.description}</div>}

          <div className="task-row-meta">
            {subtasks.length > 0 && (
              <button
                type="button"
                className="meta-pill"
                style={{ color: 'var(--text-secondary)' }}
                onClick={(e) => {
                  e.stopPropagation();
                  setSubtasksExpanded((v) => !v);
                }}
              >
                {subtasksExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                <GitBranch size={11} />
                <span className="tabular-nums">
                  {doneSubtasks}/{subtasks.length}
                </span>
              </button>
            )}

            {dateMeta && (
              <span className="meta-pill" style={{ color: dateMeta.color, fontWeight: 500 }}>
                <Calendar size={11} />
                {dateMeta.label}
                {task.recurrence && <Repeat size={10} />}
              </span>
            )}

            {task.durationMinutes && (
              <span className="meta-pill">
                <Clock size={11} />
                {formatDuration(task.durationMinutes)}
              </span>
            )}

            {task.deadline && (
              <span className="meta-pill" style={{ color: 'var(--warning)' }}>
                <Target size={11} />
                Plazo {formatShortDateES(task.deadline)}
              </span>
            )}

            {task.attachments.length > 0 && (
              <span className="meta-pill" style={{ color: 'var(--info)' }}>
                <HardDrive size={11} />
                {task.attachments.length} Drive
              </span>
            )}

            {task.comments.length > 0 && (
              <span className="meta-pill">
                <MessageSquare size={11} />
                {task.comments.length}
              </span>
            )}

            {taskLabels.map((lbl) => (
              <span
                key={lbl.id}
                className="meta-pill"
                style={{ color: lbl.color, fontWeight: 500 }}
              >
                @{lbl.name}
              </span>
            ))}

            {showProject && project && (
              <span className="meta-project">
                <span>{project.name}</span>
                <span className="project-dot" style={{ background: project.color }} />
              </span>
            )}
          </div>
        </div>

        <div className="task-row-actions">
          <button
            type="button"
            className="icon-btn sm"
            title={`Cambiar prioridad (actual: ${PRIORITY_META[task.priority].short})`}
            onClick={cyclePriority}
          >
            <Flag size={14} color={PRIORITY_META[task.priority].color} />
          </button>
          <button
            type="button"
            className="icon-btn sm"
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

      {subtasksExpanded && subtasks.length > 0 && (
        <div className="subtask-list">
          {subtasks.map((sub) => (
            <TaskRow key={sub.id} task={sub} showProject={false} draggable={false} />
          ))}
        </div>
      )}
    </div>
  );
};
