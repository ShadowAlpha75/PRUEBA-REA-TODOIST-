import React, { useMemo, useState } from 'react';
import {
  Activity,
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
import { generateId } from '../lib/dateUtils';
import {
  getActivityEventLabel,
  listDriveAppFiles,
  parseGoogleDriveUrl,
  DriveFileEntry,
} from '../services/googleDrive';
import { PRIORITY_META, Priority } from '../types/models';

export const TaskDetailDrawer: React.FC = () => {
  const {
    data,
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
  } = useApp();

  const [newSubtaskTitle, setNewSubtaskTitle] = useState('');
  const [newComment, setNewComment] = useState('');
  const [driveUrl, setDriveUrl] = useState('');
  const [driveName, setDriveName] = useState('');
  const [drivePickerOpen, setDrivePickerOpen] = useState(false);
  const [driveFiles, setDriveFiles] = useState<DriveFileEntry[]>([]);
  const [showActivity, setShowActivity] = useState(false);
  const [newReminderTime, setNewReminderTime] = useState('');

  const task = data.tasks.find((t) => t.id === selectedTaskId);

  const subtasks = useMemo(
    () => (task ? data.tasks.filter((t) => t.parentId === task.id) : []),
    [data.tasks, task]
  );

  const taskActivity = useMemo(
    () => (task ? data.activity.filter((a) => a.taskId === task.id) : []),
    [data.activity, task]
  );

  if (!task) return null;

  const doneSub = subtasks.filter((s) => s.completed).length;
  const projectSections = data.sections
    .filter((s) => s.projectId === task.projectId)
    .sort((a, b) => a.order - b.order);

  const handleAddSubtask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSubtaskTitle.trim()) return;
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
    if (!driveUrl.trim()) return;
    const parsed = parseGoogleDriveUrl(driveUrl, driveName);
    addAttachment(task.id, {
      id: generateId('att'),
      ...parsed,
      addedAt: new Date().toISOString(),
    });
    setDriveUrl('');
    setDriveName('');
    pushToast('Archivo de Google Drive vinculado');
  };

  const handleLoadDriveFiles = async () => {
    if (!driveToken) {
      pushToast('Conecta Google Drive en la pestaña Google Drive para explorar archivos.');
      return;
    }
    try {
      const files = await listDriveAppFiles(driveToken);
      setDriveFiles(files);
      setDrivePickerOpen(true);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'No se pudieron cargar archivos de Drive');
    }
  };

  const handleAddReminder = () => {
    if (!task.dueDate || !newReminderTime) {
      pushToast('Define una fecha y hora para añadir el recordatorio.');
      return;
    }
    updateTask(task.id, {
      reminders: [
        ...task.reminders,
        { id: generateId('rem'), date: task.dueDate, time: newReminderTime },
      ],
    });
    setNewReminderTime('');
  };

  return (
    <div
      className="drawer-overlay"
      onClick={() => setSelectedTaskId(null)}
      role="dialog"
      aria-modal="true"
      aria-label="Detalle de tarea"
    >
      <div className="drawer-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Folder size={15} color="var(--text-secondary)" />
            <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-secondary)' }}>
              {data.projects.find((p) => p.id === task.projectId)?.name ?? 'Buzón'}
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <button
              type="button"
              className={`icon-btn sm ${showActivity ? 'active' : ''}`}
              title="Ver historial de actividad"
              onClick={() => setShowActivity((v) => !v)}
            >
              <Activity size={16} color={showActivity ? 'var(--accent)' : undefined} />
            </button>
            <button
              type="button"
              className="icon-btn sm"
              title="Eliminar tarea"
              onClick={() => deleteTask(task.id)}
            >
              <Trash2 size={16} />
            </button>
            <button
              type="button"
              className="icon-btn sm"
              aria-label="Cerrar detalle"
              onClick={() => setSelectedTaskId(null)}
            >
              <X size={17} />
            </button>
          </div>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          {/* Título y descripción */}
          <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
            <button
              type="button"
              className={`task-checkbox p${task.priority} ${task.completed ? 'checked' : ''}`}
              style={{ marginTop: 6 }}
              onClick={() => toggleCompleteTask(task.id)}
            >
              <Check size={11} strokeWidth={3} className="check-icon" />
            </button>
            <div style={{ flex: 1, minWidth: 0 }}>
              <input
                className="quick-add-title-input"
                style={{
                  fontSize: 18,
                  textDecoration: task.completed ? 'line-through' : 'none',
                }}
                value={task.title}
                onChange={(e) => updateTask(task.id, { title: e.target.value })}
                onBlur={() => updateTask(task.id, {}, true)}
              />
              <textarea
                className="textarea"
                style={{ marginTop: 6, minHeight: 68 }}
                value={task.description}
                placeholder="Añade una descripción, enlaces o contexto..."
                onChange={(e) => updateTask(task.id, { description: e.target.value })}
              />
            </div>
          </div>

          {/* Panel de metadatos */}
          <div
            className="panel-card"
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))',
              gap: 12,
              padding: 14,
            }}
          >
            <div className="field" style={{ marginBottom: 0 }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <Folder size={12} /> Proyecto
              </label>
              <select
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
              <label>Sección</label>
              <select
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
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <Calendar size={12} /> Fecha
              </label>
              <input
                type="date"
                className="input"
                value={task.dueDate ?? ''}
                onChange={(e) => updateTask(task.id, { dueDate: e.target.value || null }, true)}
              />
            </div>

            <div className="field" style={{ marginBottom: 0 }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <Clock size={12} /> Hora
              </label>
              <input
                type="time"
                className="input"
                value={task.dueTime ?? ''}
                onChange={(e) => updateTask(task.id, { dueTime: e.target.value || null }, true)}
              />
            </div>

            <div className="field" style={{ marginBottom: 0 }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <Clock size={12} /> Duración
              </label>
              <select
                className="select"
                value={task.durationMinutes ?? ''}
                onChange={(e) =>
                  updateTask(task.id, {
                    durationMinutes: e.target.value ? Number(e.target.value) : null,
                  })
                }
              >
                <option value="">Sin estimación</option>
                <option value="15">15 min</option>
                <option value="30">30 min</option>
                <option value="45">45 min</option>
                <option value="60">1 hora</option>
                <option value="90">1h 30m</option>
                <option value="120">2 horas</option>
                <option value="180">3 horas</option>
              </select>
            </div>

            <div className="field" style={{ marginBottom: 0 }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <Target size={12} /> Plazo límite
              </label>
              <input
                type="date"
                className="input"
                value={task.deadline ?? ''}
                onChange={(e) => updateTask(task.id, { deadline: e.target.value || null }, true)}
              />
            </div>

            <div className="field" style={{ marginBottom: 0 }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <Flag size={12} /> Prioridad
              </label>
              <select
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

            <div className="field" style={{ marginBottom: 0 }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <Repeat size={12} /> Recurrencia
              </label>
              <select
                className="select"
                value={task.recurrence?.frequency ?? ''}
                onChange={(e) => {
                  const f = e.target.value;
                  if (!f) updateTask(task.id, { recurrence: null });
                  else if (f === 'daily')
                    updateTask(task.id, {
                      recurrence: { frequency: 'daily', interval: 1, label: 'cada día' },
                    });
                  else if (f === 'workdays')
                    updateTask(task.id, {
                      recurrence: { frequency: 'workdays', interval: 1, label: 'cada día laboral' },
                    });
                  else if (f === 'weekly')
                    updateTask(task.id, {
                      recurrence: { frequency: 'weekly', interval: 1, label: 'cada semana' },
                    });
                  else if (f === 'monthly')
                    updateTask(task.id, {
                      recurrence: { frequency: 'monthly', interval: 1, label: 'cada mes' },
                    });
                }}
              >
                <option value="">Una sola vez</option>
                <option value="daily">Cada día</option>
                <option value="workdays">Cada día laboral</option>
                <option value="weekly">Cada semana</option>
                <option value="monthly">Cada mes</option>
              </select>
            </div>
          </div>

          {/* Etiquetas */}
          <div>
            <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 8, display: 'flex', alignItems: 'center', gap: 5 }}>
              <Tag size={13} /> Etiquetas
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {data.labels.map((l) => {
                const active = task.labelIds.includes(l.id);
                return (
                  <button
                    key={l.id}
                    type="button"
                    className={`chip ${active ? 'accent' : ''}`}
                    style={{
                      cursor: 'pointer',
                      borderColor: active ? l.color : undefined,
                      color: active ? l.color : undefined,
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
          </div>

          {/* Recordatorios */}
          <div>
            <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 8, display: 'flex', alignItems: 'center', gap: 5 }}>
              <Bell size={13} /> Recordatorios ({task.reminders.length})
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
              {task.reminders.map((r) => (
                <span key={r.id} className="chip info">
                  {r.date} {r.time}
                  <button
                    type="button"
                    onClick={() =>
                      updateTask(task.id, {
                        reminders: task.reminders.filter((item) => item.id !== r.id),
                      })
                    }
                    aria-label="Quitar recordatorio"
                  >
                    <X size={11} />
                  </button>
                </span>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <input
                type="time"
                className="input"
                style={{ maxWidth: 140 }}
                value={newReminderTime}
                onChange={(e) => setNewReminderTime(e.target.value)}
              />
              <button type="button" className="btn btn-secondary btn-sm" onClick={handleAddReminder}>
                Añadir recordatorio
              </button>
            </div>
          </div>

          {/* Subtareas */}
          <div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
              <span style={{ fontSize: 12.5, fontWeight: 700 }}>
                Subtareas ({doneSub}/{subtasks.length})
              </span>
            </div>
            {subtasks.length > 0 && (
              <div
                style={{
                  height: 4,
                  background: 'var(--bg-surface-muted)',
                  borderRadius: 999,
                  overflow: 'hidden',
                  marginBottom: 8,
                }}
              >
                <div
                  style={{
                    height: '100%',
                    width: `${Math.round((doneSub / subtasks.length) * 100)}%`,
                    background: 'var(--success)',
                    transition: 'width 200ms ease',
                  }}
                />
              </div>
            )}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginBottom: 8 }}>
              {subtasks.map((sub) => (
                <div
                  key={sub.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '6px 8px',
                    borderRadius: 6,
                    background: 'var(--bg-surface-muted)',
                  }}
                >
                  <button
                    type="button"
                    className={`task-checkbox p${sub.priority} ${sub.completed ? 'checked' : ''}`}
                    style={{ width: 16, height: 16, marginTop: 0 }}
                    onClick={() => toggleCompleteTask(sub.id)}
                  >
                    <Check size={10} strokeWidth={3} className="check-icon" />
                  </button>
                  <span
                    style={{
                      flex: 1,
                      fontSize: 13,
                      textDecoration: sub.completed ? 'line-through' : 'none',
                      color: sub.completed ? 'var(--text-tertiary)' : 'var(--text-primary)',
                    }}
                  >
                    {sub.title}
                  </span>
                  <button
                    type="button"
                    className="icon-btn sm"
                    onClick={() => deleteTask(sub.id)}
                    aria-label="Eliminar subtarea"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </div>
            <form onSubmit={handleAddSubtask} style={{ display: 'flex', gap: 6 }}>
              <input
                className="input"
                value={newSubtaskTitle}
                onChange={(e) => setNewSubtaskTitle(e.target.value)}
                placeholder="Añadir subtarea..."
              />
              <button type="submit" className="btn btn-secondary btn-sm">
                <Plus size={14} /> Añadir
              </button>
            </form>
          </div>

          {/* Adjuntos de Google Drive */}
          <div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
              <span style={{ fontSize: 12.5, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <HardDrive size={13} color="#299438" /> Archivos de Google Drive ({task.attachments.length})
              </span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={handleLoadDriveFiles}>
                Explorar mi Drive
              </button>
            </div>
            {task.attachments.map((att) => (
              <div
                key={att.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  padding: '8px 10px',
                  borderRadius: 6,
                  border: '1px solid var(--border-subtle)',
                  background: 'var(--bg-surface)',
                  marginBottom: 6,
                }}
              >
                <a
                  href={att.url}
                  target="_blank"
                  rel="noreferrer"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, minWidth: 0 }}
                >
                  <ExternalLink size={13} style={{ flexShrink: 0 }} />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {att.name}
                  </span>
                </a>
                <button
                  type="button"
                  className="icon-btn sm"
                  onClick={() => removeAttachment(task.id, att.id)}
                  aria-label="Desvincular archivo"
                >
                  <X size={13} />
                </button>
              </div>
            ))}

            {drivePickerOpen && driveFiles.length > 0 && (
              <div className="panel-card" style={{ marginBottom: 8, padding: 10 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6, fontSize: 12, fontWeight: 600 }}>
                  <span>Selecciona un archivo reciente de Drive</span>
                  <button type="button" onClick={() => setDrivePickerOpen(false)}>
                    Cerrar
                  </button>
                </div>
                <div style={{ maxHeight: 150, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {driveFiles.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      className="nav-item"
                      onClick={() => {
                        addAttachment(task.id, {
                          id: generateId('att'),
                          name: f.name,
                          url: f.webViewLink || `https://drive.google.com/file/d/${f.id}/view`,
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
              </div>
            )}

            <form onSubmit={handleAddDriveLink} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: 6 }}>
              <input
                type="url"
                className="input"
                value={driveUrl}
                onChange={(e) => setDriveUrl(e.target.value)}
                placeholder="https://docs.google.com/..."
              />
              <input
                className="input"
                value={driveName}
                onChange={(e) => setDriveName(e.target.value)}
                placeholder="Nombre (opcional)"
              />
              <button type="submit" className="btn btn-secondary btn-sm">
                Vincular
              </button>
            </form>
          </div>

          {/* Comentarios */}
          <div>
            <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 8, display: 'flex', alignItems: 'center', gap: 5 }}>
              <MessageSquare size={13} /> Comentarios ({task.comments.length})
            </div>
            {task.comments.map((c) => (
              <div
                key={c.id}
                className="panel-card"
                style={{ padding: '9px 12px', marginBottom: 6 }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, color: 'var(--text-tertiary)', marginBottom: 3 }}>
                  <span>
                    <strong style={{ color: 'var(--text-primary)' }}>{c.author}</strong> ·{' '}
                    {new Date(c.createdAt).toLocaleString('es-ES')}
                  </span>
                  <button
                    type="button"
                    onClick={() => deleteComment(task.id, c.id)}
                    aria-label="Eliminar comentario"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
                <div style={{ fontSize: 13 }}>{c.text}</div>
              </div>
            ))}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                addComment(task.id, newComment);
                setNewComment('');
              }}
              style={{ display: 'flex', gap: 6 }}
            >
              <input
                className="input"
                value={newComment}
                onChange={(e) => setNewComment(e.target.value)}
                placeholder="Escribe un comentario..."
              />
              <button type="submit" className="btn btn-primary btn-sm">
                <Send size={13} /> Enviar
              </button>
            </form>
          </div>

          {/* Historial de actividad individual */}
          {showActivity && (
            <div className="panel-card" style={{ padding: 12 }}>
              <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 8 }}>
                Historial de esta tarea
              </div>
              {taskActivity.length === 0 ? (
                <p style={{ fontSize: 12, color: 'var(--text-tertiary)', margin: 0 }}>
                  Sin eventos registrados aún.
                </p>
              ) : (
                taskActivity.map((ev) => (
                  <div
                    key={ev.id}
                    style={{
                      fontSize: 12,
                      padding: '5px 0',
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
      </div>
    </div>
  );
};
