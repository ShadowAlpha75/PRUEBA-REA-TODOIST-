import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProvider } from '../../context/AppContext';
import { useWorkspaceData } from '../../context/WorkspaceContext';
import { installJsdomMocks } from '../../test/testUtils';
import { Sidebar } from '../Sidebar';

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

const WorkFavProbe: React.FC = () => {
  const { data } = useWorkspaceData();
  const work = data.projects.find((p) => p.id === 'proj_work');
  return <div data-testid="work-fav">{String(Boolean(work?.isFavorite))}</div>;
};

describe('Sidebar móvil y escritorio colapsado', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('en móvil no duplica IDs y permite ejecutar acciones del menú ... de proyectos', async () => {
    const mocks = installJsdomMocks({ mobile: true });
    try {
      const { container, getByTestId } = render(
        <AppProvider>
          <WorkFavProbe />
          <Sidebar
            collapsed={false}
            mobileOpen={true}
            onCloseMobile={() => {}}
            onCollapseDesktop={() => {}}
            onOpenProjectModal={() => {}}
          />
        </AppProvider>
      );

      await waitFor(() => {
        expect(container.querySelector('.sidebar.mobile-open')).not.toBeNull();
      });

      const ids = Array.from(container.querySelectorAll('[id]')).map((el) => el.id);
      const dupes = ids.filter((id, idx) => ids.indexOf(id) !== idx);
      expect(dupes).toEqual([]);

      const beforeFav = getByTestId('work-fav').textContent;
      const menuBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Opciones de Trabajo"]');
      expect(menuBtn).not.toBeNull();
      fireEvent.click(menuBtn!);

      const favAction = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find(
        (b) =>
          b.textContent?.includes('Quitar de favoritos') ||
          b.textContent?.includes('Añadir a favoritos')
      );
      expect(favAction).toBeDefined();
      fireEvent.click(favAction!);

      await waitFor(() => {
        expect(getByTestId('work-fav').textContent).not.toBe(beforeFav);
      });
    } finally {
      mocks.restore();
    }
  });

  it('aplica atributo inert al aside de escritorio cuando está colapsado', () => {
    const mocks = installJsdomMocks({ mobile: false });
    try {
      const { container } = render(
        <AppProvider>
          <Sidebar
            collapsed={true}
            mobileOpen={false}
            onCloseMobile={() => {}}
            onCollapseDesktop={() => {}}
            onOpenProjectModal={() => {}}
          />
        </AppProvider>
      );
      const aside = container.querySelector('aside.desktop-sidebar');
      expect(aside).not.toBeNull();
      expect(aside?.hasAttribute('inert')).toBe(true);
    } finally {
      mocks.restore();
    }
  });
});
