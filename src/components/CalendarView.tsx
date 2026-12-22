import React, { useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  PanelRight,
  Plus,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  addDays,
  formatDuration,
  formatMonthYearES,
  getMonthGridDates,
  getTodayStr,
  getWeekDates,
  minutesToTime,
  parseLocalDate,
  timeToMinutes,
  WEEKDAYS_SHORT_ES,
} from '../lib/dateUtils';
import { PRIORITY_META, Task } from '../types/models';

type CalendarMode = 'day' | 'week' | 'month';

interface CalendarViewProps {
  tasks: Task[];
  initialMode?: CalendarMode;
  showCompleted: boolean;
  projectIdDefault?: string;
}

const HOUR_START = 6;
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

/**
 * Distribuye tareas solapadas lado a lado en la grilla horaria.
 */
function layoutDayEvents(dayTasks: Task[]): PositionedEvent[] {
  const sorted = [...dayTasks].sort((a, b) => {
    return timeToMinutes(a.dueTime || '09:00') - timeToMinutes(b.dueTime || '09:00');
  });

  const clusters: Task[][] = [];
  let clusterEnd = -1;

  for (const t of sorted) {
    const start = timeToMinutes(t.dueTime || '09:00');
    const dur = Math.max(25, t.durationMinutes ?? 45);
    const end = start + dur;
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
      const dur = Math.max(25, t.durationMinutes ?? 45);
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
      const dur = Math.max(25, item.task.durationMinutes ?? 45);
      const top = Math.max(0, ((start - HOUR_START * 60) / 60) * HOUR_HEIGHT);
      const height = Math.max(24, (dur / 60) * HOUR_HEIGHT);
      out.push({ task: item.task, top, height, colIndex: item.col, totalCols });
    }
  }

  return out;
}

export const CalendarView: React.FC<CalendarViewProps> = ({
  tasks,
  initialMode = 'week',
  showCompleted,
  projectIdDefault,
}) => {
  const { data, updateTask, setSelectedTaskId, openQuickAdd, pushToast } = useApp();
  const todayStr = getTodayStr();

  const [mode, setMode] = useState<CalendarMode>(initialMode);
  const [anchorDate, setAnchorDate] = useState<string>(todayStr);
  const [planOpen, setPlanOpen] = useState(true);
  const [dragHighlight, setDragHighlight] = useState<string | null>(null);

  const visibleTasks = useMemo(
    () => tasks.filter((t) => t.parentId === null && (showCompleted || !t.completed)),
    [tasks, showCompleted]
  );

  const anchorObj = parseLocalDate(anchorDate);
  const visibleDays =
    mode === 'day' ? [anchorDate] : mode === 'week' ? getWeekDates(anchorDate) : [];
  const monthDays =
    mode === 'month' ? getMonthGridDates(anchorObj.getFullYear(), anchorObj.getMonth()) : [];

  const overdueForPlan = visibleTasks.filter((t) => !t.completed && t.dueDate && t.dueDate < todayStr);
  const unscheduledForPlan = data.tasks.filter(
    (t) => !t.completed && t.parentId === null && !t.dueDate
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

  const handleDropOnSlot = (e: React.DragEvent, dateStr: string, timeStr: string | null) => {
    e.preventDefault();
    setDragHighlight(null);
    const taskId = e.dataTransfer.getData('text/task-id');
    if (!taskId) return;
    const target = data.tasks.find((t) => t.id === taskId);
    updateTask(taskId, {
      dueDate: dateStr,
      dueTime: timeStr,
      durationMinutes: timeStr ? (target?.durationMinutes ?? 60) : target?.durationMinutes ?? null,
    });
    pushToast(timeStr ? `Programada: ${dateStr} ${timeStr}` : `Movida a ${dateStr}`);
  };

  const handleDropOnUnscheduled = (e: React.DragEvent) => {
    e.preventDefault();
    setDragHighlight(null);
    const taskId = e.dataTransfer.getData('text/task-id');
    if (!taskId) return;
    updateTask(taskId, { dueDate: null, dueTime: null });
    pushToast('Fecha eliminada (movida a Sin fecha)');
  };

  const startResizeDuration = (e: React.MouseEvent, task: Task) => {
    e.stopPropagation();
    e.preventDefault();
    const startY = e.clientY;
    const initialDur = task.durationMinutes ?? 45;

    const onMove = (ev: MouseEvent) => {
      const deltaPx = ev.clientY - startY;
      const deltaMin = Math.round((deltaPx / HOUR_HEIGHT) * 60 / 15) * 15;
      const nextDur = Math.max(15, Math.min(480, initialDur + deltaMin));
      updateTask(task.id, { durationMinutes: nextDur });
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const now = new Date();
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const nowLineTop =
    nowMinutes >= HOUR_START * 60 && nowMinutes <= (HOUR_END + 1) * 60
      ? ((nowMinutes - HOUR_START * 60) / 60) * HOUR_HEIGHT
      : null;

  const gridTemplateCols =
    mode === 'day' ? '56px minmax(0, 1fr)' : '56px repeat(7, minmax(115px, 1fr))';

  return (
    <div className="calendar-shell" aria-label="Vista de calendario">
      <div className="calendar-main">
        <div className="calendar-toolbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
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
            <strong style={{ fontSize: 14.5, marginLeft: 4 }}>
              {formatMonthYearES(anchorObj.getFullYear(), anchorObj.getMonth())}
            </strong>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div className="segmented" role="tablist">
              <button
                type="button"
                className={mode === 'day' ? 'active' : ''}
                onClick={() => setMode('day')}
              >
                Día
              </button>
              <button
                type="button"
                className={mode === 'week' ? 'active' : ''}
                onClick={() => setMode('week')}
              >
                Semana
              </button>
              <button
                type="button"
                className={mode === 'month' ? 'active' : ''}
                onClick={() => setMode('month')}
              >
                Mes
              </button>
            </div>
            <button
              type="button"
              className={`btn btn-secondary btn-sm ${planOpen ? 'active' : ''}`}
              onClick={() => setPlanOpen((v) => !v)}
            >
              <PanelRight size={14} /> Planificar
            </button>
          </div>
        </div>

        {/* Modos DÍA / SEMANA con Time Blocking */}
        {mode !== 'month' ? (
          <div className="calendar-time-wrap">
            {/* Encabezados de días */}
            <div className="calendar-days-header" style={{ gridTemplateColumns: gridTemplateCols }}>
              <div />
              {visibleDays.map((dStr) => {
                const dObj = parseLocalDate(dStr);
                const wd = WEEKDAYS_SHORT_ES[dObj.getDay()].toUpperCase();
                return (
                  <div
                    key={dStr}
                    className={`calendar-day-head ${dStr === todayStr ? 'today' : ''}`}
                  >
                    <span>{wd}</span>
                    <span className="day-num tabular-nums">{dObj.getDate()}</span>
                  </div>
                );
              })}
            </div>

            {/* Banda Todo el día */}
            <div className="calendar-allday-row" style={{ gridTemplateColumns: gridTemplateCols }}>
              <div className="calendar-allday-label">Todo el día</div>
              {visibleDays.map((dStr) => {
                const allDay = visibleTasks.filter((t) => t.dueDate === dStr && !t.dueTime);
                const key = `allday:${dStr}`;
                return (
                  <div
                    key={dStr}
                    className={`calendar-allday-cell ${dragHighlight === key ? 'drop-target-active' : ''}`}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragHighlight(key);
                    }}
                    onDragLeave={() => setDragHighlight((c) => (c === key ? null : c))}
                    onDrop={(e) => handleDropOnSlot(e, dStr, null)}
                  >
                    {allDay.map((t) => (
                      <div
                        key={t.id}
                        className="allday-pill"
                        draggable
                        onDragStart={(e) => e.dataTransfer.setData('text/task-id', t.id)}
                        onClick={() => setSelectedTaskId(t.id)}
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

            {/* Grilla horaria */}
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
                const timed = visibleTasks.filter((t) => t.dueDate === dStr && Boolean(t.dueTime));
                const laidOut = layoutDayEvents(timed);
                return (
                  <div
                    key={dStr}
                    className="calendar-day-col"
                    style={{ height: HOURS.length * HOUR_HEIGHT }}
                  >
                    {HOURS.map((h) => {
                      const timeStr = minutesToTime(h * 60);
                      const slotKey = `${dStr}:${timeStr}`;
                      return (
                        <div
                          key={h}
                          className={`calendar-hour-slot ${dragHighlight === slotKey ? 'drop-target-active' : ''}`}
                          style={{ height: HOUR_HEIGHT }}
                          onDragOver={(e) => {
                            e.preventDefault();
                            setDragHighlight(slotKey);
                          }}
                          onDragLeave={() => setDragHighlight((c) => (c === slotKey ? null : c))}
                          onDrop={(e) => handleDropOnSlot(e, dStr, timeStr)}
                          onClick={() =>
                            openQuickAdd({
                              dueDate: dStr,
                              dueTime: timeStr,
                              durationMinutes: 60,
                              projectId: projectIdDefault,
                            })
                          }
                          title={`Clic para crear tarea el ${dStr} a las ${timeStr}`}
                        />
                      );
                    })}

                    {dStr === todayStr && nowLineTop !== null && (
                      <div className="calendar-now-line" style={{ top: nowLineTop }} />
                    )}

                    {laidOut.map((ev) => {
                      const widthPct = 100 / ev.totalCols;
                      const leftPct = ev.colIndex * widthPct;
                      return (
                        <div
                          key={ev.task.id}
                          className="cal-event-block"
                          draggable
                          onDragStart={(e) => {
                            e.stopPropagation();
                            e.dataTransfer.setData('text/task-id', ev.task.id);
                          }}
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedTaskId(ev.task.id);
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
                          <div
                            className="cal-event-title"
                            style={{
                              textDecoration: ev.task.completed ? 'line-through' : 'none',
                            }}
                          >
                            {ev.task.title}
                          </div>
                          <div className="cal-event-time">
                            {ev.task.dueTime} · {formatDuration(ev.task.durationMinutes ?? 45)}
                          </div>
                          <div
                            className="cal-resize-handle"
                            title="Arrastra para ajustar duración"
                            onMouseDown={(e) => startResizeDuration(e, ev.task)}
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
          /* Modo MES */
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
                const dayTasks = visibleTasks.filter((t) => t.dueDate === dStr);
                const key = `month:${dStr}`;
                return (
                  <div
                    key={dStr}
                    className={`month-cell ${otherMonth ? 'other-month' : ''} ${
                      dStr === todayStr ? 'today' : ''
                    } ${dragHighlight === key ? 'drop-target-active' : ''}`}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragHighlight(key);
                    }}
                    onDragLeave={() => setDragHighlight((c) => (c === key ? null : c))}
                    onDrop={(e) => handleDropOnSlot(e, dStr, null)}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span className="month-cell-num tabular-nums">{dObj.getDate()}</span>
                      <button
                        type="button"
                        className="icon-btn sm"
                        style={{ width: 18, height: 18, opacity: 0.55 }}
                        title="Añadir tarea este día"
                        onClick={() => openQuickAdd({ dueDate: dStr, projectId: projectIdDefault })}
                      >
                        <Plus size={12} />
                      </button>
                    </div>
                    {dayTasks.slice(0, 4).map((t) => (
                      <div
                        key={t.id}
                        className="allday-pill"
                        draggable
                        onDragStart={(e) => e.dataTransfer.setData('text/task-id', t.id)}
                        onClick={() => setSelectedTaskId(t.id)}
                        style={{
                          borderLeftWidth: 3,
                          borderLeftColor: PRIORITY_META[t.priority].color,
                          fontSize: 11,
                        }}
                      >
                        {t.dueTime ? `${t.dueTime} ` : ''}
                        {t.title}
                      </div>
                    ))}
                    {dayTasks.length > 4 && (
                      <span style={{ fontSize: 11, color: 'var(--text-tertiary)' }}>
                        +{dayTasks.length - 4} más
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Panel lateral Planificar / Sin fecha */}
      {planOpen && (
        <aside className="plan-sidebar" aria-label="Panel Planificar">
          <div className="plan-sidebar-head">
            <span>Planificar</span>
            <span className="section-count">{overdueForPlan.length + unscheduledForPlan.length}</span>
          </div>
          <div className="plan-sidebar-body">
            <div>
              <div className="plan-group-title" style={{ color: 'var(--date-overdue)' }}>
                <span>Vencidas</span>
                <span>{overdueForPlan.length}</span>
              </div>
              {overdueForPlan.length === 0 ? (
                <p style={{ fontSize: 12, color: 'var(--text-tertiary)', margin: 0 }}>
                  Sin tareas vencidas.
                </p>
              ) : (
                overdueForPlan.map((t) => (
                  <div
                    key={t.id}
                    className="plan-card"
                    draggable
                    onDragStart={(e) => e.dataTransfer.setData('text/task-id', t.id)}
                    onClick={() => setSelectedTaskId(t.id)}
                    style={{ borderLeft: `3px solid ${PRIORITY_META[t.priority].color}` }}
                  >
                    <div style={{ fontWeight: 500 }}>{t.title}</div>
                    <div style={{ fontSize: 11, color: 'var(--date-overdue)', marginTop: 2 }}>
                      {t.dueDate}
                    </div>
                  </div>
                ))
              )}
            </div>

            <div
              className={dragHighlight === 'unscheduled' ? 'drop-target-active' : ''}
              style={{ borderRadius: 8, padding: 4, flex: 1 }}
              onDragOver={(e) => {
                e.preventDefault();
                setDragHighlight('unscheduled');
              }}
              onDragLeave={() => setDragHighlight((c) => (c === 'unscheduled' ? null : c))}
              onDrop={handleDropOnUnscheduled}
            >
              <div className="plan-group-title">
                <span>Sin fecha (arrastra aquí para quitar)</span>
                <span>{unscheduledForPlan.length}</span>
              </div>
              {unscheduledForPlan.length === 0 ? (
                <p style={{ fontSize: 12, color: 'var(--text-tertiary)', margin: 0 }}>
                  Todas tus tareas tienen fecha. Suelta una tarea aquí para limpiarla.
                </p>
              ) : (
                unscheduledForPlan.map((t) => (
                  <div
                    key={t.id}
                    className="plan-card"
                    draggable
                    onDragStart={(e) => e.dataTransfer.setData('text/task-id', t.id)}
                    onClick={() => setSelectedTaskId(t.id)}
                    style={{ borderLeft: `3px solid ${PRIORITY_META[t.priority].color}` }}
                  >
                    <div style={{ fontWeight: 500 }}>{t.title}</div>
                    {t.durationMinutes && (
                      <div style={{ fontSize: 11, color: 'var(--text-tertiary)', marginTop: 2, display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                        <Clock size={10} /> {formatDuration(t.durationMinutes)}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </aside>
      )}
    </div>
  );
};
