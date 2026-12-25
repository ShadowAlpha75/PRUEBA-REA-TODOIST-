import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Calendar, CheckCircle2, Flag, Trash2, X } from 'lucide-react';
import { useSelectionActions, useSelectionState } from '../context/SelectionContext';
import { useUiModalActions } from '../context/UiModalContext';
import { useWorkspaceActions } from '../context/WorkspaceContext';
import { addDays, getTodayStr } from '../lib/dateUtils';
import { SPRING_UI } from '../lib/physics';
import type { Priority } from '../types/models';

export const BatchActionBar: React.FC = () => {
  const { selectedTaskIds } = useSelectionState();
  const { clearSelection } = useSelectionActions();
  const { batchUpdateTasks, batchCompleteTasks, batchDeleteTasks } = useWorkspaceActions();
  const { requestConfirm } = useUiModalActions();

  const count = selectedTaskIds.size;

  const handleDelete = () => {
    requestConfirm({
      title: count === 1 ? 'Eliminar 1 tarea' : `Eliminar ${count} tareas`,
      message:
        count === 1
          ? 'La tarea seleccionada y sus subtareas se eliminarán de la lista. Podrás deshacerlo inmediatamente.'
          : 'Las tareas seleccionadas y sus subtareas se eliminarán de la lista. Podrás deshacerlo inmediatamente.',
      confirmLabel: 'Eliminar',
      danger: true,
      onConfirm: batchDeleteTasks,
    });
  };

  return (
    <AnimatePresence>
      {count > 0 && (
        <motion.div
          className="batch-action-bar"
          role="toolbar"
          aria-label="Acciones por lotes"
          initial={{ opacity: 0, y: 18, x: '-50%', scale: 0.96 }}
          animate={{ opacity: 1, y: 0, x: '-50%', scale: 1 }}
          exit={{ opacity: 0, y: 14, x: '-50%', scale: 0.96 }}
          transition={SPRING_UI}
        >
          <span className="batch-count tabular-nums">
            {count === 1 ? '1 seleccionada' : `${count} seleccionadas`}
          </span>

          <button type="button" className="btn btn-primary btn-sm" onClick={batchCompleteTasks}>
            <CheckCircle2 size={14} aria-hidden="true" />
            Completar
          </button>

          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => batchUpdateTasks({ dueDate: getTodayStr() })}
          >
            <Calendar size={14} aria-hidden="true" />
            Hoy
          </button>

          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => batchUpdateTasks({ dueDate: addDays(getTodayStr(), 1) })}
          >
            Mañana
          </button>

          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <Flag size={13} style={{ color: 'var(--text-secondary)' }} aria-hidden="true" />
            <select
              className="select"
              style={{ width: 'auto', padding: '4px 8px', fontSize: 'var(--text-sm)' }}
              aria-label="Cambiar prioridad en lote"
              defaultValue=""
              onChange={(e) => {
                if (!e.target.value) return;
                batchUpdateTasks({ priority: Number(e.target.value) as Priority });
                e.target.value = '';
              }}
            >
              <option value="">Prioridad</option>
              <option value="1">P1 Urgente</option>
              <option value="2">P2 Alta</option>
              <option value="3">P3 Media</option>
              <option value="4">P4 Normal</option>
            </select>
          </div>

          <button type="button" className="btn btn-danger btn-sm" onClick={handleDelete}>
            <Trash2 size={14} aria-hidden="true" />
            Eliminar
          </button>

          <button
            type="button"
            className="icon-btn sm"
            aria-label="Limpiar selección"
            onClick={clearSelection}
          >
            <X size={15} />
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
