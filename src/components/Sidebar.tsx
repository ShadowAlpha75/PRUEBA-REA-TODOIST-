import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Archive,
  BarChart3,
  Calendar,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
  Cloud,
  Download,
  Filter,
  Pencil,
  FolderKanban,
  HardDrive,
  Hash,
  Inbox,
  Moon,
  MoreHorizontal,
  PanelLeftClose,
  Plus,
  Search,
  Settings,
  Star,
  Sun,
  Tag,
  Trash2,
} from 'lucide-react';
import { useCloudSync } from '../context/CloudSyncContext';
import { usePwa } from '../context/PwaContext';
import { useUiModalActions, useUiModalState } from '../context/UiModalContext';
import { useWorkspaceActions, useWorkspaceData } from '../context/WorkspaceContext';
import { useClickOutside } from '../hooks/useClickOutside';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { useTodayStr } from '../hooks/useTodayStr';
import { toLocalDateFromIso } from '../lib/dateUtils';
import { getUpcomingTasks } from '../lib/projectUtils';
import { SPRING_UI } from '../lib/physics';
import { getReadableAccentColor } from '../types/models';
import type { Project } from '../types/models';

interface SidebarProps {
  collapsed: boolean;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onCollapseDesktop: () => void;
  onOpenProjectModal: (parentId?: string | null, editing?: Project | null) => void;
}

const isMac =
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);

export const Sidebar: React.FC<SidebarProps> = ({
  collapsed,
  mobileOpen,
  onCloseMobile,
  onCollapseDesktop,
  onOpenProjectModal,
}) => {
  const { data, resolvedTheme, activeProjectIds } = useWorkspaceData();
  const { updateSettings, updateProject, archiveProject, deleteProject } = useWorkspaceActions();
  const { nav } = useUiModalState();
  const {
    setNav,
    openQuickAdd,
    setSearchOpen,
    setCloudModalOpen,
    setSettingsModalOpen,
    setInstallModalOpen,
    requestConfirm,
  } = useUiModalActions();
  const { cloudUser, cloudError } = useCloudSync();
  const { isInstalledPwa, isOffline } = usePwa();

  const [projectsExpanded, setProjectsExpanded] = useState(true);
  const [archivedExpanded, setArchivedExpanded] = useState(false);
  const [expandedParents, setExpandedParents] = useState<Set<string>>(
    () => new Set(['proj_work'])
  );
  const [menuProjectId, setMenuProjectId] = useState<string | null>(null);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [isMobile, setIsMobile] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    if (typeof window.matchMedia === 'function') {
      return window.matchMedia('(max-width: 860px)').matches;
    }
    return window.innerWidth <= 860;
  });
  const menuRef = useRef<HTMLDivElement>(null);
  const mobileAsideRef = useRef<HTMLElement>(null);
  const desktopAsideRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const el = desktopAsideRef.current;
    if (!el) return;
    if (collapsed) {
      el.setAttribute('inert', '');
      (el as HTMLElement & { inert?: boolean }).inert = true;
    } else {
      el.removeAttribute('inert');
      (el as HTMLElement & { inert?: boolean }).inert = false;
    }
  }, [collapsed, isMobile]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    if (typeof window.matchMedia === 'function') {
      const mq = window.matchMedia('(max-width: 860px)');
      const onChange = () => setIsMobile(mq.matches);
      onChange();
      if (typeof mq.addEventListener === 'function') {
        mq.addEventListener('change', onChange);
        return () => mq.removeEventListener('change', onChange);
      }
      mq.addListener(onChange);
      return () => mq.removeListener(onChange);
    }
    const onResize = () => setIsMobile(window.innerWidth <= 860);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useFocusTrap(mobileAsideRef, isMobile && mobileOpen);
  useClickOutside(menuRef, () => setMenuProjectId(null), Boolean(menuProjectId));

  useEffect(() => {
    setAvatarFailed(false);
  }, [cloudUser?.photoURL]);

  const todayStr = useTodayStr();

  const counts = useMemo(() => {
    const activeProjectTasks = data.tasks.filter((t) => activeProjectIds.has(t.projectId));
    const activeTop = activeProjectTasks.filter((t) => !t.completed && t.parentId === null);
    const inbox = activeTop.filter((t) => t.projectId === 'inbox').length;
    const today = activeTop.filter((t) => t.dueDate && t.dueDate <= todayStr).length;
    const upcoming = getUpcomingTasks(
      activeProjectTasks.filter((t) => t.parentId === null),
      false
    ).length;
    const byProject = new Map<string, number>();
    for (const t of activeTop) {
      byProject.set(t.projectId, (byProject.get(t.projectId) ?? 0) + 1);
    }
    const completedToday = data.completions.filter(
      (c) => toLocalDateFromIso(c.completedAt) === todayStr
    ).length;
    return { inbox, today, upcoming, byProject, completedToday };
  }, [activeProjectIds, data.tasks, data.completions, todayStr]);

  const goalPct =
    data.settings.dailyGoal > 0
      ? Math.min(1, counts.completedToday / data.settings.dailyGoal)
      : 1;
  const ringRadius = 14;
  const ringCirc = 2 * Math.PI * ringRadius;
  const ringOffset = ringCirc * (1 - goalPct);

  const rootProjects = data.projects
    .filter((p) => !p.isInbox && !p.archived && p.parentId === null)
    .sort((a, b) => a.order - b.order);
  const archivedProjects = data.projects
    .filter((p) => !p.isInbox && p.archived)
    .sort((a, b) => a.name.localeCompare(b.name, 'es'));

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

  const confirmDeleteProject = (project: Project) => {
    setMenuProjectId(null);
    requestConfirm({
      title: `Eliminar "${project.name}"`,
      message:
        'Se eliminarán el proyecto, sus secciones y sus tareas. También puedes archivarlo para conservar el historial.',
      confirmLabel: 'Eliminar',
      secondaryLabel: 'Archivar proyecto',
      danger: true,
      onConfirm: () => deleteProject(project.id),
      onSecondary: () => archiveProject(project.id),
    });
  };

  const renderProjectTree = (project: Project, depth = 0, visited = new Set<string>()) => {
    if (visited.has(project.id)) return null;
    const nextVisited = new Set(visited);
    nextVisited.add(project.id);

    const children = data.projects
      .filter((p) => !p.archived && p.parentId === project.id && !nextVisited.has(p.id))
      .sort((a, b) => a.order - b.order);
    const hasChildren = children.length > 0;
    const isExpanded = expandedParents.has(project.id);
    const isActive = nav.kind === 'project' && nav.projectId === project.id;
    const count = counts.byProject.get(project.id) ?? 0;
    const menuOpen = menuProjectId === project.id;

    return (
      <div key={project.id}>
        <div
          className={`nav-row-wrap ${isActive ? 'active' : ''}`}
          style={{ paddingLeft: `${depth * 14}px` }}
        >
          {hasChildren ? (
            <button
              type="button"
              className="icon-btn sm"
              style={{ width: 24, height: 28, flexShrink: 0 }}
              aria-expanded={isExpanded}
              onClick={() => toggleParent(project.id)}
              aria-label={isExpanded ? 'Contraer subproyectos' : 'Expandir subproyectos'}
            >
              {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            </button>
          ) : (
            <span style={{ width: 6, flexShrink: 0 }} />
          )}

          <button
            type="button"
            className="nav-item"
            aria-current={isActive ? 'page' : undefined}
            style={{ paddingLeft: hasChildren ? 4 : 6, flex: 1 }}
            onClick={() => navigate({ kind: 'project', projectId: project.id })}
          >
            <span className="nav-item-left">
              <Hash
                size={15}
                color={getReadableAccentColor(project.color, resolvedTheme)}
                style={{ flexShrink: 0 }}
                aria-hidden="true"
              />
              <span className="nav-item-label">{project.name}</span>
            </span>
            {count > 0 && <span className="nav-count">{count}</span>}
          </button>

          <div
            className="nav-project-actions popover-anchor"
            ref={menuOpen ? menuRef : undefined}
          >
            <button
              type="button"
              className="icon-btn sm"
              aria-label={`Opciones de ${project.name}`}
              aria-expanded={menuOpen}
              onClick={() => setMenuProjectId(menuOpen ? null : project.id)}
            >
              <MoreHorizontal size={15} />
            </button>
            <AnimatePresence>
              {menuOpen && (
                <motion.div
                  className="popover-menu"
                  style={{ minWidth: 204, zIndex: 90 }}
                  initial={{ opacity: 0, scale: 0.95, y: -4 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.95, y: -4 }}
                  transition={SPRING_UI}
                >
                  <button
                    type="button"
                    className="nav-item"
                    onClick={() => {
                      updateProject(project.id, { isFavorite: !project.isFavorite });
                      setMenuProjectId(null);
                    }}
                  >
                    <span className="nav-item-left">
                      <Star
                        size={14}
                        color={project.isFavorite ? 'var(--warning)' : 'var(--text-secondary)'}
                      />
                      <span>{project.isFavorite ? 'Quitar de favoritos' : 'Añadir a favoritos'}</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    className="nav-item"
                    onClick={() => {
                      setMenuProjectId(null);
                      onOpenProjectModal(null, project);
                    }}
                  >
                    <span className="nav-item-left">
                      <Pencil size={14} />
                      <span>Editar proyecto</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    className="nav-item"
                    onClick={() => {
                      setMenuProjectId(null);
                      onOpenProjectModal(project.id, null);
                    }}
                  >
                    <span className="nav-item-left">
                      <Plus size={14} />
                      <span>Añadir subproyecto</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    className="nav-item"
                    onClick={() => {
                      setMenuProjectId(null);
                      archiveProject(project.id);
                    }}
                  >
                    <span className="nav-item-left">
                      <Archive size={14} />
                      <span>Archivar</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    className="nav-item"
                    style={{ color: 'var(--danger)' }}
                    onClick={() => confirmDeleteProject(project)}
                  >
                    <span className="nav-item-left">
                      <Trash2 size={14} />
                      <span>Eliminar</span>
                    </span>
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
        {hasChildren &&
          isExpanded &&
          children.map((child) => renderProjectTree(child, depth + 1, nextVisited))}
      </div>
    );
  };

  const isDark = resolvedTheme === 'dark';

  const initials = (cloudUser?.displayName || data.settings.displayName || 'TD')
    .slice(0, 2)
    .toUpperCase();

  const innerContent = (
    <>
      <div className="sidebar-brand-row">
        <span className="brand-mark">
          <span className="brand-dot" aria-hidden="true">
            <Check size={14} strokeWidth={3} />
          </span>
          Tasks Done
        </span>
        <button
          type="button"
          className="icon-btn sm"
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

      <div style={{ padding: '0 10px 6px' }}>
        <button
          type="button"
          className="sidebar-profile-btn"
          onClick={() => {
            setCloudModalOpen(true);
            onCloseMobile();
          }}
          title="Estado de la cuenta y sincronización"
        >
          <span className="avatar-ring-wrap">
            <svg className="avatar-ring-svg" width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
              <circle
                cx="16"
                cy="16"
                r={ringRadius}
                fill="none"
                stroke="var(--border-strong)"
                strokeWidth="2.2"
              />
              <circle
                cx="16"
                cy="16"
                r={ringRadius}
                fill="none"
                stroke="var(--accent)"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeDasharray={ringCirc}
                strokeDashoffset={ringOffset}
              />
            </svg>
            <span className="avatar-circle" style={{ overflow: 'hidden' }}>
              {cloudUser?.photoURL && !avatarFailed ? (
                <img
                  src={cloudUser.photoURL}
                  alt=""
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarFailed(true)}
                  style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                />
              ) : (
                initials
              )}
            </span>
          </span>
          <span className="profile-meta">
            <span className="profile-name">
              {cloudUser?.displayName || cloudUser?.email || data.settings.displayName}
            </span>
            <span className="profile-sync">
              <span
                className={`sync-dot ${isOffline || cloudError ? 'offline' : cloudUser ? 'cloud' : 'local'}`}
              />
              {isOffline
                ? 'Sin conexión (local)'
                : cloudError
                  ? 'Error al sincronizar'
                  : cloudUser
                    ? 'Sincronizado'
                    : 'Iniciar sesión con Google'}
            </span>
          </span>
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
          <span className="plus-badge" aria-hidden="true">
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
            <Search size={16} color="var(--text-secondary)" aria-hidden="true" />
            <span className="nav-item-label">Buscar</span>
          </span>
          <span className="kbd">{isMac ? '⌘K' : 'Ctrl+K'}</span>
        </button>

        <button
          type="button"
          id="nav-inbox"
          className={`nav-item ${nav.kind === 'inbox' ? 'active' : ''}`}
          aria-current={nav.kind === 'inbox' ? 'page' : undefined}
          onClick={() => navigate({ kind: 'inbox' })}
        >
          <span className="nav-item-left">
            <Inbox
              size={16}
              color={nav.kind === 'inbox' ? 'var(--accent-text)' : 'var(--info)'}
              aria-hidden="true"
            />
            <span className="nav-item-label">Buzón</span>
          </span>
          {counts.inbox > 0 && <span className="nav-count">{counts.inbox}</span>}
        </button>

        <button
          type="button"
          id="nav-today"
          className={`nav-item ${nav.kind === 'today' ? 'active' : ''}`}
          aria-current={nav.kind === 'today' ? 'page' : undefined}
          onClick={() => navigate({ kind: 'today' })}
        >
          <span className="nav-item-left">
            <Calendar
              size={16}
              color={nav.kind === 'today' ? 'var(--accent-text)' : 'var(--date-today)'}
              aria-hidden="true"
            />
            <span className="nav-item-label">Hoy</span>
          </span>
          {counts.today > 0 && <span className="nav-count">{counts.today}</span>}
        </button>

        <button
          type="button"
          id="nav-upcoming"
          className={`nav-item ${nav.kind === 'upcoming' ? 'active' : ''}`}
          aria-current={nav.kind === 'upcoming' ? 'page' : undefined}
          onClick={() => navigate({ kind: 'upcoming' })}
        >
          <span className="nav-item-left">
            <CalendarDays
              size={16}
              color={nav.kind === 'upcoming' ? 'var(--accent-text)' : 'var(--date-soon)'}
              aria-hidden="true"
            />
            <span className="nav-item-label">Próximo</span>
          </span>
          {counts.upcoming > 0 && <span className="nav-count">{counts.upcoming}</span>}
        </button>

        <button
          type="button"
          id="nav-filters"
          className={`nav-item ${nav.kind === 'filters-hub' ? 'active' : ''}`}
          aria-current={nav.kind === 'filters-hub' ? 'page' : undefined}
          onClick={() => navigate({ kind: 'filters-hub' })}
        >
          <span className="nav-item-left">
            <FolderKanban
              size={16}
              color={nav.kind === 'filters-hub' ? 'var(--accent-text)' : 'var(--warning)'}
              aria-hidden="true"
            />
            <span className="nav-item-label">Filtros y etiquetas</span>
          </span>
        </button>

        <button
          type="button"
          id="nav-reports"
          className={`nav-item ${nav.kind === 'reports' ? 'active' : ''}`}
          aria-current={nav.kind === 'reports' ? 'page' : undefined}
          onClick={() => navigate({ kind: 'reports', tab: 'productivity' })}
        >
          <span className="nav-item-left">
            <BarChart3
              size={16}
              color={nav.kind === 'reports' ? 'var(--accent-text)' : 'var(--text-secondary)'}
              aria-hidden="true"
            />
            <span className="nav-item-label">Reportes</span>
          </span>
        </button>

        <button
          type="button"
          id="nav-drive"
          className={`nav-item ${nav.kind === 'drive' ? 'active' : ''}`}
          aria-current={nav.kind === 'drive' ? 'page' : undefined}
          onClick={() => navigate({ kind: 'drive' })}
        >
          <span className="nav-item-left">
            <HardDrive
              size={16}
              color={nav.kind === 'drive' ? 'var(--accent-text)' : 'var(--success)'}
              aria-hidden="true"
            />
            <span className="nav-item-label">Google Drive</span>
          </span>
        </button>

        {(favoriteProjects.length > 0 ||
          favoriteFilters.length > 0 ||
          favoriteLabels.length > 0) && (
          <>
            <div className="sidebar-section-header">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <Star size={13} aria-hidden="true" /> Favoritos
              </span>
            </div>
            {favoriteFilters.map((f) => (
              <button
                key={f.id}
                type="button"
                aria-current={nav.kind === 'filter' && nav.filterId === f.id ? 'page' : undefined}
                className={`nav-item ${
                  nav.kind === 'filter' && nav.filterId === f.id ? 'active' : ''
                }`}
                onClick={() => navigate({ kind: 'filter', filterId: f.id })}
              >
                <span className="nav-item-left">
                  <Filter
                    size={14}
                    color={getReadableAccentColor(f.color, resolvedTheme)}
                    aria-hidden="true"
                  />
                  <span className="nav-item-label">{f.name}</span>
                </span>
              </button>
            ))}
            {favoriteLabels.map((l) => (
              <button
                key={l.id}
                type="button"
                aria-current={nav.kind === 'label' && nav.labelId === l.id ? 'page' : undefined}
                className={`nav-item ${
                  nav.kind === 'label' && nav.labelId === l.id ? 'active' : ''
                }`}
                onClick={() => navigate({ kind: 'label', labelId: l.id })}
              >
                <span className="nav-item-left">
                  <Tag
                    size={14}
                    color={getReadableAccentColor(l.color, resolvedTheme)}
                    aria-hidden="true"
                  />
                  <span className="nav-item-label">@{l.name}</span>
                </span>
              </button>
            ))}
            {favoriteProjects.map((p) => (
              <button
                key={p.id}
                type="button"
                aria-current={nav.kind === 'project' && nav.projectId === p.id ? 'page' : undefined}
                className={`nav-item ${
                  nav.kind === 'project' && nav.projectId === p.id ? 'active' : ''
                }`}
                onClick={() => navigate({ kind: 'project', projectId: p.id })}
              >
                <span className="nav-item-left">
                  <Hash
                    size={14}
                    color={getReadableAccentColor(p.color, resolvedTheme)}
                    aria-hidden="true"
                  />
                  <span className="nav-item-label">{p.name}</span>
                </span>
                {(counts.byProject.get(p.id) ?? 0) > 0 && (
                  <span className="nav-count">{counts.byProject.get(p.id)}</span>
                )}
              </button>
            ))}
          </>
        )}

        <div className="sidebar-section-header">
          <button
            type="button"
            aria-expanded={projectsExpanded}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              fontWeight: 600,
              color: 'var(--text-secondary)',
            }}
            onClick={() => setProjectsExpanded((v) => !v)}
          >
            {projectsExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            Mis proyectos
          </button>
          <div className="sidebar-section-actions">
            <button
              type="button"
              id="btn-new-project"
              className="icon-btn sm"
              aria-label="Crear proyecto"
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
              <p
                style={{
                  fontSize: 'var(--text-sm)',
                  color: 'var(--text-tertiary)',
                  padding: '4px 10px',
                  margin: 0,
                }}
              >
                Crea tu primer proyecto para organizar tareas.
              </p>
            )}
          </div>
        )}

        {archivedProjects.length > 0 && (
          <div style={{ marginTop: 8 }}>
            <div className="sidebar-section-header">
              <button
                type="button"
                aria-expanded={archivedExpanded}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  fontWeight: 600,
                  color: 'var(--text-secondary)',
                }}
                onClick={() => setArchivedExpanded((v) => !v)}
              >
                {archivedExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                Proyectos archivados ({archivedProjects.length})
              </button>
            </div>
            {archivedExpanded && (
              <div>
                {archivedProjects.map((p) => (
                  <div
                    key={p.id}
                    className="nav-row-wrap"
                    style={{ paddingLeft: 10, paddingRight: 6, gap: 4 }}
                  >
                    <span className="nav-item-left" style={{ flex: 1, minWidth: 0, fontSize: 'var(--text-sm)' }}>
                      <Hash
                        size={14}
                        color={getReadableAccentColor(p.color, resolvedTheme)}
                        style={{ flexShrink: 0 }}
                        aria-hidden="true"
                      />
                      <span className="nav-item-label" style={{ opacity: 0.85 }}>{p.name}</span>
                    </span>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ minHeight: 26, padding: '2px 6px', fontSize: 'var(--text-xs, 12px)' }}
                      onClick={() => updateProject(p.id, { archived: false })}
                    >
                      Restaurar
                    </button>
                    <button
                      type="button"
                      className="icon-btn sm"
                      aria-label={`Eliminar ${p.name}`}
                      title={`Eliminar ${p.name}`}
                      style={{ color: 'var(--danger)' }}
                      onClick={() => confirmDeleteProject(p)}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="sidebar-footer">
        {!isInstalledPwa && (
          <button
            type="button"
            id="btn-sidebar-install-pwa"
            className="btn btn-secondary btn-sm"
            style={{ width: '100%', justifyContent: 'center' }}
            onClick={() => {
              setInstallModalOpen(true);
              onCloseMobile();
            }}
          >
            <Download size={14} aria-hidden="true" />
            Instalar app
          </button>
        )}
        <div className="sidebar-footer-row">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => {
              setCloudModalOpen(true);
              onCloseMobile();
            }}
            title="Cuenta y sincronización"
          >
            <Cloud
              size={15}
              color={cloudUser ? 'var(--success)' : 'var(--text-secondary)'}
              aria-hidden="true"
            />
            <span>{cloudUser ? 'Sincronizado' : 'Cuenta'}</span>
          </button>
          <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
            <button
              type="button"
              id="btn-toggle-theme"
              className="icon-btn sm"
              aria-label={isDark ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'}
              title={isDark ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'}
              onClick={() => updateSettings({ theme: isDark ? 'light' : 'dark' })}
            >
              {isDark ? <Sun size={16} /> : <Moon size={16} />}
            </button>
            <button
              type="button"
              id="btn-open-settings"
              className="icon-btn sm"
              aria-label="Ajustes"
              title="Ajustes"
              onClick={() => {
                setSettingsModalOpen(true);
                onCloseMobile();
              }}
            >
              <Settings size={16} />
            </button>
          </div>
        </div>
      </div>
    </>
  );

  return (
    <>
      <AnimatePresence>
        {isMobile && mobileOpen && (
          <motion.div
            key="sidebar-backdrop"
            className="sidebar-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={onCloseMobile}
          />
        )}
      </AnimatePresence>

      {isMobile ? (
        <AnimatePresence>
          {mobileOpen && (
            <motion.aside
              ref={mobileAsideRef}
              key="sidebar-mobile"
              className="sidebar mobile-open"
              role="dialog"
              aria-modal="true"
              aria-label="Menú de navegación"
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={SPRING_UI}
            >
              {innerContent}
            </motion.aside>
          )}
        </AnimatePresence>
      ) : (
        <aside
          ref={desktopAsideRef}
          className={`sidebar desktop-sidebar ${collapsed ? 'collapsed' : ''}`}
          aria-label="Navegación principal"
        >
          {innerContent}
        </aside>
      )}
    </>
  );
};
