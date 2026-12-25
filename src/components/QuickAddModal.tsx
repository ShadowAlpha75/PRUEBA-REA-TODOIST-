import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Bell,
  Calendar,
  Flag,
  Folder,
  Hash,
  Link2,
  Plus,
  Tag,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { formatDuration, generateId, getTodayStr } from '../lib/dateUtils';
import { parseQuickAddInput, stripAccents } from '../lib/nlpParser';
import { SPRING_UI } from '../lib/physics';
import { parseGoogleDriveUrl } from '../services/googleDrive';
import { PRIORITY_META, getReadableAccentColor } from '../types/models';
import type { Priority, RecurrenceRule } from '../types/models';
import { DurationPicker } from './DurationPicker';
import { RecurrencePicker } from './RecurrencePicker';

interface AutocompleteCandidate {
  id: string;
  trigger: '#' | '/' | '@';
  label: string;
  color?: string;
  isNew?: boolean;
  startIndex: number;
  endIndex: number;
}

export const QuickAddModal: React.FC = () => {
  const {
    data,
    resolvedTheme,
    quickAddOpen,
    quickAddDefaults,
    closeQuickAdd,
    addTask,
    addLabel,
    pushToast,
    pushEscapeHandler,
  } = useApp();

  const cardRef = useRef<HTMLFormElement>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);

  const [input, setInput] = useState('');
  const [cursorPos, setCursorPos] = useState(0);
  const [description, setDescription] = useState('');
  const [escapedIds, setEscapedIds] = useState<Set<string>>(new Set());

  // Overrides manuales (si no son null, prevalecen sobre el texto NLP y auto-escapan su token)
  const [manualProjectId, setManualProjectId] = useState<string>('inbox');
  const [projectOverridden, setProjectOverridden] = useState(false);
  const [manualSectionId, setManualSectionId] = useState<string | null>(null);
  const [sectionOverridden, setSectionOverridden] = useState(false);
  const [manualPriority, setManualPriority] = useState<Priority | null>(null);
  const [manualDate, setManualDate] = useState<string | null>(null);
  const [dateOverridden, setDateOverridden] = useState(false);
  const [manualTime, setManualTime] = useState<string | null>(null);
  const [timeOverridden, setTimeOverridden] = useState(false);
  const [manualDuration, setManualDuration] = useState<number | null>(null);
  const [durationOverridden, setDurationOverridden] = useState(false);
  const [manualDeadline, setManualDeadline] = useState<string | null>(null);
  const [deadlineOverridden, setDeadlineOverridden] = useState(false);
  const [manualRecurrence, setManualRecurrence] = useState<RecurrenceRule | null>(null);
  const [recurrenceOverridden, setRecurrenceOverridden] = useState(false);
  const [manualLabelIds, setManualLabelIds] = useState<string[]>([]);
  const [reminderTime, setReminderTime] = useState<string>('');
  const [driveLinkInput, setDriveLinkInput] = useState<string>('');
  const [driveError, setDriveError] = useState<string | null>(null);
  const [activeAcIdx, setActiveAcIdx] = useState(0);
  const [autocompleteNavigated, setAutocompleteNavigated] = useState(false);
  const [autocompleteDismissed, setAutocompleteDismissed] = useState(false);
  const [openPicker, setOpenPicker] = useState<
    null | 'date' | 'priority' | 'labels' | 'reminder' | 'drive'
  >(null);

  useFocusTrap(cardRef, quickAddOpen);

  const parsed = useMemo(
    () =>
      parseQuickAddInput(
        input,
        { projects: data.projects, sections: data.sections, labels: data.labels },
        escapedIds
      ),
    [input, data.projects, data.sections, data.labels, escapedIds]
  );

  const resetForm = (keepDefaults: boolean) => {
    setInput('');
    setCursorPos(0);
    setDescription('');
    setEscapedIds(new Set());
    setManualProjectId(keepDefaults ? quickAddDefaults?.projectId ?? 'inbox' : manualProjectId);
    setProjectOverridden(false);
    setManualSectionId(keepDefaults ? quickAddDefaults?.sectionId ?? null : manualSectionId);
    setSectionOverridden(false);
    setManualPriority(keepDefaults ? quickAddDefaults?.priority ?? null : null);
    setManualDate(quickAddDefaults?.dueDate ?? null);
    setDateOverridden(false);
    setManualTime(keepDefaults ? quickAddDefaults?.dueTime ?? null : null);
    setTimeOverridden(false);
    setManualDuration(keepDefaults ? quickAddDefaults?.durationMinutes ?? null : null);
    setDurationOverridden(false);
    setManualDeadline(keepDefaults ? quickAddDefaults?.deadline ?? null : null);
    setDeadlineOverridden(false);
    setManualRecurrence(keepDefaults ? quickAddDefaults?.recurrence ?? null : null);
    setRecurrenceOverridden(false);
    setManualLabelIds(keepDefaults ? quickAddDefaults?.labelIds ?? [] : []);
    setReminderTime('');
    setDriveLinkInput('');
    setDriveError(null);
    setOpenPicker(null);
    setAutocompleteNavigated(false);
    setAutocompleteDismissed(false);
  };

  useEffect(() => {
    if (!quickAddOpen) return;
    resetForm(true);
  }, [quickAddOpen, quickAddDefaults]);

  const autoEscapeKind = (kind: string) => {
    const matching = parsed.tokens.filter((t) => t.kind === kind).map((t) => t.id);
    if (matching.length === 0) return;
    setEscapedIds((prev) => {
      const next = new Set(prev);
      matching.forEach((id) => next.add(id));
      return next;
    });
  };

  const effectiveProjectId = projectOverridden
    ? manualProjectId
    : parsed.projectId ?? manualProjectId ?? 'inbox';
  const effectiveSectionId = sectionOverridden
    ? manualSectionId
    : parsed.sectionId ?? manualSectionId;
  const effectivePriority: Priority = manualPriority ?? parsed.priority ?? 4;
  const effectiveDate = dateOverridden ? manualDate : parsed.dueDate ?? manualDate;
  const effectiveTime = timeOverridden ? manualTime : parsed.dueTime ?? manualTime;
  const effectiveDuration = durationOverridden
    ? manualDuration
    : parsed.durationMinutes ?? manualDuration;
  const effectiveDeadline = deadlineOverridden
    ? manualDeadline
    : parsed.deadline ?? manualDeadline;
  const effectiveRecurrence = recurrenceOverridden
    ? manualRecurrence
    : parsed.recurrence ?? manualRecurrence;
  const effectiveLabelIds = Array.from(new Set([...manualLabelIds, ...parsed.labelIds]));

  // Autocompletado en vivo (# y / admiten espacios; @ sin espacios para no tragar fechas/títulos)
  const autocomplete = useMemo<AutocompleteCandidate[]>(() => {
    if (!quickAddOpen || autocompleteDismissed) return [];
    const before = input.slice(0, cursorPos);
    const labelMatch = before.match(/(?:^|\s)@([^#/@\s]{0,30})$/);
    const projSecMatch = before.match(/(?:^|\s)([#/])([^#/@]{0,30})$/);
    const match = labelMatch
      ? (['', '@', labelMatch[1]] as const)
      : projSecMatch
        ? ([projSecMatch[0], projSecMatch[1], projSecMatch[2]] as const)
        : null;
    if (!match) return [];
    const trigger = match[1] as '#' | '/' | '@';
    const rawTerm = match[2];
    const term = stripAccents(rawTerm).toLowerCase().trim();
    const startIndex = before.length - rawTerm.length - 1;
    const endIndex = cursorPos;

    if (trigger === '#') {
      return data.projects
        .filter((p) => !p.archived && (!term || stripAccents(p.name).toLowerCase().includes(term)))
        .slice(0, 6)
        .map((p) => ({
          id: p.id,
          trigger,
          label: p.name,
          color: p.color,
          startIndex,
          endIndex,
        }));
    }
    if (trigger === '/') {
      const targetProj = effectiveProjectId;
      return data.sections
        .filter(
          (s) =>
            s.projectId === targetProj &&
            (!term || stripAccents(s.name).toLowerCase().includes(term))
        )
        .slice(0, 6)
        .map((s) => ({
          id: s.id,
          trigger,
          label: s.name,
          startIndex,
          endIndex,
        }));
    }
    const existing: AutocompleteCandidate[] = data.labels
      .filter((l) => !term || stripAccents(l.name).toLowerCase().includes(term))
      .slice(0, 6)
      .map((l) => ({
        id: l.id,
        trigger,
        label: l.name,
        color: l.color,
        startIndex,
        endIndex,
      }));
    const exactMatch =
      term.length > 0 &&
      data.labels.some((l) => stripAccents(l.name).toLowerCase() === term);
    if (term.length > 0 && !exactMatch) {
      existing.push({
        id: `__new__${rawTerm.trim()}`,
        trigger: '@',
        label: rawTerm.trim(),
        isNew: true,
        startIndex,
        endIndex,
      });
    }
    return existing;
  }, [
    quickAddOpen,
    autocompleteDismissed,
    input,
    cursorPos,
    data.projects,
    data.sections,
    data.labels,
    effectiveProjectId,
  ]);

  useEffect(() => {
    if (!quickAddOpen) return undefined;
    return pushEscapeHandler(() => {
      if (autocomplete.length > 0) {
        setAutocompleteDismissed(true);
      } else if (openPicker) {
        setOpenPicker(null);
      } else {
        closeQuickAdd();
      }
    });
  }, [quickAddOpen, autocomplete.length, openPicker, closeQuickAdd, pushEscapeHandler]);

  useEffect(() => {
    setActiveAcIdx(0);
    setAutocompleteNavigated(false);
  }, [autocomplete.length, input]);

  const applyAutocomplete = (item: AutocompleteCandidate) => {
    let chosenLabel = item.label;
    if (item.trigger === '@' && item.isNew) {
      const created = addLabel(item.label, '#1d4ed8');
      chosenLabel = created.name;
    }
    const formattedLabel =
      item.trigger === '@' ? chosenLabel.replace(/ /g, '\\ ') : chosenLabel;
    const before = input.slice(0, item.startIndex);
    const after = input.slice(item.endIndex);
    const inserted = `${item.trigger}${formattedLabel} `;
    const nextVal = `${before}${inserted}${after.replace(/^\s+/, '')}`;
    setInput(nextVal);
    setAutocompleteDismissed(false);
    setAutocompleteNavigated(false);
    const nextPos = before.length + inserted.length;
    setCursorPos(nextPos);
    window.requestAnimationFrame(() => {
      if (titleInputRef.current) {
        titleInputRef.current.focus();
        titleInputRef.current.setSelectionRange(nextPos, nextPos);
      }
    });
  };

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

  const submitTask = (keepOpen: boolean) => {
    const title = parsed.cleanTitle || input.trim();
    if (!title) return;

    let attachments: Array<{
      id: string;
      name: string;
      url: string;
      kind: 'doc' | 'sheet' | 'slide' | 'form' | 'pdf' | 'folder' | 'file';
      driveFileId?: string;
      addedAt: string;
    }> = [];

    if (driveLinkInput.trim()) {
      const parsedDrive = parseGoogleDriveUrl(driveLinkInput);
      if (!parsedDrive) {
        setDriveError('Introduce un enlace http o https válido.');
        setOpenPicker('drive');
        return;
      }
      attachments = [
        {
          id: generateId('att'),
          ...parsedDrive,
          addedAt: new Date().toISOString(),
        },
      ];
    }

    const finalDate = reminderTime && !effectiveDate ? getTodayStr() : effectiveDate;
    const reminders = reminderTime
      ? [{ id: generateId('rem'), date: finalDate ?? getTodayStr(), time: reminderTime }]
      : [];

    addTask({
      title,
      description,
      projectId: effectiveProjectId,
      sectionId: effectiveSectionId,
      parentId: quickAddDefaults?.parentId ?? null,
      priority: effectivePriority,
      dueDate: finalDate,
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

    if (keepOpen) {
      resetForm(false);
      window.requestAnimationFrame(() => titleInputRef.current?.focus());
    } else {
      closeQuickAdd();
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    submitTask(false);
  };

  const handleTitleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (autocomplete.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveAcIdx((i) => (i + 1) % autocomplete.length);
        setAutocompleteNavigated(true);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveAcIdx((i) => (i - 1 + autocomplete.length) % autocomplete.length);
        setAutocompleteNavigated(true);
        return;
      }
      if (e.key === 'Tab') {
        e.preventDefault();
        applyAutocomplete(autocomplete[activeAcIdx]);
        return;
      }
      if (e.key === 'Enter' && !e.shiftKey) {
        const chosen = autocomplete[activeAcIdx];
        if (!chosen?.isNew || autocompleteNavigated) {
          e.preventDefault();
          applyAutocomplete(chosen);
          return;
        }
      }
    }
    if (e.key === 'Enter' && e.shiftKey) {
      e.preventDefault();
      submitTask(true);
    }
  };

  return (
    <AnimatePresence>
      {quickAddOpen && (
        <motion.div
          className="modal-overlay top-aligned"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={closeQuickAdd}
        >
          <motion.form
            ref={cardRef}
            className="modal-card"
            style={{ maxWidth: 620 }}
            role="dialog"
            aria-modal="true"
            aria-label="Añadir tarea rápida"
            initial={{ opacity: 0, scale: 0.96, y: -8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: -6 }}
            transition={SPRING_UI}
            onSubmit={handleSubmit}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-body" style={{ paddingBottom: 14 }}>
              <div className="quick-add-input-wrap">
                <input
                  ref={titleInputRef}
                  id="quick-add-title-input"
                  data-autofocus
                  className="quick-add-title-input"
                  aria-label="Título de la tarea"
                  role="combobox"
                  aria-autocomplete="list"
                  aria-expanded={autocomplete.length > 0}
                  aria-controls={autocomplete.length > 0 ? 'qa-autocomplete-listbox' : undefined}
                  aria-activedescendant={
                    autocomplete.length > 0 && autocomplete[activeAcIdx]
                      ? `qa-ac-opt-${activeAcIdx}`
                      : undefined
                  }
                  maxLength={500}
                  value={input}
                  onChange={(e) => {
                    setInput(e.target.value);
                    setAutocompleteDismissed(false);
                    setCursorPos(e.target.selectionStart ?? e.target.value.length);
                  }}
                  onClick={(e) => setCursorPos(e.currentTarget.selectionStart ?? input.length)}
                  onKeyUp={(e) => setCursorPos(e.currentTarget.selectionStart ?? input.length)}
                  onKeyDown={handleTitleKeyDown}
                  placeholder="Ej. Enviar propuesta mañana a las 3 de la tarde p1 #Trabajo @urgente"
                  autoComplete="off"
                />
                {autocomplete.length > 0 && (
                  <div
                    id="qa-autocomplete-listbox"
                    className="autocomplete-popover"
                    role="listbox"
                    aria-label="Sugerencias"
                  >
                    {autocomplete.map((item, idx) => (
                      <button
                        key={item.id}
                        id={`qa-ac-opt-${idx}`}
                        type="button"
                        role="option"
                        aria-selected={idx === activeAcIdx}
                        className={`autocomplete-item ${idx === activeAcIdx ? 'active' : ''}`}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          applyAutocomplete(item);
                        }}
                      >
                        {item.trigger === '#' && (
                          <Hash
                            size={14}
                            color={
                              item.color
                                ? getReadableAccentColor(item.color, resolvedTheme)
                                : 'var(--text-secondary)'
                            }
                          />
                        )}
                        {item.trigger === '@' &&
                          (item.isNew ? (
                            <Plus size={14} color="var(--accent)" />
                          ) : (
                            <Tag
                              size={14}
                              color={
                                item.color
                                  ? getReadableAccentColor(item.color, resolvedTheme)
                                  : 'var(--text-secondary)'
                              }
                            />
                          ))}
                        {item.trigger === '/' && <Folder size={14} color="var(--text-secondary)" />}
                        <span>
                          {item.isNew ? `Crear etiqueta "@${item.label}"` : item.label}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <textarea
                className="quick-add-desc-input"
                aria-label="Descripción o notas adicionales"
                maxLength={5000}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Descripción o notas adicionales..."
              />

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
                            : 'Clic para dejarlo como texto literal'
                        }
                      >
                        <span>{tok.displayLabel}</span>
                        {!escaped && <X size={12} />}
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="quick-add-toolbar">
                <button
                  type="button"
                  aria-expanded={openPicker === 'date'}
                  className={`qa-pill ${effectiveDate || effectiveDuration || effectiveRecurrence ? 'active' : ''}`}
                  onClick={() => setOpenPicker((p) => (p === 'date' ? null : 'date'))}
                >
                  <Calendar size={14} aria-hidden="true" />
                  {effectiveDate
                    ? `${effectiveDate}${effectiveTime ? ` ${effectiveTime}` : ''}`
                    : 'Fecha'}
                  {effectiveDuration ? ` · ${formatDuration(effectiveDuration)}` : ''}
                </button>

                <button
                  type="button"
                  aria-expanded={openPicker === 'priority'}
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
                  <Flag size={14} aria-hidden="true" />
                  {PRIORITY_META[effectivePriority].short}
                </button>

                <button
                  type="button"
                  aria-expanded={openPicker === 'labels'}
                  className={`qa-pill ${effectiveLabelIds.length > 0 ? 'active' : ''}`}
                  onClick={() => setOpenPicker((p) => (p === 'labels' ? null : 'labels'))}
                >
                  <Tag size={14} aria-hidden="true" />
                  {effectiveLabelIds.length > 0
                    ? `${effectiveLabelIds.length} etiquetas`
                    : 'Etiquetas'}
                </button>

                <button
                  type="button"
                  aria-expanded={openPicker === 'reminder'}
                  className={`qa-pill ${reminderTime ? 'active' : ''}`}
                  onClick={() => setOpenPicker((p) => (p === 'reminder' ? null : 'reminder'))}
                >
                  <Bell size={14} aria-hidden="true" />
                  {reminderTime ? `Aviso ${reminderTime}` : 'Recordatorio'}
                </button>

                <button
                  type="button"
                  aria-expanded={openPicker === 'drive'}
                  className={`qa-pill ${driveLinkInput.trim() ? 'active' : ''}`}
                  onClick={() => setOpenPicker((p) => (p === 'drive' ? null : 'drive'))}
                >
                  <Link2 size={14} aria-hidden="true" />
                  {driveLinkInput.trim() ? 'Drive adjunto' : 'Drive'}
                </button>
              </div>

              <AnimatePresence initial={false}>
                {openPicker === 'date' && (
                  <motion.div
                    key="picker-date"
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={SPRING_UI}
                    style={{
                      overflow: 'hidden',
                      borderTop: '1px solid var(--border-subtle)',
                      marginTop: 12,
                      paddingTop: 12,
                    }}
                  >
                    <div className="form-grid-2">
                      <div className="field" style={{ marginBottom: 8 }}>
                        <label htmlFor="qa-date">Fecha</label>
                        <input
                          id="qa-date"
                          type="date"
                          className="input"
                          value={effectiveDate ?? ''}
                          onChange={(e) => {
                            setDateOverridden(true);
                            setManualDate(e.target.value || null);
                            autoEscapeKind('date');
                          }}
                        />
                      </div>
                      <div className="field" style={{ marginBottom: 8 }}>
                        <label htmlFor="qa-time">Hora</label>
                        <input
                          id="qa-time"
                          type="time"
                          className="input"
                          value={effectiveTime ?? ''}
                          onChange={(e) => {
                            setTimeOverridden(true);
                            setManualTime(e.target.value || null);
                            autoEscapeKind('time');
                          }}
                        />
                      </div>
                      <div className="field" style={{ marginBottom: 8 }}>
                        <label htmlFor="qa-duration">Duración</label>
                        <DurationPicker
                          id="qa-duration"
                          value={effectiveDuration}
                          onChange={(mins) => {
                            setDurationOverridden(true);
                            setManualDuration(mins);
                            autoEscapeKind('duration');
                          }}
                        />
                      </div>
                      <div className="field" style={{ marginBottom: 8 }}>
                        <label htmlFor="qa-deadline">Plazo límite</label>
                        <input
                          id="qa-deadline"
                          type="date"
                          className="input"
                          value={effectiveDeadline ?? ''}
                          onChange={(e) => {
                            setDeadlineOverridden(true);
                            setManualDeadline(e.target.value || null);
                            autoEscapeKind('deadline');
                          }}
                        />
                      </div>
                    </div>
                    <div className="field" style={{ marginBottom: 0 }}>
                      <label htmlFor="qa-recurrence">Recurrencia</label>
                      <RecurrencePicker
                        id="qa-recurrence"
                        value={effectiveRecurrence}
                        onChange={(rule) => {
                          setRecurrenceOverridden(true);
                          setManualRecurrence(rule);
                          autoEscapeKind('recurrence');
                        }}
                      />
                    </div>
                  </motion.div>
                )}

                {openPicker === 'priority' && (
                  <motion.div
                    key="picker-priority"
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={SPRING_UI}
                    style={{ overflow: 'hidden', marginTop: 12 }}
                  >
                    <div className="segmented" role="group" aria-label="Seleccionar prioridad">
                      {([1, 2, 3, 4] as Priority[]).map((p) => (
                        <button
                          key={p}
                          type="button"
                          aria-pressed={effectivePriority === p}
                          className={effectivePriority === p ? 'active' : ''}
                          style={{
                            color: effectivePriority === p ? PRIORITY_META[p].color : undefined,
                          }}
                          onClick={() => {
                            setManualPriority(p);
                            autoEscapeKind('priority');
                            setOpenPicker(null);
                          }}
                        >
                          {PRIORITY_META[p].short}
                        </button>
                      ))}
                    </div>
                  </motion.div>
                )}

                {openPicker === 'labels' && (
                  <motion.div
                    key="picker-labels"
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={SPRING_UI}
                    style={{ overflow: 'hidden', marginTop: 12 }}
                  >
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {data.labels.map((l) => {
                        const selected = effectiveLabelIds.includes(l.id);
                        const lblColor = getReadableAccentColor(l.color, resolvedTheme);
                        return (
                          <button
                            key={l.id}
                            type="button"
                            aria-pressed={selected}
                            className={`qa-pill ${selected ? 'active' : ''}`}
                            style={{
                              borderColor: selected ? lblColor : undefined,
                              color: selected ? lblColor : undefined,
                            }}
                            onClick={() => {
                              const nlpTokenIds = parsed.tokens
                                .filter(
                                  (tok) =>
                                    tok.kind === 'label' &&
                                    stripAccents(tok.displayLabel.replace(/^@/, '')).toLowerCase() ===
                                      stripAccents(l.name).toLowerCase()
                                )
                                .map((tok) => tok.id);
                              const fromNlp = parsed.labelIds.includes(l.id);
                              const fromManual = manualLabelIds.includes(l.id);
                              if (selected) {
                                if (fromManual) {
                                  setManualLabelIds((prev) => prev.filter((id) => id !== l.id));
                                }
                                if (fromNlp && nlpTokenIds.length > 0) {
                                  setEscapedIds((prev) => {
                                    const next = new Set(prev);
                                    nlpTokenIds.forEach((tid) => next.add(tid));
                                    return next;
                                  });
                                }
                              } else {
                                if (nlpTokenIds.some((tid) => escapedIds.has(tid))) {
                                  setEscapedIds((prev) => {
                                    const next = new Set(prev);
                                    nlpTokenIds.forEach((tid) => next.delete(tid));
                                    return next;
                                  });
                                } else {
                                  setManualLabelIds((prev) =>
                                    prev.includes(l.id) ? prev : [...prev, l.id]
                                  );
                                }
                              }
                            }}
                          >
                            @{l.name}
                          </button>
                        );
                      })}
                    </div>
                  </motion.div>
                )}

                {openPicker === 'reminder' && (
                  <motion.div
                    key="picker-reminder"
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={SPRING_UI}
                    style={{ overflow: 'hidden', marginTop: 12 }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                      <input
                        type="time"
                        className="input"
                        aria-label="Hora del recordatorio"
                        style={{ maxWidth: 150 }}
                        value={reminderTime}
                        onChange={(e) => {
                          setReminderTime(e.target.value);
                          if (e.target.value && !effectiveDate) {
                            setDateOverridden(true);
                            setManualDate(getTodayStr());
                          }
                        }}
                      />
                      <span style={{ fontSize: 'var(--text-sm)', color: 'var(--text-secondary)' }}>
                        {effectiveDate
                          ? `Aviso programado para ${effectiveDate}.`
                          : 'Se asignará hoy automáticamente al elegir una hora.'}
                      </span>
                    </div>
                  </motion.div>
                )}

                {openPicker === 'drive' && (
                  <motion.div
                    key="picker-drive"
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={SPRING_UI}
                    style={{ overflow: 'hidden', marginTop: 12 }}
                  >
                    <input
                      type="url"
                      className="input"
                      aria-label="Enlace de Google Drive"
                      value={driveLinkInput}
                      onChange={(e) => {
                        setDriveLinkInput(e.target.value);
                        setDriveError(null);
                      }}
                      placeholder="https://docs.google.com/..."
                    />
                    {driveError && <div role="alert" className="form-error">{driveError}</div>}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <div className="modal-footer">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flexWrap: 'wrap' }}>
                <Folder size={15} color="var(--text-secondary)" aria-hidden="true" />
                <select
                  aria-label="Proyecto destino"
                  className="select"
                  style={{ width: 'auto', padding: '5px 8px', fontSize: 'var(--text-sm)' }}
                  value={effectiveProjectId}
                  onChange={(e) => {
                    setProjectOverridden(true);
                    setManualProjectId(e.target.value);
                    setSectionOverridden(true);
                    setManualSectionId(null);
                    autoEscapeKind('project');
                    autoEscapeKind('section');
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
                    style={{ width: 'auto', padding: '5px 8px', fontSize: 'var(--text-sm)' }}
                    value={effectiveSectionId ?? ''}
                    onChange={(e) => {
                      setSectionOverridden(true);
                      setManualSectionId(e.target.value || null);
                      autoEscapeKind('section');
                    }}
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
            <div
              style={{
                padding: '6px 18px 8px',
                fontSize: 'var(--text-sm)',
                color: 'var(--text-tertiary)',
                background: 'var(--bg-sidebar)',
                borderTop: '1px solid var(--border-subtle)',
              }}
            >
              Pulsa Shift + Enter para añadir varias tareas seguidas.
            </div>
          </motion.form>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
