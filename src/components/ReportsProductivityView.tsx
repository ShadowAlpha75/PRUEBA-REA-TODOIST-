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
import { addDays, getTodayStr, toLocalDateFromIso } from '../lib/dateUtils';
import {
  KARMA_LEVELS,
  clampGoal,
  computeProductivityStats,
  getKarmaLevelColor,
  getKarmaLevelInfo,
} from '../lib/karmaEngine';
import type { PeriodBarData } from '../lib/karmaEngine';
import {
  downloadTextFile,
  escapeCsvCell,
  exportActivityMarkdown,
  exportToGoogleSheetsInDrive,
  getActivityEventLabel,
} from '../services/googleDrive';
import { getReadableAccentColor } from '../types/models';
import type { ActivityEvent, ActivityEventType } from '../types/models';

type ReportsTab = 'productivity' | 'karma' | 'activity';
type ActivityPreset = 'all' | 'my_completed' | 'favorites' | 'recent_added' | 'recent_completed';

const REPORTS_TABS: ReportsTab[] = ['productivity', 'karma', 'activity'];
const DAY_LABELS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

const StackedBarChart: React.FC<{
  bars: PeriodBarData[];
  goal: number;
  resolvedTheme: 'light' | 'dark';
}> = ({ bars, goal, resolvedTheme }) => {
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const maxVal = Math.max(goal + 1, ...bars.map((b) => b.total), 4);
  const chartHeight = 176;
  const barWidth = 40;
  const gap = 22;
  const width = bars.length * (barWidth + gap) + 52;
  const goalY = goal > 0 ? chartHeight - (goal / maxVal) * (chartHeight - 18) : null;
  const activeBar = bars.find((b) => b.key === selectedKey) ?? null;

  return (
    <div className="chart-fluid">
      <svg viewBox={`0 0 ${width} ${chartHeight + 36}`} role="img" aria-label="Gráfico de tareas completadas">
        {goalY !== null && (
          <g>
            <line
              x1={28}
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
              fontSize="12"
              fill="var(--text-tertiary)"
              style={{ fontVariantNumeric: 'tabular-nums' }}
            >
              {goal}
            </text>
          </g>
        )}

        {bars.map((bar, idx) => {
          const x = 36 + idx * (barWidth + gap);
          let currentY = chartHeight;
          const isSelected = selectedKey === bar.key;
          const toggleBar = () => setSelectedKey(isSelected ? null : bar.key);
          return (
            <g
              key={bar.key}
              role="button"
              tabIndex={0}
              aria-label={`${bar.label}: ${bar.total} completadas`}
              aria-pressed={isSelected}
              style={{ cursor: 'pointer' }}
              onClick={toggleBar}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  toggleBar();
                }
              }}
            >
              {bar.total === 0 ? (
                <rect
                  x={x}
                  y={chartHeight - 4}
                  width={barWidth}
                  height={4}
                  rx={2}
                  fill="var(--border-strong)"
                />
              ) : (
                bar.segments.map((seg, sIdx) => {
                  const segH = (seg.count / maxVal) * (chartHeight - 18);
                  currentY -= segH;
                  return (
                    <rect
                      key={`${bar.key}-${seg.projectId}`}
                      x={x}
                      y={currentY}
                      width={barWidth}
                      height={Math.max(3, segH)}
                      rx={sIdx === bar.segments.length - 1 ? 5 : 0}
                      fill={getReadableAccentColor(seg.color, resolvedTheme)}
                      opacity={selectedKey && !isSelected ? 0.55 : 1}
                    />
                  );
                })
              )}
              <text
                x={x + barWidth / 2}
                y={Math.max(14, currentY - 6)}
                textAnchor="middle"
                fontSize="12"
                fontWeight="600"
                fill="var(--text-secondary)"
              >
                {bar.total}
              </text>
              <text
                x={x + barWidth / 2}
                y={chartHeight + 22}
                textAnchor="middle"
                fontSize="12"
                fontWeight={bar.isTodayOrCurrent || isSelected ? '700' : '500'}
                fill={
                  bar.isTodayOrCurrent || isSelected
                    ? 'var(--accent-text)'
                    : 'var(--text-secondary)'
                }
              >
                {bar.label}
              </text>
            </g>
          );
        })}
      </svg>

      {activeBar && (
        <div
          style={{
            marginTop: 8,
            fontSize: 'var(--text-sm)',
            color: 'var(--text-secondary)',
            display: 'flex',
            flexWrap: 'wrap',
            gap: 12,
          }}
        >
          <strong style={{ color: 'var(--text-primary)' }}>
            {activeBar.label} ({activeBar.key}): {activeBar.total} completadas
          </strong>
          {activeBar.segments.map((s) => (
            <span key={s.projectId} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <span
                className="project-dot"
                style={{ background: getReadableAccentColor(s.color, resolvedTheme) }}
              />
              {s.projectName}: {s.count}
            </span>
          ))}
        </div>
      )}
    </div>
  );
};

function buildActivityCsv(events: ActivityEvent[]): string {
  const header = 'Fecha,Tipo,Tarea,Proyecto,Detalles';
  const rows = events.map((ev) =>
    [
      toLocalDateFromIso(ev.timestamp),
      getActivityEventLabel(ev.type),
      ev.taskTitle,
      ev.projectName,
      ev.details ?? '',
    ]
      .map(escapeCsvCell)
      .join(',')
  );
  return `\uFEFF${[header, ...rows].join('\r\n')}`;
}

interface ReportsProductivityViewProps {
  initialTab?: ReportsTab;
}

export const ReportsProductivityView: React.FC<ReportsProductivityViewProps> = ({
  initialTab = 'productivity',
}) => {
  const { data, updateSettings, driveToken, pushToast, resolvedTheme } = useApp();
  const [tab, setTab] = useState<ReportsTab>(initialTab);
  const [periodView, setPeriodView] = useState<'daily' | 'weekly'>('daily');
  const [selectedKarmaDate, setSelectedKarmaDate] = useState<string | null>(null);

  const [preset, setPreset] = useState<ActivityPreset>('all');
  const [projectFilter, setProjectFilter] = useState<string>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | ActivityEventType>('all');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');

  const todayStr = getTodayStr();
  const sevenDaysAgo = addDays(todayStr, -6);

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
      const evDate = toLocalDateFromIso(ev.timestamp);
      if (preset === 'my_completed' && ev.type !== 'task_completed') return false;
      if (preset === 'recent_completed' && (ev.type !== 'task_completed' || evDate < sevenDaysAgo)) {
        return false;
      }
      if (preset === 'recent_added' && (ev.type !== 'task_added' || evDate < sevenDaysAgo)) {
        return false;
      }
      if (preset === 'favorites' && !favProjectIds.has(ev.projectId)) return false;

      if (projectFilter !== 'all' && ev.projectId !== projectFilter) return false;
      if (typeFilter !== 'all' && ev.type !== typeFilter) return false;

      if (dateFrom && evDate < dateFrom) return false;
      if (dateTo && evDate > dateTo) return false;
      return true;
    });
  }, [data.activity, preset, favProjectIds, projectFilter, typeFilter, dateFrom, dateTo, sevenDaysAgo]);

  const presetLabels: Record<ActivityPreset, string> = {
    all: 'Toda la actividad',
    my_completed: 'Mis tareas completadas',
    favorites: 'Mis favoritos',
    recent_added: 'Añadidas (últimos 7 días)',
    recent_completed: 'Completadas (últimos 7 días)',
  };

  const handleExportMd = () => {
    const md = exportActivityMarkdown(filteredEvents, presetLabels[preset]);
    downloadTextFile(`tasks-done-reporte-${todayStr}.md`, md, 'text/markdown;charset=utf-8');
    pushToast('Reporte exportado en formato Markdown');
  };

  const handleExportCsv = async (toDrive = false) => {
    const csv = buildActivityCsv(filteredEvents);
    if (toDrive && driveToken) {
      try {
        await exportToGoogleSheetsInDrive(
          driveToken,
          `Tasks Done: Actividad ${todayStr}`,
          csv
        );
        pushToast('Reporte guardado como hoja de cálculo en tu Drive');
      } catch (err) {
        pushToast(err instanceof Error ? err.message : 'Error al subir reporte a Drive');
      }
      return;
    }
    downloadTextFile(`tasks-done-actividad-${todayStr}.csv`, csv, 'text/csv;charset=utf-8');
    pushToast('CSV exportado con los eventos filtrados');
  };

  const toggleDayOff = (dow: number) => {
    const exists = data.settings.daysOff.includes(dow);
    const next = exists
      ? data.settings.daysOff.filter((d) => d !== dow)
      : [...data.settings.daysOff, dow];
    updateSettings({ daysOff: next });
  };

  const renderKarmaLine = () => {
    const pts = stats.karmaTrend;
    const minP = Math.min(...pts.map((p) => p.points)) - 20;
    const maxP = Math.max(...pts.map((p) => p.points)) + 20;
    const span = Math.max(10, maxP - minP);
    const w = 520;
    const h = 158;
    const stepX = (w - 64) / Math.max(1, pts.length - 1);
    const coords = pts.map((p, i) => ({
      x: 36 + i * stepX,
      y: h - 26 - ((p.points - minP) / span) * (h - 48),
      p,
    }));
    const poly = coords.map((c) => `${c.x},${c.y}`).join(' ');
    const activePt = pts.find((p) => p.date === selectedKarmaDate) ?? null;
    const karmaColor = getKarmaLevelColor(karmaInfo.current, resolvedTheme);

    return (
      <div className="chart-fluid">
        <svg viewBox={`0 0 ${w} ${h + 14}`} role="img" aria-label="Tendencia de puntos Karma">
          <polyline
            fill="none"
            stroke={karmaColor}
            strokeWidth="2.5"
            strokeLinejoin="round"
            points={poly}
          />
          {coords.map((c) => {
            const isSelected = selectedKarmaDate === c.p.date;
            const togglePoint = () =>
              setSelectedKarmaDate(isSelected ? null : c.p.date);
            return (
              <g
                key={c.p.date}
                role="button"
                tabIndex={0}
                aria-label={`${c.p.date}: ${c.p.points} puntos Karma, ${c.p.completed} completadas`}
                aria-pressed={isSelected}
                style={{ cursor: 'pointer' }}
                onClick={togglePoint}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    togglePoint();
                  }
                }}
              >
                <circle
                  cx={c.x}
                  cy={c.y}
                  r={isSelected ? 6.5 : 4.5}
                  fill={karmaColor}
                />
                <text
                  x={c.x}
                  y={c.y - 11}
                  textAnchor="middle"
                  fontSize="12"
                  fontWeight="600"
                  fill="var(--text-secondary)"
                >
                  {c.p.points}
                </text>
                <text
                  x={c.x}
                  y={h + 4}
                  textAnchor="middle"
                  fontSize="12"
                  fill="var(--text-tertiary)"
                >
                  {c.p.date.slice(5)}
                </text>
              </g>
            );
          })}
        </svg>
        {activePt && (
          <div style={{ marginTop: 6, fontSize: 'var(--text-sm)', color: 'var(--text-secondary)' }}>
            <strong style={{ color: 'var(--text-primary)' }}>{activePt.date}:</strong>{' '}
            {activePt.points} puntos, {activePt.completed} completadas, {activePt.added} añadidas
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="view-container wide">
      <div className="view-header">
        <div>
          <h1 className="view-title">Reportes</h1>
          <p className="view-subtitle">
            Total histórico: <strong className="tabular-nums">{stats.totalCompleted}</strong>{' '}
            completadas. En Tasks Done desde {new Date(data.settings.joinedAt).toLocaleDateString('es-ES')}.
          </p>
        </div>
      </div>

      <div
        className="tabs-bar"
        role="tablist"
        aria-label="Secciones de reportes"
        onKeyDown={(e) => {
          const idx = REPORTS_TABS.indexOf(tab);
          let nextIdx = -1;
          if (e.key === 'ArrowRight') nextIdx = (idx + 1) % REPORTS_TABS.length;
          else if (e.key === 'ArrowLeft')
            nextIdx = (idx - 1 + REPORTS_TABS.length) % REPORTS_TABS.length;
          else if (e.key === 'Home') nextIdx = 0;
          else if (e.key === 'End') nextIdx = REPORTS_TABS.length - 1;
          if (nextIdx >= 0) {
            e.preventDefault();
            const nextTab = REPORTS_TABS[nextIdx];
            setTab(nextTab);
            document.getElementById(`rep-tab-${nextTab}`)?.focus();
          }
        }}
      >
        <button
          id="rep-tab-productivity"
          type="button"
          role="tab"
          aria-selected={tab === 'productivity'}
          aria-controls="rep-panel-productivity"
          tabIndex={tab === 'productivity' ? 0 : -1}
          className={`tab-btn ${tab === 'productivity' ? 'active' : ''}`}
          onClick={() => setTab('productivity')}
        >
          <BarChart3 size={15} aria-hidden="true" /> Productividad
        </button>
        <button
          id="rep-tab-karma"
          type="button"
          role="tab"
          aria-selected={tab === 'karma'}
          aria-controls="rep-panel-karma"
          tabIndex={tab === 'karma' ? 0 : -1}
          className={`tab-btn ${tab === 'karma' ? 'active' : ''}`}
          onClick={() => setTab('karma')}
        >
          <Award size={15} aria-hidden="true" /> Karma ({data.settings.karmaPoints})
        </button>
        <button
          id="rep-tab-activity"
          type="button"
          role="tab"
          aria-selected={tab === 'activity'}
          aria-controls="rep-panel-activity"
          tabIndex={tab === 'activity' ? 0 : -1}
          className={`tab-btn ${tab === 'activity' ? 'active' : ''}`}
          onClick={() => setTab('activity')}
        >
          <Activity size={15} aria-hidden="true" /> Actividad
        </button>
      </div>

      {tab === 'productivity' && (
        <div
          id="rep-panel-productivity"
          role="tabpanel"
          aria-labelledby="rep-tab-productivity"
        >
          <div className="stats-row">
            <div className="stat-box">
              <div className="stat-label">Completadas hoy</div>
              <div
                className="stat-value"
                style={{ color: stats.dailyGoalMet ? 'var(--success)' : 'var(--text-primary)' }}
              >
                {stats.completedToday} / {stats.dailyGoal || '∞'}
              </div>
              <div style={{ fontSize: 'var(--text-sm)', color: 'var(--text-secondary)', marginTop: 4 }}>
                {stats.dailyGoalMet ? 'Meta diaria cumplida' : 'En curso'}
              </div>
            </div>
            <div className="stat-box">
              <div className="stat-label">Esta semana</div>
              <div className="stat-value">
                {stats.completedThisWeek} / {stats.weeklyGoal || '∞'}
              </div>
              <div style={{ fontSize: 'var(--text-sm)', color: 'var(--text-secondary)', marginTop: 4 }}>
                {stats.weeklyGoalMet ? 'Meta semanal alcanzada' : 'En curso'}
              </div>
            </div>
            <div className="stat-box">
              <div className="stat-label" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <Flame size={14} color="var(--warning)" aria-hidden="true" /> Racha diaria
              </div>
              <div className="stat-value">{stats.currentDailyStreak} d</div>
              <div style={{ fontSize: 'var(--text-sm)', color: 'var(--text-secondary)', marginTop: 4 }}>
                Récord: {stats.longestDailyStreak} días
              </div>
            </div>
            <div className="stat-box">
              <div className="stat-label">Racha semanal</div>
              <div className="stat-value">{stats.currentWeeklyStreak} s</div>
              <div style={{ fontSize: 'var(--text-sm)', color: 'var(--text-secondary)', marginTop: 4 }}>
                Récord: {stats.longestWeeklyStreak} semanas
              </div>
            </div>
          </div>

          <div className="panel-card">
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 10,
                marginBottom: 14,
              }}
            >
              <div>
                <h2 style={{ margin: 0, fontSize: 'var(--text-heading)' }}>
                  {periodView === 'daily'
                    ? 'Últimos 7 días'
                    : 'Últimas 4 semanas'}
                </h2>
                <p style={{ margin: '2px 0 0', fontSize: 'var(--text-sm)', color: 'var(--text-secondary)' }}>
                  Pulsa cualquier barra para ver el desglose por proyecto.
                </p>
              </div>
              <div className="segmented">
                <button
                  type="button"
                  aria-pressed={periodView === 'daily'}
                  className={periodView === 'daily' ? 'active' : ''}
                  onClick={() => setPeriodView('daily')}
                >
                  Diario
                </button>
                <button
                  type="button"
                  aria-pressed={periodView === 'weekly'}
                  className={periodView === 'weekly' ? 'active' : ''}
                  onClick={() => setPeriodView('weekly')}
                >
                  Semanal
                </button>
              </div>
            </div>

            <StackedBarChart
              bars={periodView === 'daily' ? stats.last7Days : stats.last4Weeks}
              goal={periodView === 'daily' ? stats.dailyGoal : stats.weeklyGoal}
              resolvedTheme={resolvedTheme}
            />

            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: 14,
                marginTop: 14,
                paddingTop: 12,
                borderTop: '1px solid var(--border-subtle)',
              }}
            >
              {data.projects
                .filter((p) => !p.archived)
                .map((p) => (
                  <span
                    key={p.id}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      fontSize: 'var(--text-sm)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    <span
                      className="project-dot"
                      style={{ background: getReadableAccentColor(p.color, resolvedTheme) }}
                    />
                    {p.name}
                  </span>
                ))}
            </div>
          </div>
        </div>
      )}

      {tab === 'karma' && (
        <div
          id="rep-panel-karma"
          role="tabpanel"
          aria-labelledby="rep-tab-karma"
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
            gap: 16,
          }}
        >
          <div className="panel-card">
            <div
              style={{
                display: 'flex',
                alignItems: 'baseline',
                justifyContent: 'space-between',
                marginBottom: 12,
              }}
            >
              <h2
                style={{
                  margin: 0,
                  fontSize: 'var(--text-title)',
                  color: getKarmaLevelColor(karmaInfo.current, resolvedTheme),
                }}
              >
                {karmaInfo.current.level}
              </h2>
              <div style={{ textAlign: 'right' }}>
                <div className="stat-value">{data.settings.karmaPoints}</div>
                <div style={{ fontSize: 'var(--text-sm)', color: 'var(--text-tertiary)' }}>
                  puntos Karma
                </div>
              </div>
            </div>

            <div className="progress-track" style={{ marginBottom: 8 }}>
              <div
                className="progress-fill"
                style={{
                  background: getKarmaLevelColor(karmaInfo.current, resolvedTheme),
                  transform: `scaleX(${karmaInfo.progressPercent / 100})`,
                }}
              />
            </div>
            <p style={{ fontSize: 'var(--text-sm)', color: 'var(--text-secondary)', margin: '0 0 16px' }}>
              {karmaInfo.next
                ? `Te faltan ${karmaInfo.pointsToNext} puntos para alcanzar ${karmaInfo.next.level}.`
                : 'Has alcanzado el nivel máximo (Iluminado).'}
            </p>

            {stats.overduePenaltyCount > 0 && (
              <div className="alert-banner warning" style={{ marginBottom: 14 }}>
                Tienes {stats.overduePenaltyCount} tarea(s) con 5 o más días de retraso.
                Reprográmalas o complétalas para evitar penalizaciones diarias.
              </div>
            )}

            <div
              style={{
                fontSize: 'var(--text-sm)',
                fontWeight: 700,
                marginBottom: 8,
                display: 'flex',
                alignItems: 'center',
                gap: 6,
              }}
            >
              <TrendingUp size={15} aria-hidden="true" /> Tendencia de los últimos 7 días
            </div>
            {renderKarmaLine()}
          </div>

          <div className="panel-card">
            <h2 style={{ margin: '0 0 10px', fontSize: 'var(--text-heading)' }}>
              Ajustes de Karma y metas
            </h2>

            <div className="toggle-row" style={{ marginBottom: 10 }}>
              <span className="toggle-row-title">Activar sistema Karma</span>
              <button
                type="button"
                role="switch"
                aria-checked={data.settings.karmaEnabled}
                aria-label="Activar sistema Karma"
                className="toggle-switch"
                onClick={() => updateSettings({ karmaEnabled: !data.settings.karmaEnabled })}
              >
                <span className="toggle-switch-thumb" />
              </button>
            </div>

            <div className="form-grid-2">
              <div className="field">
                <label htmlFor="karma-daily-goal">Meta diaria</label>
                <input
                  id="karma-daily-goal"
                  type="number"
                  min={0}
                  max={50}
                  className="input"
                  value={data.settings.dailyGoal}
                  onChange={(e) =>
                    updateSettings({ dailyGoal: clampGoal(e.target.value, 50) })
                  }
                />
              </div>
              <div className="field">
                <label htmlFor="karma-weekly-goal">Meta semanal</label>
                <input
                  id="karma-weekly-goal"
                  type="number"
                  min={0}
                  max={250}
                  className="input"
                  value={data.settings.weeklyGoal}
                  onChange={(e) =>
                    updateSettings({ weeklyGoal: clampGoal(e.target.value, 250) })
                  }
                />
              </div>
            </div>

            <div className="field">
              <label>Días de descanso</label>
              <div className="segmented" style={{ flexWrap: 'wrap' }}>
                {DAY_LABELS.map((lbl, dow) => {
                  const active = data.settings.daysOff.includes(dow);
                  return (
                    <button
                      key={lbl}
                      type="button"
                      className={active ? 'active' : ''}
                      aria-pressed={active}
                      onClick={() => toggleDayOff(dow)}
                    >
                      {lbl}
                    </button>
                  );
                })}
              </div>
            </div>

            <div
              className="toggle-row"
              style={{
                borderTop: '1px solid var(--border-subtle)',
                paddingTop: 12,
                marginBottom: 14,
              }}
            >
              <span
                className="toggle-row-title"
                style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}
              >
                <TreePalm size={16} aria-hidden="true" /> Modo vacaciones
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={data.settings.vacationMode}
                aria-label="Modo vacaciones"
                className="toggle-switch"
                onClick={() => {
                  const next = !data.settings.vacationMode;
                  updateSettings({
                    vacationMode: next,
                    vacationStartedAt: next ? getTodayStr() : undefined,
                  });
                }}
              >
                <span className="toggle-switch-thumb" />
              </button>
            </div>

            <div
              style={{
                fontSize: 'var(--text-sm)',
                fontWeight: 600,
                color: 'var(--text-secondary)',
                marginBottom: 8,
              }}
            >
              Niveles de Karma
            </div>
            <div className="form-grid-2" style={{ gap: 6, fontSize: 'var(--text-sm)' }}>
              {KARMA_LEVELS.map((lv) => (
                <div
                  key={lv.level}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    padding: '6px 10px',
                    borderRadius: 6,
                    background:
                      lv.level === karmaInfo.current.level
                        ? 'var(--accent-soft)'
                        : 'var(--bg-surface-muted)',
                  }}
                >
                  <span
                    style={{
                      color: getKarmaLevelColor(lv, resolvedTheme),
                      fontWeight: 600,
                    }}
                  >
                    {lv.level}
                  </span>
                  <span className="tabular-nums" style={{ color: 'var(--text-tertiary)' }}>
                    {lv.minPoints}+
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === 'activity' && (
        <div
          id="rep-panel-activity"
          role="tabpanel"
          aria-labelledby="rep-tab-activity"
          className="panel-card"
        >
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              marginBottom: 14,
            }}
          >
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <select
                className="select"
                style={{ width: 210 }}
                aria-label="Preset de reporte"
                value={preset}
                onChange={(e) => setPreset(e.target.value as ActivityPreset)}
              >
                <option value="all">Toda la actividad</option>
                <option value="my_completed">Mis tareas completadas</option>
                <option value="favorites">Mis favoritos</option>
                <option value="recent_added">Añadidas (7 días)</option>
                <option value="recent_completed">Completadas (7 días)</option>
              </select>

              <select
                className="select"
                style={{ width: 175 }}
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
                style={{ width: 185 }}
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
                <option value="comment_deleted">Comentarios eliminados</option>
              </select>

              <input
                type="date"
                className="input"
                style={{ width: 150 }}
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                aria-label="Desde fecha"
              />
              <input
                type="date"
                className="input"
                style={{ width: 150 }}
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                aria-label="Hasta fecha"
              />
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              <button
                type="button"
                id="btn-export-markdown"
                className="btn btn-secondary btn-sm"
                onClick={handleExportMd}
              >
                <Download size={14} aria-hidden="true" /> Exportar Markdown
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => void handleExportCsv(false)}
              >
                <Download size={14} aria-hidden="true" /> CSV filtrado
              </button>
              {driveToken && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => void handleExportCsv(true)}
                >
                  <HardDrive size={14} aria-hidden="true" /> Guardar en Drive
                </button>
              )}
            </div>
          </div>

          <div
            style={{
              fontSize: 'var(--text-sm)',
              color: 'var(--text-tertiary)',
              marginBottom: 10,
            }}
          >
            Mostrando {filteredEvents.length} eventos
          </div>

          {filteredEvents.length === 0 ? (
            <p style={{ color: 'var(--text-secondary)', fontSize: 'var(--text-body)' }}>
              No hay eventos que coincidan con estos filtros.
            </p>
          ) : (
            <div>
              {filteredEvents.map((ev) => (
                <div key={ev.id} className="flat-row" style={{ alignItems: 'flex-start' }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 'var(--text-body)' }}>
                      <span style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>
                        {getActivityEventLabel(ev.type)}:{' '}
                      </span>
                      <strong style={{ color: 'var(--text-primary)' }}>{ev.taskTitle}</strong>
                    </div>
                    {ev.details && (
                      <div
                        style={{
                          fontSize: 'var(--text-sm)',
                          color: 'var(--text-secondary)',
                          marginTop: 2,
                        }}
                      >
                        {ev.details}
                      </div>
                    )}
                  </div>
                  <div
                    style={{
                      textAlign: 'right',
                      flexShrink: 0,
                      fontSize: 'var(--text-sm)',
                      color: 'var(--text-tertiary)',
                    }}
                  >
                    <div>{ev.projectName}</div>
                    <div className="tabular-nums">
                      {new Date(ev.timestamp).toLocaleString('es-ES')}
                    </div>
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
