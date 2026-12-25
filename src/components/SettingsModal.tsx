import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Download, Keyboard, RotateCcw, Settings, Trash2, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { clampGoal } from '../lib/karmaEngine';
import { SPRING_UI } from '../lib/physics';
import type { ThemeMode } from '../types/models';

const isMac =
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);

export const SettingsModal: React.FC = () => {
  const {
    data,
    settingsModalOpen,
    setSettingsModalOpen,
    updateSettings,
    resetDemoData,
    cloudUser,
    requestConfirm,
    deleteCloudAccountAndData,
    isInstalledPwa,
    setInstallModalOpen,
    pushEscapeHandler,
  } = useApp();
  const cardRef = useRef<HTMLDivElement>(null);
  const [displayNameDraft, setDisplayNameDraft] = useState(data.settings.displayName);
  const [notifPermission, setNotifPermission] = useState<NotificationPermission>(() =>
    typeof Notification !== 'undefined' ? Notification.permission : 'denied'
  );
  const nameDebounceRef = useRef<number | null>(null);

  useFocusTrap(cardRef, settingsModalOpen);

  useEffect(() => {
    setDisplayNameDraft(data.settings.displayName);
    if (settingsModalOpen && typeof Notification !== 'undefined') {
      setNotifPermission(Notification.permission);
    }
  }, [data.settings.displayName, settingsModalOpen]);

  useEffect(() => {
    return () => {
      if (nameDebounceRef.current !== null) {
        window.clearTimeout(nameDebounceRef.current);
      }
    };
  }, []);

  const flushDisplayName = (value?: string) => {
    if (nameDebounceRef.current !== null) {
      window.clearTimeout(nameDebounceRef.current);
      nameDebounceRef.current = null;
    }
    const clean = (value ?? displayNameDraft).slice(0, 120);
    if (clean !== data.settings.displayName) {
      updateSettings({ displayName: clean });
    }
  };
  const flushDisplayNameRef = useRef(flushDisplayName);
  flushDisplayNameRef.current = flushDisplayName;

  useEffect(() => {
    if (!settingsModalOpen) return undefined;
    return pushEscapeHandler(() => {
      flushDisplayNameRef.current();
      setSettingsModalOpen(false);
    });
  }, [settingsModalOpen, setSettingsModalOpen, pushEscapeHandler]);

  const handleClose = () => {
    flushDisplayName();
    setSettingsModalOpen(false);
  };

  const handleDeleteAccount = () => {
    requestConfirm({
      title: 'Eliminar mi cuenta y datos',
      message:
        'Se borrarán permanentemente tus datos guardados en la nube y en este dispositivo. Esta acción no se puede deshacer.',
      confirmLabel: 'Continuar',
      danger: true,
      onConfirm: () => {
        requestConfirm({
          title: 'Confirmación definitiva',
          message:
            '¿Seguro que deseas eliminar tu cuenta de Google asociada y todas tus tareas sincronizadas de forma irreversible?',
          confirmLabel: 'Eliminar definitivamente',
          danger: true,
          onConfirm: () => {
            setSettingsModalOpen(false);
            void deleteCloudAccountAndData();
          },
        });
      },
    });
  };

  const modKey = isMac ? '⌘' : 'Ctrl';

  return (
    <AnimatePresence>
      {settingsModalOpen && (
        <motion.div
          className="modal-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={handleClose}
        >
          <motion.div
            ref={cardRef}
            className="modal-card"
            role="dialog"
            aria-modal="true"
            aria-label="Ajustes de Tasks Done"
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 6 }}
            transition={SPRING_UI}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <h2
                className="modal-title"
                style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}
              >
                <Settings size={17} aria-hidden="true" /> Ajustes
              </h2>
              <button
                type="button"
                className="icon-btn sm"
                aria-label="Cerrar ajustes"
                onClick={handleClose}
              >
                <X size={16} />
              </button>
            </div>

            <div className="modal-body">
              <div className="field">
                <label htmlFor="settings-display-name">Nombre visible</label>
                <input
                  id="settings-display-name"
                  data-autofocus
                  className="input"
                  maxLength={120}
                  value={displayNameDraft}
                  onChange={(e) => {
                    const next = e.target.value.slice(0, 120);
                    setDisplayNameDraft(next);
                    if (nameDebounceRef.current !== null) {
                      window.clearTimeout(nameDebounceRef.current);
                    }
                    nameDebounceRef.current = window.setTimeout(() => {
                      nameDebounceRef.current = null;
                      updateSettings({ displayName: next });
                    }, 400);
                  }}
                  onBlur={() => flushDisplayName()}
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

              <div className="form-grid-2">
                <div className="field">
                  <label htmlFor="settings-daily-goal">Meta diaria de tareas</label>
                  <input
                    id="settings-daily-goal"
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
                  <label htmlFor="settings-weekly-goal">Meta semanal de tareas</label>
                  <input
                    id="settings-weekly-goal"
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

              <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 6, marginBottom: 12 }}>
                <div className="toggle-row">
                  <div className="toggle-row-text">
                    <span className="toggle-row-title">Celebraciones al cumplir metas</span>
                    <span className="toggle-row-desc">Aviso positivo al alcanzar la meta diaria.</span>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={data.settings.celebrationsEnabled}
                    aria-label="Celebraciones al cumplir metas"
                    className="toggle-switch"
                    onClick={() =>
                      updateSettings({ celebrationsEnabled: !data.settings.celebrationsEnabled })
                    }
                  >
                    <span className="toggle-switch-thumb" />
                  </button>
                </div>

                <div className="toggle-row">
                  <div className="toggle-row-text">
                    <span className="toggle-row-title">Sonido sutil al completar</span>
                    <span className="toggle-row-desc">Tono breve opcional al marcar una tarea.</span>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={data.settings.soundEnabled}
                    aria-label="Sonido sutil al completar"
                    className="toggle-switch"
                    onClick={() => updateSettings({ soundEnabled: !data.settings.soundEnabled })}
                  >
                    <span className="toggle-switch-thumb" />
                  </button>
                </div>

                <div className="toggle-row">
                  <div className="toggle-row-text">
                    <span className="toggle-row-title">Respuesta háptica</span>
                    <span className="toggle-row-desc">Vibración ligera en móviles compatibles.</span>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={data.settings.hapticsEnabled}
                    aria-label="Respuesta háptica"
                    className="toggle-switch"
                    onClick={() => updateSettings({ hapticsEnabled: !data.settings.hapticsEnabled })}
                  >
                    <span className="toggle-switch-thumb" />
                  </button>
                </div>

                {typeof Notification !== 'undefined' && (
                  <div className="toggle-row">
                    <div className="toggle-row-text">
                      <span className="toggle-row-title">Notificaciones del navegador</span>
                      <span className="toggle-row-desc">
                        {notifPermission === 'granted'
                          ? 'Permitidas para recordatorios.'
                          : notifPermission === 'denied'
                            ? 'Bloqueadas en la configuración del navegador.'
                            : 'Actívalas para recibir avisos con la pestaña en segundo plano.'}
                      </span>
                    </div>
                    {notifPermission === 'default' ? (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => {
                          void Notification.requestPermission().then((res) =>
                            setNotifPermission(res)
                          );
                        }}
                      >
                        Activar
                      </button>
                    ) : (
                      <span className={`chip ${notifPermission === 'granted' ? 'success' : 'warning'}`}>
                        {notifPermission === 'granted' ? 'Activas' : 'Bloqueadas'}
                      </span>
                    )}
                  </div>
                )}
              </div>

              {!isInstalledPwa && (
                <div
                  className="flat-row"
                  style={{
                    borderTop: '1px solid var(--border-subtle)',
                    marginBottom: 10,
                    paddingTop: 12,
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 600 }}>Instalar Tasks Done</div>
                    <div style={{ fontSize: 'var(--text-sm)', color: 'var(--text-secondary)' }}>
                      Añádela al escritorio o pantalla de inicio con modo sin conexión.
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => {
                      setSettingsModalOpen(false);
                      setInstallModalOpen(true);
                    }}
                  >
                    <Download size={14} aria-hidden="true" /> Instalar
                  </button>
                </div>
              )}

              <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 14, marginBottom: 14 }}>
                <div
                  style={{
                    fontSize: 'var(--text-sm)',
                    fontWeight: 700,
                    marginBottom: 10,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  <Keyboard size={15} aria-hidden="true" /> Atajos de teclado
                </div>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '1fr auto',
                    rowGap: 8,
                    fontSize: 'var(--text-sm)',
                    color: 'var(--text-secondary)',
                    alignItems: 'center',
                  }}
                >
                  <span>Añadir tarea rápida</span>
                  <span className="kbd">Q</span>
                  <span>Búsqueda global</span>
                  <span className="kbd">{modKey}+K</span>
                  <span>Deshacer última acción</span>
                  <span className="kbd">{modKey}+Z</span>
                  <span>Mover foco entre tareas</span>
                  <span className="kbd">J / K</span>
                  <span>Abrir tarea enfocada</span>
                  <span className="kbd">Enter</span>
                  <span>Completar tarea enfocada</span>
                  <span className="kbd">X</span>
                  <span>Cambiar prioridad</span>
                  <span className="kbd">1 - 4</span>
                  <span>Posponer para hoy</span>
                  <span className="kbd">T</span>
                  <span>Eliminar tarea enfocada</span>
                  <span className="kbd">Delete / Retroceso</span>
                  <span>Cerrar capa superior</span>
                  <span className="kbd">Esc</span>
                </div>
              </div>

              <div
                style={{
                  borderTop: '1px solid var(--border-subtle)',
                  paddingTop: 14,
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 12,
                  flexWrap: 'wrap',
                }}
              >
                <span style={{ fontSize: 'var(--text-sm)', color: 'var(--text-secondary)' }}>
                  Restablecer los datos locales de ejemplo
                </span>
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={() => {
                    setSettingsModalOpen(false);
                    resetDemoData();
                  }}
                >
                  <RotateCcw size={14} aria-hidden="true" /> Restablecer demo
                </button>
              </div>

              {cloudUser && (
                <div
                  style={{
                    borderTop: '1px solid var(--border-subtle)',
                    paddingTop: 14,
                    marginTop: 14,
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 12,
                    flexWrap: 'wrap',
                  }}
                >
                  <span style={{ fontSize: 'var(--text-sm)', color: 'var(--text-secondary)' }}>
                    Borrar tu cuenta y todos tus datos en la nube
                  </span>
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    onClick={handleDeleteAccount}
                  >
                    <Trash2 size={14} aria-hidden="true" /> Eliminar cuenta y datos
                  </button>
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
