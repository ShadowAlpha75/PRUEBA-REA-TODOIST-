import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { MotionConfig } from 'motion/react';
import {
  Archive,
  Calendar,
  CalendarDays,
  CheckSquare,
  Filter,
  FolderKanban,
  Hash,
  Inbox,
  PanelLeft,
  Pencil,
  Plus,
  Star,
  Tag,
  Trash2,
} from 'lucide-react';
import { AppProvider } from './context/AppContext';
import { useCloudSync } from './context/CloudSyncContext';
import { useSelectionActions, useSelectionState } from './context/SelectionContext';
import { useUiModalActions, useUiModalState } from './context/UiModalContext';
import { useWorkspaceActions, useWorkspaceData } from './context/WorkspaceContext';
import { useTodayStr } from './hooks/useTodayStr';
import { formatLongDateES, toLocalDateFromIso } from './lib/dateUtils';
import { evaluateFilterQuery } from './lib/filterEngine';
import { getUpcomingTasks } from './lib/projectUtils';
import { sortTasks } from './lib/taskUtils';
import { getReadableAccentColor } from './types/models';
import type { CustomFilter, Priority, Project, ViewPreference } from './types/models';
import { Sidebar } from './components/Sidebar';
import { ListView } from './components/ListView';
import { BoardView } from './components/BoardView';
import { ViewDisplayMenu } from './components/ViewDisplayMenu';
import { QuickAddModal } from './components/QuickAddModal';
import { SearchModal } from './components/SearchModal';
import { ProjectModal } from './components/ProjectModal';
import { FilterModal } from './components/FilterModal';
import { FiltersLabelsView } from './components/FiltersLabelsView';
import { CloudAuthModal } from './components/CloudAuthModal';
import { SettingsModal } from './components/SettingsModal';
import { UndoToast } from './components/UndoToast';
import { TaskRow } from './components/TaskRow';
import { ConfirmDialog } from './components/ConfirmDialog';
import { PwaInstallModal, PwaStatusBanners } from './components/PwaInstallModal';
import { BatchActionBar } from './components/BatchActionBar';

const CalendarView = React.lazy(() =>
  import('./components/CalendarView').then((m) => ({ default: m.CalendarView }))
);
const ReportsProductivityView = React.lazy(() =>
  import('./components/ReportsProductivityView').then((m) => ({
    default: m.ReportsProductivityView,
  }))
);
const DriveSyncView = React.lazy(() =>
  import('./components/DriveSyncView').then((m) => ({ default: m.DriveSyncView }))
);
const TaskDetailDrawer = React.lazy(() =>
  import('./components/TaskDetailDrawer').then((m) => ({ default: m.TaskDetailDrawer }))
);

const LazyFallback: React.FC = () => (
  <div
    style={{
      padding: '28px 24px',
      color: 'var(--text-tertiary)',
      fontSize: 'var(--text-sm)',
    }}
  >
    Cargando vista...
  </div>
);

const WorkspaceShell: React.FC = () => {
  const { data, activeProjectIds, resolvedTheme } = useWorkspaceData();
  const {
    getViewPref,
    updateViewPref,
    updateProject,
    archiveProject,
    deleteProject,
    undoLastAction,
    toggleCompleteTask,
    updateTask,
    deleteTask,
  } = useWorkspaceActions();
  const {
    nav,
    selectedTaskId,
    quickAddOpen,
    searchOpen,
    cloudModalOpen,
    settingsModalOpen,
    installModalOpen,
    confirmDialog,
  } = useUiModalState();
  const {
    setNav,
    setSelectedTaskId,
    openQuickAdd,
    setSearchOpen,
    setCloudModalOpen,
    requestConfirm,
    handleTopEscape,
  } = useUiModalActions();
  const { cloudUser, cloudError, clearCloudError } = useCloudSync();
  const { selectionMode } = useSelectionState();
  const { setSelectionMode } = useSelectionActions();

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isScrolled, setIsScrolled] = useState(false);
  const [focusedTaskId, setFocusedTaskId] = useState<string | null>(null);
  const [drawerLoaded, setDrawerLoaded] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (selectedTaskId) setDrawerLoaded(true);
  }, [selectedTaskId]);

  const [projectModalState, setProjectModalState] = useState<{
    open: boolean;
    parentId?: string | null;
    editing?: Project | null;
  }>({ open: false });

  const [editingFilterModal, setEditingFilterModal] = useState<CustomFilter | null>(null);

  const anyModalOpen =
    quickAddOpen ||
    searchOpen ||
    cloudModalOpen ||
    settingsModalOpen ||
    installModalOpen ||
    Boolean(confirmDialog) ||
    projectModalState.open ||
    Boolean(editingFilterModal) ||
    Boolean(selectedTaskId);

  const todayStr = useTodayStr();

  const viewKey = useMemo(() => {
    if (nav.kind === 'project') return `project:${nav.projectId}`;
    if (nav.kind === 'filter') return `filter:${nav.filterId}`;
    if (nav.kind === 'label') return `label:${nav.labelId}`;
    return nav.kind;
  }, [nav]);

  const pref: ViewPreference = getViewPref(viewKey);

  const activeProject =
    nav.kind === 'project' ? data.projects.find((p) => p.id === nav.projectId) : null;
  const activeFilter =
    nav.kind === 'filter' ? data.filters.find((f) => f.id === nav.filterId) : null;
  const activeLabel =
    nav.kind === 'label' ? data.labels.find((l) => l.id === nav.labelId) : null;

  const isTaskListView =
    nav.kind === 'inbox' ||
    nav.kind === 'today' ||
    nav.kind === 'upcoming' ||
    nav.kind === 'project' ||
    nav.kind === 'filter' ||
    nav.kind === 'label';

  const viewTasks = useMemo(() => {
    if (nav.kind === 'inbox') {
      return data.tasks.filter((t) => t.projectId === 'inbox');
    }
    if (nav.kind === 'today') {
      if (pref.viewLayout === 'calendar') {
        return data.tasks.filter(
          (t) => activeProjectIds.has(t.projectId) && t.dueDate !== null
        );
      }
      return data.tasks.filter((t) => {
        if (!activeProjectIds.has(t.projectId)) return false;
        if (t.completed) {
          return Boolean(t.completedAt && toLocalDateFromIso(t.completedAt) === todayStr);
        }
        return Boolean(t.dueDate && t.dueDate <= todayStr);
      });
    }
    if (nav.kind === 'upcoming') {
      const activeTasks = data.tasks.filter((t) => activeProjectIds.has(t.projectId));
      return getUpcomingTasks(activeTasks, true);
    }
    if (nav.kind === 'project') {
      return data.tasks.filter((t) => t.projectId === nav.projectId);
    }
    if (nav.kind === 'label') {
      return data.tasks.filter(
        (t) => activeProjectIds.has(t.projectId) && t.labelIds.includes(nav.labelId)
      );
    }
    return [];
  }, [data.tasks, activeProjectIds, nav, todayStr, pref.viewLayout]);

  const filterSegments = useMemo(() => {
    if (!activeFilter) return [];
    return evaluateFilterQuery(activeFilter.query, data, new Date(), pref.showCompleted);
  }, [activeFilter, data, pref.showCompleted]);

  const navigableTaskIds = useMemo(() => {
    if (nav.kind === 'filter') {
      return Array.from(
        new Set(filterSegments.flatMap((s) => s.tasks.filter((t) => !t.completed).map((t) => t.id)))
      );
    }
    const presentIds = new Set(viewTasks.map((t) => t.id));
    return sortTasks(
      viewTasks.filter((t) => !t.completed && (!t.parentId || !presentIds.has(t.parentId))),
      pref.sortBy
    ).map((t) => t.id);
  }, [nav.kind, filterSegments, viewTasks, pref.sortBy]);

  // Reiniciar scroll e indicador al cambiar de vista
  useEffect(() => {
    setIsScrolled(false);
    setFocusedTaskId(null);
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [nav]);

  // Desplazar la fila enfocada al navegar con j / k
  useEffect(() => {
    if (!focusedTaskId) return;
    const escaped =
      typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
        ? CSS.escape(focusedTaskId)
        : focusedTaskId;
    const el = document.querySelector<HTMLElement>(`[data-task-id="${escaped}"]`);
    el?.scrollIntoView?.({ block: 'nearest' });
  }, [focusedTaskId]);

  // Atajos globales y capa superior de Escape
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen(true);
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !inInput && !anyModalOpen) {
        e.preventDefault();
        undoLastAction();
        return;
      }

      if (e.key === 'Escape') {
        if (!handleTopEscape() && mobileMenuOpen) {
          setMobileMenuOpen(false);
        }
        return;
      }

      if (inInput || anyModalOpen || e.metaKey || e.ctrlKey || e.altKey) return;

      const key = e.key.toLowerCase();
      if (key === 'q') {
        e.preventDefault();
        openQuickAdd(
          activeProject
            ? { projectId: activeProject.id }
            : nav.kind === 'today'
              ? { dueDate: todayStr }
              : undefined
        );
        return;
      }

      if (!isTaskListView || pref.viewLayout !== 'list' || navigableTaskIds.length === 0) return;

      if (key === 'j') {
        e.preventDefault();
        setFocusedTaskId((prev) => {
          const idx = prev ? navigableTaskIds.indexOf(prev) : -1;
          return navigableTaskIds[(idx + 1) % navigableTaskIds.length];
        });
      } else if (key === 'k') {
        e.preventDefault();
        setFocusedTaskId((prev) => {
          const idx = prev ? navigableTaskIds.indexOf(prev) : 0;
          return navigableTaskIds[(idx - 1 + navigableTaskIds.length) % navigableTaskIds.length];
        });
      } else if (focusedTaskId && key === 'enter') {
        if (target instanceof Element && target.closest('button, a, [role="button"]')) return;
        e.preventDefault();
        setSelectedTaskId(focusedTaskId);
      } else if (focusedTaskId && key === 'x') {
        e.preventDefault();
        toggleCompleteTask(focusedTaskId);
      } else if (focusedTaskId && ['1', '2', '3', '4'].includes(key)) {
        e.preventDefault();
        updateTask(focusedTaskId, { priority: Number(key) as Priority }, true);
      } else if (focusedTaskId && key === 't') {
        e.preventDefault();
        updateTask(focusedTaskId, { dueDate: todayStr }, true);
      } else if (focusedTaskId && (e.key === 'Delete' || e.key === 'Backspace')) {
        e.preventDefault();
        deleteTask(focusedTaskId);
        setFocusedTaskId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeProject,
    anyModalOpen,
    deleteTask,
    focusedTaskId,
    handleTopEscape,
    isTaskListView,
    mobileMenuOpen,
    nav.kind,
    navigableTaskIds,
    openQuickAdd,
    pref.viewLayout,
    setSearchOpen,
    setSelectedTaskId,
    todayStr,
    toggleCompleteTask,
    undoLastAction,
    updateTask,
  ]);

  const confirmDeleteActiveProject = (proj: Project) => {
    requestConfirm({
      title: `Eliminar "${proj.name}"`,
      message:
        'Se eliminarán el proyecto, sus secciones y sus tareas. También puedes archivarlo para conservar el historial.',
      confirmLabel: 'Eliminar',
      secondaryLabel: 'Archivar proyecto',
      danger: true,
      onConfirm: () => deleteProject(proj.id),
      onSecondary: () => archiveProject(proj.id),
    });
  };

  const renderProjectActions = (proj: Project) => {
    if (proj.isInbox) return null;
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
        <button
          type="button"
          className="icon-btn sm"
          aria-pressed={proj.isFavorite}
          aria-label={proj.isFavorite ? 'Quitar de favoritos' : 'Añadir a favoritos'}
          title="Favorito"
          onClick={() => updateProject(proj.id, { isFavorite: !proj.isFavorite })}
        >
          <Star
            size={15}
            color={proj.isFavorite ? 'var(--warning)' : 'var(--text-tertiary)'}
            fill={proj.isFavorite ? 'var(--warning)' : 'none'}
          />
        </button>
        <button
          type="button"
          className="icon-btn sm"
          aria-label="Editar proyecto"
          title="Editar proyecto"
          onClick={() => setProjectModalState({ open: true, editing: proj })}
        >
          <Pencil size={15} />
        </button>
        <button
          type="button"
          className="icon-btn sm"
          aria-label="Archivar proyecto"
          title="Archivar proyecto"
          onClick={() => archiveProject(proj.id)}
        >
          <Archive size={15} />
        </button>
        <button
          type="button"
          className="icon-btn sm"
          aria-label="Eliminar proyecto"
          title="Eliminar proyecto"
          onClick={() => confirmDeleteActiveProject(proj)}
        >
          <Trash2 size={15} />
        </button>
      </div>
    );
  };

  const compactTitle = useMemo(() => {
    if (nav.kind === 'inbox') return 'Buzón';
    if (nav.kind === 'today') return 'Hoy';
    if (nav.kind === 'upcoming') return 'Próximo';
    if (nav.kind === 'filters-hub') return 'Filtros y etiquetas';
    if (nav.kind === 'reports') return 'Reportes';
    if (nav.kind === 'drive') return 'Google Drive';
    if (nav.kind === 'project') return activeProject?.name ?? 'Proyecto';
    if (nav.kind === 'filter') return activeFilter?.name ?? 'Filtro';
    if (nav.kind === 'label') return activeLabel ? `@${activeLabel.name}` : 'Etiqueta';
    return 'Tasks Done';
  }, [nav.kind, activeProject, activeFilter, activeLabel]);

  const isFullBleed =
    isTaskListView && (pref.viewLayout === 'board' || pref.viewLayout === 'calendar');

  const renderMainContent = () => {
    if (nav.kind === 'filters-hub') {
      return <FiltersLabelsView />;
    }
    if (nav.kind === 'reports') {
      return (
        <Suspense fallback={<LazyFallback />}>
          <ReportsProductivityView initialTab={nav.tab ?? 'productivity'} />
        </Suspense>
      );
    }
    if (nav.kind === 'drive') {
      return (
        <Suspense fallback={<LazyFallback />}>
          <DriveSyncView />
        </Suspense>
      );
    }

    if (nav.kind === 'filter' && activeFilter) {
      const filterHeader = (
        <div className="view-header">
          <div>
            <h1 className="view-title">
              <Filter
                size={21}
                color={getReadableAccentColor(activeFilter.color, resolvedTheme)}
                aria-hidden="true"
              />
              {activeFilter.name}
            </h1>
            <p className="view-subtitle">
              {activeFilter.description || (
                <span className="mono-input">{activeFilter.query}</span>
              )}
            </p>
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setEditingFilterModal(activeFilter)}
            >
              <Pencil size={14} aria-hidden="true" /> Editar filtro
            </button>
          </div>
        </div>
      );

      if (filterSegments.length > 1 && pref.viewLayout === 'list') {
        return (
          <div className="view-container">
            {filterHeader}
            {filterSegments.map((seg, idx) => (
              <div key={`${seg.querySegment}-${idx}`} className="task-section">
                <div className="task-section-header">
                  <span className="task-section-title-btn">
                    {seg.title}{' '}
                    <span className="section-count tabular-nums">{seg.tasks.length}</span>
                  </span>
                </div>
                {seg.tasks.length === 0 ? (
                  <p
                    style={{
                      fontSize: 'var(--text-sm)',
                      color: 'var(--text-tertiary)',
                      padding: '6px 0',
                    }}
                  >
                    Sin tareas en esta lista.
                  </p>
                ) : (
                  sortTasks(seg.tasks, pref.sortBy).map((t) => (
                    <TaskRow
                      key={`${seg.querySegment}-${idx}-${t.id}`}
                      task={t}
                      focused={focusedTaskId === t.id}
                      reorderable={false}
                    />
                  ))
                )}
              </div>
            ))}
          </div>
        );
      }

      const combined = Array.from(
        new Map(filterSegments.flatMap((s) => s.tasks).map((t) => [t.id, t])).values()
      );
      if (pref.viewLayout === 'board') {
        return (
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            <div style={{ padding: '6px 24px 4px' }}>{filterHeader}</div>
            <BoardView
              tasks={combined}
              sortBy={pref.sortBy}
              groupBy={pref.groupBy}
              showCompleted={pref.showCompleted}
            />
          </div>
        );
      }
      if (pref.viewLayout === 'calendar') {
        return (
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            <h1 className="sr-only">{compactTitle}</h1>
            <Suspense fallback={<LazyFallback />}>
              <CalendarView tasks={combined} showCompleted={pref.showCompleted} />
            </Suspense>
          </div>
        );
      }
      return (
        <div className="view-container">
          {filterHeader}
          <ListView
            tasks={combined}
            sortBy={pref.sortBy}
            groupBy={pref.groupBy}
            showCompleted={pref.showCompleted}
            focusedTaskId={focusedTaskId}
          />
        </div>
      );
    }

    if (
      (nav.kind === 'project' && !activeProject) ||
      (nav.kind === 'filter' && !activeFilter) ||
      (nav.kind === 'label' && !activeLabel)
    ) {
      return (
        <div className="view-container">
          <div className="empty-state" style={{ marginTop: 40 }}>
            <p className="empty-state-title">Esta vista ya no está disponible</p>
            <p className="empty-state-copy">
              El elemento se ha eliminado o modificado desde otro dispositivo.
            </p>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => setNav({ kind: 'today' })}
            >
              Volver a Hoy
            </button>
          </div>
        </div>
      );
    }

    let headerTitle: React.ReactNode = 'Hoy';
    let headerSubtitle = '';
    if (nav.kind === 'inbox') {
      headerTitle = 'Buzón';
      headerSubtitle = 'Captura ideas y tareas antes de clasificarlas en proyectos.';
    } else if (nav.kind === 'today') {
      headerTitle = 'Hoy';
      headerSubtitle = formatLongDateES(todayStr);
    } else if (nav.kind === 'upcoming') {
      headerTitle = 'Próximo';
      headerSubtitle = 'Planifica tu semana y organiza bloques de enfoque.';
    } else if (nav.kind === 'project' && activeProject) {
      headerTitle = (
        <>
          <Hash
            size={21}
            color={getReadableAccentColor(activeProject.color, resolvedTheme)}
            aria-hidden="true"
          />
          {activeProject.name}
        </>
      );
      headerSubtitle = `${data.tasks.filter((t) => !t.completed && t.parentId === null && t.projectId === activeProject.id).length} tareas pendientes`;
    } else if (nav.kind === 'label' && activeLabel) {
      headerTitle = (
        <>
          <Tag
            size={21}
            color={getReadableAccentColor(activeLabel.color, resolvedTheme)}
            aria-hidden="true"
          />@{activeLabel.name}
        </>
      );
    }

    if (pref.viewLayout === 'board') {
      return (
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
          <div
            style={{
              padding: '8px 24px 8px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
            }}
          >
            <div>
              <h1 className="view-title">{headerTitle}</h1>
              {headerSubtitle && <p className="view-subtitle">{headerSubtitle}</p>}
            </div>
            {activeProject && renderProjectActions(activeProject)}
          </div>
          <BoardView
            tasks={viewTasks}
            projectIdForSections={activeProject?.id}
            sortBy={pref.sortBy}
            groupBy={pref.groupBy}
            showCompleted={pref.showCompleted}
          />
        </div>
      );
    }

    if (pref.viewLayout === 'calendar') {
      return (
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
          {activeProject && !activeProject.isInbox ? (
            <div
              style={{
                padding: '6px 20px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <h1 className="view-title" style={{ fontSize: 'var(--text-heading)' }}>
                {headerTitle}
              </h1>
              {renderProjectActions(activeProject)}
            </div>
          ) : (
            <h1 className="sr-only">{compactTitle}</h1>
          )}
          <Suspense fallback={<LazyFallback />}>
            <CalendarView
              tasks={viewTasks}
              initialMode={nav.kind === 'today' ? 'day' : 'week'}
              showCompleted={pref.showCompleted}
              projectIdDefault={activeProject?.id}
            />
          </Suspense>
        </div>
      );
    }

    return (
      <div className="view-container">
        <div className="view-header">
          <div>
            <h1 className="view-title">{headerTitle}</h1>
            {headerSubtitle && <p className="view-subtitle">{headerSubtitle}</p>}
          </div>
          {activeProject && renderProjectActions(activeProject)}
        </div>

        <ListView
          tasks={viewTasks}
          projectIdForSections={activeProject?.id}
          sortBy={pref.sortBy}
          groupBy={pref.groupBy}
          showCompleted={pref.showCompleted}
          showOverdueSection={nav.kind === 'today' || nav.kind === 'upcoming'}
          showProjectBadge={nav.kind !== 'project'}
          defaultDueDate={nav.kind === 'today' ? todayStr : null}
          defaultLabelId={activeLabel?.id ?? null}
          focusedTaskId={focusedTaskId}
        />
      </div>
    );
  };

  return (
    <div className="app-shell">
      <a href="#main-content" className="skip-link">
        Saltar al contenido principal
      </a>
      <Sidebar
        collapsed={sidebarCollapsed}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        onCollapseDesktop={() => setSidebarCollapsed(true)}
        onOpenProjectModal={(parentId, editing) =>
          setProjectModalState({ open: true, parentId: parentId ?? null, editing: editing ?? null })
        }
      />

      <main id="main-content" tabIndex={-1} className="main-area">
        <PwaStatusBanners />
        {cloudError && (
          <div
            role="alert"
            className="alert-banner danger"
            style={{
              margin: '8px 16px 0',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              flexWrap: 'wrap',
            }}
          >
            <span>{cloudError}</span>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setCloudModalOpen(true)}
              >
                Ver detalles
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={clearCloudError}
              >
                Descartar
              </button>
            </div>
          </div>
        )}

        <header className={`topbar ${isScrolled ? 'scrolled' : ''}`}>
          <div className="topbar-left">
            <button
              type="button"
              className="icon-btn"
              aria-label="Abrir menú lateral"
              aria-expanded={!sidebarCollapsed || mobileMenuOpen}
              onClick={() => {
                if (window.innerWidth <= 860) setMobileMenuOpen((v) => !v);
                else setSidebarCollapsed((v) => !v);
              }}
            >
              <PanelLeft size={18} />
            </button>
            <span className="topbar-title-compact">{compactTitle}</span>
          </div>

          <div className="topbar-right">
            {isTaskListView && (
              <>
                <button
                  type="button"
                  className={`btn btn-sm ${selectionMode ? 'btn-secondary' : 'btn-ghost'}`}
                  aria-pressed={selectionMode}
                  aria-label="Seleccionar varias tareas"
                  title="Seleccionar varias tareas"
                  onClick={() => setSelectionMode((v) => !v)}
                >
                  <CheckSquare size={15} aria-hidden="true" />
                  <span>{selectionMode ? 'Listo' : 'Seleccionar'}</span>
                </button>
                <ViewDisplayMenu
                  pref={pref}
                  onChange={(patch) => updateViewPref(viewKey, patch)}
                />
              </>
            )}
            {!cloudUser && (
              <button
                type="button"
                id="btn-topbar-google-signin"
                className="btn btn-secondary btn-sm"
                style={{ whiteSpace: 'nowrap' }}
                onClick={() => setCloudModalOpen(true)}
              >
                Iniciar sesión
              </button>
            )}
            <button
              type="button"
              id="btn-topbar-add"
              className="btn btn-primary btn-sm"
              onClick={() =>
                openQuickAdd(
                  activeProject
                    ? { projectId: activeProject.id }
                    : nav.kind === 'today'
                      ? { dueDate: todayStr }
                      : undefined
                )
              }
            >
              <Plus size={15} strokeWidth={2.5} aria-hidden="true" />
              Añadir tarea
            </button>
          </div>
        </header>

        <div
          ref={scrollRef}
          className={`view-scroll ${isFullBleed ? 'full-bleed' : ''}`}
          onScroll={(e) => {
            const scrolled = e.currentTarget.scrollTop > 12;
            if (scrolled !== isScrolled) setIsScrolled(scrolled);
          }}
        >
          {renderMainContent()}
        </div>
      </main>

      {/* Navegación inferior móvil + FAB único */}
      <nav className="mobile-tabbar" aria-label="Navegación rápida móvil">
        <button
          type="button"
          className={`mobile-tab-btn ${nav.kind === 'today' ? 'active' : ''}`}
          aria-current={nav.kind === 'today' ? 'page' : undefined}
          onClick={() => setNav({ kind: 'today' })}
        >
          <Calendar size={19} aria-hidden="true" />
          <span>Hoy</span>
        </button>
        <button
          type="button"
          className={`mobile-tab-btn ${nav.kind === 'upcoming' ? 'active' : ''}`}
          aria-current={nav.kind === 'upcoming' ? 'page' : undefined}
          onClick={() => setNav({ kind: 'upcoming' })}
        >
          <CalendarDays size={19} aria-hidden="true" />
          <span>Próximo</span>
        </button>
        <button
          type="button"
          className={`mobile-tab-btn ${nav.kind === 'inbox' ? 'active' : ''}`}
          aria-current={nav.kind === 'inbox' ? 'page' : undefined}
          onClick={() => setNav({ kind: 'inbox' })}
        >
          <Inbox size={19} aria-hidden="true" />
          <span>Buzón</span>
        </button>
        <button
          type="button"
          className={`mobile-tab-btn ${nav.kind === 'filters-hub' || nav.kind === 'filter' || nav.kind === 'label' ? 'active' : ''}`}
          aria-current={
            nav.kind === 'filters-hub' || nav.kind === 'filter' || nav.kind === 'label'
              ? 'page'
              : undefined
          }
          onClick={() => setNav({ kind: 'filters-hub' })}
        >
          <FolderKanban size={19} aria-hidden="true" />
          <span>Filtros</span>
        </button>
      </nav>

      <button
        type="button"
        className="mobile-fab"
        aria-label="Añadir tarea nueva"
        onClick={() =>
          openQuickAdd(
            activeProject
              ? { projectId: activeProject.id }
              : nav.kind === 'today'
                ? { dueDate: todayStr }
                : undefined
          )
        }
      >
        <Plus size={24} strokeWidth={2.5} aria-hidden="true" />
      </button>

      {/* Capas globales */}
      <QuickAddModal />
      {drawerLoaded && (
        <Suspense fallback={null}>
          <TaskDetailDrawer />
        </Suspense>
      )}
      <SearchModal />
      <ProjectModal
        open={projectModalState.open}
        initialParentId={projectModalState.parentId}
        editingProject={projectModalState.editing}
        onClose={() => setProjectModalState({ open: false })}
      />
      <FilterModal
        open={Boolean(editingFilterModal)}
        editingFilter={editingFilterModal}
        onClose={() => setEditingFilterModal(null)}
      />
      <CloudAuthModal />
      <SettingsModal />
      <PwaInstallModal />
      <BatchActionBar />
      <ConfirmDialog />
      <UndoToast />
    </div>
  );
};

export function App() {
  return (
    <MotionConfig reducedMotion="user">
      <AppProvider>
        <WorkspaceShell />
      </AppProvider>
    </MotionConfig>
  );
}

export default App;
