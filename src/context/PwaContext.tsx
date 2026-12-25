import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  applyPwaUpdate as triggerPwaUpdate,
  isIosDevice,
  isStandalonePwa,
  readInitialPwaAction,
  registerServiceWorker,
} from '../lib/pwa';
import type { BeforeInstallPromptEvent } from '../lib/pwa';
import { useUiModalActions } from './UiModalContext';

export interface PwaContextValue {
  canInstallPwa: boolean;
  isInstalledPwa: boolean;
  isIos: boolean;
  isOffline: boolean;
  pwaUpdateReady: boolean;
  installPwa: () => Promise<'accepted' | 'dismissed' | 'unavailable'>;
  applyPwaUpdate: () => void;
}

const PwaContext = createContext<PwaContextValue | null>(null);

export const PwaProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { setNav, openQuickAdd, setInstallModalOpen } = useUiModalActions();

  const [installPromptEvent, setInstallPromptEvent] = useState<BeforeInstallPromptEvent | null>(
    null
  );
  const [isInstalledPwa, setIsInstalledPwa] = useState<boolean>(() => isStandalonePwa());
  const [isOffline, setIsOffline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );
  const [pwaUpdateReady, setPwaUpdateReady] = useState(false);
  const isIos = useMemo(() => isIosDevice(), []);

  useEffect(() => {
    const cleanupSw = registerServiceWorker(() => setPwaUpdateReady(true));

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPromptEvent(e as BeforeInstallPromptEvent);
    };
    const onAppInstalled = () => {
      setIsInstalledPwa(true);
      setInstallPromptEvent(null);
      setInstallModalOpen(false);
    };
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);

    const standaloneMq =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(display-mode: standalone)')
        : null;
    const onDisplayModeChange = () => setIsInstalledPwa(isStandalonePwa());

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onAppInstalled);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    if (standaloneMq) {
      if (typeof standaloneMq.addEventListener === 'function') {
        standaloneMq.addEventListener('change', onDisplayModeChange);
      } else if (typeof standaloneMq.addListener === 'function') {
        standaloneMq.addListener(onDisplayModeChange);
      }
    }

    const initialAction = readInitialPwaAction();
    if (initialAction.view) {
      setNav({ kind: initialAction.view });
    }
    if (initialAction.openQuickAdd) {
      openQuickAdd();
    }
    if (initialAction.view || initialAction.openQuickAdd) {
      try {
        window.history.replaceState({}, '', window.location.pathname);
      } catch {
        // Ignorar si history.replaceState no está permitido
      }
    }

    return () => {
      cleanupSw();
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onAppInstalled);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      if (standaloneMq) {
        if (typeof standaloneMq.removeEventListener === 'function') {
          standaloneMq.removeEventListener('change', onDisplayModeChange);
        } else if (typeof standaloneMq.removeListener === 'function') {
          standaloneMq.removeListener(onDisplayModeChange);
        }
      }
    };
  }, [openQuickAdd, setInstallModalOpen, setNav]);

  const installPwa = useCallback(async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    if (!installPromptEvent) return 'unavailable';
    try {
      await installPromptEvent.prompt();
      const { outcome } = await installPromptEvent.userChoice;
      if (outcome === 'accepted') {
        setInstallPromptEvent(null);
        setIsInstalledPwa(true);
      }
      return outcome;
    } catch {
      return 'unavailable';
    }
  }, [installPromptEvent]);

  const applyPwaUpdate = useCallback(() => {
    triggerPwaUpdate();
  }, []);

  const value = useMemo<PwaContextValue>(
    () => ({
      canInstallPwa: Boolean(installPromptEvent),
      isInstalledPwa,
      isIos,
      isOffline,
      pwaUpdateReady,
      installPwa,
      applyPwaUpdate,
    }),
    [installPromptEvent, isInstalledPwa, isIos, isOffline, pwaUpdateReady, installPwa, applyPwaUpdate]
  );

  return <PwaContext.Provider value={value}>{children}</PwaContext.Provider>;
};

export function usePwa(): PwaContextValue {
  const ctx = useContext(PwaContext);
  if (!ctx) throw new Error('usePwa debe usarse dentro de <PwaProvider>');
  return ctx;
}
