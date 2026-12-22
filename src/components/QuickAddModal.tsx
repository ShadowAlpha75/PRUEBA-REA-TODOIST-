import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  Calendar,
  Clock,
  Flag,
  Folder,
  Link2,
  Repeat,
  Tag,
  Target,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { parseQuickAddInput } from '../lib/nlpParser';
import { formatDuration, generateId } from '../lib/dateUtils';
import { parseGoogleDriveUrl } from '../services/googleDrive';
import { PRIORITY_META, Priority, RecurrenceRule } from '../types/models';

export const QuickAddModal: React.FC = () => {
  const { data, quickAddOpen, quickAddDefaults, closeQuickAdd, addTask, pushToast } = useApp();

  const [input, setInput] = useState('');
  const [description, setDescription] = useState('');
  const [escapedIds, setEscapedIds] = useState<Set<string>>(new Set());

  // Overrides manuales desde los selectores visuales
  const [manualProjectId, setManualProjectId] = useState<string>('inbox');
  const [manualSectionId, setManualSectionId] = useState<string | null>(null);
  const [manualPriority, setManualPriority] = useState<Priority | null>(null);
  const [manualDate, setManualDate] = useState<string | null>(null);
  const [manualTime, setManualTime] = useState<string | null>(null);
  const [manualDuration, setManualDuration] = useState<number | null>(null);
  const [manualDeadline, setManualDeadline] = useState<string | null>(null);
  const [manualRecurrence, setManualRecurrence] = useState<RecurrenceRule | null>(null);
  const [manualLabelIds, setManualLabelIds] = useState<string[]>([]);
  const [reminderTime, setReminderTime] = useState<string>('');
  const [driveLinkInput, setDriveLinkInput] = useState<string>('');
  const [openPicker, setOpenPicker] = useState<
    null | 'date' | 'priority' | 'labels' | 'reminder' | 'drive'
  >(null);

  useEffect(() => {
    if (!quickAddOpen) return;
    setInput('');
    setDescription('');
    setEscapedIds(new Set());
    setManualProjectId(quickAddDefaults?.projectId ?? 'inbox');
    setManualSectionId(quickAddDefaults?.sectionId ?? null);
    setManualPriority(quickAddDefaults?.priority ?? null);
    setManualDate(quickAddDefaults?.dueDate ?? null);
    setManualTime(quickAddDefaults?.dueTime ?? null);
    setManualDuration(quickAddDefaults?.durationMinutes ?? null);
    setManualDeadline(quickAddDefaults?.deadline ?? null);
    setManualRecurrence(quickAddDefaults?.recurrence ?? null);
    setManualLabelIds(quickAddDefaults?.labelIds ?? []);
    setReminderTime('');
    setDriveLinkInput('');
    setOpenPicker(null);
  }, [quickAddOpen, quickAddDefaults]);

  const parsed = useMemo(
    () =>
      parseQuickAddInput(
        input,
        { projects: data.projects, sections: data.sections, labels: data.labels },
        escapedIds
      ),
    [input, data.projects, data.sections, data.labels, escapedIds]
  );

  if (!quickAddOpen) return null;

  const effectiveProjectId = parsed.projectId ?? manualProjectId ?? 'inbox';
  const effectiveSectionId = parsed.sectionId ?? manualSectionId;
  const effectivePriority: Priority = parsed.priority ?? manualPriority ?? 4;
  const effectiveDate = parsed.dueDate ?? manualDate;
  const effectiveTime = parsed.dueTime ?? manualTime;
  const effectiveDuration = parsed.durationMinutes ?? manualDuration;
  const effectiveDeadline = parsed.deadline ?? manualDeadline;
  const effectiveRecurrence = parsed.recurrence ?? manualRecurrence;
  const effectiveLabelIds = Array.from(new Set([...manualLabelIds, ...parsed.labelIds]));

  const projectSections = data.sections
    .filter((s) => s.projectId === effectiveProjectId)
    .sort((a, b) => a.order - b.order);

  const toggleEscapeToken = (id: string) => {
    setEscapedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const title = parsed.cleanTitle || input.trim();
    if (!title) return;

    const reminders =
      reminderTime && effectiveDate
        ? [{ id: generateId('rem'), date: effectiveDate, time: reminderTime }]
        : [];
    const attachments = driveLinkInput.trim()
      ? [
          {
            id: generateId('att'),
            ...parseGoogleDriveUrl(driveLinkInput),
            addedAt: new Date().toISOString(),
          },
        ]
      : [];

    addTask({
      title,
      description,
      projectId: effectiveProjectId,
      sectionId: effectiveSectionId,
      parentId: quickAddDefaults?.parentId ?? null,
      priority: effectivePriority,
      dueDate: effectiveDate,
      dueTime: effectiveTime,
      durationMinutes: effectiveDuration,
      recurrence: effectiveRecurrence,
      deadline: effectiveDeadline,
      labelIds: effectiveLabelIds,
      newLabelNames: parsed.newLabelNames,
      reminders,
      attachments,
    });

    const proj = data.projects.find((p) => p.id === effectiveProjectId);
    pushToast(`Tarea añadida a ${proj?.name ?? 'Buzón'}`);
    closeQuickAdd();
  };

  return (
    <div
      className="modal-overlay top-aligned"
      onClick={closeQuickAdd}
      role="dialog"
      aria-modal="true"
      aria-label="Añadir tarea rápida"
    >
      <form
        className="modal-card"
        style={{ maxWidth: 600 }}
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-body" style={{ paddingBottom: 12 }}>
          <div className="quick-add-input-wrap">
            <input
              id="quick-add-title-input"
              autoFocus
              className="quick-add-title-input"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder='Ej. Preparar entrega mañana a las 10:00 durante 1h cada lunes p1 #Trabajo @urgente {31 dic}'
            />
          </div>

          <textarea
            className="quick-add-desc-input"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Descripción o notas adicionales..."
          />

          {/* Chips NLP interactivos (clic para escapar y dejar texto literal) */}
          {parsed.tokens.length > 0 && (
            <div className="nlp-chips-bar" aria-label="Atributos detectados">
              {parsed.tokens.map((tok) => {
                const escaped = escapedIds.has(tok.id);
                return (
                  <button
                    key={tok.id}
                    type="button"
                    className={`nlp-token-chip ${escaped ? 'escaped' : ''}`}
                    onClick={() => toggleEscapeToken(tok.id)}
                    title={
                      escaped
                        ? 'Clic para volver a reconocer este atributo'
                        : 'Clic para dejarlo como texto literal en el título'
                    }
                  >
                    <span>{tok.displayLabel}</span>
                    {!escaped && <X size={11} />}
                  </button>
                );
              })}
            </div>
          )}

          {/* Barra de selectores rápidos */}
          <div className="quick-add-toolbar">
            <button
              type="button"
              className={`qa-pill ${effectiveDate ? 'active' : ''}`}
              onClick={() => setOpenPicker((p) => (p === 'date' ? null : 'date'))}
            >
              <Calendar size={13} />
              {effectiveDate
                ? `${effectiveDate}${effectiveTime ? ` ${effectiveTime}` : ''}`
                : 'Fecha'}
            </button>

            <button
              type="button"
              className={`qa-pill ${effectivePriority < 4 ? 'active' : ''}`}
              onClick={() => setOpenPicker((p) => (p === 'priority' ? null : 'priority'))}
              style={
                effectivePriority < 4
                  ? {
                      borderColor: PRIORITY_META[effectivePriority].color,
                      color: PRIORITY_META[effectivePriority].color,
                      background: PRIORITY_META[effectivePriority].bg,
                    }
                  : undefined
              }
            >
              <Flag size={13} />
              {PRIORITY_META[effectivePriority].short}
            </button>

            <button
              type="button"
              className={`qa-pill ${effectiveLabelIds.length > 0 ? 'active' : ''}`}
              onClick={() => setOpenPicker((p) => (p === 'labels' ? null : 'labels'))}
            >
              <Tag size={13} />
              {effectiveLabelIds.length > 0 ? `${effectiveLabelIds.length} etiqueta(s)` : 'Etiquetas'}
            </button>

            <button
              type="button"
              className={`qa-pill ${reminderTime ? 'active' : ''}`}
              onClick={() => setOpenPicker((p) => (p === 'reminder' ? null : 'reminder'))}
            >
              <Bell size={13} />
              {reminderTime ? `Aviso ${reminderTime}` : 'Recordatorio'}
            </button>

            <button
              type="button"
              className={`qa-pill ${driveLinkInput.trim() ? 'active' : ''}`}
              onClick={() => setOpenPicker((p) => (p === 'drive' ? null : 'drive'))}
            >
              <Link2 size={13} />
              {driveLinkInput.trim() ? 'Drive adjunto' : 'Drive'}
            </button>

            {effectiveDuration && (
              <span className="chip info">
                <Clock size={11} /> {formatDuration(effectiveDuration)}
              </span>
            )}
            {effectiveRecurrence && (
              <span className="chip success">
                <Repeat size={11} /> {effectiveRecurrence.label}
              </span>
            )}
            {effectiveDeadline && (
              <span className="chip warning">
                <Target size={11} /> Plazo {effectiveDeadline}
              </span>
            )}
          </div>

          {/* Subpaneles de selectores */}
          {openPicker === 'date' && (
            <div
              className="panel-card"
              style={{ marginTop: 10, padding: 12, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 10 }}
            >
              <div className="field" style={{ marginBottom: 0 }}>
                <label>Fecha</label>
                <input
                  type="date"
                  className="input"
                  value={effectiveDate ?? ''}
                  onChange={(e) => setManualDate(e.target.value || null)}
                />
              </div>
              <div className="field" style={{ marginBottom: 0 }}>
                <label>Hora</label>
                <input
                  type="time"
                  className="input"
                  value={effectiveTime ?? ''}
                  onChange={(e) => setManualTime(e.target.value || null)}
                />
              </div>
              <div className="field" style={{ marginBottom: 0 }}>
                <label>Duración (min)</label>
                <select
                  className="select"
                  value={effectiveDuration ?? ''}
                  onChange={(e) => setManualDuration(e.target.value ? Number(e.target.value) : null)}
                >
                  <option value="">Sin duración</option>
                  <option value="15">15 min</option>
                  <option value="30">30 min</option>
                  <option value="45">45 min</option>
                  <option value="60">1 hora</option>
                  <option value="90">1h 30m</option>
                  <option value="120">2 horas</option>
                </select>
              </div>
              <div className="field" style={{ marginBottom: 0 }}>
                <label>Plazo límite</label>
                <input
                  type="date"
                  className="input"
                  value={effectiveDeadline ?? ''}
                  onChange={(e) => setManualDeadline(e.target.value || null)}
                />
              </div>
              <div className="field" style={{ marginBottom: 0 }}>
                <label>Recurrencia</label>
                <select
                  className="select"
                  value={effectiveRecurrence?.frequency ?? ''}
                  onChange={(e) => {
                    const f = e.target.value;
                    if (!f) setManualRecurrence(null);
                    else if (f === 'daily')
                      setManualRecurrence({ frequency: 'daily', interval: 1, label: 'cada día' });
                    else if (f === 'workdays')
                      setManualRecurrence({ frequency: 'workdays', interval: 1, label: 'cada día laboral' });
                    else if (f === 'weekly')
                      setManualRecurrence({ frequency: 'weekly', interval: 1, label: 'cada semana' });
                    else if (f === 'monthly')
                      setManualRecurrence({ frequency: 'monthly', interval: 1, label: 'cada mes' });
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
          )}

          {openPicker === 'priority' && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
              {([1, 2, 3, 4] as Priority[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  className="btn btn-secondary btn-sm"
                  style={{
                    borderColor:
                      effectivePriority === p ? PRIORITY_META[p].color : 'var(--border-subtle)',
                    color: PRIORITY_META[p].color,
                  }}
                  onClick={() => {
                    setManualPriority(p);
                    setOpenPicker(null);
                  }}
                >
                  <Flag size={13} /> {PRIORITY_META[p].label}
                </button>
              ))}
            </div>
          )}

          {openPicker === 'labels' && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
              {data.labels.map((l) => {
                const selected = effectiveLabelIds.includes(l.id);
                return (
                  <button
                    key={l.id}
                    type="button"
                    className={`chip ${selected ? 'accent' : ''}`}
                    style={{
                      cursor: 'pointer',
                      borderColor: selected ? l.color : undefined,
                      color: selected ? l.color : undefined,
                    }}
                    onClick={() =>
                      setManualLabelIds((prev) =>
                        prev.includes(l.id) ? prev.filter((id) => id !== l.id) : [...prev, l.id]
                      )
                    }
                  >
                    @{l.name}
                  </button>
                );
              })}
            </div>
          )}

          {openPicker === 'reminder' && (
            <div style={{ marginTop: 10, display: 'flex', alignItems: 'center', gap: 10 }}>
              <input
                type="time"
                className="input"
                style={{ maxWidth: 150 }}
                value={reminderTime}
                onChange={(e) => setReminderTime(e.target.value)}
              />
              <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                {effectiveDate
                  ? `Te avisaremos el ${effectiveDate}.`
                  : 'Asigna una fecha para activar el recordatorio.'}
              </span>
            </div>
          )}

          {openPicker === 'drive' && (
            <div style={{ marginTop: 10 }}>
              <input
                type="url"
                className="input"
                value={driveLinkInput}
                onChange={(e) => setDriveLinkInput(e.target.value)}
                placeholder="Pega un enlace de Google Drive, Docs, Sheets o Slides..."
              />
            </div>
          )}
        </div>

        <div className="modal-footer">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
            <Folder size={14} color="var(--text-secondary)" />
            <select
              aria-label="Proyecto destino"
              className="select"
              style={{ width: 'auto', padding: '5px 8px', fontSize: 12.5 }}
              value={effectiveProjectId}
              onChange={(e) => {
                setManualProjectId(e.target.value);
                setManualSectionId(null);
              }}
            >
              {data.projects
                .filter((p) => !p.archived)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
            </select>
            {projectSections.length > 0 && (
              <select
                aria-label="Sección destino"
                className="select"
                style={{ width: 'auto', padding: '5px 8px', fontSize: 12.5 }}
                value={effectiveSectionId ?? ''}
                onChange={(e) => setManualSectionId(e.target.value || null)}
              >
                <option value="">Sin sección</option>
                {projectSections.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={closeQuickAdd}>
              Cancelar
            </button>
            <button
              type="submit"
              id="btn-quick-add-submit"
              className="btn btn-primary btn-sm"
              disabled={!(parsed.cleanTitle || input.trim())}
            >
              Añadir tarea
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
