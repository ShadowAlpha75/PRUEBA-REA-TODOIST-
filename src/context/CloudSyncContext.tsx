import { createContext, useContext } from 'react';
import type { User } from 'firebase/auth';
import type { WorkspaceData } from '../types/models';

export interface PendingCloudMerge {
  uid: string;
  cloudData: WorkspaceData;
}

export interface CloudSyncContextValue {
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
}

export const CloudSyncContext = createContext<CloudSyncContextValue | null>(null);

export function useCloudSync(): CloudSyncContextValue {
  const ctx = useContext(CloudSyncContext);
  if (!ctx) throw new Error('useCloudSync debe usarse dentro de <AppProvider>');
  return ctx;
}
