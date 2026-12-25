import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, CheckCircle2, Cloud, Copy, ExternalLink, LogOut, RefreshCw, Trash2, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { SPRING_UI } from '../lib/physics';
import {
  getAndroidChromeIntentUrl,
  getAuthErrorCode,
  isAndroidDevice,
  isEmbeddedFrame,
  isInAppBrowser,
  isPopupFallbackError,
  loginWithGoogle,
} from '../services/firebase';

const GoogleMark: React.FC = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
    <path
      fill="#4285F4"
      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
    />
    <path
      fill="#34A853"
      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
    />
    <path
      fill="#FBBC05"
      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
    />
    <path
      fill="#EA4335"
      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
    />
  </svg>
);

export const CloudAuthModal: React.FC = () => {
  const {
    cloudModalOpen,
    setCloudModalOpen,
    cloudUser,
    cloudSyncing,
    cloudError,
    pendingCloudMerge,
    resolveCloudMerge,
    migrateLocalToCloud,
    signOutCloud,
    deleteCloudAccountAndData,
    requestConfirm,
    data,
    isIos,
    isInstalledPwa,
    pushToast,
    pushEscapeHandler,
  } = useApp();

  const cardRef = useRef<HTMLDivElement>(null);
  const copyTimerRef = useRef<number | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showBrowserFallback, setShowBrowserFallback] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);

  const embedded = isEmbeddedFrame();
  const inAppBrowser = isInAppBrowser();
  const isAndroid = isAndroidDevice();

  useFocusTrap(cardRef, cloudModalOpen);

  useEffect(() => {
    setAvatarFailed(false);
  }, [cloudUser?.photoURL]);

  useEffect(() => {
    if (cloudModalOpen) {
      setFormError(null);
      setErrorCode(null);
      setShowBrowserFallback(false);
    }
  }, [cloudModalOpen]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!cloudModalOpen || pendingCloudMerge) return undefined;
    return pushEscapeHandler(() => setCloudModalOpen(false));
  }, [cloudModalOpen, pendingCloudMerge, setCloudModalOpen, pushEscapeHandler]);

  const handleGoogle = async () => {
    try {
      const loginPromise = loginWithGoogle();
      setFormError(null);
      setErrorCode(null);
      setShowBrowserFallback(false);
      setBusy(true);
      const signedIn = await loginPromise;
      if (!signedIn) return;
    } catch (err) {
      const code = getAuthErrorCode(err);
      setErrorCode(code || null);
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setShowBrowserFallback(true);
        setFormError('Se cerró la ventana de acceso antes de completar el inicio de sesión.');
      } else if (code === 'auth/unauthorized-domain') {
        setShowBrowserFallback(true);
        setFormError(
          'Este dominio todavía está terminando de autorizarse. Espera un minuto, recarga la página e inténtalo de nuevo.'
        );
      } else if (code === 'auth/popup-blocked' || isPopupFallbackError(err)) {
        setShowBrowserFallback(true);
        if (inAppBrowser) {
          setFormError(
            'El navegador interno de esta app bloquea el inicio de sesión con Google. Abre Tasks Done en Chrome o Safari.'
          );
        } else if (isIos && isInstalledPwa) {
          setFormError(
            'En iPhone, la app en pantalla de inicio puede bloquear la ventana de Google. Desactiva «Bloquear ventanas emergentes» en Ajustes > Safari o copia el enlace para abrirlo en Safari.'
          );
        } else if (isIos) {
          setFormError(
            'Safari bloqueó la ventana emergente de Google. Ve a Ajustes > Safari, desactiva «Bloquear ventanas emergentes» (o pulsa «Permitir» si aparece el aviso) y vuelve a intentarlo.'
          );
        } else if (isAndroid) {
          setFormError(
            'Tu navegador móvil bloqueó la ventana emergente de Google. Pulsa «Mostrar siempre» en el aviso inferior o permite ventanas emergentes en Menú (⋮) > Configuración > Configuración de sitios > Ventanas emergentes y redirecciones.'
          );
        } else {
          setFormError(
            'Tu navegador bloqueó la ventana emergente de Google. Permite ventanas emergentes para este sitio o abre la app en una pestaña nueva.'
          );
        }
      } else if (code === 'auth/network-request-failed') {
        setFormError('Sin conexión para conectar con Google. Revisa tu red e inténtalo de nuevo.');
      } else {
        setFormError(err instanceof Error ? err.message : 'Error al iniciar sesión con Google.');
      }
    } finally {
      setBusy(false);
    }
  };

  const initials = (cloudUser?.displayName || cloudUser?.email || 'TD').slice(0, 2).toUpperCase();
  const visibleError = formError || cloudError;
  const externalUrl = typeof window !== 'undefined' ? window.location.href : '#';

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
            setCloudModalOpen(false);
            void deleteCloudAccountAndData();
          },
        });
      },
    });
  };

  const handleCopyLink = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(externalUrl);
      } else {
        window.prompt('Copia este enlace:', externalUrl);
        return;
      }
      setCopiedLink(true);
      pushToast('Enlace copiado. Pégalo en Chrome o Safari.');
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      window.prompt('Copia este enlace:', externalUrl);
    }
  };

  return (
    <AnimatePresence>
      {cloudModalOpen && (
        <motion.div
          className="modal-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={() => {
            if (!pendingCloudMerge) setCloudModalOpen(false);
          }}
        >
          <motion.div
            ref={cardRef}
            className="modal-card sm"
            role="dialog"
            aria-modal="true"
            aria-label="Cuenta de Google y sincronización"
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
                <Cloud size={18} color="var(--accent)" aria-hidden="true" /> Cuenta de Google
              </h2>
              {!pendingCloudMerge && (
                <button
                  type="button"
                  className="icon-btn sm"
                  aria-label="Cerrar"
                  onClick={() => setCloudModalOpen(false)}
                >
                  <X size={16} />
                </button>
              )}
            </div>

            <div className="modal-body">
              {visibleError && (
                <div role="alert" className="alert-banner danger" style={{ marginBottom: 12 }}>
                  <div>
                    <div>{visibleError}</div>
                    {errorCode && (
                      <div style={{ fontSize: '0.8125rem', opacity: 0.85, marginTop: 4 }}>
                        Código: {errorCode}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {pendingCloudMerge ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div className="alert-banner info">
                    <div>
                      <strong>Se encontraron datos en este dispositivo y en tu cuenta</strong>
                      <div style={{ marginTop: 4, color: 'var(--text-secondary)' }}>
                        Local: {data.tasks.length} tareas ({data.projects.length} proyectos). Nube:{' '}
                        {pendingCloudMerge.cloudData.tasks.length} tareas (
                        {pendingCloudMerge.cloudData.projects.length} proyectos).
                      </div>
                    </div>
                  </div>
                  <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--text-secondary)' }}>
                    Elige cómo quieres continuar para no perder ninguna tarea:
                  </p>
                  <button
                    type="button"
                    data-autofocus
                    className="btn btn-primary"
                    disabled={cloudSyncing}
                    onClick={() => void resolveCloudMerge('merge')}
                  >
                    Combinar ambos (recomendado)
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={cloudSyncing}
                    onClick={() => void resolveCloudMerge('cloud')}
                  >
                    Usar solo los datos de la nube
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    disabled={cloudSyncing}
                    onClick={() => void resolveCloudMerge('local')}
                  >
                    Subir mis datos locales y reemplazar nube
                  </button>
                </div>
              ) : cloudUser ? (
                <div>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 12,
                      marginBottom: 14,
                    }}
                  >
                    <span
                      style={{
                        width: 44,
                        height: 44,
                        borderRadius: '50%',
                        overflow: 'hidden',
                        background: 'var(--accent)',
                        color: 'var(--text-inverse)',
                        display: 'grid',
                        placeItems: 'center',
                        fontWeight: 700,
                        fontSize: 'var(--text-body)',
                        flexShrink: 0,
                      }}
                    >
                      {cloudUser.photoURL && !avatarFailed ? (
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
                    <div style={{ minWidth: 0 }}>
                      <div
                        style={{
                          fontWeight: 600,
                          color: 'var(--text-primary)',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {cloudUser.displayName || cloudUser.email}
                      </div>
                      {cloudUser.email && (
                        <div
                          style={{
                            fontSize: 'var(--text-sm)',
                            color: 'var(--text-secondary)',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {cloudUser.email}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="alert-banner success" style={{ marginBottom: 14 }}>
                    <CheckCircle2 size={17} aria-hidden="true" />
                    <div>
                      <strong>Sincronizado entre dispositivos</strong>
                      <div style={{ fontSize: 'var(--text-sm)' }}>
                        Tus tareas, proyectos, filtros y reportes se actualizan automáticamente.
                      </div>
                    </div>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      disabled={cloudSyncing}
                      onClick={() => void migrateLocalToCloud()}
                    >
                      <RefreshCw size={14} aria-hidden="true" />{' '}
                      {cloudSyncing ? 'Sincronizando...' : 'Sincronizar ahora'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger"
                      onClick={() => void signOutCloud()}
                    >
                      <LogOut size={14} aria-hidden="true" /> Cerrar sesión
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ color: 'var(--danger)' }}
                      onClick={handleDeleteAccount}
                    >
                      <Trash2 size={14} aria-hidden="true" /> Eliminar mi cuenta y datos en la nube
                    </button>
                  </div>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                  <p
                    style={{
                      margin: 0,
                      fontSize: 'var(--text-body)',
                      color: 'var(--text-secondary)',
                      lineHeight: 1.55,
                    }}
                  >
                    Inicia sesión con tu cuenta de Google para mantener tus tareas, proyectos,
                    filtros y reportes sincronizados entre ordenador y móvil.
                  </p>

                  {inAppBrowser && (
                    <div className="alert-banner warning">
                      <div>
                        <strong>Navegador interno detectado</strong>
                        <div style={{ marginTop: 2, fontSize: 'var(--text-sm)' }}>
                          Google bloquea el inicio de sesión dentro del navegador interno de otras
                          apps (como WhatsApp, Gmail o mensajería). Abre este enlace en Chrome o
                          Safari.
                        </div>
                      </div>
                    </div>
                  )}

                  {embedded && !inAppBrowser && (
                    <div className="alert-banner warning">
                      <div>
                        <strong>Vista integrada detectada</strong>
                        <div style={{ marginTop: 2, fontSize: 'var(--text-sm)' }}>
                          Si Google bloquea el acceso aquí, abre Tasks Done directamente en tu
                          navegador.
                        </div>
                      </div>
                    </div>
                  )}

                  <button
                    type="button"
                    data-autofocus
                    className="btn btn-secondary"
                    style={{
                      width: '100%',
                      justifyContent: 'center',
                      gap: 10,
                      minHeight: 42,
                    }}
                    disabled={busy || cloudSyncing}
                    onClick={() => void handleGoogle()}
                  >
                    <GoogleMark />
                    <span>{busy || cloudSyncing ? 'Conectando...' : 'Continuar con Google'}</span>
                  </button>

                  {inAppBrowser && isAndroid && (
                    <a
                      href={getAndroidChromeIntentUrl(externalUrl)}
                      className="btn btn-primary btn-sm"
                      style={{ width: '100%', justifyContent: 'center', gap: 6 }}
                    >
                      <ExternalLink size={14} aria-hidden="true" />
                      Abrir en Chrome
                    </a>
                  )}

                  {(embedded || showBrowserFallback) && (
                    <a
                      href={externalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-ghost btn-sm"
                      style={{ width: '100%', justifyContent: 'center', gap: 6 }}
                    >
                      <ExternalLink size={14} aria-hidden="true" />
                      Abrir en el navegador para iniciar sesión
                    </a>
                  )}

                  {(inAppBrowser || isIos || isAndroid || showBrowserFallback) && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ width: '100%', justifyContent: 'center', gap: 6 }}
                      onClick={() => void handleCopyLink()}
                    >
                      {copiedLink ? (
                        <Check size={14} aria-hidden="true" />
                      ) : (
                        <Copy size={14} aria-hidden="true" />
                      )}
                      {copiedLink ? 'Enlace copiado' : 'Copiar enlace'}
                    </button>
                  )}

                  <p
                    style={{
                      margin: 0,
                      fontSize: 'var(--text-sm)',
                      color: 'var(--text-tertiary)',
                      lineHeight: 1.45,
                    }}
                  >
                    También puedes seguir usando la app sin iniciar sesión: los cambios se guardan
                    en este dispositivo y funcionan sin conexión.
                  </p>
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

