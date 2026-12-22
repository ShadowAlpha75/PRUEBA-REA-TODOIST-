import React from 'react';
import { X } from 'lucide-react';
import { useApp } from '../context/AppContext';

export const UndoToast: React.FC = () => {
  const { toasts, dismissToast } = useApp();
  if (toasts.length === 0) return null;

  return (
    <div className="toast-container" aria-live="polite">
      {toasts.map((toast) => (
        <div key={toast.id} className="toast-bar">
          <span>{toast.message}</span>
          {toast.onUndo && (
            <button
              type="button"
              className="toast-undo-btn"
              onClick={() => {
                toast.onUndo?.();
                dismissToast(toast.id);
              }}
            >
              {toast.undoLabel ?? 'Deshacer'}
            </button>
          )}
          <button
            type="button"
            onClick={() => dismissToast(toast.id)}
            aria-label="Cerrar notificación"
            style={{ color: '#cfcfcf', display: 'grid', placeItems: 'center' }}
          >
            <X size={15} />
          </button>
        </div>
      ))}
    </div>
  );
};
