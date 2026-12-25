import React, { useMemo, useState } from 'react';
import { Filter, Pencil, Plus, Star, Tag, Trash2, Check, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { evaluateFilterQuery } from '../lib/filterEngine';
import { PROJECT_COLORS, getReadableAccentColor } from '../types/models';
import type { CustomFilter } from '../types/models';
import { FilterModal } from './FilterModal';

export const FiltersLabelsView: React.FC = () => {
  const {
    data,
    resolvedTheme,
    setNav,
    updateFilter,
    deleteFilter,
    addLabel,
    updateLabel,
    deleteLabel,
    pushToast,
  } = useApp();

  const [filterModalOpen, setFilterModalOpen] = useState(false);
  const [editingFilter, setEditingFilter] = useState<CustomFilter | null>(null);

  const [newLabelName, setNewLabelName] = useState('');
  const [newLabelColor, setNewLabelColor] = useState('#1d4ed8');
  const [labelError, setLabelError] = useState<string | null>(null);
  const [addingLabel, setAddingLabel] = useState(false);

  const [editingLabelId, setEditingLabelId] = useState<string | null>(null);
  const [editLabelName, setEditLabelName] = useState('');
  const [editLabelColor, setEditLabelColor] = useState('#1d4ed8');

  const handleCreateLabel = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newLabelName.trim().replace(/^@/, '');
    if (!clean) return;
    if (data.labels.some((l) => l.name.toLowerCase() === clean.toLowerCase())) {
      setLabelError('Ya existe una etiqueta con ese nombre.');
      return;
    }
    addLabel(clean, newLabelColor);
    setNewLabelName('');
    setLabelError(null);
    setAddingLabel(false);
  };

  const startEditLabel = (id: string, name: string, color: string) => {
    setEditingLabelId(id);
    setEditLabelName(name);
    setEditLabelColor(color);
  };

  const filterCounts = useMemo(() => {
    const counts = new Map<string, number>();
    const now = new Date();
    for (const f of data.filters) {
      const segs = evaluateFilterQuery(f.query, data, now);
      counts.set(f.id, new Set(segs.flatMap((s) => s.tasks.map((t) => t.id))).size);
    }
    return counts;
  }, [data]);

  const saveEditLabel = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingLabelId) return;
    const clean = editLabelName.trim().replace(/^@/, '').slice(0, 80);
    if (!clean) return;
    const dup = data.labels.some(
      (l) => l.id !== editingLabelId && l.name.toLowerCase() === clean.toLowerCase()
    );
    if (dup) {
      pushToast('Ya existe otra etiqueta con ese nombre.');
      return;
    }
    updateLabel(editingLabelId, { name: clean, color: editLabelColor });
    setEditingLabelId(null);
  };

  return (
    <div className="view-container">
      <div className="view-header">
        <div>
          <h1 className="view-title">Filtros y etiquetas</h1>
          <p className="view-subtitle">
            Combina criterios con <code>&amp;</code>, <code>|</code>, <code>!</code>, paréntesis y
            listas separadas por comas.
          </p>
        </div>
      </div>

      {/* Filtros */}
      <section style={{ marginBottom: 28 }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingBottom: 10,
            borderBottom: '1px solid var(--border-subtle)',
            marginBottom: 4,
          }}
        >
          <h2
            style={{
              margin: 0,
              fontSize: 'var(--text-heading)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <Filter size={16} color="var(--accent)" aria-hidden="true" /> Filtros ({data.filters.length})
          </h2>
          <button
            type="button"
            id="btn-add-filter"
            className="btn btn-primary btn-sm"
            onClick={() => {
              setEditingFilter(null);
              setFilterModalOpen(true);
            }}
          >
            <Plus size={14} aria-hidden="true" /> Añadir filtro
          </button>
        </div>

        <div>
          {data.filters.map((f) => {
            const matchCount = filterCounts.get(f.id) ?? 0;
            return (
              <div
                key={f.id}
                className="task-row"
                style={{ alignItems: 'center', padding: '11px 6px' }}
              >
                <Filter
                  size={16}
                  color={getReadableAccentColor(f.color, resolvedTheme)}
                  style={{ flexShrink: 0 }}
                  aria-hidden="true"
                />
                <div
                  className="task-row-body"
                  role="button"
                  tabIndex={0}
                  onClick={() => setNav({ kind: 'filter', filterId: f.id })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setNav({ kind: 'filter', filterId: f.id });
                    }
                  }}
                >
                  <div className="task-row-title">{f.name}</div>
                  <div
                    className="mono-input"
                    style={{ color: 'var(--text-tertiary)', marginTop: 2 }}
                  >
                    {f.query}
                  </div>
                </div>
                <span className="nav-count" style={{ marginRight: 6 }}>
                  {matchCount}
                </span>
                <button
                  type="button"
                  className="icon-btn sm"
                  aria-pressed={f.isFavorite}
                  aria-label={
                    f.isFavorite
                      ? `Quitar filtro ${f.name} de favoritos`
                      : `Marcar filtro ${f.name} como favorito`
                  }
                  onClick={() => updateFilter(f.id, { isFavorite: !f.isFavorite })}
                >
                  <Star
                    size={15}
                    color={f.isFavorite ? 'var(--warning)' : 'var(--text-tertiary)'}
                    fill={f.isFavorite ? 'var(--warning)' : 'none'}
                  />
                </button>
                <button
                  type="button"
                  className="icon-btn sm"
                  aria-label={`Editar filtro ${f.name}`}
                  onClick={() => {
                    setEditingFilter(f);
                    setFilterModalOpen(true);
                  }}
                >
                  <Pencil size={14} />
                </button>
                <button
                  type="button"
                  className="icon-btn sm"
                  aria-label={`Eliminar filtro ${f.name}`}
                  onClick={() => deleteFilter(f.id)}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* Etiquetas */}
      <section>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingBottom: 10,
            borderBottom: '1px solid var(--border-subtle)',
            marginBottom: 4,
          }}
        >
          <h2
            style={{
              margin: 0,
              fontSize: 'var(--text-heading)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <Tag size={16} color="var(--accent)" aria-hidden="true" /> Etiquetas ({data.labels.length})
          </h2>
          <button
            type="button"
            id="btn-add-label"
            className="btn btn-secondary btn-sm"
            aria-expanded={addingLabel}
            onClick={() => {
              setAddingLabel((v) => !v);
              setLabelError(null);
            }}
          >
            <Plus size={14} aria-hidden="true" /> Añadir etiqueta
          </button>
        </div>

        {addingLabel && (
          <form
            onSubmit={handleCreateLabel}
            style={{
              padding: '12px 0',
              borderBottom: '1px solid var(--border-subtle)',
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
            }}
          >
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
              <input
                autoFocus
                className="input"
                aria-label="Nombre de la nueva etiqueta"
                maxLength={80}
                style={{ flex: 1, minWidth: 160 }}
                value={newLabelName}
                onChange={(e) => {
                  setNewLabelName(e.target.value);
                  setLabelError(null);
                }}
                placeholder="Nombre de la etiqueta (sin @)"
              />
              <select
                className="select"
                aria-label="Color de la etiqueta"
                style={{ width: 160 }}
                value={newLabelColor}
                onChange={(e) => setNewLabelColor(e.target.value)}
              >
                {PROJECT_COLORS.map((c) => (
                  <option key={c.hex} value={c.hex}>
                    {c.name}
                  </option>
                ))}
              </select>
              <button type="submit" className="btn btn-primary btn-sm">
                Guardar
              </button>
            </div>
            {labelError && <div role="alert" className="form-error">{labelError}</div>}
          </form>
        )}

        <div>
          {data.labels.map((l) => {
            const count = data.tasks.filter((t) => !t.completed && t.labelIds.includes(l.id)).length;
            if (editingLabelId === l.id) {
              return (
                <form
                  key={l.id}
                  onSubmit={saveEditLabel}
                  className="flat-row"
                  style={{ flexWrap: 'wrap', gap: 8 }}
                >
                  <input
                    autoFocus
                    className="input"
                    maxLength={80}
                    style={{ flex: 1, minWidth: 140 }}
                    value={editLabelName}
                    onChange={(e) => setEditLabelName(e.target.value)}
                    aria-label="Nuevo nombre de etiqueta"
                  />
                  <select
                    className="select"
                    style={{ width: 150 }}
                    aria-label="Nuevo color de etiqueta"
                    value={editLabelColor}
                    onChange={(e) => setEditLabelColor(e.target.value)}
                  >
                    {PROJECT_COLORS.map((c) => (
                      <option key={c.hex} value={c.hex}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  <button type="submit" className="icon-btn sm" aria-label="Guardar cambios">
                    <Check size={16} color="var(--success)" />
                  </button>
                  <button
                    type="button"
                    className="icon-btn sm"
                    aria-label="Cancelar edición"
                    onClick={() => setEditingLabelId(null)}
                  >
                    <X size={16} />
                  </button>
                </form>
              );
            }

            return (
              <div
                key={l.id}
                className="task-row"
                style={{ alignItems: 'center', padding: '10px 6px' }}
              >
                <Tag
                  size={15}
                  color={getReadableAccentColor(l.color, resolvedTheme)}
                  style={{ flexShrink: 0 }}
                  aria-hidden="true"
                />
                <div
                  className="task-row-body"
                  role="button"
                  tabIndex={0}
                  onClick={() => setNav({ kind: 'label', labelId: l.id })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setNav({ kind: 'label', labelId: l.id });
                    }
                  }}
                >
                  <div className="task-row-title">@{l.name}</div>
                </div>
                <span className="nav-count" style={{ marginRight: 6 }}>
                  {count}
                </span>
                <button
                  type="button"
                  className="icon-btn sm"
                  aria-pressed={l.isFavorite}
                  aria-label={
                    l.isFavorite
                      ? `Quitar etiqueta ${l.name} de favoritos`
                      : `Marcar etiqueta ${l.name} como favorita`
                  }
                  onClick={() => updateLabel(l.id, { isFavorite: !l.isFavorite })}
                >
                  <Star
                    size={15}
                    color={l.isFavorite ? 'var(--warning)' : 'var(--text-tertiary)'}
                    fill={l.isFavorite ? 'var(--warning)' : 'none'}
                  />
                </button>
                <button
                  type="button"
                  className="icon-btn sm"
                  aria-label={`Editar etiqueta ${l.name}`}
                  onClick={() => startEditLabel(l.id, l.name, l.color)}
                >
                  <Pencil size={14} />
                </button>
                <button
                  type="button"
                  className="icon-btn sm"
                  aria-label={`Eliminar etiqueta ${l.name}`}
                  onClick={() => deleteLabel(l.id)}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            );
          })}
        </div>
      </section>

      <FilterModal
        open={filterModalOpen}
        editingFilter={editingFilter}
        onClose={() => setFilterModalOpen(false)}
      />
    </div>
  );
};
