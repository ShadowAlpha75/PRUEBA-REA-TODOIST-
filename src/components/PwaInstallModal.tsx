import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  CheckCircle2,
  Download,
  Monitor,
  PlusSquare,
  RefreshCw,
  Share,
  Smartphone,
  WifiOff,
  X,
} from 'lucide-react';
import { usePwa } from '../context/PwaContext';
import { useToastActions } from '../context/ToastContext';
import { useUiModalActions, useUiModalState } from '../context/UiModalContext';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { SPRING_UI } from '../lib/physics';

export const PwaStatusBanners: React.FC = () => {
  const { isOffline, pwaUpdateReady, applyPwaUpdate } = usePwa();

  return (
    <>
      <AnimatePresence>
        {isOffline && (
          <motion.div
            key="pwa-offline"
            className="pwa-status-strip offline"
            role="status"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={SPRING_UI}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <WifiOff size={15} aria-hidden="true" />
              Sin conexión. Puedes seguir editando tus tareas; se guardan en este dispositivo.
            </span>
          </motion.div>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {pwaUpdateReady && (
          <motion.div
            key="pwa-update"
            className="pwa-status-strip update"
            role="status"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={SPRING_UI}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <RefreshCw size={15} aria-hidden="true" />
              Hay una nueva versión de Tasks Done lista.
            </span>
            <button type="button" className="btn btn-primary btn-sm" onClick={applyPwaUpdate}>
              Actualizar ahora
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
};

export const PwaInstallModal: React.FC = () => {
  const { installModalOpen } = useUiModalState();
  const { setInstallModalOpen, pushEscapeHandler } = useUiModalActions();
  const { canInstallPwa, isInstalledPwa, isIos, installPwa } = usePwa();
  const { pushToast } = useToastActions();
  const cardRef = useRef<HTMLDivElement>(null);
  const [installing, setInstalling] = useState(false);

  useFocusTrap(cardRef, installModalOpen);

  useEffect(() => {
    if (!installModalOpen) return undefined;
    return pushEscapeHandler(() => setInstallModalOpen(false));
  }, [installModalOpen, setInstallModalOpen, pushEscapeHandler]);

  const handleInstall = async () => {
    setInstalling(true);
    const outcome = await installPwa();
    setInstalling(false);
    if (outcome === 'accepted') {
      pushToast('Tasks Done se está instalando en tu dispositivo');
    } else if (outcome === 'unavailable') {
      pushToast('Usa el menú de tu navegador para instalar o añadir a pantalla de inicio');
    }
  };

  return (
    <AnimatePresence>
      {installModalOpen && (
        <motion.div
          className="modal-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={() => setInstallModalOpen(false)}
        >
          <motion.div
            ref={cardRef}
            className="modal-card sm"
            role="dialog"
            aria-modal="true"
            aria-labelledby="pwa-modal-title"
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 6 }}
            transition={SPRING_UI}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <h2
                id="pwa-modal-title"
                className="modal-title"
                style={{ display: 'flex', alignItems: 'center', gap: 8 }}
              >
                <Download size={18} style={{ color: 'var(--accent)' }} aria-hidden="true" />
                Instalar Tasks Done
              </h2>
              <button
                type="button"
                className="icon-btn sm"
                aria-label="Cerrar"
                onClick={() => setInstallModalOpen(false)}
              >
                <X size={16} />
              </button>
            </div>

            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {isInstalledPwa ? (
                <div className="alert-banner success">
                  <CheckCircle2 size={18} aria-hidden="true" />
                  <div>
                    <strong>Ya está instalada</strong>
                    <div style={{ marginTop: 2 }}>
                      Estás usando Tasks Done como aplicación independiente con soporte sin conexión.
                    </div>
                  </div>
                </div>
              ) : (
                <>
                  <p style={{ margin: 0, color: 'var(--text-secondary)' }}>
                    Úsala como aplicación en ordenador o móvil, con ventana propia, acceso rápido
                    desde el escritorio y funcionamiento incluso sin conexión.
                  </p>

                  {canInstallPwa && (
                    <button
                      type="button"
                      data-autofocus
                      className="btn btn-primary"
                      style={{ width: '100%', padding: '10px 14px' }}
                      disabled={installing}
                      onClick={handleInstall}
                    >
                      <Download size={16} aria-hidden="true" />
                      {installing ? 'Abriendo instalador...' : 'Instalar aplicación ahora'}
                    </button>
                  )}

                  {isIos ? (
                    <div className="panel-card" style={{ padding: 14 }}>
                      <div
                        style={{
                          fontWeight: 600,
                          marginBottom: 8,
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6,
                        }}
                      >
                        <Smartphone size={16} aria-hidden="true" />
                        Instalar en iPhone o iPad (Safari)
                      </div>
                      <ol
                        style={{
                          margin: 0,
                          paddingLeft: 18,
                          color: 'var(--text-secondary)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 8,
                        }}
                      >
                        <li>
                          Pulsa el botón{' '}
                          <strong style={{ color: 'var(--text-primary)' }}>
                            Compartir <Share size={13} style={{ verticalAlign: 'middle' }} />
                          </strong>{' '}
                          en la barra inferior de Safari.
                        </li>
                        <li>
                          Elige{' '}
                          <strong style={{ color: 'var(--text-primary)' }}>
                            Añadir a pantalla de inicio{' '}
                            <PlusSquare size={13} style={{ verticalAlign: 'middle' }} />
                          </strong>{' '}
                          y confirma.
                        </li>
                      </ol>
                    </div>
                  ) : !canInstallPwa ? (
                    <div className="panel-card" style={{ padding: 14 }}>
                      <div
                        style={{
                          fontWeight: 600,
                          marginBottom: 8,
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6,
                        }}
                      >
                        <Monitor size={16} aria-hidden="true" />
                        Instalar desde tu navegador
                      </div>
                      <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: 'var(--text-sm)' }}>
                        En Chrome o Edge, abre el menú del navegador y pulsa{' '}
                        <strong style={{ color: 'var(--text-primary)' }}>Instalar Tasks Done</strong>{' '}
                        o el icono de instalación en la barra de direcciones. En Android, elige{' '}
                        <strong style={{ color: 'var(--text-primary)' }}>Instalar aplicación</strong>{' '}
                        o <strong style={{ color: 'var(--text-primary)' }}>Añadir a pantalla de inicio</strong>.
                      </p>
                    </div>
                  ) : null}

                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 6,
                      fontSize: 'var(--text-sm)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    <span>Ventana propia sin barras del navegador.</span>
                    <span>Accesos rápidos desde el icono: Nueva tarea, Hoy y Próximo.</span>
                    <span>Funciona sin conexión con guardado local automático.</span>
                  </div>
                </>
              )}
            </div>

            <div className="modal-footer" style={{ justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setInstallModalOpen(false)}
              >
                Cerrar
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
