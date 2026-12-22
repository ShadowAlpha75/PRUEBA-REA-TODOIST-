import React, { useState } from 'react';
import { Pencil, Filter, Plus, Star, Tag, Trash2 } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { evaluateFilterQuery } from '../lib/filterEngine';
import { CustomFilter, PROJECT_COLORS } from '../types/models';
import { FilterModal } from './FilterModal';

export const FiltersLabelsView: React.FC = () => {
  const { data, setNav, updateFilter, deleteFilter, addLabel, updateLabel, deleteLabel } = useApp();
  const [filterModalOpen, setFilterModalOpen] = useState(false);
  const [editingFilter, setEditingFilter] = useState<CustomFilter | null>(null);

  const [newLabelName, setNewLabelName] = useState('');
  const [newLabelColor, setNewLabelColor] = useState('#246FE0');
  const [addingLabel, setAddingLabel] = useState(false);

  const handleCreateLabel = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newLabelName.trim()) return;
    addLabel(newLabelName, newLabelColor);
    setNewLabelName('');
    setAddingLabel(false);
  };

  return (
    <div className="view-container">
      <div className="view-header">
        <div>
          <h1 className="view-title">Filtros y etiquetas</h1>
          <p className="view-subtitle">
            Combina operadores <code>&amp;</code>, <code>|</code>, <code>!</code>, <code>()</code>,{' '}
            <code>,</code> (múltiples listas) y comodines <code>*</code>.
          </p>
        </div>
      </div>

      {/* Filtros */}
      <section className="panel-card" style={{ marginBottom: 18 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
          <h2 style={{ margin: 0, fontSize: 15, display: 'inline-flex', alignItems: 'center', gap: 7 }}>
            <Filter size={16} color="var(--accent)" /> Filtros ({data.filters.length})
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
            <Plus size={14} /> Añadir filtro
          </button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          {data.filters.map((f) => {
            const matchCount = evaluateFilterQuery(f.query, data).reduce(
              (sum, seg) => sum + seg.tasks.length,
              0
            );
            return (
              <div
                key={f.id}
                className="task-row"
                style={{ alignItems: 'center', padding: '10px 8px' }}
              >
                <Filter size={16} color={f.color} style={{ flexShrink: 0 }} />
                <div
                  className="task-row-body"
                  onClick={() => setNav({ kind: 'filter', filterId: f.id })}
                >
                  <div className="task-row-title">{f.name}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-tertiary)', fontFamily: 'ui-monospace, monospace' }}>
                    {f.query}
                  </div>
                </div>
                <span className="nav-count" style={{ marginRight: 8 }}>
                  {matchCount}
                </span>
                <button
                  type="button"
                  className="icon-btn sm"
                  title="Favorito"
                  onClick={() => updateFilter(f.id, { isFavorite: !f.isFavorite })}
                >
                  <Star
                    size={14}
                    color={f.isFavorite ? '#EB8909' : 'var(--text-tertiary)'}
                    fill={f.isFavorite ? '#EB8909' : 'none'}
                  />
                </button>
                <button
                  type="button"
                  className="icon-btn sm"
                  title="Editar filtro"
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
                  title="Eliminar filtro"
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
      <section className="panel-card">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
          <h2 style={{ margin: 0, fontSize: 15, display: 'inline-flex', alignItems: 'center', gap: 7 }}>
            <Tag size={16} color="#246FE0" /> Etiquetas ({data.labels.length})
          </h2>
          <button
            type="button"
            id="btn-add-label"
            className="btn btn-secondary btn-sm"
            onClick={() => setAddingLabel((v) => !v)}
          >
            <Plus size={14} /> Añadir etiqueta
          </button>
        </div>

        {addingLabel && (
          <form
            onSubmit={handleCreateLabel}
            className="panel-card"
            style={{ background: 'var(--bg-surface-muted)', marginBottom: 12, padding: 12 }}
          >
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
              <input
                autoFocus
                className="input"
                style={{ flex: 1, minWidth: 160 }}
                value={newLabelName}
                onChange={(e) => setNewLabelName(e.target.value)}
                placeholder="Nombre de la etiqueta (sin @)"
              />
              <select
                className="select"
                style={{ width: 150 }}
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
          </form>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          {data.labels.map((l) => {
            const count = data.tasks.filter(
              (t) => !t.completed && t.labelIds.includes(l.id)
            ).length;
            return (
              <div
                key={l.id}
                className="task-row"
                style={{ alignItems: 'center', padding: '9px 8px' }}
              >
                <Tag size={15} color={l.color} style={{ flexShrink: 0 }} />
                <div
                  className="task-row-body"
                  onClick={() => setNav({ kind: 'label', labelId: l.id })}
                >
                  <div className="task-row-title">@{l.name}</div>
                </div>
                <span className="nav-count" style={{ marginRight: 8 }}>
                  {count}
                </span>
                <button
                  type="button"
                  className="icon-btn sm"
                  title="Favorito"
                  onClick={() => updateLabel(l.id, { isFavorite: !l.isFavorite })}
                >
                  <Star
                    size={14}
                    color={l.isFavorite ? '#EB8909' : 'var(--text-tertiary)'}
                    fill={l.isFavorite ? '#EB8909' : 'none'}
                  />
                </button>
                <button
                  type="button"
                  className="icon-btn sm"
                  title="Eliminar etiqueta"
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
