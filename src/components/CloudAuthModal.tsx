import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CheckCircle2, ChevronDown, Cloud, LogOut, RefreshCw, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { SPRING_UI } from '../lib/physics';
import { loginWithEmail, loginWithGoogle, registerWithEmail } from '../services/firebase';

export const CloudAuthModal: React.FC = () => {
  const {
    cloudModalOpen,
    setCloudModalOpen,
    firebaseConfigured,
    cloudUser,
    cloudSyncing,
    cloudError,
    pendingCloudMerge,
    resolveCloudMerge,
    migrateLocalToCloud,
    signOutCloud,
    data,
    pushToast,
    pushEscapeHandler,
  } = useApp();

  const cardRef = useRef<HTMLDivElement>(null);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useFocusTrap(cardRef, cloudModalOpen);

  useEffect(() => {
    if (!cloudModalOpen) return undefined;
    return pushEscapeHandler(() => setCloudModalOpen(false));
  }, [cloudModalOpen, setCloudModalOpen, pushEscapeHandler]);

  const handleGoogle = async () => {
    setFormError(null);
    setBusy(true);
    try {
      await loginWithGoogle();
      pushToast('Sesión iniciada con Google');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Error al iniciar sesión con Google.');
    } finally {
      setBusy(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setBusy(true);
    try {
      if (authMode === 'login') {
        await loginWithEmail(email, password);
        pushToast('Sesión iniciada correctamente');
      } else {
        await registerWithEmail(email, password, displayName);
        pushToast('Cuenta creada correctamente');
      }
      setEmail('');
      setPassword('');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Error de autenticación.');
    } finally {
      setBusy(false);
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
          onClick={() => setCloudModalOpen(false)}
        >
          <motion.div
            ref={cardRef}
            className="modal-card sm"
            role="dialog"
            aria-modal="true"
            aria-label="Sincronización en la nube"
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
                <Cloud size={18} color="var(--accent)" aria-hidden="true" /> Cuenta y nube
              </h2>
              <button
                type="button"
                className="icon-btn sm"
                aria-label="Cerrar"
                onClick={() => setCloudModalOpen(false)}
              >
                <X size={16} />
              </button>
            </div>

            <div className="modal-body">
              {(formError || cloudError) && (
                <div className="alert-banner danger" style={{ marginBottom: 12 }}>
                  {formError || cloudError}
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
                  <div className="alert-banner success" style={{ marginBottom: 14 }}>
                    <CheckCircle2 size={17} aria-hidden="true" />
                    <div>
                      <strong>Conectado como {cloudUser.displayName || cloudUser.email}</strong>
                      <div style={{ fontSize: 'var(--text-sm)' }}>
                        Tus tareas, proyectos y estadísticas se sincronizan automáticamente.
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
                      {cloudSyncing ? 'Sincronizando...' : 'Volver a subir datos locales'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger"
                      onClick={() => void signOutCloud()}
                    >
                      <LogOut size={14} aria-hidden="true" /> Cerrar sesión
                    </button>
                  </div>
                </div>
              ) : !firebaseConfigured ? (
                <div style={{ fontSize: 'var(--text-body)' }}>
                  <div className="alert-banner warning" style={{ marginBottom: 12 }}>
                    <div>
                      <strong>Guardado local activo</strong>
                      <div style={{ marginTop: 2 }}>
                        Todas tus tareas se guardan en este dispositivo y funcionan incluso sin
                        conexión. La sincronización entre dispositivos no está activada en esta
                        copia.
                      </div>
                    </div>
                  </div>
                  <details className="advanced-details">
                    <summary>
                      <ChevronDown size={14} aria-hidden="true" /> Configuración avanzada para
                      administradores
                    </summary>
                    <ol
                      style={{
                        paddingLeft: 18,
                        color: 'var(--text-secondary)',
                        fontSize: 'var(--text-sm)',
                        lineHeight: 1.7,
                        marginTop: 10,
                      }}
                    >
                      <li>
                        Crea un proyecto en Firebase Console con autenticación (Google o correo) y
                        Cloud Firestore.
                      </li>
                      <li>
                        Publica las reglas incluidas en <code>firestore.rules</code>.
                      </li>
                      <li>
                        Copia <code>.env.example</code> a <code>.env</code> y completa las claves{' '}
                        <code>VITE_FIREBASE_*</code>.
                      </li>
                      <li>
                        En tu plataforma de publicación, añade esas mismas variables en los ajustes
                        de entorno.
                      </li>
                    </ol>
                  </details>
                </div>
              ) : (
                <div>
                  <button
                    type="button"
                    data-autofocus
                    className="btn btn-secondary"
                    style={{ width: '100%', marginBottom: 12 }}
                    disabled={busy}
                    onClick={() => void handleGoogle()}
                  >
                    Continuar con Google
                  </button>

                  <div
                    style={{
                      textAlign: 'center',
                      fontSize: 'var(--text-sm)',
                      color: 'var(--text-tertiary)',
                      marginBottom: 12,
                    }}
                  >
                    o usa tu correo electrónico
                  </div>

                  <form onSubmit={handleEmailSubmit}>
                    {authMode === 'register' && (
                      <div className="field">
                        <label htmlFor="cloud-name">Nombre</label>
                        <input
                          id="cloud-name"
                          className="input"
                          value={displayName}
                          onChange={(e) => setDisplayName(e.target.value)}
                          placeholder="Tu nombre"
                        />
                      </div>
                    )}
                    <div className="field">
                      <label htmlFor="cloud-email">Correo electrónico</label>
                      <input
                        id="cloud-email"
                        type="email"
                        className="input"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="cloud-password">Contraseña</label>
                      <input
                        id="cloud-password"
                        type="password"
                        className="input"
                        required
                        minLength={6}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                      />
                    </div>
                    <button
                      type="submit"
                      className="btn btn-primary"
                      style={{ width: '100%' }}
                      disabled={busy}
                    >
                      {authMode === 'login' ? 'Iniciar sesión' : 'Crear cuenta'}
                    </button>
                  </form>

                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    style={{ width: '100%', marginTop: 10 }}
                    onClick={() => setAuthMode((m) => (m === 'login' ? 'register' : 'login'))}
                  >
                    {authMode === 'login'
                      ? '¿No tienes cuenta? Regístrate'
                      : '¿Ya tienes cuenta? Inicia sesión'}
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
