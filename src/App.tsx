import React, { useEffect, useMemo, useState } from 'react';
import { Pencil, Filter, Hash, PanelLeft, Plus, Star, Tag, Trash2 } from 'lucide-react';
import { AppProvider, useApp } from './context/AppContext';
import { getTodayStr, formatLongDateES } from './lib/dateUtils';
import { evaluateFilterQuery } from './lib/filterEngine';
import { sortTasks } from './lib/taskUtils';
import { Project, ViewPreference } from './types/models';
import { Sidebar } from './components/Sidebar';
import { ListView } from './components/ListView';
import { BoardView } from './components/BoardView';
import { CalendarView } from './components/CalendarView';
import { ViewDisplayMenu } from './components/ViewDisplayMenu';
import { QuickAddModal } from './components/QuickAddModal';
import { TaskDetailDrawer } from './components/TaskDetailDrawer';
import { SearchModal } from './components/SearchModal';
import { ProjectModal } from './components/ProjectModal';
import { FiltersLabelsView } from './components/FiltersLabelsView';
import { ReportsProductivityView } from './components/ReportsProductivityView';
import { DriveSyncView } from './components/DriveSyncView';
import { CloudAuthModal } from './components/CloudAuthModal';
import { SettingsModal } from './components/SettingsModal';
import { UndoToast } from './components/UndoToast';
import { TaskRow } from './components/TaskRow';

const WorkspaceShell: React.FC = () => {
  const {
    data,
    nav,
    setNav,
    openQuickAdd,
    closeQuickAdd,
    setSearchOpen,
    setSelectedTaskId,
    setCloudModalOpen,
    setSettingsModalOpen,
    getViewPref,
    updateViewPref,
    updateProject,
    deleteProject,
  } = useApp();

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [projectModalState, setProjectModalState] = useState<{
    open: boolean;
    parentId?: string | null;
    editing?: Project | null;
  }>({ open: false });

  // Atajos globales: Q (Añadir rápido), Ctrl/Cmd+K (Buscar), Escape (Cerrar)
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

      if (e.key === 'Escape') {
        closeQuickAdd();
        setSearchOpen(false);
        setSelectedTaskId(null);
        setCloudModalOpen(false);
        setSettingsModalOpen(false);
        setProjectModalState({ open: false });
        return;
      }

      if (!inInput && !e.metaKey && !e.ctrlKey && !e.altKey && e.key.toLowerCase() === 'q') {
        e.preventDefault();
        openQuickAdd();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [closeQuickAdd, openQuickAdd, setCloudModalOpen, setSearchOpen, setSelectedTaskId, setSettingsModalOpen]);

  const todayStr = getTodayStr();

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
      return data.tasks.filter((t) => {
        if (t.completed) {
          return t.completedAt && getTodayStr(new Date(t.completedAt)) === todayStr;
        }
        return Boolean(t.dueDate && t.dueDate <= todayStr);
      });
    }
    if (nav.kind === 'upcoming') {
      return data.tasks.filter((t) => t.dueDate !== null);
    }
    if (nav.kind === 'project') {
      return data.tasks.filter((t) => t.projectId === nav.projectId);
    }
    if (nav.kind === 'label') {
      return data.tasks.filter((t) => t.labelIds.includes(nav.labelId));
    }
    return [];
  }, [data.tasks, nav, todayStr]);

  const filterSegments = useMemo(() => {
    if (!activeFilter) return [];
    return evaluateFilterQuery(activeFilter.query, data, new Date(), pref.showCompleted);
  }, [activeFilter, data, pref.showCompleted]);

  const isFullBleed =
    isTaskListView && (pref.viewLayout === 'board' || pref.viewLayout === 'calendar');

  const renderMainContent = () => {
    if (nav.kind === 'filters-hub') {
      return <FiltersLabelsView />;
    }
    if (nav.kind === 'reports') {
      return <ReportsProductivityView initialTab={nav.tab ?? 'productivity'} />;
    }
    if (nav.kind === 'drive') {
      return <DriveSyncView />;
    }

    // Vista de filtro (soporta múltiples listas separadas por ',')
    if (nav.kind === 'filter' && activeFilter) {
      if (filterSegments.length > 1 && pref.viewLayout === 'list') {
        return (
          <div className="view-container">
            <div className="view-header">
              <div>
                <h1 className="view-title">
                  <Filter size={22} color={activeFilter.color} />
                  {activeFilter.name}
                </h1>
                <p className="view-subtitle">
                  {activeFilter.description || (
                    <code>{activeFilter.query}</code>
                  )}
                </p>
              </div>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setNav({ kind: 'filters-hub' })}
              >
                Gestionar filtros
              </button>
            </div>
            {filterSegments.map((seg) => (
              <div key={seg.querySegment} className="task-section">
                <div className="task-section-header">
                  <span className="task-section-title-btn">
                    {seg.title}{' '}
                    <span className="section-count">{seg.tasks.length}</span>
                  </span>
                </div>
                {seg.tasks.length === 0 ? (
                  <p style={{ fontSize: 12.5, color: 'var(--text-tertiary)', padding: '6px 0' }}>
                    Sin tareas en esta lista.
                  </p>
                ) : (
                  sortTasks(seg.tasks, pref.sortBy).map((t) => (
                    <TaskRow key={`${seg.querySegment}-${t.id}`} task={t} />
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
          <BoardView
            tasks={combined}
            sortBy={pref.sortBy}
            groupBy={pref.groupBy}
            showCompleted={pref.showCompleted}
          />
        );
      }
      if (pref.viewLayout === 'calendar') {
        return <CalendarView tasks={combined} showCompleted={pref.showCompleted} />;
      }
      return (
        <div className="view-container">
          <div className="view-header">
            <div>
              <h1 className="view-title">
                <Filter size={22} color={activeFilter.color} />
                {activeFilter.name}
              </h1>
              <p className="view-subtitle">
                {activeFilter.description || activeFilter.query}
              </p>
            </div>
          </div>
          <ListView
            tasks={combined}
            sortBy={pref.sortBy}
            groupBy={pref.groupBy}
            showCompleted={pref.showCompleted}
          />
        </div>
      );
    }

    // Cabecera para Buzón / Hoy / Próximo / Proyecto / Etiqueta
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
          <Hash size={22} color={activeProject.color} />
          {activeProject.name}
        </>
      );
      headerSubtitle = `${data.tasks.filter((t) => !t.completed && t.parentId === null && t.projectId === activeProject.id).length} tarea(s) pendientes`;
    } else if (nav.kind === 'label' && activeLabel) {
      headerTitle = (
        <>
          <Tag size={22} color={activeLabel.color} />@{activeLabel.name}
        </>
      );
    }

    if (pref.viewLayout === 'board') {
      return (
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
          <div style={{ padding: '6px 24px 8px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div>
              <h1 className="view-title" style={{ fontSize: 21 }}>{headerTitle}</h1>
              {headerSubtitle && <p className="view-subtitle">{headerSubtitle}</p>}
            </div>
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
        <CalendarView
          tasks={viewTasks}
          initialMode={nav.kind === 'today' ? 'day' : 'week'}
          showCompleted={pref.showCompleted}
          projectIdDefault={activeProject?.id}
        />
      );
    }

    return (
      <div className="view-container">
        <div className="view-header">
          <div>
            <h1 className="view-title">{headerTitle}</h1>
            {headerSubtitle && <p className="view-subtitle">{headerSubtitle}</p>}
          </div>
          {activeProject && !activeProject.isInbox && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <button
                type="button"
                className="icon-btn sm"
                title="Favorito"
                onClick={() =>
                  updateProject(activeProject.id, { isFavorite: !activeProject.isFavorite })
                }
              >
                <Star
                  size={15}
                  color={activeProject.isFavorite ? '#EB8909' : 'var(--text-tertiary)'}
                  fill={activeProject.isFavorite ? '#EB8909' : 'none'}
                />
              </button>
              <button
                type="button"
                className="icon-btn sm"
                title="Editar proyecto"
                onClick={() => setProjectModalState({ open: true, editing: activeProject })}
              >
                <Pencil size={15} />
              </button>
              <button
                type="button"
                className="icon-btn sm"
                title="Eliminar proyecto"
                onClick={() => deleteProject(activeProject.id)}
              >
                <Trash2 size={15} />
              </button>
            </div>
          )}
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
        />
      </div>
    );
  };

  return (
    <div className="app-shell">
      <Sidebar
        collapsed={sidebarCollapsed}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        onCollapseDesktop={() => setSidebarCollapsed(true)}
        onOpenProjectModal={(parentId, editing) =>
          setProjectModalState({ open: true, parentId: parentId ?? null, editing: editing ?? null })
        }
      />

      <main className="main-area">
        <header className="topbar">
          <div className="topbar-left">
            {(sidebarCollapsed || typeof window !== 'undefined') && (
              <button
                type="button"
                className="icon-btn"
                aria-label="Abrir menú lateral"
                onClick={() => {
                  if (window.innerWidth <= 860) setMobileMenuOpen((v) => !v);
                  else setSidebarCollapsed((v) => !v);
                }}
              >
                <PanelLeft size={18} />
              </button>
            )}
          </div>

          <div className="topbar-right">
            {isTaskListView && (
              <ViewDisplayMenu
                pref={pref}
                onChange={(patch) => updateViewPref(viewKey, patch)}
              />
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
              <Plus size={14} strokeWidth={2.5} />
              Añadir tarea
            </button>
          </div>
        </header>

        <div className={`view-scroll ${isFullBleed ? 'full-bleed' : ''}`}>
          {renderMainContent()}
        </div>
      </main>

      {/* Modales y Drawers globales */}
      <QuickAddModal />
      <TaskDetailDrawer />
      <SearchModal />
      <ProjectModal
        open={projectModalState.open}
        initialParentId={projectModalState.parentId}
        editingProject={projectModalState.editing}
        onClose={() => setProjectModalState({ open: false })}
      />
      <CloudAuthModal />
      <SettingsModal />
      <UndoToast />
    </div>
  );
};

export function App() {
  return (
    <AppProvider>
      <WorkspaceShell />
    </AppProvider>
  );
}

export default App;
