import React, { useEffect, useRef, useState } from 'react';
import { CalendarDays, Kanban, List, SlidersHorizontal } from 'lucide-react';
import { GroupBy, SortBy, ViewLayout, ViewPreference } from '../types/models';

interface ViewDisplayMenuProps {
  pref: ViewPreference;
  onChange: (patch: Partial<ViewPreference>) => void;
  hideCalendarOption?: boolean;
}

export const ViewDisplayMenu: React.FC<ViewDisplayMenuProps> = ({
  pref,
  onChange,
  hideCalendarOption = false,
}) => {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [open]);

  const layouts: Array<{ id: ViewLayout; label: string; icon: React.ReactNode }> = [
    { id: 'list', label: 'Lista', icon: <List size={15} /> },
    { id: 'board', label: 'Tablero', icon: <Kanban size={15} /> },
    ...(hideCalendarOption
      ? []
      : [{ id: 'calendar' as const, label: 'Calendario', icon: <CalendarDays size={15} /> }]),
  ];

  return (
    <div className="popover-anchor" ref={wrapRef}>
      <button
        type="button"
        id="btn-view-display"
        className="btn btn-ghost btn-sm"
        onClick={() => setOpen((v) => !v)}
      >
        <SlidersHorizontal size={15} />
        Vista
      </button>

      {open && (
        <div className="popover-menu" style={{ width: 268 }}>
          <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 6 }}>
            Diseño
          </div>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: `repeat(${layouts.length}, 1fr)`,
              gap: 6,
              marginBottom: 12,
            }}
          >
            {layouts.map((l) => (
              <button
                key={l.id}
                type="button"
                id={`layout-btn-${l.id}`}
                onClick={() => onChange({ viewLayout: l.id })}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 4,
                  padding: '8px 6px',
                  borderRadius: 6,
                  fontSize: 11.5,
                  fontWeight: 600,
                  border:
                    pref.viewLayout === l.id
                      ? '1.5px solid var(--accent)'
                      : '1px solid var(--border-subtle)',
                  background:
                    pref.viewLayout === l.id ? 'var(--accent-soft)' : 'var(--bg-surface-muted)',
                  color: pref.viewLayout === l.id ? 'var(--accent-text)' : 'var(--text-primary)',
                }}
              >
                {l.icon}
                {l.label}
              </button>
            ))}
          </div>

          <div className="field" style={{ marginBottom: 10 }}>
            <label htmlFor="select-sort">Ordenar por</label>
            <select
              id="select-sort"
              className="select"
              value={pref.sortBy}
              onChange={(e) => onChange({ sortBy: e.target.value as SortBy })}
            >
              <option value="manual">Manual</option>
              <option value="priority">Prioridad</option>
              <option value="date">Fecha</option>
              <option value="deadline">Fecha límite (plazo)</option>
              <option value="name">Nombre</option>
              <option value="createdAt">Fecha de adición</option>
            </select>
          </div>

          <div className="field" style={{ marginBottom: 10 }}>
            <label htmlFor="select-group">Agrupar por</label>
            <select
              id="select-group"
              className="select"
              value={pref.groupBy}
              onChange={(e) => onChange({ groupBy: e.target.value as GroupBy })}
            >
              <option value="default">Predeterminado / Sección</option>
              <option value="date">Fecha</option>
              <option value="priority">Prioridad</option>
              <option value="project">Proyecto</option>
              <option value="label">Etiqueta</option>
            </select>
          </div>

          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '6px 2px 2px',
              fontSize: 12.5,
              cursor: 'pointer',
              borderTop: '1px solid var(--border-subtle)',
            }}
          >
            <span>Mostrar tareas completadas</span>
            <input
              type="checkbox"
              checked={pref.showCompleted}
              onChange={(e) => onChange({ showCompleted: e.target.checked })}
            />
          </label>
        </div>
      )}
    </div>
  );
};
