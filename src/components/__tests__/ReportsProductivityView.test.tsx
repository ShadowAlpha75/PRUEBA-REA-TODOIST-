import { fireEvent, render } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProvider } from '../../context/AppContext';
import { useWorkspaceData } from '../../context/WorkspaceContext';
import { getTodayStr } from '../../lib/dateUtils';
import { ReportsProductivityView } from '../ReportsProductivityView';

vi.mock('../../services/firebase', () => ({
  OperationType: {
    CREATE: 'create',
    UPDATE: 'update',
    DELETE: 'delete',
    LIST: 'list',
    GET: 'get',
    WRITE: 'write',
  },
  isFirebaseConfigured: () => false,
  subscribeToAuth: () => () => {},
  logoutFirebase: vi.fn().mockResolvedValue(undefined),
  clearFirestoreLocalCache: vi.fn().mockResolvedValue(undefined),
  deleteCurrentFirebaseUser: vi.fn().mockResolvedValue(undefined),
  getFirebaseServices: () => ({ configured: false, app: null, auth: null, db: null }),
  handleFirestoreError: vi.fn(),
  isPermissionError: () => false,
  getAuthErrorCode: () => '',
  isPopupFallbackError: () => false,
  isAndroidDevice: () => false,
  isInAppBrowser: () => false,
  getAndroidChromeIntentUrl: () => '#',
  isEmbeddedFrame: () => false,
  loginWithGoogle: vi.fn().mockResolvedValue(null),
  AppCloudError: class AppCloudError extends Error {},
}));

const SettingsProbe: React.FC = () => {
  const { data } = useWorkspaceData();
  return (
    <div data-testid="vac-state">
      {String(data.settings.vacationMode)}|{data.settings.vacationStartedAt ?? ''}
    </div>
  );
};

describe('ReportsProductivityView', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('muestra récord de racha, soporta navegación por teclado en barras y tablist, y guarda vacationStartedAt', () => {
    const { container, getByTestId } = render(
      <AppProvider>
        <SettingsProbe />
        <ReportsProductivityView />
      </AppProvider>
    );

    expect(container.textContent).toContain('Récord:');

    // Barras SVG operables por teclado
    const barBtn = container.querySelector<SVGGElement>('svg g[role="button"]');
    expect(barBtn).not.toBeNull();
    fireEvent.keyDown(barBtn!, { key: 'Enter' });
    expect(barBtn?.getAttribute('aria-pressed')).toBe('true');

    // Flechas en tablist: Productividad -> Karma
    const prodTab = container.querySelector<HTMLButtonElement>('#rep-tab-productivity')!;
    prodTab.focus();
    fireEvent.keyDown(prodTab, { key: 'ArrowRight' });
    const karmaTab = container.querySelector<HTMLButtonElement>('#rep-tab-karma')!;
    expect(karmaTab.getAttribute('aria-selected')).toBe('true');
    expect(container.querySelector('#rep-panel-karma')).not.toBeNull();

    // Activar y desactivar modo vacaciones
    const vacSwitch = container.querySelector<HTMLButtonElement>('button[aria-label="Modo vacaciones"]')!;
    fireEvent.click(vacSwitch);
    expect(getByTestId('vac-state').textContent).toBe(`true|${getTodayStr()}`);

    fireEvent.click(vacSwitch);
    expect(getByTestId('vac-state').textContent).toBe('false|');
  });
});
