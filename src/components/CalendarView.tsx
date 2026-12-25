import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  PanelRight,
  Plus,
  X,
} from 'lucide-react';
import { useToastActions } from '../context/ToastContext';
import { useUiModalActions } from '../context/UiModalContext';
import { useWorkspaceActions, useWorkspaceData } from '../context/WorkspaceContext';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { useTodayStr } from '../hooks/useTodayStr';
import {
  addDays,
  formatDuration,
  formatLongDateES,
  formatMonthYearES,
  getMonthGridDates,
  getWeekDates,
  minutesToTime,
  parseLocalDate,
  timeToMinutes,
  WEEKDAYS_SHORT_ES,
} from '../lib/dateUtils';
import {
  nearestSnapPoint,
  project,
  rubberband,
  SPRING_SHEET,
  SPRING_UI,
  VelocityTracker,
} from '../lib/physics';
import { PRIORITY_META } from '../types/models';
import type { Task } from '../types/models';

type CalendarMode = 'day' | 'week' | 'month';

interface CalendarViewProps {
  tasks: Task[];
  initialMode?: CalendarMode;
  showCompleted: boolean;
  projectIdDefault?: string;
}

const HOUR_START = 0;
const HOUR_END = 23;
const HOUR_HEIGHT = 56;
const HOURS = Array.from({ length: HOUR_END - HOUR_START + 1 }, (_, i) => HOUR_START + i);

interface PositionedEvent {
  task: Task;
  top: number;
  height: number;
  colIndex: number;
  totalCols: number;
}

export function layoutDayEvents(
  dayTasks: Task[],
  resizePreview: { taskId: string; durationMinutes: number } | null
): PositionedEvent[] {
  const sorted = [...dayTasks].sort(
    (a, b) => timeToMinutes(a.dueTime || '09:00') - timeToMinutes(b.dueTime || '09:00')
  );

  const getDur = (t: Task) =>
    resizePreview && resizePreview.taskId === t.id
      ? resizePreview.durationMinutes
      : Math.max(25, t.durationMinutes ?? 45);

  const clusters: Task[][] = [];
  let clusterEnd = -1;

  for (const t of sorted) {
    const start = timeToMinutes(t.dueTime || '09:00');
    const end = start + getDur(t);
    if (clusters.length === 0 || start >= clusterEnd) {
      clusters.push([t]);
      clusterEnd = end;
    } else {
      clusters[clusters.length - 1].push(t);
      clusterEnd = Math.max(clusterEnd, end);
    }
  }

  const out: PositionedEvent[] = [];
  for (const cluster of clusters) {
    const colEnds: number[] = [];
    const assigned: Array<{ task: Task; col: number }> = [];

    for (const t of cluster) {
      const start = timeToMinutes(t.dueTime || '09:00');
      const dur = getDur(t);
      let col = colEnds.findIndex((e) => e <= start);
      if (col === -1) {
        col = colEnds.length;
        colEnds.push(start + dur);
      } else {
        colEnds[col] = start + dur;
      }
      assigned.push({ task: t, col });
    }

    const totalCols = Math.max(1, colEnds.length);
    for (const item of assigned) {
      const start = timeToMinutes(item.task.dueTime || '09:00');
      const dur = getDur(item.task);
      const top = Math.max(0, ((start - HOUR_START * 60) / 60) * HOUR_HEIGHT);
      const height = Math.max(26, (dur / 60) * HOUR_HEIGHT);
      out.push({ task: item.task, top, height, colIndex: item.col, totalCols });
    }
  }

  return out;
}

interface CalDragState {
  task: Task;
  startX: number;
  startY: number;
  curX: number;
  curY: number;
  active: boolean;
  targetSlot: string | null;
}

export const CalendarView: React.FC<CalendarViewProps> = ({
  tasks,
  initialMode = 'week',
  showCompleted,
  projectIdDefault,
}) => {
  const { activeProjectIds } = useWorkspaceData();
  const { updateTask, toggleCompleteTask } = useWorkspaceActions();
  const { setSelectedTaskId, openQuickAdd, pushEscapeHandler } = useUiModalActions();
  const { pushToast } = useToastActions();
  const todayStr = useTodayStr();
  const prevTodayRef = useRef(todayStr);

  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth <= 860 : false
  );
  const [mode, setMode] = useState<CalendarMode>(() =>
    typeof window !== 'undefined' && window.innerWidth <= 860 ? 'day' : initialMode
  );
  const [anchorDate, setAnchorDate] = useState<string>(todayStr);
  const [nowMinutes, setNowMinutes] = useState<number>(() => {
    const d = new Date();
    return d.getHours() * 60 + d.getMinutes();
  });
  const [planOpen, setPlanOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth > 860 : true
  );
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  const [monthExpandedDate, setMonthExpandedDate] = useState<string | null>(null);
  const [resizePreview, setResizePreview] = useState<{
    taskId: string;
    durationMinutes: number;
  } | null>(null);
  const [dragState, setDragState] = useState<CalDragState | null>(null);
  const dragRef = useRef<CalDragState | null>(null);
  const isDragging = Boolean(dragState);
  const suppressClickRef = useRef(false);
  const resizeCleanupRef = useRef<(() => void) | null>(null);
  const timeWrapRef = useRef<HTMLDivElement>(null);
  const bottomSheetRef = useRef<HTMLDivElement>(null);
  const monthModalRef = useRef<HTMLDivElement>(null);

  // Física del Bottom Sheet móvil
  const [sheetY, setSheetY] = useState(0);
  const sheetDragStartRef = useRef<number | null>(null);
  const sheetVelRef = useRef(new VelocityTracker());

  useFocusTrap(bottomSheetRef, isMobile && mobileSheetOpen);
  useFocusTrap(monthModalRef, Boolean(monthExpandedDate));

  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth <= 860);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    if (prevTodayRef.current !== todayStr) {
      const oldToday = prevTodayRef.current;
      prevTodayRef.current = todayStr;
      setAnchorDate((prev) => (prev === oldToday ? todayStr : prev));
    }
  }, [todayStr]);

  useEffect(() => {
    const updateNow = () => {
      const d = new Date();
      setNowMinutes(d.getHours() * 60 + d.getMinutes());
    };
    const timer = window.setInterval(updateNow, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    return () => {
      resizeCleanupRef.current?.();
    };
  }, []);

  // Sincronizar initialMode de forma reactiva
  useEffect(() => {
    setMode(isMobile ? 'day' : initialMode);
  }, [initialMode, isMobile]);

  // Desplazamiento inicial a las 07:00
  useEffect(() => {
    if (mode !== 'month' && timeWrapRef.current) {
      timeWrapRef.current.scrollTop = 7 * HOUR_HEIGHT;
    }
  }, [mode]);

  useEffect(() => {
    if (!mobileSheetOpen) return undefined;
    return pushEscapeHandler(() => setMobileSheetOpen(false));
  }, [mobileSheetOpen, pushEscapeHandler]);

  useEffect(() => {
    if (!monthExpandedDate) return undefined;
    return pushEscapeHandler(() => setMonthExpandedDate(null));
  }, [monthExpandedDate, pushEscapeHandler]);

  const presentIds = useMemo(() => new Set(tasks.map((t) => t.id)), [tasks]);

  const visibleTasks = useMemo(
    () =>
      tasks.filter(
        (t) => (!t.parentId || !presentIds.has(t.parentId)) && (showCompleted || !t.completed)
      ),
    [tasks, presentIds, showCompleted]
  );

  const anchorObj = useMemo(() => parseLocalDate(anchorDate), [anchorDate]);
  const visibleDays = useMemo(
    () => (mode === 'day' ? [anchorDate] : mode === 'week' ? getWeekDates(anchorDate) : []),
    [mode, anchorDate]
  );
  const monthDays = useMemo(
    () =>
      mode === 'month' ? getMonthGridDates(anchorObj.getFullYear(), anchorObj.getMonth()) : [],
    [mode, anchorObj]
  );

  const allDayByDate = useMemo(() => {
    const map = new Map<string, Task[]>();
    for (const dStr of visibleDays) {
      map.set(
        dStr,
        visibleTasks.filter((t) => t.dueDate === dStr && !t.dueTime)
      );
    }
    return map;
  }, [visibleDays, visibleTasks]);

  const laidOutByDate = useMemo(() => {
    const map = new Map<string, PositionedEvent[]>();
    for (const dStr of visibleDays) {
      const timed = visibleTasks.filter((t) => t.dueDate === dStr && Boolean(t.dueTime));
      map.set(dStr, layoutDayEvents(timed, resizePreview));
    }
    return map;
  }, [visibleDays, visibleTasks, resizePreview]);

  const dayTasksByDate = useMemo(() => {
    const map = new Map<string, Task[]>();
    if (mode !== 'month') return map;
    for (const t of visibleTasks) {
      if (!t.dueDate) continue;
      const list = map.get(t.dueDate);
      if (list) list.push(t);
      else map.set(t.dueDate, [t]);
    }
    return map;
  }, [mode, visibleTasks]);

  const overdueForPlan = useMemo(
    () => visibleTasks.filter((t) => !t.completed && t.dueDate && t.dueDate < todayStr),
    [visibleTasks, todayStr]
  );
  const unscheduledForPlan = useMemo(
    () =>
      tasks.filter((t) => {
        if (t.completed || t.dueDate) return false;
        if (t.parentId && presentIds.has(t.parentId)) return false;
        if (!activeProjectIds.has(t.projectId)) return false;
        return projectIdDefault ? t.projectId === projectIdDefault : true;
      }),
    [tasks, presentIds, activeProjectIds, projectIdDefault]
  );

  const navigatePeriod = (dir: -1 | 1) => {
    if (mode === 'day') setAnchorDate(addDays(anchorDate, dir));
    else if (mode === 'week') setAnchorDate(addDays(anchorDate, dir * 7));
    else {
      const next = new Date(anchorObj.getFullYear(), anchorObj.getMonth() + dir, 1);
      setAnchorDate(
        `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}-01`
      );
    }
  };

  // Arrastre por Pointer Events en el calendario y panel Planificar
  useEffect(() => {
    if (!isDragging) return undefined;

    const onMove = (e: PointerEvent) => {
      const cur = dragRef.current;
      if (!cur) return;
      const dist = Math.hypot(e.clientX - cur.startX, e.clientY - cur.startY);
      const active = cur.active || dist >= 10;
      let targetSlot: string | null = null;
      if (active) {
        const el = document.elementFromPoint(e.clientX, e.clientY);
        const dropEl = el?.closest<HTMLElement>('[data-cal-drop]');
        targetSlot = dropEl?.dataset.calDrop || null;
      }
      const next: CalDragState = {
        ...cur,
        curX: e.clientX,
        curY: e.clientY,
        active,
        targetSlot,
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

      const slot = cur.targetSlot;
      if (!slot) return;

      if (slot === 'unscheduled') {
        updateTask(cur.task.id, { dueDate: null, dueTime: null });
        pushToast('Movida a Sin fecha');
      } else if (slot.startsWith('allday:')) {
        const dateStr = slot.slice(7);
        updateTask(cur.task.id, { dueDate: dateStr, dueTime: null });
        pushToast(`Movida a ${dateStr}`);
      } else if (slot.startsWith('month:')) {
        // Preservar dueTime en vista Mes
        const dateStr = slot.slice(6);
        updateTask(cur.task.id, { dueDate: dateStr, dueTime: cur.task.dueTime });
        pushToast(`Movida a ${dateStr}`);
      } else if (slot.startsWith('slot:')) {
        const [, dateStr, timeStr] = slot.split('|');
        if (dateStr && timeStr) {
          updateTask(cur.task.id, {
            dueDate: dateStr,
            dueTime: timeStr,
            durationMinutes: cur.task.durationMinutes ?? 60,
          });
          pushToast(`Programada: ${dateStr} ${timeStr}`);
        }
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
  }, [isDragging, pushToast, updateTask]);

  const startCalDrag = (e: React.PointerEvent, task: Task) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button, .cal-resize-handle')) return;
    const initial: CalDragState = {
      task,
      startX: e.clientX,
      startY: e.clientY,
      curX: e.clientX,
      curY: e.clientY,
      active: false,
      targetSlot: null,
    };
    dragRef.current = initial;
    setDragState(initial);
  };

  // Resize con vista previa local y 1 solo commit en pointerup
  const startResizeDuration = (e: React.PointerEvent, task: Task) => {
    e.stopPropagation();
    e.preventDefault();
    resizeCleanupRef.current?.();
    const startY = e.clientY;
    const startMinutes = timeToMinutes(task.dueTime || '09:00');
    const maxDur = Math.min(480, Math.max(15, 1440 - startMinutes));
    const initialDur = Math.min(maxDur, Math.max(15, task.durationMinutes ?? 45));
    let latestDur = initialDur;
    setResizePreview({ taskId: task.id, durationMinutes: initialDur });

    const onMove = (ev: PointerEvent) => {
      const deltaPx = ev.clientY - startY;
      const deltaMin = Math.round(((deltaPx / HOUR_HEIGHT) * 60) / 15) * 15;
      latestDur = Math.max(15, Math.min(maxDur, initialDur + deltaMin));
      setResizePreview({ taskId: task.id, durationMinutes: latestDur });
    };
    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      resizeCleanupRef.current = null;
    };
    const onUp = () => {
      cleanup();
      suppressClickRef.current = true;
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 60);
      setResizePreview(null);
      if (latestDur !== initialDur) {
        updateTask(task.id, { durationMinutes: latestDur }, true);
      }
    };
    resizeCleanupRef.current = cleanup;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  // Gestos del Bottom Sheet móvil
  const onSheetPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    sheetDragStartRef.current = e.clientY;
    sheetVelRef.current.reset();
    sheetVelRef.current.add(e.clientX, e.clientY);
  };
  const onSheetPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (sheetDragStartRef.current === null) return;
    const dy = e.clientY - sheetDragStartRef.current;
    sheetVelRef.current.add(e.clientX, e.clientY);
    setSheetY(dy < 0 ? rubberband(dy, 240, 0.45) : dy);
  };
  const onSheetPointerUp = () => {
    if (sheetDragStartRef.current === null) return;
    const { vy } = sheetVelRef.current.getVelocity();
    const projected = sheetY + project(vy, 0.992);
    const snap = nearestSnapPoint(projected, [0, 320]);
    sheetDragStartRef.current = null;
    if (snap === 320) {
      setMobileSheetOpen(false);
    }
    setSheetY(0);
  };

  const nowLineTop =
    nowMinutes >= HOUR_START * 60 && nowMinutes <= (HOUR_END + 1) * 60
      ? ((nowMinutes - HOUR_START * 60) / 60) * HOUR_HEIGHT
      : null;

  const gridTemplateCols =
    mode === 'day' ? '58px minmax(0, 1fr)' : '58px repeat(7, minmax(118px, 1fr))';

  const planPanelBody = (
    <div className="plan-sidebar-body">
      <div>
        <div className="plan-group-title" style={{ color: 'var(--date-overdue)' }}>
          <span>Vencidas</span>
          <span className="tabular-nums">{overdueForPlan.length}</span>
        </div>
        {overdueForPlan.length === 0 ? (
          <p style={{ fontSize: 'var(--text-sm)', color: 'var(--text-tertiary)', margin: 0 }}>
            Sin tareas vencidas.
          </p>
        ) : (
          overdueForPlan.map((t) => (
            <div
              key={t.id}
              className="plan-card"
              role="button"
              tabIndex={0}
              onPointerDown={(e) => {
                if (!isMobile) startCalDrag(e, t);
              }}
              onClick={() => {
                if (suppressClickRef.current) return;
                setSelectedTaskId(t.id);
                setMobileSheetOpen(false);
              }}
              onKeyDown={(e) => {
                if (e.target !== e.currentTarget) return;
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setSelectedTaskId(t.id);
                  setMobileSheetOpen(false);
                }
              }}
              style={{ borderLeft: `3px solid ${PRIORITY_META[t.priority].color}` }}
            >
              <div style={{ fontWeight: 500 }}>{t.title}</div>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginTop: 4,
                  fontSize: 'var(--text-sm)',
                  color: 'var(--date-overdue)',
                }}
              >
                <span>{t.dueDate}</span>
                {isMobile && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    style={{ minHeight: 30, padding: '2px 8px' }}
                    onClick={(e) => {
                      e.stopPropagation();
                      updateTask(t.id, { dueDate: anchorDate });
                      pushToast(`Movida a ${anchorDate}`);
                    }}
                  >
                    Mover aquí
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      <div
        data-cal-drop="unscheduled"
        className={
          dragState?.active && dragState.targetSlot === 'unscheduled' ? 'drop-target-active' : ''
        }
        style={{ borderRadius: 8, padding: 4, flex: 1 }}
      >
        <div className="plan-group-title">
          <span>Sin fecha</span>
          <span className="tabular-nums">{unscheduledForPlan.length}</span>
        </div>
        {unscheduledForPlan.length === 0 ? (
          <p style={{ fontSize: 'var(--text-sm)', color: 'var(--text-tertiary)', margin: 0 }}>
            Todas tus tareas tienen fecha. Arrastra una aquí para quitar su fecha.
          </p>
        ) : (
          unscheduledForPlan.map((t) => (
            <div
              key={t.id}
              className="plan-card"
              role="button"
              tabIndex={0}
              onPointerDown={(e) => {
                if (!isMobile) startCalDrag(e, t);
              }}
              onClick={() => {
                if (suppressClickRef.current) return;
                setSelectedTaskId(t.id);
                setMobileSheetOpen(false);
              }}
              onKeyDown={(e) => {
                if (e.target !== e.currentTarget) return;
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setSelectedTaskId(t.id);
                  setMobileSheetOpen(false);
                }
              }}
              style={{ borderLeft: `3px solid ${PRIORITY_META[t.priority].color}` }}
            >
              <div style={{ fontWeight: 500 }}>{t.title}</div>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginTop: 4,
                  fontSize: 'var(--text-sm)',
                  color: 'var(--text-tertiary)',
                }}
              >
                <span>
                  {t.durationMinutes && (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                      <Clock size={12} aria-hidden="true" /> {formatDuration(t.durationMinutes)}
                    </span>
                  )}
                </span>
                {isMobile && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    style={{ minHeight: 30, padding: '2px 8px' }}
                    onClick={(e) => {
                      e.stopPropagation();
                      updateTask(t.id, { dueDate: anchorDate, dueTime: '09:00', durationMinutes: t.durationMinutes ?? 60 });
                      pushToast(`Programada para ${anchorDate} 09:00`);
                    }}
                  >
                    Asignar
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );

  const monthExpandedTasks = monthExpandedDate
    ? visibleTasks.filter((t) => t.dueDate === monthExpandedDate)
    : [];

  return (
    <div
      className={`calendar-shell ${dragState?.active ? 'cal-dragging' : ''}`}
      aria-label="Vista de calendario"
    >
      <div className="calendar-main">
        <div className="calendar-toolbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setAnchorDate(todayStr)}
            >
              Hoy
            </button>
            <button
              type="button"
              className="icon-btn sm"
              onClick={() => navigatePeriod(-1)}
              aria-label="Periodo anterior"
            >
              <ChevronLeft size={16} />
            </button>
            <button
              type="button"
              className="icon-btn sm"
              onClick={() => navigatePeriod(1)}
              aria-label="Periodo siguiente"
            >
              <ChevronRight size={16} />
            </button>
            <strong style={{ fontSize: 'var(--text-heading)', marginLeft: 2 }}>
              {formatMonthYearES(anchorObj.getFullYear(), anchorObj.getMonth())}
            </strong>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div
              className="segmented"
              role="tablist"
              aria-label="Modo de calendario"
              onKeyDown={(e) => {
                const modes: CalendarMode[] = ['day', 'week', 'month'];
                const idx = modes.indexOf(mode);
                let nextIdx = -1;
                if (e.key === 'ArrowRight') nextIdx = (idx + 1) % modes.length;
                else if (e.key === 'ArrowLeft')
                  nextIdx = (idx - 1 + modes.length) % modes.length;
                else if (e.key === 'Home') nextIdx = 0;
                else if (e.key === 'End') nextIdx = modes.length - 1;
                if (nextIdx >= 0) {
                  e.preventDefault();
                  const nextMode = modes[nextIdx];
                  setMode(nextMode);
                  document.getElementById(`cal-tab-${nextMode}`)?.focus();
                }
              }}
            >
              <button
                id="cal-tab-day"
                type="button"
                role="tab"
                aria-selected={mode === 'day'}
                aria-controls="cal-panel"
                tabIndex={mode === 'day' ? 0 : -1}
                className={mode === 'day' ? 'active' : ''}
                onClick={() => setMode('day')}
              >
                Día
              </button>
              <button
                id="cal-tab-week"
                type="button"
                role="tab"
                aria-selected={mode === 'week'}
                aria-controls="cal-panel"
                tabIndex={mode === 'week' ? 0 : -1}
                className={mode === 'week' ? 'active' : ''}
                onClick={() => setMode('week')}
              >
                Semana
              </button>
              <button
                id="cal-tab-month"
                type="button"
                role="tab"
                aria-selected={mode === 'month'}
                aria-controls="cal-panel"
                tabIndex={mode === 'month' ? 0 : -1}
                className={mode === 'month' ? 'active' : ''}
                onClick={() => setMode('month')}
              >
                Mes
              </button>
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              aria-expanded={isMobile ? mobileSheetOpen : planOpen}
              onClick={() => {
                if (isMobile) setMobileSheetOpen(true);
                else setPlanOpen((v) => !v);
              }}
            >
              <PanelRight size={14} aria-hidden="true" /> Planificar
            </button>
          </div>
        </div>

        <div
          id="cal-panel"
          role="tabpanel"
          aria-labelledby={`cal-tab-${mode}`}
          style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}
        >
        {mode !== 'month' ? (
          <div className="calendar-time-wrap" ref={timeWrapRef}>
            <div className="calendar-days-header" style={{ gridTemplateColumns: gridTemplateCols }}>
              <div />
              {visibleDays.map((dStr) => {
                const dObj = parseLocalDate(dStr);
                const wd = WEEKDAYS_SHORT_ES[dObj.getDay()];
                const label = wd.charAt(0).toUpperCase() + wd.slice(1);
                return (
                  <div
                    key={dStr}
                    className={`calendar-day-head ${dStr === todayStr ? 'today' : ''}`}
                  >
                    <span>{label}</span>
                    <span className="day-num tabular-nums">{dObj.getDate()}</span>
                  </div>
                );
              })}
            </div>

            <div className="calendar-allday-row" style={{ gridTemplateColumns: gridTemplateCols }}>
              <div className="calendar-allday-label">Todo el día</div>
              {visibleDays.map((dStr) => {
                const allDay = allDayByDate.get(dStr) ?? [];
                const key = `allday:${dStr}`;
                return (
                  <div
                    key={dStr}
                    data-cal-drop={key}
                    className={`calendar-allday-cell ${
                      dragState?.active && dragState.targetSlot === key ? 'drop-target-active' : ''
                    }`}
                  >
                    {allDay.map((t) => (
                      <div
                        key={t.id}
                        className="allday-pill"
                        role="button"
                        tabIndex={0}
                        onPointerDown={(e) => startCalDrag(e, t)}
                        onClick={() => {
                          if (suppressClickRef.current) return;
                          setSelectedTaskId(t.id);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setSelectedTaskId(t.id);
                          }
                        }}
                        style={{
                          borderLeftWidth: 3,
                          borderLeftColor: PRIORITY_META[t.priority].color,
                          textDecoration: t.completed ? 'line-through' : 'none',
                        }}
                      >
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {t.title}
                        </span>
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>

            <div className="calendar-grid-body" style={{ gridTemplateColumns: gridTemplateCols }}>
              <div
                className="calendar-hours-gutter"
                style={{ height: HOURS.length * HOUR_HEIGHT }}
              >
                {HOURS.map((h, i) => (
                  <div
                    key={h}
                    className="calendar-hour-label"
                    style={{ top: i * HOUR_HEIGHT }}
                  >
                    {String(h).padStart(2, '0')}:00
                  </div>
                ))}
              </div>

              {visibleDays.map((dStr) => {
                const laidOut = laidOutByDate.get(dStr) ?? [];
                return (
                  <div
                    key={dStr}
                    className="calendar-day-col"
                    style={{ height: HOURS.length * HOUR_HEIGHT }}
                  >
                    {HOURS.map((h) => {
                      const timeStr = minutesToTime(h * 60);
                      const slotKey = `slot:|${dStr}|${timeStr}`;
                      const slotLabel = `Crear tarea el ${dStr} a las ${timeStr}`;
                      return (
                        <div
                          key={h}
                          data-cal-drop={slotKey}
                          role="button"
                          tabIndex={0}
                          aria-label={slotLabel}
                          className={`calendar-hour-slot ${
                            dragState?.active && dragState.targetSlot === slotKey
                              ? 'drop-target-active'
                              : ''
                          }`}
                          style={{ height: HOUR_HEIGHT }}
                          onClick={() => {
                            if (suppressClickRef.current) return;
                            openQuickAdd({
                              dueDate: dStr,
                              dueTime: timeStr,
                              durationMinutes: 60,
                              projectId: projectIdDefault,
                            });
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              openQuickAdd({
                                dueDate: dStr,
                                dueTime: timeStr,
                                durationMinutes: 60,
                                projectId: projectIdDefault,
                              });
                            }
                          }}
                          title={slotLabel}
                        />
                      );
                    })}

                    {dStr === todayStr && nowLineTop !== null && (
                      <div className="calendar-now-line" style={{ top: nowLineTop }} />
                    )}

                    {laidOut.map((ev) => {
                      const widthPct = 100 / ev.totalCols;
                      const leftPct = ev.colIndex * widthPct;
                      const displayDur =
                        resizePreview && resizePreview.taskId === ev.task.id
                          ? resizePreview.durationMinutes
                          : ev.task.durationMinutes ?? 45;
                      return (
                        <div
                          key={ev.task.id}
                          className="cal-event-block"
                          role="button"
                          tabIndex={0}
                          onPointerDown={(e) => startCalDrag(e, ev.task)}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (suppressClickRef.current) return;
                            setSelectedTaskId(ev.task.id);
                          }}
                          onKeyDown={(e) => {
                            if (e.target !== e.currentTarget) return;
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              e.stopPropagation();
                              setSelectedTaskId(ev.task.id);
                            }
                          }}
                          style={{
                            top: ev.top + 1,
                            height: ev.height - 2,
                            left: `calc(${leftPct}% + 3px)`,
                            width: `calc(${widthPct}% - 6px)`,
                            borderLeftWidth: 3,
                            borderLeftColor: PRIORITY_META[ev.task.priority].color,
                          }}
                        >
                          <div className="cal-event-row">
                            <button
                              type="button"
                              className="cal-task-check-hit"
                              aria-label={ev.task.completed ? 'Marcar pendiente' : `Completar ${ev.task.title}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleCompleteTask(ev.task.id);
                              }}
                            >
                              <span
                                className={`task-checkbox p${ev.task.priority} ${
                                  ev.task.completed ? 'checked' : ''
                                }`}
                                style={{ width: 15, height: 15, marginTop: 0, flexShrink: 0 }}
                              >
                                <Check size={10} strokeWidth={3} className="check-icon" />
                              </span>
                            </button>
                            <div
                              className="cal-event-title"
                              style={{
                                textDecoration: ev.task.completed ? 'line-through' : 'none',
                              }}
                            >
                              {ev.task.title}
                            </div>
                          </div>
                          {ev.height >= 40 && (
                            <div className="cal-event-time">
                              {ev.task.dueTime} · {formatDuration(displayDur)}
                            </div>
                          )}
                          <div
                            className="cal-resize-handle"
                            title="Arrastra para ajustar duración"
                            onPointerDown={(e) => startResizeDuration(e, ev.task)}
                          />
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            <div className="month-day-header-row">
              {['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'].map((d) => (
                <div key={d} className="month-day-header">
                  {d}
                </div>
              ))}
            </div>
            <div className="month-grid">
              {monthDays.map((dStr) => {
                const dObj = parseLocalDate(dStr);
                const otherMonth = dObj.getMonth() !== anchorObj.getMonth();
                const dayTasks = dayTasksByDate.get(dStr) ?? [];
                const key = `month:${dStr}`;
                return (
                  <div
                    key={dStr}
                    data-cal-drop={key}
                    className={`month-cell ${otherMonth ? 'other-month' : ''} ${
                      dStr === todayStr ? 'today' : ''
                    } ${
                      dragState?.active && dragState.targetSlot === key ? 'drop-target-active' : ''
                    }`}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span className="month-cell-num tabular-nums">{dObj.getDate()}</span>
                      <button
                        type="button"
                        className="icon-btn sm"
                        style={{ width: 24, height: 24, minWidth: 24, minHeight: 24, opacity: 0.7 }}
                        aria-label={`Añadir tarea el ${dStr}`}
                        onClick={() => openQuickAdd({ dueDate: dStr, projectId: projectIdDefault })}
                      >
                        <Plus size={13} />
                      </button>
                    </div>
                    {dayTasks.slice(0, 3).map((t) => (
                      <div
                        key={t.id}
                        className="allday-pill"
                        role="button"
                        tabIndex={0}
                        onPointerDown={(e) => startCalDrag(e, t)}
                        onClick={() => {
                          if (suppressClickRef.current) return;
                          setSelectedTaskId(t.id);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setSelectedTaskId(t.id);
                          }
                        }}
                        style={{
                          borderLeftWidth: 3,
                          borderLeftColor: PRIORITY_META[t.priority].color,
                          textDecoration: t.completed ? 'line-through' : 'none',
                        }}
                      >
                        {t.dueTime ? `${t.dueTime} ` : ''}
                        {t.title}
                      </div>
                    ))}
                    {dayTasks.length > 3 && (
                      <button
                        type="button"
                        style={{
                          textAlign: 'left',
                          fontSize: 'var(--text-sm)',
                          fontWeight: 600,
                          color: 'var(--accent-text)',
                          padding: '1px 4px',
                        }}
                        onClick={() => setMonthExpandedDate(dStr)}
                      >
                        +{dayTasks.length - 3} más
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
        </div>
      </div>

      {/* Panel lateral Planificar (escritorio) */}
      {!isMobile && planOpen && (
        <aside className="plan-sidebar" aria-label="Panel Planificar">
          <div className="plan-sidebar-head">
            <span>Planificar</span>
            <span className="section-count tabular-nums">
              {overdueForPlan.length + unscheduledForPlan.length}
            </span>
          </div>
          {planPanelBody}
        </aside>
      )}

      {/* Bottom Sheet físico móvil (Planificar) */}
      <AnimatePresence>
        {isMobile && mobileSheetOpen && (
          <>
            <motion.div
              className="bottom-sheet-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              onClick={() => setMobileSheetOpen(false)}
            />
            <motion.div
              ref={bottomSheetRef}
              className="bottom-sheet"
              role="dialog"
              aria-modal="true"
              aria-label="Planificar tareas"
              initial={{ y: '100%' }}
              animate={{ y: sheetY }}
              exit={{ y: '100%' }}
              transition={sheetDragStartRef.current !== null ? { duration: 0 } : SPRING_SHEET}
            >
              <div
                onPointerDown={onSheetPointerDown}
                onPointerMove={onSheetPointerMove}
                onPointerUp={onSheetPointerUp}
                onPointerCancel={onSheetPointerUp}
                style={{ cursor: 'grab' }}
              >
                <div className="bottom-sheet-grabber" />
                <div className="plan-sidebar-head">
                  <span>Planificar</span>
                  <button
                    type="button"
                    className="icon-btn sm"
                    aria-label="Cerrar panel"
                    onClick={() => setMobileSheetOpen(false)}
                  >
                    <X size={16} />
                  </button>
                </div>
              </div>
              {planPanelBody}
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* Modal para "+N más" en vista Mes */}
      <AnimatePresence>
        {monthExpandedDate && (
          <motion.div
            className="modal-overlay"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setMonthExpandedDate(null)}
          >
            <motion.div
              ref={monthModalRef}
              className="modal-card sm"
              role="dialog"
              aria-modal="true"
              aria-labelledby="month-expanded-title"
              initial={{ opacity: 0, scale: 0.96, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 6 }}
              transition={SPRING_UI}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="modal-header">
                <h2 id="month-expanded-title" className="modal-title">
                  {formatLongDateES(monthExpandedDate)}
                </h2>
                <button
                  type="button"
                  className="icon-btn sm"
                  aria-label="Cerrar"
                  onClick={() => setMonthExpandedDate(null)}
                >
                  <X size={16} />
                </button>
              </div>
              <div className="modal-body">
                {monthExpandedTasks.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    className="nav-item"
                    onClick={() => {
                      setMonthExpandedDate(null);
                      setSelectedTaskId(t.id);
                    }}
                  >
                    <span className="nav-item-left">
                      <span
                        className="project-dot"
                        style={{ background: PRIORITY_META[t.priority].color }}
                      />
                      <span className="nav-item-label">{t.title}</span>
                    </span>
                    {t.dueTime && <span className="nav-count">{t.dueTime}</span>}
                  </button>
                ))}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {dragState?.active && (
        <div
          className="drag-ghost"
          style={{
            left: dragState.curX + 10,
            top: dragState.curY - 14,
          }}
        >
          {dragState.task.title}
        </div>
      )}
    </div>
  );
};
