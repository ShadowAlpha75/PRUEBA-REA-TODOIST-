import React, { useState } from 'react';
import { CheckCircle2, Cloud, LogOut, RefreshCw, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { loginWithEmail, loginWithGoogle, registerWithEmail } from '../services/firebase';

export const CloudAuthModal: React.FC = () => {
  const {
    cloudModalOpen,
    setCloudModalOpen,
    firebaseConfigured,
    cloudUser,
    cloudSyncing,
    cloudError,
    migrateLocalToCloud,
    signOutCloud,
    pushToast,
  } = useApp();

  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!cloudModalOpen) return null;

  const handleGoogle = async () => {
    setFormError(null);
    setBusy(true);
    try {
      await loginWithGoogle();
      pushToast('Sesión iniciada con Google · Firebase activo');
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
        pushToast('Sesión iniciada en Firebase');
      } else {
        await registerWithEmail(email, password, displayName);
        pushToast('Cuenta creada y sincronizada con Firebase');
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
    <div
      className="modal-overlay"
      onClick={() => setCloudModalOpen(false)}
      role="dialog"
      aria-modal="true"
      aria-label="Sincronización en la nube con Firebase"
    >
      <div className="modal-card sm" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 className="modal-title" style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <Cloud size={18} color="var(--accent)" /> Nube (Firebase + Firestore)
          </h2>
          <button type="button" className="icon-btn sm" onClick={() => setCloudModalOpen(false)}>
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          {(formError || cloudError) && (
            <div className="alert-banner danger" style={{ marginBottom: 12 }}>
              {formError || cloudError}
            </div>
          )}

          {cloudUser ? (
            <div>
              <div className="alert-banner success" style={{ marginBottom: 14 }}>
                <CheckCircle2 size={17} />
                <div>
                  <strong>Conectado como {cloudUser.displayName || cloudUser.email}</strong>
                  <div style={{ fontSize: 12 }}>
                    Tus tareas, proyectos, filtros y Karma se sincronizan en tiempo real con Firestore.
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
                  <RefreshCw size={14} /> {cloudSyncing ? 'Sincronizando...' : 'Resubir datos locales a Firebase'}
                </button>
                <button type="button" className="btn btn-danger" onClick={() => void signOutCloud()}>
                  <LogOut size={14} /> Cerrar sesión
                </button>
              </div>
            </div>
          ) : !firebaseConfigured ? (
            <div style={{ fontSize: 13 }}>
              <div className="alert-banner warning" style={{ marginBottom: 12 }}>
                <strong>Modo Local activo.</strong> La aplicación está funcionando al 100 % en este
                navegador. Añade las variables <code>VITE_FIREBASE_*</code> en <code>.env</code> (o
                en tu proyecto de Vercel) para activar autenticación y Firestore en la nube.
              </div>
              <ol style={{ paddingLeft: 18, color: 'var(--text-secondary)', lineHeight: 1.7 }}>
                <li>Crea un proyecto en Firebase Console y activa <strong>Auth</strong> (Google / Email) y <strong>Cloud Firestore</strong>.</li>
                <li>Publica las reglas incluidas en <code>firestore.rules</code>.</li>
                <li>Copia <code>.env.example</code> a <code>.env</code> y completa las 6 claves <code>VITE_FIREBASE_*</code>.</li>
                <li>En Vercel, añade esas mismas variables en <em>Project Settings → Environment Variables</em>.</li>
              </ol>
            </div>
          ) : (
            <div>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ width: '100%', marginBottom: 12 }}
                disabled={busy}
                onClick={() => void handleGoogle()}
              >
                Continuar con Google
              </button>

              <div style={{ textAlign: 'center', fontSize: 11.5, color: 'var(--text-tertiary)', marginBottom: 12 }}>
                o usa correo electrónico
              </div>

              <form onSubmit={handleEmailSubmit}>
                {authMode === 'register' && (
                  <div className="field">
                    <label>Nombre</label>
                    <input
                      className="input"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Tu nombre"
                    />
                  </div>
                )}
                <div className="field">
                  <label>Correo electrónico</label>
                  <input
                    type="email"
                    className="input"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>Contraseña</label>
                  <input
                    type="password"
                    className="input"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </div>
                <button type="submit" className="btn btn-primary" style={{ width: '100%' }} disabled={busy}>
                  {authMode === 'login' ? 'Iniciar sesión' : 'Crear cuenta en Firebase'}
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
      </div>
    </div>
  );
};
