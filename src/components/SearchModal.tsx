import React, { useMemo, useState } from 'react';
import { CheckCircle2, Filter, Hash, Search, Tag, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { stripAccents } from '../lib/nlpParser';
import { PRIORITY_META } from '../types/models';

export const SearchModal: React.FC = () => {
  const { data, searchOpen, setSearchOpen, setSelectedTaskId, setNav } = useApp();
  const [query, setQuery] = useState('');
  const [includeCompleted, setIncludeCompleted] = useState(false);

  const results = useMemo(() => {
    const q = stripAccents(query).toLowerCase().trim();
    const tasks = data.tasks
      .filter((t) => includeCompleted || !t.completed)
      .filter((t) => {
        if (!q) return true;
        return (
          stripAccents(t.title).toLowerCase().includes(q) ||
          stripAccents(t.description).toLowerCase().includes(q)
        );
      })
      .slice(0, 12);

    const projects = q
      ? data.projects.filter((p) => !p.archived && stripAccents(p.name).toLowerCase().includes(q))
      : [];
    const filters = q
      ? data.filters.filter(
          (f) =>
            stripAccents(f.name).toLowerCase().includes(q) ||
            stripAccents(f.query).toLowerCase().includes(q)
        )
      : [];
    const labels = q
      ? data.labels.filter((l) => stripAccents(l.name).toLowerCase().includes(q))
      : [];

    return { tasks, projects, filters, labels };
  }, [data, query, includeCompleted]);

  if (!searchOpen) return null;

  return (
    <div
      className="modal-overlay top-aligned"
      onClick={() => setSearchOpen(false)}
      role="dialog"
      aria-modal="true"
      aria-label="Buscar en Tasks Done"
    >
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '12px 16px',
            borderBottom: '1px solid var(--border-subtle)',
          }}
        >
          <Search size={18} color="var(--text-tertiary)" />
          <input
            autoFocus
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar tareas, proyectos, filtros o etiquetas..."
            style={{
              flex: 1,
              border: 'none',
              outline: 'none',
              background: 'transparent',
              fontSize: 15,
            }}
          />
          <button
            type="button"
            className="icon-btn sm"
            onClick={() => setSearchOpen(false)}
            aria-label="Cerrar búsqueda"
          >
            <X size={16} />
          </button>
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '8px 16px',
            borderBottom: '1px solid var(--border-subtle)',
            background: 'var(--bg-sidebar)',
            fontSize: 12,
          }}
        >
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={includeCompleted}
              onChange={(e) => setIncludeCompleted(e.target.checked)}
            />
            Incluir tareas completadas
          </label>
          <span style={{ color: 'var(--text-tertiary)' }}>ESC para cerrar</span>
        </div>

        <div className="modal-body" style={{ padding: '10px 12px', maxHeight: '55vh' }}>
          {results.projects.length > 0 && (
            <div style={{ marginBottom: 12 }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-tertiary)', padding: '2px 8px' }}>
                PROYECTOS
              </div>
              {results.projects.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className="nav-item"
                  onClick={() => {
                    setNav({ kind: 'project', projectId: p.id });
                    setSearchOpen(false);
                  }}
                >
                  <span className="nav-item-left">
                    <Hash size={15} color={p.color} />
                    <span>{p.name}</span>
                  </span>
                </button>
              ))}
            </div>
          )}

          {results.filters.length > 0 && (
            <div style={{ marginBottom: 12 }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-tertiary)', padding: '2px 8px' }}>
                FILTROS
              </div>
              {results.filters.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  className="nav-item"
                  onClick={() => {
                    setNav({ kind: 'filter', filterId: f.id });
                    setSearchOpen(false);
                  }}
                >
                  <span className="nav-item-left">
                    <Filter size={14} color={f.color} />
                    <span>{f.name}</span>
                  </span>
                </button>
              ))}
            </div>
          )}

          {results.labels.length > 0 && (
            <div style={{ marginBottom: 12 }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-tertiary)', padding: '2px 8px' }}>
                ETIQUETAS
              </div>
              {results.labels.map((l) => (
                <button
                  key={l.id}
                  type="button"
                  className="nav-item"
                  onClick={() => {
                    setNav({ kind: 'label', labelId: l.id });
                    setSearchOpen(false);
                  }}
                >
                  <span className="nav-item-left">
                    <Tag size={14} color={l.color} />
                    <span>@{l.name}</span>
                  </span>
                </button>
              ))}
            </div>
          )}

          <div>
            <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-tertiary)', padding: '2px 8px' }}>
              TAREAS ({results.tasks.length})
            </div>
            {results.tasks.length === 0 ? (
              <p style={{ fontSize: 13, color: 'var(--text-secondary)', padding: '12px 8px', margin: 0 }}>
                No se encontraron tareas para "{query}".
              </p>
            ) : (
              results.tasks.map((t) => {
                const proj = data.projects.find((p) => p.id === t.projectId);
                return (
                  <button
                    key={t.id}
                    type="button"
                    className="nav-item"
                    onClick={() => {
                      setSelectedTaskId(t.id);
                      setSearchOpen(false);
                    }}
                  >
                    <span className="nav-item-left">
                      <CheckCircle2
                        size={15}
                        color={t.completed ? 'var(--text-tertiary)' : PRIORITY_META[t.priority].color}
                      />
                      <span
                        className="nav-item-label"
                        style={{
                          textDecoration: t.completed ? 'line-through' : 'none',
                          color: t.completed ? 'var(--text-tertiary)' : 'var(--text-primary)',
                        }}
                      >
                        {t.title}
                      </span>
                    </span>
                    <span style={{ fontSize: 11.5, color: 'var(--text-tertiary)' }}>
                      {proj?.name}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
