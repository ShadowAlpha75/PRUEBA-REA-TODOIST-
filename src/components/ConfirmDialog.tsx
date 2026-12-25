import React, { useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertTriangle, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { SPRING_UI } from '../lib/physics';

export const ConfirmDialog: React.FC = () => {
  const { confirmDialog, closeConfirmDialog, pushEscapeHandler } = useApp();
  const cardRef = useRef<HTMLDivElement>(null);

  useFocusTrap(cardRef, Boolean(confirmDialog));

  useEffect(() => {
    if (!confirmDialog) return undefined;
    return pushEscapeHandler(closeConfirmDialog);
  }, [confirmDialog, closeConfirmDialog, pushEscapeHandler]);

  return (
    <AnimatePresence>
      {confirmDialog && (
        <motion.div
          className="modal-overlay"
          style={{ zIndex: 130 }}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={closeConfirmDialog}
        >
          <motion.div
            ref={cardRef}
            className="modal-card sm"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="confirm-dialog-title"
            aria-describedby="confirm-dialog-desc"
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 6 }}
            transition={SPRING_UI}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <h2
                id="confirm-dialog-title"
                className="modal-title"
                style={{ display: 'flex', alignItems: 'center', gap: 8 }}
              >
                {confirmDialog.danger && (
                  <AlertTriangle size={18} style={{ color: 'var(--danger)' }} aria-hidden="true" />
                )}
                {confirmDialog.title}
              </h2>
              <button
                type="button"
                className="icon-btn sm"
                aria-label="Cerrar"
                onClick={closeConfirmDialog}
              >
                <X size={16} />
              </button>
            </div>
            <div className="modal-body">
              <p
                id="confirm-dialog-desc"
                style={{ margin: 0, color: 'var(--text-secondary)', fontSize: 'var(--text-body)' }}
              >
                {confirmDialog.message}
              </p>
            </div>
            <div className="modal-footer" style={{ justifyContent: 'flex-end' }}>
              <button
                type="button"
                data-autofocus={confirmDialog.danger ? '' : undefined}
                className="btn btn-ghost"
                onClick={closeConfirmDialog}
              >
                {confirmDialog.cancelLabel ?? 'Cancelar'}
              </button>
              {confirmDialog.secondaryLabel && confirmDialog.onSecondary && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => {
                    const fn = confirmDialog.onSecondary;
                    closeConfirmDialog();
                    fn?.();
                  }}
                >
                  {confirmDialog.secondaryLabel}
                </button>
              )}
              <button
                type="button"
                data-autofocus={!confirmDialog.danger ? '' : undefined}
                className={`btn ${confirmDialog.danger ? 'btn-danger' : 'btn-primary'}`}
                onClick={() => {
                  const fn = confirmDialog.onConfirm;
                  closeConfirmDialog();
                  fn();
                }}
              >
                {confirmDialog.confirmLabel}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
