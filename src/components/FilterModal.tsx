import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, Sparkles, Star, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { assistFilterFromSpanish, validateFilterQuery } from '../lib/filterEngine';
import { SPRING_UI } from '../lib/physics';
import { PROJECT_COLORS } from '../types/models';
import type { CustomFilter } from '../types/models';

interface FilterModalProps {
  open: boolean;
  editingFilter?: CustomFilter | null;
  onClose: () => void;
}

const QUERY_HINTS = [
  'hoy & p1',
  '(hoy | vencidas) & (p1 | p2)',
  'p1, p2, p3, p4',
  '##Trabajo & !subtarea',
  'sin fecha & !#Buzón',
  '@urg* | @correo',
];

export const FilterModal: React.FC<FilterModalProps> = ({
  open,
  editingFilter = null,
  onClose,
}) => {
  const { data, addFilter, updateFilter, setNav, pushEscapeHandler } = useApp();
  const cardRef = useRef<HTMLFormElement>(null);
  const [name, setName] = useState('');
  const [query, setQuery] = useState('');
  const [description, setDescription] = useState('');
  const [color, setColor] = useState('#c9382e');
  const [isFavorite, setIsFavorite] = useState(false);
  const [assistPrompt, setAssistPrompt] = useState('');
  const [assistNote, setAssistNote] = useState<string | null>(null);

  useFocusTrap(cardRef, open);

  useEffect(() => {
    if (!open) return undefined;
    return pushEscapeHandler(onClose);
  }, [open, onClose, pushEscapeHandler]);

  useEffect(() => {
    if (!open) return;
    if (editingFilter) {
      setName(editingFilter.name);
      setQuery(editingFilter.query);
      setDescription(editingFilter.description);
      setColor(editingFilter.color);
      setIsFavorite(editingFilter.isFavorite);
    } else {
      setName('');
      setQuery('');
      setDescription('');
      setColor('#c9382e');
      setIsFavorite(false);
    }
    setAssistPrompt('');
    setAssistNote(null);
  }, [open, editingFilter]);

  const validation = query.trim() ? validateFilterQuery(query) : null;

  const handleAssist = () => {
    if (!assistPrompt.trim()) return;
    const res = assistFilterFromSpanish(assistPrompt, data);
    setQuery(res.query);
    if (!name.trim()) setName(assistPrompt.trim().slice(0, 36));
    setAssistNote(res.explanation);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !validation?.valid) return;
    if (editingFilter) {
      updateFilter(editingFilter.id, {
        name: name.trim(),
        query: query.trim(),
        description: description.trim(),
        color,
        isFavorite,
      });
    } else {
      const created = addFilter({
        name: name.trim(),
        query: query.trim(),
        description: description.trim(),
        color,
        isFavorite,
      });
      setNav({ kind: 'filter', filterId: created.id });
    }
    onClose();
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="modal-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={onClose}
        >
          <motion.form
            ref={cardRef}
            className="modal-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="filter-modal-title"
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 6 }}
            transition={SPRING_UI}
            onSubmit={handleSubmit}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <h2 id="filter-modal-title" className="modal-title">
                {editingFilter ? 'Editar filtro' : 'Añadir filtro'}
              </h2>
              <button type="button" className="icon-btn sm" onClick={onClose} aria-label="Cerrar">
                <X size={16} />
              </button>
            </div>

            <div className="modal-body">
              <div
                className="alert-banner info"
                style={{ flexDirection: 'column', gap: 8, marginBottom: 14 }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    fontWeight: 600,
                    fontSize: 'var(--text-sm)',
                  }}
                >
                  <Sparkles size={14} aria-hidden="true" /> Asistente de filtros en español
                </div>
                <div style={{ display: 'flex', width: '100%', gap: 6 }}>
                  <input
                    className="input"
                    aria-label="Describe el filtro en español"
                    value={assistPrompt}
                    onChange={(e) => setAssistPrompt(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAssist();
                      }
                    }}
                    placeholder='Ej. "tareas urgentes de hoy en Trabajo"'
                  />
                  <button type="button" className="btn btn-secondary btn-sm" onClick={handleAssist}>
                    Generar
                  </button>
                </div>
                {assistNote && <span style={{ fontSize: 'var(--text-sm)' }}>{assistNote}</span>}
              </div>

              <div className="field">
                <label htmlFor="filter-name-input">Nombre</label>
                <input
                  id="filter-name-input"
                  data-autofocus
                  className="input"
                  maxLength={120}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ej. Críticas de hoy"
                  required
                />
              </div>

              <div className="field">
                <label htmlFor="filter-query-input">Consulta del filtro</label>
                <input
                  id="filter-query-input"
                  className="input mono-input"
                  maxLength={500}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="(hoy | vencidas) & (p1 | p2)"
                  required
                />
                {validation && !validation.valid && (
                  <span role="alert" className="form-error">{validation.error}</span>
                )}
                {validation?.valid && (
                  <span style={{ fontSize: 'var(--text-sm)', color: 'var(--success)' }}>
                    Consulta válida ({validation.segments.length}{' '}
                    {validation.segments.length === 1 ? 'lista' : 'listas separadas'}).
                  </span>
                )}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
                  {QUERY_HINTS.map((h) => (
                    <button
                      key={h}
                      type="button"
                      className="qa-pill mono-input"
                      style={{ padding: '3px 8px' }}
                      onClick={() => setQuery(h)}
                    >
                      {h}
                    </button>
                  ))}
                </div>
              </div>

              <div className="field">
                <label htmlFor="filter-desc-input">Descripción (opcional)</label>
                <textarea
                  id="filter-desc-input"
                  className="textarea"
                  maxLength={500}
                  style={{ minHeight: 54 }}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Explica qué muestra este filtro..."
                />
              </div>

              <div className="field">
                <label>Color</label>
                <div className="color-grid">
                  {PROJECT_COLORS.map((c) => (
                    <button
                      key={c.hex}
                      type="button"
                      aria-label={c.name}
                      aria-pressed={color === c.hex}
                      title={c.name}
                      className={`color-swatch ${color === c.hex ? 'selected' : ''}`}
                      style={{ background: c.hex }}
                      onClick={() => setColor(c.hex)}
                    >
                      {color === c.hex && <Check size={12} color="#fff" strokeWidth={3} />}
                    </button>
                  ))}
                </div>
              </div>

              <div className="toggle-row">
                <span
                  className="toggle-row-title"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
                >
                  <Star
                    size={15}
                    color={isFavorite ? 'var(--warning)' : 'var(--text-tertiary)'}
                    aria-hidden="true"
                  />
                  Mostrar en Favoritos
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={isFavorite}
                  aria-label="Mostrar filtro en Favoritos"
                  className="toggle-switch"
                  onClick={() => setIsFavorite((v) => !v)}
                >
                  <span className="toggle-switch-thumb" />
                </button>
              </div>
            </div>

            <div className="modal-footer" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-secondary" onClick={onClose}>
                Cancelar
              </button>
              <button
                type="submit"
                id="btn-save-filter"
                className="btn btn-primary"
                disabled={!name.trim() || !validation?.valid}
              >
                {editingFilter ? 'Guardar cambios' : 'Crear filtro'}
              </button>
            </div>
          </motion.form>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
