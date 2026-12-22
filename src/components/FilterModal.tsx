import React, { useEffect, useState } from 'react';
import { Check, Sparkles, Star, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { assistFilterFromSpanish, validateFilterQuery } from '../lib/filterEngine';
import { CustomFilter, PROJECT_COLORS } from '../types/models';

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
  const { data, addFilter, updateFilter, setNav } = useApp();
  const [name, setName] = useState('');
  const [query, setQuery] = useState('');
  const [description, setDescription] = useState('');
  const [color, setColor] = useState('#D1453B');
  const [isFavorite, setIsFavorite] = useState(false);
  const [assistPrompt, setAssistPrompt] = useState('');
  const [assistNote, setAssistNote] = useState<string | null>(null);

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
      setColor('#D1453B');
      setIsFavorite(false);
    }
    setAssistPrompt('');
    setAssistNote(null);
  }, [open, editingFilter]);

  if (!open) return null;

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
    <div className="modal-overlay" onClick={onClose} role="dialog" aria-modal="true">
      <form className="modal-card" onSubmit={handleSubmit} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 className="modal-title">
            {editingFilter ? 'Editar filtro' : 'Añadir filtro'}
          </h2>
          <button type="button" className="icon-btn sm" onClick={onClose} aria-label="Cerrar">
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          {/* Asistente de filtros en español */}
          <div className="alert-banner info" style={{ flexDirection: 'column', gap: 8, marginBottom: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600, fontSize: 12.5 }}>
              <Sparkles size={14} /> Asistente de filtros en español
            </div>
            <div style={{ display: 'flex', width: '100%', gap: 6 }}>
              <input
                className="input"
                value={assistPrompt}
                onChange={(e) => setAssistPrompt(e.target.value)}
                placeholder='Ej. "tareas urgentes de hoy en Trabajo"'
              />
              <button type="button" className="btn btn-secondary btn-sm" onClick={handleAssist}>
                Generar
              </button>
            </div>
            {assistNote && <span style={{ fontSize: 12 }}>{assistNote}</span>}
          </div>

          <div className="field">
            <label htmlFor="filter-name-input">Nombre</label>
            <input
              id="filter-name-input"
              className="input"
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
              className="input"
              style={{ fontFamily: 'ui-monospace, SFMono-Regular, monospace', fontSize: 13 }}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="(hoy | vencidas) & (p1 | p2)"
              required
            />
            {validation && !validation.valid && (
              <span style={{ fontSize: 12, color: 'var(--danger)' }}>{validation.error}</span>
            )}
            {validation?.valid && (
              <span style={{ fontSize: 12, color: 'var(--success)' }}>
                Consulta válida ({validation.segments.length}{' '}
                {validation.segments.length === 1 ? 'lista' : 'listas separadas'}).
              </span>
            )}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 4 }}>
              {QUERY_HINTS.map((h) => (
                <button
                  key={h}
                  type="button"
                  className="chip"
                  style={{ cursor: 'pointer', fontSize: 11 }}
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
                  className={`color-swatch ${color === c.hex ? 'selected' : ''}`}
                  style={{ background: c.hex }}
                  onClick={() => setColor(c.hex)}
                >
                  {color === c.hex && <Check size={12} color="#fff" strokeWidth={3} />}
                </button>
              ))}
            </div>
          </div>

          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={isFavorite}
              onChange={(e) => setIsFavorite(e.target.checked)}
            />
            <Star size={14} color={isFavorite ? '#EB8909' : 'var(--text-tertiary)'} />
            Mostrar en Favoritos
          </label>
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
      </form>
    </div>
  );
};
