import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CalendarClock, CheckCircle2, ChevronDown, ChevronRight, Plus, Trash2 } from 'lucide-react';
import { useUiModalActions } from '../context/UiModalContext';
import { useWorkspaceActions, useWorkspaceData } from '../context/WorkspaceContext';
import { useClickOutside } from '../hooks/useClickOutside';
import { useTodayStr } from '../hooks/useTodayStr';
import { addDays } from '../lib/dateUtils';
import { SPRING_UI } from '../lib/physics';
import { groupTasks, sortTasks } from '../lib/taskUtils';
import { getReadableAccentColor } from '../types/models';
import type { GroupBy, Priority, SortBy, Task } from '../types/models';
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
  defaultLabelId?: string | null;
  focusedTaskId?: string | null;
}

interface PointerDragState {
  task: Task;
  startX: number;
  startY: number;
  offsetX: number;
  offsetY: number;
  curX: number;
  curY: number;
  active: boolean;
  targetTaskId: string | null;
  targetPos: 'before' | 'after' | null;
  targetSectionKey: string | null;
  targetSectionId: string | null | undefined;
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
  defaultLabelId = null,
  focusedTaskId = null,
}) => {
  const { data, sectionsById, resolvedTheme } = useWorkspaceData();
  const {
    addTask,
    addSection,
    updateSection,
    deleteSection,
    updateTask,
    reorderTask,
    rescheduleOverdueTo,
  } = useWorkspaceActions();
  const { openQuickAdd } = useUiModalActions();

  const [collapsedKeys, setCollapsedKeys] = useState<Set<string>>(new Set());
  const [animatingKeys, setAnimatingKeys] = useState<Set<string>>(new Set());
  const [addingSection, setAddingSection] = useState(false);
  const [sectionName, setSectionName] = useState('');
  const [rescheduleOpen, setRescheduleOpen] = useState(false);
  const [inlineAddKey, setInlineAddKey] = useState<string | null>(null);
  const [inlineTitle, setInlineTitle] = useState('');
  const inlineInputRef = useRef<HTMLInputElement>(null);
  const rescheduleRef = useRef<HTMLDivElement>(null);

  const [dragState, setDragState] = useState<PointerDragState | null>(null);
  const dragRef = useRef<PointerDragState | null>(null);
  const isDragging = Boolean(dragState);

  useClickOutside(rescheduleRef, () => setRescheduleOpen(false), rescheduleOpen);

  const todayStr = useTodayStr();

  const { overdueTasks, completedTasks, groups, orderedVisibleIds } = useMemo(() => {
    const presentIds = new Set(tasks.map((t) => t.id));
    const topTasks = tasks.filter((t) => !t.parentId || !presentIds.has(t.parentId));
    const activeTasks = topTasks.filter((t) => !t.completed);
    const completed = topTasks.filter((t) => t.completed);

    const overdue = showOverdueSection
      ? sortTasks(
          activeTasks.filter((t) => t.dueDate && t.dueDate < todayStr),
          sortBy
        )
      : [];

    const mainTasks = showOverdueSection
      ? activeTasks.filter((t) => !t.dueDate || t.dueDate >= todayStr)
      : activeTasks;

    const sortedMain = sortTasks(mainTasks, sortBy);
    const grouped = groupTasks(sortedMain, groupBy, data, projectIdForSections);
    const visibleIds = [
      ...overdue.map((t) => t.id),
      ...grouped.flatMap((g) => g.tasks.map((t) => t.id)),
    ];
    return {
      overdueTasks: overdue,
      completedTasks: completed,
      groups: grouped,
      orderedVisibleIds: visibleIds,
    };
  }, [tasks, showOverdueSection, todayStr, sortBy, groupBy, data, projectIdForSections]);

  const markAnimating = (key: string, active: boolean) => {
    setAnimatingKeys((prev) => {
      const has = prev.has(key);
      if (active === has) return prev;
      const next = new Set(prev);
      if (active) next.add(key);
      else next.delete(key);
      return next;
    });
  };

  const toggleKey = (key: string) => {
    setCollapsedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  // Arrastre por Pointer Events (reordenado vertical + cambio de sección con umbral 10 px)
  useEffect(() => {
    if (!isDragging) return undefined;

    const onMove = (e: PointerEvent) => {
      const cur = dragRef.current;
      if (!cur) return;
      const dist = Math.hypot(e.clientX - cur.startX, e.clientY - cur.startY);
      const active = cur.active || dist >= 10;

      let targetTaskId: string | null = null;
      let targetPos: 'before' | 'after' | null = null;
      let targetSectionKey: string | null = null;
      let targetSectionId: string | null | undefined = undefined;

      if (active) {
        const el = document.elementFromPoint(e.clientX, e.clientY);
        const rowEl = el?.closest<HTMLElement>('[data-task-id]');
        if (rowEl) {
          const hitId = rowEl.dataset.taskId || null;
          if (hitId && hitId !== cur.task.id) {
            const rect = rowEl.getBoundingClientRect();
            targetTaskId = hitId;
            targetPos = e.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
          }
        }
        const secEl = el?.closest<HTMLElement>('[data-section-key]');
        if (secEl) {
          targetSectionKey = secEl.dataset.sectionKey || null;
          const rawSecId = secEl.dataset.sectionId;
          targetSectionId = rawSecId === '__null__' ? null : rawSecId || undefined;
        }
      }

      const next: PointerDragState = {
        ...cur,
        curX: e.clientX,
        curY: e.clientY,
        active,
        targetTaskId,
        targetPos,
        targetSectionKey,
        targetSectionId,
      };
      dragRef.current = next;
      setDragState(next);
    };

    const onUp = () => {
      const cur = dragRef.current;
      dragRef.current = null;
      setDragState(null);
      if (!cur || !cur.active) return;

      const patch =
        groupBy === 'default' &&
        projectIdForSections &&
        cur.targetSectionId !== undefined &&
        cur.targetSectionId !== cur.task.sectionId
          ? { sectionId: cur.targetSectionId }
          : undefined;

      if (cur.targetTaskId && cur.targetPos) {
        reorderTask(cur.task.id, cur.targetTaskId, cur.targetPos, patch);
      } else if (patch) {
        updateTask(cur.task.id, patch);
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
  }, [isDragging, groupBy, projectIdForSections, reorderTask, updateTask]);

  const handlePointerDragStart = useCallback((e: React.PointerEvent, task: Task) => {
    if (e.button !== 0) return;
    const rowEl = (e.currentTarget as HTMLElement).closest<HTMLElement>('[data-task-id]');
    const rect = rowEl?.getBoundingClientRect();
    const initial: PointerDragState = {
      task,
      startX: e.clientX,
      startY: e.clientY,
      offsetX: rect ? e.clientX - rect.left : 20,
      offsetY: rect ? e.clientY - rect.top : 14,
      curX: e.clientX,
      curY: e.clientY,
      active: false,
      targetTaskId: null,
      targetPos: null,
      targetSectionKey: null,
      targetSectionId: undefined,
    };
    dragRef.current = initial;
    setDragState(initial);
  }, []);

  const handleInlineSubmit = (
    e: React.FormEvent,
    groupKey: string,
    groupSectionId?: string | null
  ) => {
    e.preventDefault();
    const clean = inlineTitle.trim();
    if (!clean) return;
    const projectId = groupKey.startsWith('proj:')
      ? groupKey.slice(5)
      : projectIdForSections ?? 'inbox';
    const priority =
      groupKey === 'p1' || groupKey === 'p2' || groupKey === 'p3' || groupKey === 'p4'
        ? (Number(groupKey[1]) as Priority)
        : undefined;
    const dueDate = groupKey.startsWith('date:')
      ? groupKey.slice(5) === 'none' || groupKey.slice(5) === 'overdue'
        ? defaultDueDate
        : groupKey.slice(5)
      : defaultDueDate;
    const labelIds =
      groupKey.startsWith('lbl:') && groupKey.slice(4) !== 'none'
        ? [groupKey.slice(4)]
        : defaultLabelId
          ? [defaultLabelId]
          : undefined;
    addTask({
      title: clean,
      projectId,
      sectionId: groupSectionId ?? null,
      dueDate,
      priority,
      labelIds,
    });
    setInlineTitle('');
    window.requestAnimationFrame(() => inlineInputRef.current?.focus());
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
              aria-expanded={!collapsedKeys.has('overdue')}
              onClick={() => toggleKey('overdue')}
            >
              {collapsedKeys.has('overdue') ? <ChevronRight size={15} /> : <ChevronDown size={15} />}
              Vencidas <span className="section-count tabular-nums">{overdueTasks.length}</span>
            </button>
            <div className="popover-anchor" ref={rescheduleRef}>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ color: 'var(--accent-text)' }}
                aria-expanded={rescheduleOpen}
                onClick={() => setRescheduleOpen((v) => !v)}
              >
                <CalendarClock size={14} aria-hidden="true" /> Reprogramar
              </button>
              <AnimatePresence>
                {rescheduleOpen && (
                  <motion.div
                    className="popover-menu"
                    style={{ minWidth: 200 }}
                    initial={{ opacity: 0, scale: 0.95, y: -4 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.95, y: -4 }}
                    transition={SPRING_UI}
                  >
                    <button
                      type="button"
                      className="nav-item"
                      onClick={() => {
                        rescheduleOverdueTo(
                          todayStr,
                          overdueTasks.map((t) => t.id)
                        );
                        setRescheduleOpen(false);
                      }}
                    >
                      Mover a hoy
                    </button>
                    <button
                      type="button"
                      className="nav-item"
                      onClick={() => {
                        rescheduleOverdueTo(
                          addDays(todayStr, 1),
                          overdueTasks.map((t) => t.id)
                        );
                        setRescheduleOpen(false);
                      }}
                    >
                      Mover a mañana
                    </button>
                    <button
                      type="button"
                      className="nav-item"
                      onClick={() => {
                        rescheduleOverdueTo(
                          addDays(todayStr, 7),
                          overdueTasks.map((t) => t.id)
                        );
                        setRescheduleOpen(false);
                      }}
                    >
                      Próxima semana (+7d)
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
          <AnimatePresence initial={false}>
            {!collapsedKeys.has('overdue') && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                transition={SPRING_UI}
                onAnimationStart={() => markAnimating('overdue', true)}
                onAnimationComplete={() => markAnimating('overdue', false)}
                style={{ overflow: animatingKeys.has('overdue') ? 'hidden' : 'visible' }}
              >
                {overdueTasks.map((t) => (
                  <TaskRow
                    key={t.id}
                    task={t}
                    showProject={showProjectBadge}
                    focused={focusedTaskId === t.id}
                    reorderable={sortBy === 'manual'}
                    orderedVisibleIds={orderedVisibleIds}
                    dropIndicator={
                      dragState?.active && dragState.targetTaskId === t.id
                        ? dragState.targetPos
                        : null
                    }
                    onPointerDragStart={handlePointerDragStart}
                  />
                ))}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}

      {/* Grupos y Secciones */}
      {groups.map((group) => {
        const isSection = group.sectionId !== undefined && group.sectionId !== null;
        const secObj = isSection ? sectionsById.get(group.sectionId!) ?? null : null;
        const isCollapsed = secObj ? secObj.collapsed : collapsedKeys.has(group.key);
        const showHeader = Boolean(group.label);
        const isDropSec =
          dragState?.active &&
          groupBy === 'default' &&
          projectIdForSections &&
          dragState.targetSectionKey === group.key &&
          !dragState.targetTaskId;

        return (
          <div
            key={group.key}
            data-section-key={group.key}
            data-section-id={group.sectionId === null ? '__null__' : group.sectionId ?? ''}
            className={`task-section ${isDropSec ? 'drop-target-active' : ''}`}
            style={{ borderRadius: 8 }}
          >
            {showHeader && (
              <div className="task-section-header">
                <button
                  type="button"
                  className="task-section-title-btn"
                  style={
                    group.color
                      ? {
                          color: group.color.startsWith('#')
                            ? getReadableAccentColor(group.color, resolvedTheme)
                            : group.color,
                        }
                      : undefined
                  }
                  aria-expanded={!isCollapsed}
                  onClick={() => {
                    if (secObj) updateSection(secObj.id, { collapsed: !secObj.collapsed });
                    else toggleKey(group.key);
                  }}
                >
                  {isCollapsed ? <ChevronRight size={15} /> : <ChevronDown size={15} />}
                  {group.label}
                  <span className="section-count tabular-nums">{group.tasks.length}</span>
                </button>
                {secObj && (
                  <button
                    type="button"
                    className="icon-btn sm"
                    aria-label="Eliminar sección"
                    title="Eliminar sección"
                    onClick={() => deleteSection(secObj.id)}
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            )}

            <AnimatePresence initial={false}>
              {!isCollapsed && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={SPRING_UI}
                  onAnimationStart={() => markAnimating(group.key, true)}
                  onAnimationComplete={() => markAnimating(group.key, false)}
                  style={{ overflow: animatingKeys.has(group.key) ? 'hidden' : 'visible' }}
                >
                  {group.tasks.map((task) => (
                    <TaskRow
                      key={task.id}
                      task={task}
                      showProject={showProjectBadge}
                      focused={focusedTaskId === task.id}
                      reorderable={sortBy === 'manual'}
                      orderedVisibleIds={orderedVisibleIds}
                      dropIndicator={
                        dragState?.active && dragState.targetTaskId === task.id
                          ? dragState.targetPos
                          : null
                      }
                      onPointerDragStart={handlePointerDragStart}
                    />
                  ))}

                  {inlineAddKey === group.key ? (
                    <form
                      onSubmit={(e) => handleInlineSubmit(e, group.key, group.sectionId)}
                      style={{
                        display: 'flex',
                        gap: 8,
                        padding: '8px 0',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                      }}
                    >
                      <input
                        ref={inlineInputRef}
                        autoFocus
                        className="input"
                        maxLength={500}
                        aria-label="Nueva tarea"
                        style={{ flex: 1, minWidth: 200 }}
                        value={inlineTitle}
                        onChange={(e) => setInlineTitle(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') {
                            setInlineAddKey(null);
                            setInlineTitle('');
                          }
                        }}
                        placeholder="Escribe la tarea y pulsa Enter para seguir añadiendo..."
                      />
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
                          setInlineAddKey(null);
                          setInlineTitle('');
                        }}
                      >
                        Listo
                      </button>
                    </form>
                  ) : (
                    (showHeader || projectIdForSections || (groups.length === 1 && !groups[0].label)) && (
                      <button
                        type="button"
                        className="inline-add-btn"
                        onClick={() => {
                          setInlineAddKey(group.key);
                          setInlineTitle('');
                        }}
                      >
                        <Plus size={15} color="var(--accent)" aria-hidden="true" />
                        Añadir tarea
                      </button>
                    )
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        );
      })}

      {/* Añadir sección dentro de un proyecto */}
      {projectIdForSections && groupBy === 'default' && (
        <div style={{ marginTop: 8 }}>
          {addingSection ? (
            <form onSubmit={handleCreateSection} style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: '8px 0' }}>
              <input
                autoFocus
                className="input"
                maxLength={120}
                aria-label="Nombre de la nueva sección"
                value={sectionName}
                onChange={(e) => setSectionName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setAddingSection(false);
                    setSectionName('');
                  }
                }}
                placeholder="Nombre de la nueva sección (ej. Revisión final)"
              />
              <div style={{ display: 'flex', gap: 8 }}>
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
              Completadas <span className="section-count tabular-nums">{completedTasks.length}</span>
            </span>
          </div>
          {completedTasks.map((t) => (
            <TaskRow key={t.id} task={t} showProject={showProjectBadge} reorderable={false} />
          ))}
        </div>
      )}

      {/* Estado vacío */}
      {!hasAnyVisible && (
        <div className="empty-state">
          <CheckCircle2 size={42} color="var(--success)" strokeWidth={1.6} aria-hidden="true" />
          <h3>Todo al día</h3>
          <p>
            No hay tareas pendientes en esta vista. Pulsa <strong>Q</strong> para añadir una nueva
            en lenguaje natural.
          </p>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() =>
              openQuickAdd({ projectId: projectIdForSections, dueDate: defaultDueDate })
            }
          >
            <Plus size={14} aria-hidden="true" /> Añadir tarea
          </button>
        </div>
      )}

      {/* Ghost flotante durante arrastre Pointer Events */}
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
