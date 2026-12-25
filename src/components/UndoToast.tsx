import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { X } from 'lucide-react';
import { useToastActions, useToastList } from '../context/ToastContext';
import type { ToastItem } from '../context/ToastContext';
import { SPRING_UI } from '../lib/physics';

const TOAST_DURATION_MS = 5200;

const ToastEntry: React.FC<{ toast: ToastItem; onDismiss: (id: string) => void }> = ({
  toast,
  onDismiss,
}) => {
  const [paused, setPaused] = useState(false);
  const remainingRef = useRef(TOAST_DURATION_MS);
  const startedRef = useRef(Date.now());

  useEffect(() => {
    if (paused) return undefined;
    startedRef.current = Date.now();
    const timer = window.setTimeout(() => {
      onDismiss(toast.id);
    }, remainingRef.current);
    return () => {
      remainingRef.current = Math.max(0, remainingRef.current - (Date.now() - startedRef.current));
      window.clearTimeout(timer);
    };
  }, [paused, toast.id, onDismiss]);

  return (
    <motion.div
      className="toast-bar"
      role="status"
      initial={{ opacity: 0, y: 16, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 10, scale: 0.96 }}
      transition={SPRING_UI}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <span>{toast.message}</span>
      {toast.onUndo && (
        <button
          type="button"
          className="toast-undo-btn"
          onClick={() => {
            toast.onUndo?.();
            onDismiss(toast.id);
          }}
        >
          {toast.undoLabel ?? 'Deshacer'}
        </button>
      )}
      <button
        type="button"
        onClick={() => onDismiss(toast.id)}
        aria-label="Cerrar notificación"
        style={{ color: '#cbd5e1', display: 'grid', placeItems: 'center' }}
      >
        <X size={15} />
      </button>
      <div className="undo-progress-bar" aria-hidden="true" />
    </motion.div>
  );
};

export const UndoToast: React.FC = () => {
  const { toasts } = useToastList();
  const { dismissToast } = useToastActions();

  return (
    <div className="toast-container" aria-live="polite">
      <AnimatePresence>
        {toasts.map((toast) => (
          <ToastEntry key={toast.id} toast={toast} onDismiss={dismissToast} />
        ))}
      </AnimatePresence>
    </div>
  );
};
