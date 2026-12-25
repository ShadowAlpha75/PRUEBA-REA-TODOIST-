export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt: () => Promise<void>;
}

export function isStandalonePwa(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: window-controls-overlay)').matches ||
    Boolean(nav.standalone)
  );
}

export function isIosDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent;
  return /iPad|iPhone|iPod/.test(ua) && !('MSStream' in window);
}

let waitingWorker: ServiceWorker | null = null;

export function registerServiceWorker(onUpdateReady: () => void): () => void {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return () => {};
  }
  const base = import.meta.env.BASE_URL || '/';
  const swUrl = `${base.endsWith('/') ? base : `${base}/`}sw.js`;

  let refreshing = false;
  const onControllerChange = () => {
    if (refreshing) return;
    refreshing = true;
    window.location.reload();
  };
  navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);

  const register = () => {
    navigator.serviceWorker
      .register(swUrl, { scope: base })
      .then((reg) => {
        if (reg.waiting) {
          waitingWorker = reg.waiting;
          onUpdateReady();
        }
        reg.addEventListener('updatefound', () => {
          const worker = reg.installing;
          if (!worker) return;
          worker.addEventListener('statechange', () => {
            if (worker.state === 'installed' && navigator.serviceWorker.controller) {
              waitingWorker = worker;
              onUpdateReady();
            }
          });
        });
      })
      .catch(() => {
        // Silenciar en desarrollo local o entornos sin HTTPS
      });
  };

  let registeredLoad = false;
  if (document.readyState === 'complete') {
    register();
  } else {
    registeredLoad = true;
    window.addEventListener('load', register, { once: true });
  }

  return () => {
    navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
    if (registeredLoad) {
      window.removeEventListener('load', register);
    }
  };
}

export function applyPwaUpdate(): void {
  if (waitingWorker) {
    waitingWorker.postMessage({ type: 'SKIP_WAITING' });
  } else {
    window.location.reload();
  }
}

export function readInitialPwaAction(): {
  openQuickAdd: boolean;
  view?: 'today' | 'upcoming' | 'inbox';
} {
  if (typeof window === 'undefined') return { openQuickAdd: false };
  const params = new URLSearchParams(window.location.search);
  const action = params.get('action');
  const view = params.get('view');
  return {
    openQuickAdd: action === 'quick-add',
    view: view === 'today' || view === 'upcoming' || view === 'inbox' ? view : undefined,
  };
}
