import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CalendarDays, Kanban, List, SlidersHorizontal } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useClickOutside } from '../hooks/useClickOutside';
import { SPRING_UI } from '../lib/physics';
import type { GroupBy, SortBy, ViewLayout, ViewPreference } from '../types/models';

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
  const { pushEscapeHandler } = useApp();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useClickOutside(wrapRef, () => setOpen(false), open);

  useEffect(() => {
    if (!open) return undefined;
    return pushEscapeHandler(() => setOpen(false));
  }, [open, pushEscapeHandler]);

  const layouts: Array<{ id: ViewLayout; label: string; icon: React.ReactNode }> = [
    { id: 'list', label: 'Lista', icon: <List size={15} /> },
    { id: 'board', label: 'Tablero', icon: <Kanban size={15} /> },
    ...(hideCalendarOption
      ? []
      : [{ id: 'calendar' as const, label: 'Calendario', icon: <CalendarDays size={15} /> }]),
  ];

  const isCalendar = pref.viewLayout === 'calendar';

  return (
    <div className="popover-anchor" ref={wrapRef}>
      <button
        type="button"
        id="btn-view-display"
        className="btn btn-ghost btn-sm"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <SlidersHorizontal size={15} aria-hidden="true" />
        Vista
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            className="popover-menu"
            style={{ width: 274 }}
            initial={{ opacity: 0, scale: 0.95, y: -6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: -4 }}
            transition={SPRING_UI}
          >
            <div
              style={{
                fontSize: 'var(--text-sm)',
                fontWeight: 600,
                color: 'var(--text-secondary)',
                marginBottom: 8,
              }}
            >
              Diseño
            </div>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: `repeat(${layouts.length}, 1fr)`,
                gap: 6,
                marginBottom: isCalendar ? 10 : 12,
              }}
            >
              {layouts.map((l) => (
                <button
                  key={l.id}
                  type="button"
                  id={`layout-btn-${l.id}`}
                  aria-pressed={pref.viewLayout === l.id}
                  onClick={() => onChange({ viewLayout: l.id })}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 4,
                    padding: '8px 6px',
                    borderRadius: 7,
                    fontSize: 'var(--text-sm)',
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

            {!isCalendar && (
              <>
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
              </>
            )}

            <div
              className="toggle-row"
              style={{
                paddingTop: 10,
                paddingBottom: 2,
                borderTop: '1px solid var(--border-subtle)',
              }}
            >
              <span className="toggle-row-title" style={{ fontSize: 'var(--text-sm)' }}>
                Mostrar completadas
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={pref.showCompleted}
                aria-label="Mostrar tareas completadas"
                className="toggle-switch"
                onClick={() => onChange({ showCompleted: !pref.showCompleted })}
              >
                <span className="toggle-switch-thumb" />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
