import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { generateId } from '../lib/dateUtils';

export interface ToastItem {
  id: string;
  message: string;
  undoLabel?: string;
  onUndo?: () => void;
}

export interface ToastListContextValue {
  toasts: ToastItem[];
}

export interface ToastActionsContextValue {
  pushToast: (message: string, undoLabel?: string, onUndo?: () => void) => void;
  dismissToast: (id: string) => void;
}

const ToastListContext = createContext<ToastListContextValue | null>(null);
const ToastActionsContext = createContext<ToastActionsContextValue | null>(null);

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const pushToast = useCallback((message: string, undoLabel?: string, onUndo?: () => void) => {
    const id = generateId('toast');
    setToasts((prev) => [...prev.slice(-2), { id, message, undoLabel, onUndo }]);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const actionsValue = useMemo<ToastActionsContextValue>(
    () => ({ pushToast, dismissToast }),
    [pushToast, dismissToast]
  );

  const listValue = useMemo<ToastListContextValue>(() => ({ toasts }), [toasts]);

  return (
    <ToastActionsContext.Provider value={actionsValue}>
      <ToastListContext.Provider value={listValue}>{children}</ToastListContext.Provider>
    </ToastActionsContext.Provider>
  );
};

export function useToastList(): ToastListContextValue {
  const ctx = useContext(ToastListContext);
  if (!ctx) throw new Error('useToastList debe usarse dentro de <ToastProvider>');
  return ctx;
}

export function useToastActions(): ToastActionsContextValue {
  const ctx = useContext(ToastActionsContext);
  if (!ctx) throw new Error('useToastActions debe usarse dentro de <ToastProvider>');
  return ctx;
}

export function useToast(): ToastListContextValue & ToastActionsContextValue {
  const list = useToastList();
  const actions = useToastActions();
  return useMemo(() => ({ ...list, ...actions }), [list, actions]);
}
