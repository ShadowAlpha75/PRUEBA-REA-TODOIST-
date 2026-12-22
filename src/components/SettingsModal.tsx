import React from 'react';
import { Keyboard, RotateCcw, Settings, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { ThemeMode } from '../types/models';

export const SettingsModal: React.FC = () => {
  const { data, settingsModalOpen, setSettingsModalOpen, updateSettings, resetDemoData } = useApp();

  if (!settingsModalOpen) return null;

  return (
    <div
      className="modal-overlay"
      onClick={() => setSettingsModalOpen(false)}
      role="dialog"
      aria-modal="true"
      aria-label="Ajustes de Tasks Done"
    >
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 className="modal-title" style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <Settings size={17} /> Ajustes
          </h2>
          <button type="button" className="icon-btn sm" onClick={() => setSettingsModalOpen(false)}>
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          <div className="field">
            <label htmlFor="settings-display-name">Nombre visible</label>
            <input
              id="settings-display-name"
              className="input"
              value={data.settings.displayName}
              onChange={(e) => updateSettings({ displayName: e.target.value })}
            />
          </div>

          <div className="field">
            <label htmlFor="settings-theme">Tema visual</label>
            <select
              id="settings-theme"
              className="select"
              value={data.settings.theme}
              onChange={(e) => updateSettings({ theme: e.target.value as ThemeMode })}
            >
              <option value="light">Claro</option>
              <option value="dark">Oscuro</option>
              <option value="system">Automático según el sistema</option>
            </select>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div className="field">
              <label>Meta diaria de tareas</label>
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
              <label>Meta semanal de tareas</label>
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

          <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16, cursor: 'pointer' }}>
            <span style={{ fontSize: 13 }}>Celebraciones al cumplir metas</span>
            <input
              type="checkbox"
              checked={data.settings.celebrationsEnabled}
              onChange={(e) => updateSettings({ celebrationsEnabled: e.target.checked })}
            />
          </label>

          <div className="panel-card" style={{ padding: 12, marginBottom: 14 }}>
            <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 8, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Keyboard size={14} /> Atajos de teclado
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', rowGap: 6, fontSize: 12.5, color: 'var(--text-secondary)' }}>
              <span>Añadir tarea rápida</span>
              <span className="kbd">Q</span>
              <span>Búsqueda global</span>
              <span className="kbd">⌘/Ctrl + K</span>
              <span>Cerrar modal o panel</span>
              <span className="kbd">Esc</span>
              <span>En Quick Add: prioridad / proyecto / etiqueta</span>
              <span><code>p1</code> · <code>#</code> · <code>@</code></span>
            </div>
          </div>

          <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              Restablecer los datos locales de ejemplo
            </span>
            <button
              type="button"
              className="btn btn-danger btn-sm"
              onClick={() => {
                resetDemoData();
                setSettingsModalOpen(false);
              }}
            >
              <RotateCcw size={13} /> Restablecer demo
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
