import React, { useMemo, useState } from 'react';
import {
  BarChart3,
  Calendar,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
  Cloud,
  Filter,
  FolderKanban,
  HardDrive,
  Hash,
  Inbox,
  Moon,
  PanelLeftClose,
  Plus,
  Search,
  Settings,
  Star,
  Sun,
  Tag,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { getTodayStr } from '../lib/dateUtils';
import { Project } from '../types/models';

interface SidebarProps {
  collapsed: boolean;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onCollapseDesktop: () => void;
  onOpenProjectModal: (parentId?: string | null, editing?: Project | null) => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  collapsed,
  mobileOpen,
  onCloseMobile,
  onCollapseDesktop,
  onOpenProjectModal,
}) => {
  const {
    data,
    nav,
    setNav,
    openQuickAdd,
    setSearchOpen,
    setCloudModalOpen,
    setSettingsModalOpen,
    cloudUser,
    firebaseConfigured,
    updateSettings,
  } = useApp();

  const [projectsExpanded, setProjectsExpanded] = useState(true);
  const [expandedParents, setExpandedParents] = useState<Set<string>>(
    () => new Set(['proj_work'])
  );

  const todayStr = getTodayStr();

  const counts = useMemo(() => {
    const activeTop = data.tasks.filter((t) => !t.completed && t.parentId === null);
    const inbox = activeTop.filter((t) => t.projectId === 'inbox').length;
    const today = activeTop.filter((t) => t.dueDate && t.dueDate <= todayStr).length;
    const upcoming = activeTop.filter((t) => t.dueDate && t.dueDate >= todayStr).length;
    const byProject = new Map<string, number>();
    for (const t of activeTop) {
      byProject.set(t.projectId, (byProject.get(t.projectId) ?? 0) + 1);
    }
    const completedToday = data.tasks.filter(
      (t) => t.completed && t.completedAt && getTodayStr(new Date(t.completedAt)) === todayStr
    ).length;
    return { inbox, today, upcoming, byProject, completedToday };
  }, [data.tasks, todayStr]);

  const goalPct =
    data.settings.dailyGoal > 0
      ? Math.min(1, counts.completedToday / data.settings.dailyGoal)
      : 1;
  const ringRadius = 13.5;
  const ringCirc = 2 * Math.PI * ringRadius;
  const ringOffset = ringCirc * (1 - goalPct);

  const rootProjects = data.projects
    .filter((p) => !p.isInbox && !p.archived && p.parentId === null)
    .sort((a, b) => a.order - b.order);

  const favoriteProjects = data.projects.filter((p) => !p.archived && p.isFavorite);
  const favoriteFilters = data.filters.filter((f) => f.isFavorite);
  const favoriteLabels = data.labels.filter((l) => l.isFavorite);

  const navigate = (target: typeof nav) => {
    setNav(target);
    onCloseMobile();
  };

  const toggleParent = (id: string) => {
    setExpandedParents((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const renderProjectTree = (project: Project, depth = 0) => {
    const children = data.projects
      .filter((p) => !p.archived && p.parentId === project.id)
      .sort((a, b) => a.order - b.order);
    const hasChildren = children.length > 0;
    const isExpanded = expandedParents.has(project.id);
    const isActive = nav.kind === 'project' && nav.projectId === project.id;
    const count = counts.byProject.get(project.id) ?? 0;

    return (
      <div key={project.id}>
        <div
          className={`nav-item ${isActive ? 'active' : ''}`}
          style={{ paddingLeft: `${10 + depth * 18}px` }}
          onClick={() => navigate({ kind: 'project', projectId: project.id })}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter') navigate({ kind: 'project', projectId: project.id });
          }}
        >
          <span className="nav-item-left">
            {hasChildren ? (
              <button
                type="button"
                className="icon-btn sm"
                style={{ width: 18, height: 18, marginLeft: -4 }}
                onClick={(e) => {
                  e.stopPropagation();
                  toggleParent(project.id);
                }}
                aria-label={isExpanded ? 'Contraer subproyectos' : 'Expandir subproyectos'}
              >
                {isExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
              </button>
            ) : null}
            <Hash size={15} color={project.color} style={{ flexShrink: 0 }} />
            <span className="nav-item-label">{project.name}</span>
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <button
              type="button"
              className="icon-btn sm"
              style={{ width: 20, height: 20 }}
              title="Añadir subproyecto"
              onClick={(e) => {
                e.stopPropagation();
                onOpenProjectModal(project.id, null);
              }}
            >
              <Plus size={12} />
            </button>
            {count > 0 && <span className="nav-count">{count}</span>}
          </span>
        </div>
        {hasChildren && isExpanded && children.map((child) => renderProjectTree(child, depth + 1))}
      </div>
    );
  };

  const isDark =
    data.settings.theme === 'dark' ||
    (data.settings.theme === 'system' &&
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches);

  const initials = (cloudUser?.displayName || data.settings.displayName || 'TD')
    .slice(0, 2)
    .toUpperCase();

  return (
    <>
      {mobileOpen && <div className="sidebar-backdrop" onClick={onCloseMobile} />}
      <aside
        className={`sidebar ${collapsed ? 'collapsed' : ''} ${mobileOpen ? 'mobile-open' : ''}`}
        aria-label="Navegación principal"
      >
        <div className="sidebar-header">
          <button
            type="button"
            className="sidebar-profile-btn"
            onClick={() => setCloudModalOpen(true)}
            title="Estado de la cuenta y sincronización en la nube"
          >
            <span className="avatar-ring-wrap">
              <svg className="avatar-ring-svg" width="30" height="30" viewBox="0 0 30 30">
                <circle
                  cx="15"
                  cy="15"
                  r={ringRadius}
                  fill="none"
                  stroke="var(--border-strong)"
                  strokeWidth="2.2"
                />
                <circle
                  cx="15"
                  cy="15"
                  r={ringRadius}
                  fill="none"
                  stroke="var(--accent)"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeDasharray={ringCirc}
                  strokeDashoffset={ringOffset}
                />
              </svg>
              <span className="avatar-circle">{initials}</span>
            </span>
            <span className="profile-meta">
              <span className="profile-name">
                {cloudUser?.displayName || cloudUser?.email || data.settings.displayName}
              </span>
              <span className="profile-sync">
                <span className={`sync-dot ${cloudUser ? 'cloud' : 'local'}`} />
                {cloudUser
                  ? 'Firebase sincronizado'
                  : firebaseConfigured
                    ? 'Local · Conectar nube'
                    : 'Modo local activo'}
              </span>
            </span>
          </button>

          <button
            type="button"
            className="icon-btn"
            onClick={() => {
              onCollapseDesktop();
              onCloseMobile();
            }}
            aria-label="Ocultar barra lateral"
            title="Ocultar barra lateral"
          >
            <PanelLeftClose size={17} />
          </button>
        </div>

        <div className="sidebar-scroll">
          <button
            type="button"
            id="btn-sidebar-quick-add"
            className="sidebar-quick-add"
            onClick={() => {
              openQuickAdd(
                nav.kind === 'project'
                  ? { projectId: nav.projectId }
                  : nav.kind === 'today'
                    ? { dueDate: todayStr }
                    : undefined
              );
              onCloseMobile();
            }}
          >
            <span className="plus-badge">
              <Plus size={14} strokeWidth={2.5} />
            </span>
            <span>Añadir tarea</span>
            <span className="kbd" style={{ marginLeft: 'auto' }}>
              Q
            </span>
          </button>

          <button
            type="button"
            id="btn-sidebar-search"
            className="nav-item"
            onClick={() => {
              setSearchOpen(true);
              onCloseMobile();
            }}
          >
            <span className="nav-item-left">
              <Search size={17} color="var(--text-secondary)" />
              <span className="nav-item-label">Buscar</span>
            </span>
            <span className="kbd">⌘K</span>
          </button>

          <button
            type="button"
            id="nav-inbox"
            className={`nav-item ${nav.kind === 'inbox' ? 'active' : ''}`}
            onClick={() => navigate({ kind: 'inbox' })}
          >
            <span className="nav-item-left">
              <Inbox size={17} color={nav.kind === 'inbox' ? 'var(--accent)' : '#246FE0'} />
              <span className="nav-item-label">Buzón</span>
            </span>
            {counts.inbox > 0 && <span className="nav-count">{counts.inbox}</span>}
          </button>

          <button
            type="button"
            id="nav-today"
            className={`nav-item ${nav.kind === 'today' ? 'active' : ''}`}
            onClick={() => navigate({ kind: 'today' })}
          >
            <span className="nav-item-left">
              <Calendar size={17} color={nav.kind === 'today' ? 'var(--accent)' : '#058527'} />
              <span className="nav-item-label">Hoy</span>
            </span>
            {counts.today > 0 && <span className="nav-count">{counts.today}</span>}
          </button>

          <button
            type="button"
            id="nav-upcoming"
            className={`nav-item ${nav.kind === 'upcoming' ? 'active' : ''}`}
            onClick={() => navigate({ kind: 'upcoming' })}
          >
            <span className="nav-item-left">
              <CalendarDays
                size={17}
                color={nav.kind === 'upcoming' ? 'var(--accent)' : '#6E56CF'}
              />
              <span className="nav-item-label">Próximo</span>
            </span>
            {counts.upcoming > 0 && <span className="nav-count">{counts.upcoming}</span>}
          </button>

          <button
            type="button"
            id="nav-filters"
            className={`nav-item ${nav.kind === 'filters-hub' ? 'active' : ''}`}
            onClick={() => navigate({ kind: 'filters-hub' })}
          >
            <span className="nav-item-left">
              <FolderKanban
                size={17}
                color={nav.kind === 'filters-hub' ? 'var(--accent)' : '#EB8909'}
              />
              <span className="nav-item-label">Filtros y etiquetas</span>
            </span>
          </button>

          <button
            type="button"
            id="nav-reports"
            className={`nav-item ${nav.kind === 'reports' ? 'active' : ''}`}
            onClick={() => navigate({ kind: 'reports', tab: 'productivity' })}
          >
            <span className="nav-item-left">
              <BarChart3
                size={17}
                color={nav.kind === 'reports' ? 'var(--accent)' : '#158FAD'}
              />
              <span className="nav-item-label">Productividad y Reportes</span>
            </span>
          </button>

          <button
            type="button"
            id="nav-drive"
            className={`nav-item ${nav.kind === 'drive' ? 'active' : ''}`}
            onClick={() => navigate({ kind: 'drive' })}
          >
            <span className="nav-item-left">
              <HardDrive
                size={17}
                color={nav.kind === 'drive' ? 'var(--accent)' : '#299438'}
              />
              <span className="nav-item-label">Google Drive</span>
            </span>
          </button>

          {/* Favoritos */}
          {(favoriteProjects.length > 0 ||
            favoriteFilters.length > 0 ||
            favoriteLabels.length > 0) && (
            <>
              <div className="sidebar-section-header">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <Star size={12} /> Favoritos
                </span>
              </div>
              {favoriteFilters.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  className={`nav-item ${
                    nav.kind === 'filter' && nav.filterId === f.id ? 'active' : ''
                  }`}
                  onClick={() => navigate({ kind: 'filter', filterId: f.id })}
                >
                  <span className="nav-item-left">
                    <Filter size={14} color={f.color} />
                    <span className="nav-item-label">{f.name}</span>
                  </span>
                </button>
              ))}
              {favoriteLabels.map((l) => (
                <button
                  key={l.id}
                  type="button"
                  className={`nav-item ${
                    nav.kind === 'label' && nav.labelId === l.id ? 'active' : ''
                  }`}
                  onClick={() => navigate({ kind: 'label', labelId: l.id })}
                >
                  <span className="nav-item-left">
                    <Tag size={14} color={l.color} />
                    <span className="nav-item-label">@{l.name}</span>
                  </span>
                </button>
              ))}
              {favoriteProjects.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={`nav-item ${
                    nav.kind === 'project' && nav.projectId === p.id ? 'active' : ''
                  }`}
                  onClick={() => navigate({ kind: 'project', projectId: p.id })}
                >
                  <span className="nav-item-left">
                    <Hash size={14} color={p.color} />
                    <span className="nav-item-label">{p.name}</span>
                  </span>
                  {(counts.byProject.get(p.id) ?? 0) > 0 && (
                    <span className="nav-count">{counts.byProject.get(p.id)}</span>
                  )}
                </button>
              ))}
            </>
          )}

          {/* Mis proyectos */}
          <div className="sidebar-section-header">
            <button
              type="button"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                fontWeight: 600,
                color: 'var(--text-secondary)',
              }}
              onClick={() => setProjectsExpanded((v) => !v)}
            >
              {projectsExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
              Mis proyectos
            </button>
            <div className="sidebar-section-actions">
              <button
                type="button"
                id="btn-new-project"
                className="icon-btn sm"
                title="Crear proyecto"
                onClick={() => onOpenProjectModal(null, null)}
              >
                <Plus size={15} />
              </button>
            </div>
          </div>

          {projectsExpanded && (
            <div>
              {rootProjects.map((p) => renderProjectTree(p, 0))}
              {rootProjects.length === 0 && (
                <p style={{ fontSize: 12, color: 'var(--text-tertiary)', padding: '4px 10px' }}>
                  Crea tu primer proyecto para organizar tareas.
                </p>
              )}
            </div>
          )}
        </div>

        <div className="sidebar-footer">
          <span className="brand-mark">
            <span className="brand-dot">
              <Check size={12} strokeWidth={3} />
            </span>
            Tasks Done
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
            <button
              type="button"
              className="icon-btn sm"
              title="Sincronización Firebase"
              onClick={() => setCloudModalOpen(true)}
            >
              <Cloud size={15} color={cloudUser ? 'var(--success)' : 'var(--text-secondary)'} />
            </button>
            <button
              type="button"
              id="btn-toggle-theme"
              className="icon-btn sm"
              title={isDark ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'}
              onClick={() => updateSettings({ theme: isDark ? 'light' : 'dark' })}
            >
              {isDark ? <Sun size={15} /> : <Moon size={15} />}
            </button>
            <button
              type="button"
              id="btn-open-settings"
              className="icon-btn sm"
              title="Ajustes"
              onClick={() => setSettingsModalOpen(true)}
            >
              <Settings size={15} />
            </button>
          </div>
        </div>
      </aside>
    </>
  );
};
