import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  ArrowLeft,
  Bell,
  Calendar,
  Check,
  Clock,
  ExternalLink,
  Flag,
  Folder,
  HardDrive,
  MessageSquare,
  Plus,
  Repeat,
  Send,
  Tag,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { generateId, getTodayStr } from '../lib/dateUtils';
import { SPRING_GESTURE, VelocityTracker } from '../lib/physics';
import {
  DRIVE_KIND_LABELS_ES,
  getActivityEventLabel,
  listDriveAppFiles,
  parseGoogleDriveUrl,
  sanitizeExternalUrl,
} from '../services/googleDrive';
import type { DriveFileEntry } from '../services/googleDrive';
import { PRIORITY_META, getReadableAccentColor } from '../types/models';
import type { Priority } from '../types/models';
import { DurationPicker } from './DurationPicker';
import { RecurrencePicker } from './RecurrencePicker';

export const TaskDetailDrawer: React.FC = () => {
  const {
    data,
    resolvedTheme,
    selectedTaskId,
    setSelectedTaskId,
    updateTask,
    toggleCompleteTask,
    deleteTask,
    addTask,
    addComment,
    deleteComment,
    addAttachment,
    removeAttachment,
    driveToken,
    pushToast,
    pushEscapeHandler,
  } = useApp();

  const panelRef = useRef<HTMLDivElement>(null);
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth <= 860 : false
  );

  const [draftTitle, setDraftTitle] = useState('');
  const [draftDescription, setDraftDescription] = useState('');
  const activeTaskIdRef = useRef<string | null>(null);
  const originalTitleRef = useRef('');
  const originalDescRef = useRef('');
  const draftTitleRef = useRef('');
  const draftDescRef = useRef('');
  const debounceTimerRef = useRef<number | null>(null);

  const [newSubtaskTitle, setNewSubtaskTitle] = useState('');
  const [newComment, setNewComment] = useState('');
  const [driveUrl, setDriveUrl] = useState('');
  const [driveName, setDriveName] = useState('');
  const [driveError, setDriveError] = useState<string | null>(null);
  const [driveFormOpen, setDriveFormOpen] = useState(false);
  const [labelsOpen, setLabelsOpen] = useState(false);
  const [drivePickerOpen, setDrivePickerOpen] = useState(false);
  const [driveFiles, setDriveFiles] = useState<DriveFileEntry[]>([]);
  const [driveEmptyMsg, setDriveEmptyMsg] = useState<string | null>(null);
  const [showActivity, setShowActivity] = useState(false);
  const [newReminderTime, setNewReminderTime] = useState('');

  // Swipe-to-dismiss en móvil
  const [dragOffsetX, setDragOffsetX] = useState(0);
  const swipeStartRef = useRef<{ x: number; y: number } | null>(null);
  const velRef = useRef(new VelocityTracker());

  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth <= 860);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const task = data.tasks.find((t) => t.id === selectedTaskId);
  const parentTask = task?.parentId
    ? data.tasks.find((t) => t.id === task.parentId) ?? null
    : null;
  const titleInputRef = useRef<HTMLInputElement>(null);
  const descInputRef = useRef<HTMLTextAreaElement>(null);

  useFocusTrap(panelRef, Boolean(task) && isMobile);

  const flushDrafts = () => {
    if (debounceTimerRef.current) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    const tid = activeTaskIdRef.current;
    if (!tid) return;
    const nextTitle = draftTitleRef.current.trim();
    const nextDesc = draftDescRef.current;
    const patch: { title?: string; description?: string } = {};
    if (nextTitle && nextTitle !== originalTitleRef.current) {
      patch.title = nextTitle;
      originalTitleRef.current = nextTitle;
    }
    if (nextDesc !== originalDescRef.current) {
      patch.description = nextDesc;
      originalDescRef.current = nextDesc;
    }
    if (Object.keys(patch).length > 0) {
      updateTask(tid, patch, true);
    }
  };

  useEffect(() => {
    flushDrafts();
    if (task) {
      activeTaskIdRef.current = task.id;
      originalTitleRef.current = task.title;
      originalDescRef.current = task.description;
      draftTitleRef.current = task.title;
      draftDescRef.current = task.description;
      setDraftTitle(task.title);
      setDraftDescription(task.description);
      setDriveError(null);
      setDriveEmptyMsg(null);
      setDrivePickerOpen(false);
    } else {
      activeTaskIdRef.current = null;
    }
    return () => flushDrafts();
  }, [task?.id]);

  // Sincronizar cambios externos cuando los campos no tienen foco
  useEffect(() => {
    if (!task) return;
    const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
    if (activeEl !== titleInputRef.current && task.title !== originalTitleRef.current) {
      originalTitleRef.current = task.title;
      draftTitleRef.current = task.title;
      setDraftTitle(task.title);
    }
    if (activeEl !== descInputRef.current && task.description !== originalDescRef.current) {
      originalDescRef.current = task.description;
      draftDescRef.current = task.description;
      setDraftDescription(task.description);
    }
  }, [task?.id, task?.updatedAt, task?.title, task?.description]);

  useEffect(() => {
    if (!task) return undefined;
    return pushEscapeHandler(() => {
      flushDrafts();
      setSelectedTaskId(null);
    });
  }, [task?.id, setSelectedTaskId, pushEscapeHandler]);

  const scheduleDraftSave = (nextTitle: string, nextDesc: string) => {
    draftTitleRef.current = nextTitle;
    draftDescRef.current = nextDesc;
    if (debounceTimerRef.current) window.clearTimeout(debounceTimerRef.current);
    debounceTimerRef.current = window.setTimeout(() => {
      flushDrafts();
    }, 350);
  };

  const subtasks = useMemo(
    () => (task ? data.tasks.filter((t) => t.parentId === task.id) : []),
    [data.tasks, task]
  );

  const taskActivity = useMemo(
    () => (task ? data.activity.filter((a) => a.taskId === task.id) : []),
    [data.activity, task]
  );

  const doneSub = subtasks.filter((s) => s.completed).length;
  const projectSections = task
    ? data.sections.filter((s) => s.projectId === task.projectId).sort((a, b) => a.order - b.order)
    : [];

  const handleClose = () => {
    flushDrafts();
    setSelectedTaskId(null);
  };

  const handleAddSubtask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!task || !newSubtaskTitle.trim()) return;
    addTask({
      title: newSubtaskTitle.trim(),
      projectId: task.projectId,
      sectionId: task.sectionId,
      parentId: task.id,
      priority: 4,
      dueDate: task.dueDate,
    });
    setNewSubtaskTitle('');
  };

  const handleAddDriveLink = (e: React.FormEvent) => {
    e.preventDefault();
    if (!task || !driveUrl.trim()) return;
    const parsed = parseGoogleDriveUrl(driveUrl, driveName);
    if (!parsed) {
      setDriveError('Introduce un enlace http o https válido.');
      return;
    }
    addAttachment(task.id, {
      id: generateId('att'),
      ...parsed,
      addedAt: new Date().toISOString(),
    });
    setDriveUrl('');
    setDriveName('');
    setDriveError(null);
    setDriveFormOpen(false);
    pushToast('Archivo de Google Drive vinculado');
  };

  const handleLoadDriveFiles = async () => {
    if (!driveToken) {
      pushToast('Conecta Google Drive en la vista Google Drive para explorar archivos.');
      return;
    }
    try {
      const files = await listDriveAppFiles(driveToken);
      setDriveFiles(files);
      setDrivePickerOpen(true);
      setDriveEmptyMsg(
        files.length === 0
          ? 'No hay archivos recientes en la carpeta de Tasks Done en Drive.'
          : null
      );
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'No se pudieron cargar archivos de Drive');
    }
  };

  const handleAddReminder = () => {
    if (!task || !newReminderTime) {
      pushToast('Selecciona una hora para añadir el recordatorio.');
      return;
    }
    const targetDate = task.dueDate ?? getTodayStr();
    updateTask(task.id, {
      dueDate: task.dueDate ?? targetDate,
      reminders: [
        ...task.reminders,
        { id: generateId('rem'), date: targetDate, time: newReminderTime },
      ],
    });
    setNewReminderTime('');
  };

  // Gestos swipe-to-dismiss en móvil
  const onPointerDownHeader = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isMobile) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    swipeStartRef.current = { x: e.clientX, y: e.clientY };
    velRef.current.reset();
    velRef.current.add(e.clientX, e.clientY);
  };
  const onPointerMoveHeader = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!swipeStartRef.current) return;
    const dx = e.clientX - swipeStartRef.current.x;
    const dy = Math.abs(e.clientY - swipeStartRef.current.y);
    if (dx > 0 && dx > dy) {
      setDragOffsetX(dx);
      velRef.current.add(e.clientX, e.clientY);
    }
  };
  const onPointerUpHeader = () => {
    if (!swipeStartRef.current) return;
    const { vx } = velRef.current.getVelocity();
    const shouldClose = dragOffsetX > 110 || vx > 600;
    swipeStartRef.current = null;
    setDragOffsetX(0);
    if (shouldClose) handleClose();
  };

  return (
    <AnimatePresence>
      {task && (
        <div
          className="drawer-layer"
          role={isMobile ? 'dialog' : 'complementary'}
          aria-modal={isMobile ? true : undefined}
          aria-label="Detalle de tarea"
        >
          <motion.div
            className="drawer-scrim"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={handleClose}
          />
          <motion.div
            ref={panelRef}
            className="drawer-panel"
            initial={{ x: '100%' }}
            animate={{ x: dragOffsetX }}
            exit={{ x: '100%' }}
            transition={dragOffsetX > 0 ? { duration: 0 } : SPRING_GESTURE}
          >
            <div
              className="modal-header"
              onPointerDown={onPointerDownHeader}
              onPointerMove={onPointerMoveHeader}
              onPointerUp={onPointerUpHeader}
              onPointerCancel={onPointerUpHeader}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                {parentTask ? (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => {
                      flushDrafts();
                      setSelectedTaskId(parentTask.id);
                    }}
                  >
                    <ArrowLeft size={14} aria-hidden="true" />
                    <span className="nav-item-label">{parentTask.title}</span>
                  </button>
                ) : (
                  <>
                    <Folder size={15} color="var(--text-secondary)" aria-hidden="true" />
                    <span
                      style={{
                        fontSize: 'var(--text-sm)',
                        fontWeight: 600,
                        color: 'var(--text-secondary)',
                      }}
                    >
                      {data.projects.find((p) => p.id === task.projectId)?.name ?? 'Buzón'}
                    </span>
                  </>
                )}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                <button
                  type="button"
                  className="icon-btn sm"
                  aria-label="Ver historial de actividad"
                  aria-pressed={showActivity}
                  aria-expanded={showActivity}
                  title="Ver historial de actividad"
                  onClick={() => setShowActivity((v) => !v)}
                >
                  <Activity size={16} color={showActivity ? 'var(--accent)' : undefined} />
                </button>
                <button
                  type="button"
                  className="icon-btn sm"
                  aria-label="Eliminar tarea"
                  title="Eliminar tarea"
                  onClick={() => {
                    if (debounceTimerRef.current) {
                      window.clearTimeout(debounceTimerRef.current);
                      debounceTimerRef.current = null;
                    }
                    activeTaskIdRef.current = null;
                    deleteTask(task.id);
                  }}
                >
                  <Trash2 size={16} />
                </button>
                <button
                  type="button"
                  className="icon-btn sm"
                  aria-label="Cerrar detalle"
                  onClick={handleClose}
                >
                  <X size={17} />
                </button>
              </div>
            </div>

            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
              {/* Título y descripción */}
              <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
                <button
                  type="button"
                  className={`task-checkbox p${task.priority} ${task.completed ? 'checked' : ''}`}
                  style={{ marginTop: 6 }}
                  aria-label={task.completed ? 'Marcar como pendiente' : 'Completar tarea'}
                  onClick={() => toggleCompleteTask(task.id)}
                >
                  <Check size={12} strokeWidth={3} className="check-icon" />
                </button>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <input
                    ref={titleInputRef}
                    className="quick-add-title-input"
                    aria-label="Título de la tarea"
                    maxLength={500}
                    style={{
                      textDecoration: task.completed ? 'line-through' : 'none',
                    }}
                    value={draftTitle}
                    onChange={(e) => {
                      setDraftTitle(e.target.value);
                      scheduleDraftSave(e.target.value, draftDescription);
                    }}
                    onBlur={() => {
                      if (!draftTitle.trim()) {
                        setDraftTitle(originalTitleRef.current);
                        draftTitleRef.current = originalTitleRef.current;
                      }
                      flushDrafts();
                    }}
                  />
                  <textarea
                    ref={descInputRef}
                    className="textarea"
                    aria-label="Descripción de la tarea"
                    maxLength={5000}
                    style={{ marginTop: 8, minHeight: 72 }}
                    value={draftDescription}
                    placeholder="Añade una descripción, enlaces o contexto..."
                    onChange={(e) => {
                      setDraftDescription(e.target.value);
                      scheduleDraftSave(draftTitle, e.target.value);
                    }}
                    onBlur={flushDrafts}
                  />
                </div>
              </div>

              {/* Metadatos en rejilla limpia sin jaula de tarjeta */}
              <div
                style={{
                  borderTop: '1px solid var(--border-subtle)',
                  paddingTop: 14,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 12,
                }}
              >
                <div className="form-grid-2">
                  <div className="field" style={{ marginBottom: 0 }}>
                    <label htmlFor="td-project" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      <Folder size={13} aria-hidden="true" /> Proyecto
                    </label>
                    <select
                      id="td-project"
                      className="select"
                      value={task.projectId}
                      onChange={(e) =>
                        updateTask(task.id, { projectId: e.target.value, sectionId: null }, true)
                      }
                    >
                      {data.projects
                        .filter((p) => !p.archived)
                        .map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                    </select>
                  </div>

                  <div className="field" style={{ marginBottom: 0 }}>
                    <label htmlFor="td-section">Sección</label>
                    <select
                      id="td-section"
                      className="select"
                      value={task.sectionId ?? ''}
                      onChange={(e) =>
                        updateTask(task.id, { sectionId: e.target.value || null }, true)
                      }
                    >
                      <option value="">Sin sección</option>
                      {projectSections.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="field" style={{ marginBottom: 0 }}>
                    <label htmlFor="td-date" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      <Calendar size={13} aria-hidden="true" /> Fecha
                    </label>
                    <input
                      id="td-date"
                      type="date"
                      className="input"
                      value={task.dueDate ?? ''}
                      onChange={(e) =>
                        updateTask(task.id, { dueDate: e.target.value || null }, true)
                      }
                    />
                  </div>

                  <div className="field" style={{ marginBottom: 0 }}>
                    <label htmlFor="td-time" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      <Clock size={13} aria-hidden="true" /> Hora
                    </label>
                    <input
                      id="td-time"
                      type="time"
                      className="input"
                      value={task.dueTime ?? ''}
                      onChange={(e) =>
                        updateTask(task.id, { dueTime: e.target.value || null }, true)
                      }
                    />
                  </div>

                  <div className="field" style={{ marginBottom: 0 }}>
                    <label htmlFor="td-duration" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      <Clock size={13} aria-hidden="true" /> Duración
                    </label>
                    <DurationPicker
                      id="td-duration"
                      value={task.durationMinutes}
                      onChange={(mins) => updateTask(task.id, { durationMinutes: mins }, true)}
                    />
                  </div>

                  <div className="field" style={{ marginBottom: 0 }}>
                    <label htmlFor="td-deadline" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      <Target size={13} aria-hidden="true" /> Plazo límite
                    </label>
                    <input
                      id="td-deadline"
                      type="date"
                      className="input"
                      value={task.deadline ?? ''}
                      onChange={(e) =>
                        updateTask(task.id, { deadline: e.target.value || null }, true)
                      }
                    />
                  </div>

                  <div className="field" style={{ marginBottom: 0 }}>
                    <label htmlFor="td-priority" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      <Flag size={13} aria-hidden="true" /> Prioridad
                    </label>
                    <select
                      id="td-priority"
                      className="select"
                      value={task.priority}
                      onChange={(e) =>
                        updateTask(task.id, { priority: Number(e.target.value) as Priority }, true)
                      }
                    >
                      {([1, 2, 3, 4] as Priority[]).map((p) => (
                        <option key={p} value={p}>
                          {PRIORITY_META[p].label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="field" style={{ marginBottom: 0 }}>
                  <label htmlFor="td-recurrence" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                    <Repeat size={13} aria-hidden="true" /> Recurrencia
                  </label>
                  <RecurrencePicker
                    id="td-recurrence"
                    value={task.recurrence}
                    onChange={(rule) => updateTask(task.id, { recurrence: rule }, true)}
                  />
                </div>
              </div>

              {/* Etiquetas plegables */}
              <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 14 }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: 8,
                  }}
                >
                  <span
                    style={{
                      fontSize: 'var(--text-sm)',
                      fontWeight: 700,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                    }}
                  >
                    <Tag size={14} aria-hidden="true" /> Etiquetas ({task.labelIds.length})
                  </span>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    aria-expanded={labelsOpen}
                    onClick={() => setLabelsOpen((v) => !v)}
                  >
                    {labelsOpen ? 'Ocultar' : '+ Etiqueta'}
                  </button>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {task.labelIds.map((id) => {
                    const lbl = data.labels.find((l) => l.id === id);
                    if (!lbl) return null;
                    const lblColor = getReadableAccentColor(lbl.color, resolvedTheme);
                    return (
                      <span
                        key={lbl.id}
                        className="chip"
                        style={{ color: lblColor, borderColor: lblColor }}
                      >
                        @{lbl.name}
                        <button
                          type="button"
                          className="chip-remove-btn"
                          aria-label={`Quitar ${lbl.name}`}
                          onClick={() =>
                            updateTask(task.id, {
                              labelIds: task.labelIds.filter((x) => x !== lbl.id),
                            })
                          }
                        >
                          <X size={12} />
                        </button>
                      </span>
                    );
                  })}
                </div>
                {labelsOpen && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
                    {data.labels.map((l) => {
                      const active = task.labelIds.includes(l.id);
                      const lblColor = getReadableAccentColor(l.color, resolvedTheme);
                      return (
                        <button
                          key={l.id}
                          type="button"
                          aria-pressed={active}
                          className={`qa-pill ${active ? 'active' : ''}`}
                          style={{
                            borderColor: active ? lblColor : undefined,
                            color: active ? lblColor : undefined,
                          }}
                          onClick={() =>
                            updateTask(task.id, {
                              labelIds: active
                                ? task.labelIds.filter((id) => id !== l.id)
                                : [...task.labelIds, l.id],
                            })
                          }
                        >
                          @{l.name}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Recordatorios */}
              <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 14 }}>
                <div
                  style={{
                    fontSize: 'var(--text-sm)',
                    fontWeight: 700,
                    marginBottom: 8,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 5,
                  }}
                >
                  <Bell size={14} aria-hidden="true" /> Recordatorios ({task.reminders.length})
                </div>
                {task.reminders.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
                    {task.reminders.map((r) => (
                      <span key={r.id} className="chip info tabular-nums">
                        {r.date} {r.time}
                        <button
                          type="button"
                          className="chip-remove-btn"
                          aria-label="Quitar recordatorio"
                          onClick={() =>
                            updateTask(task.id, {
                              reminders: task.reminders.filter((item) => item.id !== r.id),
                            })
                          }
                        >
                          <X size={12} />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <input
                    type="time"
                    className="input"
                    aria-label="Hora de recordatorio"
                    style={{ maxWidth: 150 }}
                    value={newReminderTime}
                    onChange={(e) => setNewReminderTime(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={handleAddReminder}
                  >
                    Añadir recordatorio
                  </button>
                </div>
              </div>

              {/* Subtareas clicables */}
              <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 14 }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: 8,
                  }}
                >
                  <span style={{ fontSize: 'var(--text-sm)', fontWeight: 700 }}>
                    Subtareas ({doneSub}/{subtasks.length})
                  </span>
                </div>
                {subtasks.length > 0 && (
                  <div className="progress-track" style={{ marginBottom: 10, height: 6 }}>
                    <div
                      className="progress-fill"
                      style={{
                        background: 'var(--success)',
                        transform: `scaleX(${doneSub / subtasks.length})`,
                      }}
                    />
                  </div>
                )}
                <div style={{ display: 'flex', flexDirection: 'column', marginBottom: 10 }}>
                  {subtasks.map((sub) => (
                    <div key={sub.id} className="flat-row" style={{ padding: '7px 0' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0, flex: 1 }}>
                        <button
                          type="button"
                          className="cal-task-check-hit"
                          aria-label={sub.completed ? 'Marcar como pendiente' : `Completar ${sub.title}`}
                          onClick={() => toggleCompleteTask(sub.id)}
                        >
                          <span
                            className={`task-checkbox p${sub.priority} ${sub.completed ? 'checked' : ''}`}
                            style={{ width: 18, height: 18, marginTop: 0 }}
                          >
                            <Check size={11} strokeWidth={3} className="check-icon" />
                          </span>
                        </button>
                        <button
                          type="button"
                          style={{
                            flex: 1,
                            textAlign: 'left',
                            fontSize: 'var(--text-body)',
                            textDecoration: sub.completed ? 'line-through' : 'none',
                            color: sub.completed ? 'var(--text-tertiary)' : 'var(--text-primary)',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                          onClick={() => {
                            flushDrafts();
                            setSelectedTaskId(sub.id);
                          }}
                        >
                          {sub.title}
                        </button>
                      </div>
                      <button
                        type="button"
                        className="icon-btn sm"
                        onClick={() => deleteTask(sub.id)}
                        aria-label="Eliminar subtarea"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ))}
                </div>
                <form onSubmit={handleAddSubtask} style={{ display: 'flex', gap: 8 }}>
                  <input
                    className="input"
                    aria-label="Nueva subtarea"
                    maxLength={500}
                    value={newSubtaskTitle}
                    onChange={(e) => setNewSubtaskTitle(e.target.value)}
                    placeholder="Añadir subtarea..."
                  />
                  <button
                    type="submit"
                    className="btn btn-secondary btn-sm"
                    disabled={!newSubtaskTitle.trim()}
                  >
                    <Plus size={14} aria-hidden="true" /> Añadir
                  </button>
                </form>
              </div>

              {/* Archivos de Google Drive */}
              <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 14 }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: 8,
                    gap: 8,
                    flexWrap: 'wrap',
                  }}
                >
                  <span
                    style={{
                      fontSize: 'var(--text-sm)',
                      fontWeight: 700,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                    }}
                  >
                    <HardDrive size={14} color="var(--success)" aria-hidden="true" />
                    Google Drive ({task.attachments.length})
                  </span>
                  <div style={{ display: 'flex', gap: 4 }}>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      aria-expanded={driveFormOpen}
                      onClick={() => setDriveFormOpen((v) => !v)}
                    >
                      {driveFormOpen ? 'Cancelar' : '+ Enlace'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={handleLoadDriveFiles}
                    >
                      Explorar Drive
                    </button>
                  </div>
                </div>

                {task.attachments.map((att) => {
                  const safeUrl = sanitizeExternalUrl(att.url);
                  return (
                    <div key={att.id} className="flat-row" style={{ padding: '7px 0' }}>
                      {safeUrl ? (
                        <a
                          href={safeUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 7,
                            fontSize: 'var(--text-body)',
                            minWidth: 0,
                            flex: 1,
                          }}
                        >
                          <ExternalLink size={14} style={{ flexShrink: 0 }} aria-hidden="true" />
                          <span
                            style={{
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {att.name}
                          </span>
                          <span style={{ color: 'var(--text-tertiary)', fontSize: 'var(--text-sm)' }}>
                            {DRIVE_KIND_LABELS_ES[att.kind]}
                          </span>
                        </a>
                      ) : (
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 7,
                            fontSize: 'var(--text-body)',
                            color: 'var(--text-tertiary)',
                            minWidth: 0,
                            flex: 1,
                          }}
                        >
                          <span
                            style={{
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {att.name} (enlace inválido)
                          </span>
                        </span>
                      )}
                      <button
                        type="button"
                        className="icon-btn sm"
                        onClick={() => removeAttachment(task.id, att.id)}
                        aria-label="Desvincular archivo"
                      >
                        <X size={14} />
                      </button>
                    </div>
                  );
                })}

                {drivePickerOpen && (
                  <div
                    style={{
                      borderTop: '1px solid var(--border-subtle)',
                      padding: '10px 0',
                      marginBottom: 8,
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        marginBottom: 6,
                        fontSize: 'var(--text-sm)',
                        fontWeight: 600,
                      }}
                    >
                      <span>Archivos recientes de Drive</span>
                      <button type="button" onClick={() => setDrivePickerOpen(false)}>
                        Cerrar
                      </button>
                    </div>
                    {driveEmptyMsg ? (
                      <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--text-secondary)' }}>
                        {driveEmptyMsg}
                      </p>
                    ) : (
                      <div style={{ maxHeight: 160, overflowY: 'auto' }}>
                        {driveFiles.map((f) => (
                          <button
                            key={f.id}
                            type="button"
                            className="nav-item"
                            onClick={() => {
                              const safeFileUrl =
                                sanitizeExternalUrl(
                                  f.webViewLink || `https://drive.google.com/file/d/${f.id}/view`
                                ) ?? `https://drive.google.com/file/d/${encodeURIComponent(f.id)}/view`;
                              addAttachment(task.id, {
                                id: generateId('att'),
                                name: f.name,
                                url: safeFileUrl,
                                kind: f.mimeType.includes('spreadsheet')
                                  ? 'sheet'
                                  : f.mimeType.includes('document')
                                    ? 'doc'
                                    : f.mimeType.includes('presentation')
                                      ? 'slide'
                                      : 'file',
                                driveFileId: f.id,
                                addedAt: new Date().toISOString(),
                              });
                              setDrivePickerOpen(false);
                              pushToast(`Vinculado: ${f.name}`);
                            }}
                          >
                            <span className="nav-item-label">{f.name}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {driveFormOpen && (
                  <form
                    onSubmit={handleAddDriveLink}
                    style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 8 }}
                  >
                    <div className="form-grid-2" style={{ gap: 8 }}>
                      <input
                        type="url"
                        className="input"
                        aria-label="URL de Google Drive"
                        value={driveUrl}
                        onChange={(e) => {
                          setDriveUrl(e.target.value);
                          setDriveError(null);
                        }}
                        placeholder="https://docs.google.com/..."
                      />
                      <input
                        className="input"
                        aria-label="Nombre del archivo"
                        value={driveName}
                        onChange={(e) => setDriveName(e.target.value)}
                        placeholder="Nombre (opcional)"
                      />
                    </div>
                    {driveError && <div role="alert" className="form-error">{driveError}</div>}
                    <div>
                      <button type="submit" className="btn btn-secondary btn-sm">
                        Vincular enlace
                      </button>
                    </div>
                  </form>
                )}
              </div>

              {/* Comentarios */}
              <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 14 }}>
                <div
                  style={{
                    fontSize: 'var(--text-sm)',
                    fontWeight: 700,
                    marginBottom: 8,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 5,
                  }}
                >
                  <MessageSquare size={14} aria-hidden="true" /> Comentarios ({task.comments.length})
                </div>
                {task.comments.map((c) => (
                  <div
                    key={c.id}
                    style={{
                      padding: '8px 0',
                      borderBottom: '1px solid var(--border-subtle)',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        fontSize: 'var(--text-sm)',
                        color: 'var(--text-tertiary)',
                        marginBottom: 3,
                      }}
                    >
                      <span>
                        <strong style={{ color: 'var(--text-primary)' }}>{c.author}</strong> ·{' '}
                        {new Date(c.createdAt).toLocaleString('es-ES')}
                      </span>
                      <button
                        type="button"
                        className="icon-btn sm"
                        onClick={() => deleteComment(task.id, c.id)}
                        aria-label="Eliminar comentario"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                    <div style={{ fontSize: 'var(--text-body)' }}>{c.text}</div>
                  </div>
                ))}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!newComment.trim()) return;
                    addComment(task.id, newComment);
                    setNewComment('');
                  }}
                  style={{ display: 'flex', gap: 8, marginTop: 10 }}
                >
                  <input
                    className="input"
                    aria-label="Escribir un comentario"
                    maxLength={5000}
                    value={newComment}
                    onChange={(e) => setNewComment(e.target.value)}
                    placeholder="Escribe un comentario..."
                  />
                  <button
                    type="submit"
                    className="btn btn-primary btn-sm"
                    disabled={!newComment.trim()}
                  >
                    <Send size={13} aria-hidden="true" /> Enviar
                  </button>
                </form>
              </div>

              {/* Historial de actividad */}
              {showActivity && (
                <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 14 }}>
                  <div style={{ fontSize: 'var(--text-sm)', fontWeight: 700, marginBottom: 8 }}>
                    Historial de esta tarea
                  </div>
                  {taskActivity.length === 0 ? (
                    <p
                      style={{
                        fontSize: 'var(--text-sm)',
                        color: 'var(--text-tertiary)',
                        margin: 0,
                      }}
                    >
                      Sin eventos registrados aún.
                    </p>
                  ) : (
                    taskActivity.map((ev) => (
                      <div
                        key={ev.id}
                        style={{
                          fontSize: 'var(--text-sm)',
                          padding: '6px 0',
                          borderBottom: '1px solid var(--border-subtle)',
                        }}
                      >
                        <strong>{getActivityEventLabel(ev.type)}</strong> ·{' '}
                        <span style={{ color: 'var(--text-tertiary)' }}>
                          {new Date(ev.timestamp).toLocaleString('es-ES')}
                        </span>
                        {ev.details && (
                          <div style={{ color: 'var(--text-secondary)' }}>{ev.details}</div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
