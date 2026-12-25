import React, { useMemo } from 'react';
import type { User } from 'firebase/auth';
import type {
  CustomFilter,
  DriveAttachment,
  Label,
  NavTarget,
  Project,
  Section,
  Task,
  UserSettings,
  ViewPreference,
  WorkspaceData,
} from '../types/models';
import { CloudSyncContext, useCloudSync } from './CloudSyncContext';
import type { CloudSyncContextValue, PendingCloudMerge } from './CloudSyncContext';
import { PwaProvider, usePwa } from './PwaContext';
import type { PwaContextValue } from './PwaContext';
import {
  SelectionProvider,
  useSelection,
  useSelectionActions,
  useSelectionState,
} from './SelectionContext';
import { ToastProvider, useToast, useToastActions, useToastList } from './ToastContext';
import type { ToastItem } from './ToastContext';
import {
  UiModalProvider,
  useUiModal,
  useUiModalActions,
  useUiModalState,
} from './UiModalContext';
import type { ConfirmDialogState, CreateTaskPayload } from './UiModalContext';
import {
  WorkspaceCoreProvider,
  useWorkspaceActions,
  useWorkspaceData,
} from './WorkspaceContext';
import type {
  ProjectTemplateKey,
  UndoEntry,
  WorkspaceActionsContextValue,
  WorkspaceDataContextValue,
} from './WorkspaceContext';

export {
  CloudSyncContext,
  useCloudSync,
  usePwa,
  useSelection,
  useSelectionActions,
  useSelectionState,
  useToast,
  useToastActions,
  useToastList,
  useUiModal,
  useUiModalActions,
  useUiModalState,
  useWorkspaceActions,
  useWorkspaceData,
};

export type {
  CloudSyncContextValue,
  ConfirmDialogState,
  CreateTaskPayload,
  PendingCloudMerge,
  ProjectTemplateKey,
  PwaContextValue,
  ToastItem,
  UndoEntry,
  WorkspaceActionsContextValue,
  WorkspaceDataContextValue,
};

export interface AppContextValue {
  data: WorkspaceData;
  resolvedTheme: 'light' | 'dark';
  nav: NavTarget;
  setNav: (target: NavTarget) => void;
  selectedTaskId: string | null;
  setSelectedTaskId: (id: string | null) => void;

  selectedTaskIds: Set<string>;
  selectionMode: boolean;
  setSelectionMode: (value: boolean | ((prev: boolean) => boolean)) => void;
  toggleSelectTask: (taskId: string, shiftKey?: boolean, orderedVisibleIds?: string[]) => void;
  clearSelection: () => void;
  batchUpdateTasks: (patch: Partial<Task>) => void;
  batchCompleteTasks: () => void;
  batchDeleteTasks: () => void;

  quickAddOpen: boolean;
  quickAddDefaults: Partial<CreateTaskPayload> | null;
  openQuickAdd: (defaults?: Partial<CreateTaskPayload>) => void;
  closeQuickAdd: () => void;
  searchOpen: boolean;
  setSearchOpen: (open: boolean) => void;
  cloudModalOpen: boolean;
  setCloudModalOpen: (open: boolean) => void;
  settingsModalOpen: boolean;
  setSettingsModalOpen: (open: boolean) => void;
  installModalOpen: boolean;
  setInstallModalOpen: (open: boolean) => void;
  confirmDialog: ConfirmDialogState | null;
  requestConfirm: (dialog: ConfirmDialogState) => void;
  closeConfirmDialog: () => void;

  pushEscapeHandler: (fn: () => void) => () => void;
  handleTopEscape: () => boolean;
  undoLastAction: () => boolean;
  canUndo: boolean;

  firebaseConfigured: boolean;
  cloudUser: User | null;
  cloudSyncing: boolean;
  cloudError: string | null;
  clearCloudError: () => void;
  pendingCloudMerge: PendingCloudMerge | null;
  resolveCloudMerge: (choice: 'merge' | 'cloud' | 'local') => Promise<void>;
  migrateLocalToCloud: () => Promise<void>;
  signOutCloud: () => Promise<void>;
  deleteCloudAccountAndData: () => Promise<void>;

  driveToken: string | null;
  driveTokenExpiresAt: number | null;
  setDriveToken: (token: string | null) => void;
  setDriveSession: (token: string | null, expiresAt: number | null) => void;

  canInstallPwa: boolean;
  isInstalledPwa: boolean;
  isIos: boolean;
  isOffline: boolean;
  pwaUpdateReady: boolean;
  installPwa: () => Promise<'accepted' | 'dismissed' | 'unavailable'>;
  applyPwaUpdate: () => void;

  addTask: (payload: CreateTaskPayload) => Task;
  updateTask: (taskId: string, patch: Partial<Task>, logEdit?: boolean) => void;
  reorderTask: (
    taskId: string,
    targetTaskId: string,
    position: 'before' | 'after',
    patch?: Partial<Task>
  ) => void;
  toggleCompleteTask: (taskId: string) => void;
  deleteTask: (taskId: string) => void;
  rescheduleOverdueTo: (dateStr: string, taskIds?: string[]) => void;
  addComment: (taskId: string, text: string) => void;
  deleteComment: (taskId: string, commentId: string) => void;
  addAttachment: (taskId: string, attachment: DriveAttachment) => void;
  removeAttachment: (taskId: string, attachmentId: string) => void;

  addProject: (
    payload: Pick<Project, 'name' | 'color' | 'icon' | 'parentId' | 'isFavorite' | 'viewLayout'>,
    template?: ProjectTemplateKey
  ) => Project;
  updateProject: (projectId: string, patch: Partial<Project>) => void;
  archiveProject: (projectId: string) => void;
  deleteProject: (projectId: string) => void;
  addSection: (projectId: string, name: string) => Section;
  updateSection: (sectionId: string, patch: Partial<Section>) => void;
  deleteSection: (sectionId: string) => void;

  addLabel: (name: string, color: string, isFavorite?: boolean) => Label;
  updateLabel: (labelId: string, patch: Partial<Label>) => void;
  deleteLabel: (labelId: string) => void;
  addFilter: (payload: Omit<CustomFilter, 'id' | 'order'>) => CustomFilter;
  updateFilter: (filterId: string, patch: Partial<CustomFilter>) => void;
  deleteFilter: (filterId: string) => void;

  updateSettings: (patch: Partial<UserSettings>) => void;
  getViewPref: (viewKey: string) => ViewPreference;
  updateViewPref: (viewKey: string, patch: Partial<ViewPreference>) => void;
  replaceWorkspaceData: (nextData: WorkspaceData, syncCloud?: boolean) => Promise<void>;
  resetDemoData: () => void;

  toasts: ToastItem[];
  pushToast: (message: string, undoLabel?: string, onUndo?: () => void) => void;
  dismissToast: (id: string) => void;
}

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  return (
    <ToastProvider>
      <UiModalProvider>
        <PwaProvider>
          <SelectionProvider>
            <WorkspaceCoreProvider>{children}</WorkspaceCoreProvider>
          </SelectionProvider>
        </PwaProvider>
      </UiModalProvider>
    </ToastProvider>
  );
};

export function useApp(): AppContextValue {
  const wsData = useWorkspaceData();
  const wsActions = useWorkspaceActions();
  const uiState = useUiModalState();
  const uiActions = useUiModalActions();
  const selState = useSelectionState();
  const selActions = useSelectionActions();
  const cloud = useCloudSync();
  const pwa = usePwa();
  const toastList = useToastList();
  const toastActions = useToastActions();

  return useMemo<AppContextValue>(
    () => ({
      data: wsData.data,
      resolvedTheme: wsData.resolvedTheme,
      canUndo: wsData.canUndo,
      ...wsActions,
      ...uiState,
      ...uiActions,
      selectedTaskIds: selState.selectedTaskIds,
      selectionMode: selState.selectionMode,
      setSelectionMode: selActions.setSelectionMode,
      toggleSelectTask: selActions.toggleSelectTask,
      clearSelection: selActions.clearSelection,
      ...cloud,
      ...pwa,
      toasts: toastList.toasts,
      ...toastActions,
    }),
    [wsData, wsActions, uiState, uiActions, selState, selActions, cloud, pwa, toastList, toastActions]
  );
}
