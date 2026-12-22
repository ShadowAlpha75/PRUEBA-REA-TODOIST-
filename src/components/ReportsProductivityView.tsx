import React, { useMemo, useState } from 'react';
import {
  Activity,
  Award,
  BarChart3,
  Download,
  Flame,
  HardDrive,
  TreePalm,
  TrendingUp,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  KARMA_LEVELS,
  PeriodBarData,
  computeProductivityStats,
  getKarmaLevelInfo,
} from '../lib/karmaEngine';
import {
  buildGoogleSheetsCsv,
  downloadTextFile,
  exportActivityMarkdown,
  exportToGoogleSheetsInDrive,
  getActivityEventLabel,
} from '../services/googleDrive';
import { ActivityEventType } from '../types/models';

type ReportsTab = 'productivity' | 'karma' | 'activity';
type ActivityPreset = 'all' | 'my_completed' | 'favorites' | 'recent_added' | 'recent_completed';

const DAY_LABELS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

const StackedBarChart: React.FC<{ bars: PeriodBarData[]; goal: number }> = ({ bars, goal }) => {
  const maxVal = Math.max(goal + 1, ...bars.map((b) => b.total), 4);
  const chartHeight = 170;
  const barWidth = 34;
  const gap = 22;
  const width = bars.length * (barWidth + gap) + 48;
  const goalY = goal > 0 ? chartHeight - (goal / maxVal) * (chartHeight - 16) : null;

  return (
    <div style={{ overflowX: 'auto' }}>
      <svg width={width} height={chartHeight + 34} viewBox={`0 0 ${width} ${chartHeight + 34}`}>
        {goalY !== null && (
          <g>
            <line
              x1={26}
              x2={width - 8}
              y1={goalY}
              y2={goalY}
              stroke="var(--text-tertiary)"
              strokeDasharray="4 4"
              strokeWidth={1.2}
            />
            <text
              x={4}
              y={goalY + 4}
              fontSize="10"
              fill="var(--text-tertiary)"
              style={{ fontVariantNumeric: 'tabular-nums' }}
            >
              {goal}
            </text>
          </g>
        )}

        {bars.map((bar, idx) => {
          const x = 34 + idx * (barWidth + gap);
          let currentY = chartHeight;
          return (
            <g key={bar.key}>
              {bar.total === 0 ? (
                <rect
                  x={x}
                  y={chartHeight - 3}
                  width={barWidth}
                  height={3}
                  rx={2}
                  fill="var(--border-strong)"
                />
              ) : (
                bar.segments.map((seg, sIdx) => {
                  const segH = (seg.count / maxVal) * (chartHeight - 16);
                  currentY -= segH;
                  return (
                    <rect
                      key={`${bar.key}-${seg.projectId}`}
                      x={x}
                      y={currentY}
                      width={barWidth}
                      height={Math.max(2, segH)}
                      rx={sIdx === bar.segments.length - 1 ? 4 : 0}
                      fill={seg.color}
                    >
                      <title>{`${seg.projectName}: ${seg.count}`}</title>
                    </rect>
                  );
                })
              )}
              <text
                x={x + barWidth / 2}
                y={Math.max(12, currentY - 6)}
                textAnchor="middle"
                fontSize="11"
                fontWeight="600"
                fill="var(--text-secondary)"
              >
                {bar.total}
              </text>
              <text
                x={x + barWidth / 2}
                y={chartHeight + 18}
                textAnchor="middle"
                fontSize="11.5"
                fontWeight={bar.isTodayOrCurrent ? '700' : '500'}
                fill={bar.isTodayOrCurrent ? 'var(--accent-text)' : 'var(--text-secondary)'}
              >
                {bar.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};

interface ReportsProductivityViewProps {
  initialTab?: ReportsTab;
}

export const ReportsProductivityView: React.FC<ReportsProductivityViewProps> = ({
  initialTab = 'productivity',
}) => {
  const { data, updateSettings, driveToken, pushToast } = useApp();
  const [tab, setTab] = useState<ReportsTab>(initialTab);
  const [periodView, setPeriodView] = useState<'daily' | 'weekly'>('daily');

  // Filtros de reportes de actividad
  const [preset, setPreset] = useState<ActivityPreset>('all');
  const [projectFilter, setProjectFilter] = useState<string>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | ActivityEventType>('all');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');

  const stats = useMemo(() => computeProductivityStats(data), [data]);
  const karmaInfo = useMemo(
    () => getKarmaLevelInfo(data.settings.karmaPoints),
    [data.settings.karmaPoints]
  );

  const favProjectIds = useMemo(
    () => new Set(data.projects.filter((p) => p.isFavorite).map((p) => p.id)),
    [data.projects]
  );

  const filteredEvents = useMemo(() => {
    return data.activity.filter((ev) => {
      if (preset === 'my_completed' && ev.type !== 'task_completed') return false;
      if (preset === 'recent_completed' && ev.type !== 'task_completed') return false;
      if (preset === 'recent_added' && ev.type !== 'task_added') return false;
      if (preset === 'favorites' && !favProjectIds.has(ev.projectId)) return false;

      if (projectFilter !== 'all' && ev.projectId !== projectFilter) return false;
      if (typeFilter !== 'all' && ev.type !== typeFilter) return false;

      const evDate = ev.timestamp.slice(0, 10);
      if (dateFrom && evDate < dateFrom) return false;
      if (dateTo && evDate > dateTo) return false;
      return true;
    });
  }, [data.activity, preset, favProjectIds, projectFilter, typeFilter, dateFrom, dateTo]);

  const presetLabels: Record<ActivityPreset, string> = {
    all: 'Toda la actividad',
    my_completed: 'Mis tareas completadas',
    favorites: 'Mis favoritos',
    recent_added: 'Añadidas recientemente',
    recent_completed: 'Completadas recientemente',
  };

  const handleExportMd = () => {
    const md = exportActivityMarkdown(filteredEvents, presetLabels[preset]);
    downloadTextFile(`tasks-done-reporte-${new Date().toISOString().slice(0, 10)}.md`, md, 'text/markdown;charset=utf-8');
    pushToast('Reporte exportado en formato Markdown (.md)');
  };

  const handleExportCsv = async (toDrive = false) => {
    const completed = data.tasks.filter((t) => t.completed);
    const csv = buildGoogleSheetsCsv(completed, data, [
      'title',
      'project',
      'priority',
      'dueDate',
      'labels',
      'status',
      'completedAt',
    ]);
    if (toDrive && driveToken) {
      try {
        await exportToGoogleSheetsInDrive(
          driveToken,
          `Tasks Done — Completadas ${new Date().toISOString().slice(0, 10)}`,
          csv
        );
        pushToast('Reporte guardado como Google Sheets en tu Drive');
      } catch (err) {
        pushToast(err instanceof Error ? err.message : 'Error al subir reporte a Drive');
      }
      return;
    }
    downloadTextFile(`tasks-done-completadas-${new Date().toISOString().slice(0, 10)}.csv`, csv, 'text/csv;charset=utf-8');
    pushToast('CSV descargado (compatible con Google Sheets y Excel)');
  };

  const toggleDayOff = (dow: number) => {
    const exists = data.settings.daysOff.includes(dow);
    const next = exists
      ? data.settings.daysOff.filter((d) => d !== dow)
      : [...data.settings.daysOff, dow];
    updateSettings({ daysOff: next });
  };

  // Gráfico lineal tendencia Karma
  const renderKarmaLine = () => {
    const pts = stats.karmaTrend;
    const minP = Math.min(...pts.map((p) => p.points)) - 20;
    const maxP = Math.max(...pts.map((p) => p.points)) + 20;
    const span = Math.max(10, maxP - minP);
    const w = 520;
    const h = 150;
    const stepX = (w - 60) / Math.max(1, pts.length - 1);
    const coords = pts.map((p, i) => ({
      x: 34 + i * stepX,
      y: h - 22 - ((p.points - minP) / span) * (h - 40),
      p,
    }));
    const poly = coords.map((c) => `${c.x},${c.y}`).join(' ');

    return (
      <div style={{ overflowX: 'auto' }}>
        <svg width={w} height={h + 12} viewBox={`0 0 ${w} ${h + 12}`}>
          <polyline
            fill="none"
            stroke={karmaInfo.current.color}
            strokeWidth="2.5"
            strokeLinejoin="round"
            points={poly}
          />
          {coords.map((c) => (
            <g key={c.p.date}>
              <circle cx={c.x} cy={c.y} r={4.5} fill={karmaInfo.current.color} />
              <text x={c.x} y={c.y - 10} textAnchor="middle" fontSize="10.5" fontWeight="600" fill="var(--text-secondary)">
                {c.p.points}
              </text>
              <text x={c.x} y={h + 4} textAnchor="middle" fontSize="10.5" fill="var(--text-tertiary)">
                {c.p.date.slice(5)}
              </text>
            </g>
          ))}
        </svg>
      </div>
    );
  };

  return (
    <div className="view-container wide">
      <div className="view-header">
        <div>
          <h1 className="view-title">Productividad, Karma y Reportes</h1>
          <p className="view-subtitle">
            Total histórico: <strong className="tabular-nums">{stats.totalCompleted}</strong> tareas completadas
            · En Tasks Done desde {new Date(data.settings.joinedAt).toLocaleDateString('es-ES')}
          </p>
        </div>
      </div>

      <div className="tabs-bar" role="tablist">
        <button
          type="button"
          className={`tab-btn ${tab === 'productivity' ? 'active' : ''}`}
          onClick={() => setTab('productivity')}
        >
          <BarChart3 size={15} /> Productividad
        </button>
        <button
          type="button"
          className={`tab-btn ${tab === 'karma' ? 'active' : ''}`}
          onClick={() => setTab('karma')}
        >
          <Award size={15} /> Karma ({data.settings.karmaPoints})
        </button>
        <button
          type="button"
          className={`tab-btn ${tab === 'activity' ? 'active' : ''}`}
          onClick={() => setTab('activity')}
        >
          <Activity size={15} /> Reportes de actividad
        </button>
      </div>

      {/* Pestaña PRODUCTIVIDAD */}
      {tab === 'productivity' && (
        <div>
          <div className="stats-row">
            <div className="stat-box">
              <div className="stat-label">Completadas hoy</div>
              <div className="stat-value" style={{ color: stats.dailyGoalMet ? 'var(--success)' : 'var(--text-primary)' }}>
                {stats.completedToday} / {stats.dailyGoal || '∞'}
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>
                {stats.dailyGoalMet ? 'Meta diaria cumplida' : 'Sigue sumando para tu racha'}
              </div>
            </div>
            <div className="stat-box">
              <div className="stat-label">Esta semana</div>
              <div className="stat-value">
                {stats.completedThisWeek} / {stats.weeklyGoal || '∞'}
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>
                {stats.weeklyGoalMet ? 'Meta semanal alcanzada' : 'Progreso semanal en curso'}
              </div>
            </div>
            <div className="stat-box">
              <div className="stat-label" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <Flame size={13} color="#EB8909" /> Racha diaria
              </div>
              <div className="stat-value">{stats.currentDailyStreak} d</div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>
                Récord histórico: {stats.longestDailyStreak} días
              </div>
            </div>
            <div className="stat-box">
              <div className="stat-label">Racha semanal</div>
              <div className="stat-value">{stats.currentWeeklyStreak} s</div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>
                Récord histórico: {stats.longestWeeklyStreak} semanas
              </div>
            </div>
          </div>

          <div className="panel-card">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
              <div>
                <h2 style={{ margin: 0, fontSize: 15 }}>
                  {periodView === 'daily'
                    ? 'Tareas completadas en los últimos 7 días'
                    : 'Tareas completadas en las últimas 4 semanas'}
                </h2>
                <p style={{ margin: '2px 0 0', fontSize: 12, color: 'var(--text-secondary)' }}>
                  Los colores representan cada proyecto; la línea punteada marca tu meta.
                </p>
              </div>
              <div className="segmented">
                <button
                  type="button"
                  className={periodView === 'daily' ? 'active' : ''}
                  onClick={() => setPeriodView('daily')}
                >
                  Diario (7d)
                </button>
                <button
                  type="button"
                  className={periodView === 'weekly' ? 'active' : ''}
                  onClick={() => setPeriodView('weekly')}
                >
                  Semanal (4s)
                </button>
              </div>
            </div>

            <StackedBarChart
              bars={periodView === 'daily' ? stats.last7Days : stats.last4Weeks}
              goal={periodView === 'daily' ? stats.dailyGoal : stats.weeklyGoal}
            />

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--border-subtle)' }}>
              {data.projects
                .filter((p) => !p.archived)
                .map((p) => (
                  <span key={p.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--text-secondary)' }}>
                    <span className="project-dot" style={{ background: p.color }} />
                    {p.name}
                  </span>
                ))}
            </div>
          </div>
        </div>
      )}

      {/* Pestaña KARMA */}
      {tab === 'karma' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16 }}>
          <div className="panel-card">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
              <div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Nivel actual</div>
                <h2 style={{ margin: '2px 0 0', fontSize: 22, color: karmaInfo.current.color }}>
                  {karmaInfo.current.level}
                </h2>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div className="stat-value" style={{ fontSize: 26 }}>
                  {data.settings.karmaPoints}
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--text-tertiary)' }}>puntos Karma</div>
              </div>
            </div>

            <div style={{ height: 8, background: 'var(--bg-surface-muted)', borderRadius: 999, overflow: 'hidden', marginBottom: 8 }}>
              <div
                style={{
                  height: '100%',
                  width: `${karmaInfo.progressPercent}%`,
                  background: karmaInfo.current.color,
                  transition: 'width 260ms ease',
                }}
              />
            </div>
            <p style={{ fontSize: 12.5, color: 'var(--text-secondary)', margin: '0 0 16px' }}>
              {karmaInfo.next
                ? `Te faltan ${karmaInfo.pointsToNext} puntos para alcanzar ${karmaInfo.next.level}.`
                : '¡Has alcanzado el nivel máximo (Iluminado)!'}
            </p>

            {stats.overduePenaltyCount > 0 && (
              <div className="alert-banner warning" style={{ marginBottom: 14 }}>
                Tienes {stats.overduePenaltyCount} tarea(s) con 5 o más días de retraso. Reprográmalas o complétalas para evitar penalizaciones de Karma.
              </div>
            )}

            <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 8, display: 'flex', alignItems: 'center', gap: 5 }}>
              <TrendingUp size={14} /> Tendencia de los últimos 7 días
            </div>
            {renderKarmaLine()}
          </div>

          <div className="panel-card">
            <h2 style={{ margin: '0 0 14px', fontSize: 15 }}>Ajustes de Productividad y Karma</h2>

            <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14, cursor: 'pointer' }}>
              <span style={{ fontWeight: 600, fontSize: 13 }}>Activar sistema Karma</span>
              <input
                type="checkbox"
                checked={data.settings.karmaEnabled}
                onChange={(e) => updateSettings({ karmaEnabled: e.target.checked })}
              />
            </label>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div className="field">
                <label>Meta diaria (0 = desactivar)</label>
                <input
                  type="number"
                  min={0}
                  max={50}
                  className="input"
                  value={data.settings.dailyGoal}
                  onChange={(e) => updateSettings({ dailyGoal: Math.max(0, Number(e.target.value)) })}
                />
              </div>
              <div className="field">
                <label>Meta semanal (0 = desactivar)</label>
                <input
                  type="number"
                  min={0}
                  max={250}
                  className="input"
                  value={data.settings.weeklyGoal}
                  onChange={(e) => updateSettings({ weeklyGoal: Math.max(0, Number(e.target.value)) })}
                />
              </div>
            </div>

            <div className="field">
              <label>Días de descanso (protegen tus rachas)</label>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {DAY_LABELS.map((lbl, dow) => {
                  const active = data.settings.daysOff.includes(dow);
                  return (
                    <button
                      key={lbl}
                      type="button"
                      className={`chip ${active ? 'accent' : ''}`}
                      style={{ cursor: 'pointer', padding: '5px 10px' }}
                      onClick={() => toggleDayOff(dow)}
                    >
                      {lbl}
                    </button>
                  );
                })}
              </div>
            </div>

            <label className="alert-banner info" style={{ cursor: 'pointer', justifyContent: 'space-between', marginBottom: 14 }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
                <TreePalm size={16} /> Modo vacaciones (pausa Karma y rachas)
              </span>
              <input
                type="checkbox"
                checked={data.settings.vacationMode}
                onChange={(e) => updateSettings({ vacationMode: e.target.checked })}
              />
            </label>

            <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 6 }}>
              Tabla de niveles Karma
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4, fontSize: 12 }}>
              {KARMA_LEVELS.map((lv) => (
                <div
                  key={lv.level}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    padding: '4px 8px',
                    borderRadius: 5,
                    background:
                      lv.level === karmaInfo.current.level ? 'var(--accent-soft)' : 'var(--bg-surface-muted)',
                  }}
                >
                  <span style={{ color: lv.color, fontWeight: 600 }}>{lv.level}</span>
                  <span className="tabular-nums" style={{ color: 'var(--text-tertiary)' }}>
                    {lv.minPoints}+
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Pestaña REPORTES DE ACTIVIDAD */}
      {tab === 'activity' && (
        <div className="panel-card">
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 14 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <select
                className="select"
                style={{ width: 200 }}
                aria-label="Preset de reporte"
                value={preset}
                onChange={(e) => setPreset(e.target.value as ActivityPreset)}
              >
                <option value="all">Toda la actividad</option>
                <option value="my_completed">Mis tareas completadas</option>
                <option value="favorites">Mis favoritos</option>
                <option value="recent_added">Añadidas recientemente</option>
                <option value="recent_completed">Completadas recientemente</option>
              </select>

              <select
                className="select"
                style={{ width: 170 }}
                aria-label="Filtrar por proyecto"
                value={projectFilter}
                onChange={(e) => setProjectFilter(e.target.value)}
              >
                <option value="all">Todos los proyectos</option>
                {data.projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>

              <select
                className="select"
                style={{ width: 170 }}
                aria-label="Filtrar por tipo de evento"
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value as 'all' | ActivityEventType)}
              >
                <option value="all">Todos los eventos</option>
                <option value="task_added">Tareas añadidas</option>
                <option value="task_edited">Tareas editadas</option>
                <option value="task_completed">Tareas completadas</option>
                <option value="task_uncompleted">Tareas reabiertas</option>
                <option value="task_deleted">Tareas eliminadas</option>
                <option value="comment_added">Comentarios añadidos</option>
              </select>

              <input
                type="date"
                className="input"
                style={{ width: 145 }}
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                aria-label="Desde fecha"
              />
              <input
                type="date"
                className="input"
                style={{ width: 145 }}
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                aria-label="Hasta fecha"
              />
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              <button type="button" id="btn-export-markdown" className="btn btn-secondary btn-sm" onClick={handleExportMd}>
                <Download size={14} /> Exportar Markdown
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleExportCsv(false)}>
                <Download size={14} /> CSV (Sheets)
              </button>
              {driveToken && (
                <button type="button" className="btn btn-primary btn-sm" onClick={() => void handleExportCsv(true)}>
                  <HardDrive size={14} /> Guardar en Drive
                </button>
              )}
            </div>
          </div>

          <div style={{ fontSize: 12, color: 'var(--text-tertiary)', marginBottom: 10 }}>
            Mostrando {filteredEvents.length} evento(s) · Registro de solo lectura
          </div>

          {filteredEvents.length === 0 ? (
            <p style={{ color: 'var(--text-secondary)', fontSize: 13 }}>
              No hay eventos que coincidan con estos filtros.
            </p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              {filteredEvents.map((ev) => (
                <div
                  key={ev.id}
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    justifyContent: 'space-between',
                    gap: 12,
                    padding: '10px 4px',
                    borderBottom: '1px solid var(--border-subtle)',
                  }}
                >
                  <div>
                    <div style={{ fontSize: 13.5 }}>
                      <span className="chip" style={{ marginRight: 8, fontSize: 11 }}>
                        {getActivityEventLabel(ev.type)}
                      </span>
                      <strong>{ev.taskTitle}</strong>
                    </div>
                    {ev.details && (
                      <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 3 }}>
                        {ev.details}
                      </div>
                    )}
                  </div>
                  <div style={{ textAlign: 'right', flexShrink: 0, fontSize: 11.5, color: 'var(--text-tertiary)' }}>
                    <div>{ev.projectName}</div>
                    <div className="tabular-nums">{new Date(ev.timestamp).toLocaleString('es-ES')}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
