import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  CheckCircle2,
  Download,
  Filter,
  Hash,
  Moon,
  Plus,
  Search,
  Sun,
  Tag,
  X,
} from 'lucide-react';
import { usePwa } from '../context/PwaContext';
import { useUiModalActions, useUiModalState } from '../context/UiModalContext';
import { useWorkspaceActions, useWorkspaceData } from '../context/WorkspaceContext';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { stripAccents } from '../lib/nlpParser';
import { SPRING_UI } from '../lib/physics';
import { PRIORITY_META, getReadableAccentColor } from '../types/models';

interface FlatSearchItem {
  key: string;
  action: () => void;
}

export const SearchModal: React.FC = () => {
  const { data, resolvedTheme, projectsById } = useWorkspaceData();
  const { updateSettings } = useWorkspaceActions();
  const { searchOpen } = useUiModalState();
  const {
    setSearchOpen,
    setSelectedTaskId,
    setNav,
    openQuickAdd,
    setInstallModalOpen,
    pushEscapeHandler,
  } = useUiModalActions();
  const { isInstalledPwa } = usePwa();

  const cardRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');
  const [includeCompleted, setIncludeCompleted] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [visibleTaskLimit, setVisibleTaskLimit] = useState(12);

  useFocusTrap(cardRef, searchOpen);

  useEffect(() => {
    if (!searchOpen) return undefined;
    setQuery('');
    setActiveIndex(0);
    setVisibleTaskLimit(12);
    return pushEscapeHandler(() => setSearchOpen(false));
  }, [searchOpen, setSearchOpen, pushEscapeHandler]);

  const isDark = resolvedTheme === 'dark';

  const results = useMemo(() => {
    const q = stripAccents(query).toLowerCase().trim();
    const matchedTasks = data.tasks
      .filter((t) => includeCompleted || !t.completed)
      .filter((t) => {
        if (!q) return true;
        const inTitle = stripAccents(t.title).toLowerCase().includes(q);
        const inDesc = stripAccents(t.description).toLowerCase().includes(q);
        const inComments = t.comments.some((c) => stripAccents(c.text).toLowerCase().includes(q));
        const inDrive = t.attachments.some((a) => stripAccents(a.name).toLowerCase().includes(q));
        return inTitle || inDesc || inComments || inDrive;
      });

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

    return {
      tasks: matchedTasks.slice(0, visibleTaskLimit),
      totalTasks: matchedTasks.length,
      projects,
      filters,
      labels,
    };
  }, [data, query, includeCompleted, visibleTaskLimit]);

  const quickActions = useMemo(() => {
    const base = [
      {
        id: 'qa-add',
        label: 'Añadir tarea nueva',
        icon: <Plus size={15} aria-hidden="true" />,
        run: () => {
          setSearchOpen(false);
          openQuickAdd();
        },
      },
      {
        id: 'qa-theme',
        label: isDark ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro',
        icon: isDark ? <Sun size={15} aria-hidden="true" /> : <Moon size={15} aria-hidden="true" />,
        run: () => {
          updateSettings({ theme: isDark ? 'light' : 'dark' });
          setSearchOpen(false);
        },
      },
    ];
    if (!isInstalledPwa) {
      base.push({
        id: 'qa-pwa',
        label: 'Instalar Tasks Done en este dispositivo',
        icon: <Download size={15} aria-hidden="true" />,
        run: () => {
          setSearchOpen(false);
          setInstallModalOpen(true);
        },
      });
    }
    const q = stripAccents(query).toLowerCase().trim();
    if (!q) return base;
    return base.filter((a) => stripAccents(a.label).toLowerCase().includes(q));
  }, [isDark, isInstalledPwa, query, openQuickAdd, setSearchOpen, setInstallModalOpen, updateSettings]);

  const flatItems = useMemo<FlatSearchItem[]>(() => {
    const list: FlatSearchItem[] = [];
    quickActions.forEach((a) => list.push({ key: a.id, action: a.run }));
    results.projects.forEach((p) =>
      list.push({
        key: `p-${p.id}`,
        action: () => {
          setNav({ kind: 'project', projectId: p.id });
          setSearchOpen(false);
        },
      })
    );
    results.filters.forEach((f) =>
      list.push({
        key: `f-${f.id}`,
        action: () => {
          setNav({ kind: 'filter', filterId: f.id });
          setSearchOpen(false);
        },
      })
    );
    results.labels.forEach((l) =>
      list.push({
        key: `l-${l.id}`,
        action: () => {
          setNav({ kind: 'label', labelId: l.id });
          setSearchOpen(false);
        },
      })
    );
    results.tasks.forEach((t) =>
      list.push({
        key: `t-${t.id}`,
        action: () => {
          setSelectedTaskId(t.id);
          setSearchOpen(false);
        },
      })
    );
    return list;
  }, [quickActions, results, setNav, setSearchOpen, setSelectedTaskId]);

  useEffect(() => {
    setActiveIndex(0);
  }, [flatItems.length, query]);

  useEffect(() => {
    if (!searchOpen) return;
    const activeEl = cardRef.current?.querySelector<HTMLElement>('.search-result-btn.active');
    activeEl?.scrollIntoView?.({ block: 'nearest' });
  }, [activeIndex, searchOpen]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (flatItems.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => (i + 1) % flatItems.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => (i - 1 + flatItems.length) % flatItems.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      flatItems[activeIndex]?.action();
    }
  };

  let cursorIdx = 0;

  return (
    <AnimatePresence>
      {searchOpen && (
        <motion.div
          className="modal-overlay top-aligned"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={() => setSearchOpen(false)}
        >
          <motion.div
            ref={cardRef}
            className="modal-card"
            role="dialog"
            aria-modal="true"
            aria-label="Buscar en Tasks Done"
            initial={{ opacity: 0, scale: 0.96, y: -8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: -6 }}
            transition={SPRING_UI}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                padding: '13px 16px',
                borderBottom: '1px solid var(--border-subtle)',
              }}
            >
              <Search size={18} color="var(--text-tertiary)" aria-hidden="true" />
              <input
                data-autofocus
                type="text"
                aria-label="Buscar tareas, comentarios, archivos o proyectos"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setVisibleTaskLimit(12);
                }}
                onKeyDown={handleKeyDown}
                placeholder="Buscar tareas, comentarios, archivos de Drive o proyectos..."
                style={{
                  flex: 1,
                  border: 'none',
                  background: 'transparent',
                  fontSize: 'var(--text-heading)',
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
                fontSize: 'var(--text-sm)',
              }}
            >
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 7, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={includeCompleted}
                  onChange={(e) => setIncludeCompleted(e.target.checked)}
                />
                Incluir tareas completadas
              </label>
              <span style={{ color: 'var(--text-tertiary)' }}>↑ ↓ para moverte, Enter para abrir</span>
            </div>

            <div className="modal-body" style={{ padding: '10px 12px', maxHeight: '58dvh' }}>
              {quickActions.length > 0 && (
                <div style={{ marginBottom: 12 }}>
                  <div
                    style={{
                      fontSize: 'var(--text-sm)',
                      fontWeight: 600,
                      color: 'var(--text-secondary)',
                      padding: '2px 10px 4px',
                    }}
                  >
                    Acciones rápidas
                  </div>
                  {quickActions.map((a) => {
                    const idx = cursorIdx++;
                    return (
                      <button
                        key={a.id}
                        type="button"
                        className={`search-result-btn ${activeIndex === idx ? 'active' : ''}`}
                        onMouseEnter={() => setActiveIndex(idx)}
                        onClick={a.run}
                      >
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                          {a.icon}
                          <span>{a.label}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {results.projects.length > 0 && (
                <div style={{ marginBottom: 12 }}>
                  <div
                    style={{
                      fontSize: 'var(--text-sm)',
                      fontWeight: 600,
                      color: 'var(--text-secondary)',
                      padding: '2px 10px 4px',
                    }}
                  >
                    Proyectos
                  </div>
                  {results.projects.map((p) => {
                    const idx = cursorIdx++;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        className={`search-result-btn ${activeIndex === idx ? 'active' : ''}`}
                        onMouseEnter={() => setActiveIndex(idx)}
                        onClick={() => {
                          setNav({ kind: 'project', projectId: p.id });
                          setSearchOpen(false);
                        }}
                      >
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                          <Hash
                            size={15}
                            color={getReadableAccentColor(p.color, resolvedTheme)}
                            aria-hidden="true"
                          />
                          <span>{p.name}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {results.filters.length > 0 && (
                <div style={{ marginBottom: 12 }}>
                  <div
                    style={{
                      fontSize: 'var(--text-sm)',
                      fontWeight: 600,
                      color: 'var(--text-secondary)',
                      padding: '2px 10px 4px',
                    }}
                  >
                    Filtros
                  </div>
                  {results.filters.map((f) => {
                    const idx = cursorIdx++;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        className={`search-result-btn ${activeIndex === idx ? 'active' : ''}`}
                        onMouseEnter={() => setActiveIndex(idx)}
                        onClick={() => {
                          setNav({ kind: 'filter', filterId: f.id });
                          setSearchOpen(false);
                        }}
                      >
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                          <Filter
                            size={14}
                            color={getReadableAccentColor(f.color, resolvedTheme)}
                            aria-hidden="true"
                          />
                          <span>{f.name}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {results.labels.length > 0 && (
                <div style={{ marginBottom: 12 }}>
                  <div
                    style={{
                      fontSize: 'var(--text-sm)',
                      fontWeight: 600,
                      color: 'var(--text-secondary)',
                      padding: '2px 10px 4px',
                    }}
                  >
                    Etiquetas
                  </div>
                  {results.labels.map((l) => {
                    const idx = cursorIdx++;
                    return (
                      <button
                        key={l.id}
                        type="button"
                        className={`search-result-btn ${activeIndex === idx ? 'active' : ''}`}
                        onMouseEnter={() => setActiveIndex(idx)}
                        onClick={() => {
                          setNav({ kind: 'label', labelId: l.id });
                          setSearchOpen(false);
                        }}
                      >
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                          <Tag
                            size={14}
                            color={getReadableAccentColor(l.color, resolvedTheme)}
                            aria-hidden="true"
                          />
                          <span>@{l.name}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              <div>
                <div
                  style={{
                    fontSize: 'var(--text-sm)',
                    fontWeight: 600,
                    color: 'var(--text-secondary)',
                    padding: '2px 10px 4px',
                    display: 'flex',
                    justifyContent: 'space-between',
                  }}
                >
                  <span>Tareas</span>
                  <span style={{ color: 'var(--text-tertiary)', fontWeight: 500 }}>
                    {results.totalTasks > results.tasks.length
                      ? `Mostrando ${results.tasks.length} de ${results.totalTasks}`
                      : `${results.totalTasks}`}
                  </span>
                </div>
                {results.tasks.length === 0 ? (
                  <p
                    style={{
                      fontSize: 'var(--text-body)',
                      color: 'var(--text-secondary)',
                      padding: '12px 10px',
                      margin: 0,
                    }}
                  >
                    No se encontraron tareas para "{query}".
                  </p>
                ) : (
                  results.tasks.map((t) => {
                    const idx = cursorIdx++;
                    const proj = projectsById.get(t.projectId);
                    return (
                      <button
                        key={t.id}
                        type="button"
                        className={`search-result-btn ${activeIndex === idx ? 'active' : ''}`}
                        onMouseEnter={() => setActiveIndex(idx)}
                        onClick={() => {
                          setSelectedTaskId(t.id);
                          setSearchOpen(false);
                        }}
                      >
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                          <CheckCircle2
                            size={15}
                            color={t.completed ? 'var(--text-tertiary)' : PRIORITY_META[t.priority].color}
                            aria-hidden="true"
                          />
                          <span
                            className="nav-item-label"
                            style={{
                              textDecoration: t.completed ? 'line-through' : 'none',
                              color: t.completed ? 'var(--text-tertiary)' : undefined,
                            }}
                          >
                            {t.title}
                          </span>
                        </span>
                        <span style={{ fontSize: 'var(--text-sm)', color: 'var(--text-tertiary)' }}>
                          {proj?.name}
                        </span>
                      </button>
                    );
                  })
                )}
                {results.totalTasks > results.tasks.length && (
                  <div style={{ display: 'flex', justifyContent: 'center', padding: '8px 10px 4px' }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => setVisibleTaskLimit((prev) => prev + 20)}
                    >
                      Mostrar más ({results.totalTasks - results.tasks.length} restantes)
                    </button>
                  </div>
                )}
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
