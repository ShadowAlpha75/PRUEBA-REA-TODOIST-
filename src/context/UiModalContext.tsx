import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import type {
  DriveAttachment,
  NavTarget,
  Priority,
  RecurrenceRule,
  Reminder,
} from '../types/models';
import { generateId } from '../lib/dateUtils';

export interface ConfirmDialogState {
  title: string;
  message: string;
  confirmLabel: string;
  secondaryLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onSecondary?: () => void;
}

export interface CreateTaskPayload {
  title: string;
  description?: string;
  projectId?: string;
  sectionId?: string | null;
  parentId?: string | null;
  priority?: Priority;
  dueDate?: string | null;
  dueTime?: string | null;
  durationMinutes?: number | null;
  recurrence?: RecurrenceRule | null;
  deadline?: string | null;
  labelIds?: string[];
  newLabelNames?: string[];
  reminders?: Reminder[];
  attachments?: DriveAttachment[];
}

export interface UiModalStateValue {
  nav: NavTarget;
  selectedTaskId: string | null;
  quickAddOpen: boolean;
  quickAddDefaults: Partial<CreateTaskPayload> | null;
  searchOpen: boolean;
  cloudModalOpen: boolean;
  settingsModalOpen: boolean;
  installModalOpen: boolean;
  confirmDialog: ConfirmDialogState | null;
}

export interface UiModalActionsValue {
  setNav: (target: NavTarget | ((prev: NavTarget) => NavTarget)) => void;
  setSelectedTaskId: (id: string | null | ((prev: string | null) => string | null)) => void;
  openQuickAdd: (defaults?: Partial<CreateTaskPayload>) => void;
  closeQuickAdd: () => void;
  setSearchOpen: (open: boolean) => void;
  setCloudModalOpen: (open: boolean) => void;
  setSettingsModalOpen: (open: boolean) => void;
  setInstallModalOpen: (open: boolean) => void;
  requestConfirm: (dialog: ConfirmDialogState) => void;
  closeConfirmDialog: () => void;
  pushEscapeHandler: (fn: () => void) => () => void;
  handleTopEscape: () => boolean;
}

const UiModalStateContext = createContext<UiModalStateValue | null>(null);
const UiModalActionsContext = createContext<UiModalActionsValue | null>(null);

export const UiModalProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [nav, setNav] = useState<NavTarget>({ kind: 'today' });
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [quickAddDefaults, setQuickAddDefaults] = useState<Partial<CreateTaskPayload> | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [cloudModalOpen, setCloudModalOpen] = useState(false);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [installModalOpen, setInstallModalOpen] = useState(false);
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null);

  const escapeStackRef = useRef<Array<{ id: string; fn: () => void }>>([]);

  const openQuickAdd = useCallback((defaults?: Partial<CreateTaskPayload>) => {
    setQuickAddDefaults(defaults ?? null);
    setQuickAddOpen(true);
  }, []);

  const closeQuickAdd = useCallback(() => {
    setQuickAddOpen(false);
    setQuickAddDefaults(null);
  }, []);

  const requestConfirm = useCallback((dialog: ConfirmDialogState) => {
    setConfirmDialog(dialog);
  }, []);

  const closeConfirmDialog = useCallback(() => {
    setConfirmDialog(null);
  }, []);

  const pushEscapeHandler = useCallback((fn: () => void) => {
    const id = generateId('esc');
    escapeStackRef.current.push({ id, fn });
    return () => {
      escapeStackRef.current = escapeStackRef.current.filter((entry) => entry.id !== id);
    };
  }, []);

  const handleTopEscape = useCallback((): boolean => {
    const stack = escapeStackRef.current;
    if (stack.length === 0) return false;
    const top = stack[stack.length - 1];
    top.fn();
    return true;
  }, []);

  const actionsValue = useMemo<UiModalActionsValue>(
    () => ({
      setNav,
      setSelectedTaskId,
      openQuickAdd,
      closeQuickAdd,
      setSearchOpen,
      setCloudModalOpen,
      setSettingsModalOpen,
      setInstallModalOpen,
      requestConfirm,
      closeConfirmDialog,
      pushEscapeHandler,
      handleTopEscape,
    }),
    [
      openQuickAdd,
      closeQuickAdd,
      requestConfirm,
      closeConfirmDialog,
      pushEscapeHandler,
      handleTopEscape,
    ]
  );

  const stateValue = useMemo<UiModalStateValue>(
    () => ({
      nav,
      selectedTaskId,
      quickAddOpen,
      quickAddDefaults,
      searchOpen,
      cloudModalOpen,
      settingsModalOpen,
      installModalOpen,
      confirmDialog,
    }),
    [
      nav,
      selectedTaskId,
      quickAddOpen,
      quickAddDefaults,
      searchOpen,
      cloudModalOpen,
      settingsModalOpen,
      installModalOpen,
      confirmDialog,
    ]
  );

  return (
    <UiModalActionsContext.Provider value={actionsValue}>
      <UiModalStateContext.Provider value={stateValue}>{children}</UiModalStateContext.Provider>
    </UiModalActionsContext.Provider>
  );
};

export function useUiModalState(): UiModalStateValue {
  const ctx = useContext(UiModalStateContext);
  if (!ctx) throw new Error('useUiModalState debe usarse dentro de <UiModalProvider>');
  return ctx;
}

export function useUiModalActions(): UiModalActionsValue {
  const ctx = useContext(UiModalActionsContext);
  if (!ctx) throw new Error('useUiModalActions debe usarse dentro de <UiModalProvider>');
  return ctx;
}

export function useUiModal(): UiModalStateValue & UiModalActionsValue {
  const state = useUiModalState();
  const actions = useUiModalActions();
  return useMemo(() => ({ ...state, ...actions }), [state, actions]);
}
