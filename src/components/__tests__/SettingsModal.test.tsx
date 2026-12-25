import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProvider } from '../../context/AppContext';
import { useUiModalActions } from '../../context/UiModalContext';
import { useWorkspaceData } from '../../context/WorkspaceContext';
import { flushRaf } from '../../test/testUtils';
import { ConfirmDialog } from '../ConfirmDialog';
import { SettingsModal } from '../SettingsModal';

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

const SettingsHarness: React.FC = () => {
  const { setSettingsModalOpen, requestConfirm } = useUiModalActions();
  const { data } = useWorkspaceData();
  return (
    <div>
      <button id="open-settings" type="button" onClick={() => setSettingsModalOpen(true)}>
        Abrir ajustes
      </button>
      <button
        id="open-danger"
        type="button"
        onClick={() =>
          requestConfirm({
            title: 'Borrar todo',
            message: 'Acción destructiva',
            confirmLabel: 'Eliminar',
            danger: true,
            onConfirm: () => {},
          })
        }
      >
        Confirmar peligro
      </button>
      <div data-testid="daily-goal">{data.settings.dailyGoal}</div>
      <div data-testid="weekly-goal">{data.settings.weeklyGoal}</div>
      <SettingsModal />
      <ConfirmDialog />
    </div>
  );
};

describe('SettingsModal y ConfirmDialog destructivo', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('acota metas diaria y semanal sin NaN y enfoca Cancelar en ConfirmDialog destructivo', async () => {
    const { container, getByTestId } = render(
      <AppProvider>
        <SettingsHarness />
      </AppProvider>
    );

    fireEvent.click(container.querySelector('#open-settings')!);
    const daily = await waitFor(
      () => container.querySelector<HTMLInputElement>('#settings-daily-goal')!
    );
    const weekly = container.querySelector<HTMLInputElement>('#settings-weekly-goal')!;

    fireEvent.change(daily, { target: { value: '999' } });
    expect(getByTestId('daily-goal').textContent).toBe('50');

    fireEvent.change(daily, { target: { value: '-5' } });
    expect(getByTestId('daily-goal').textContent).toBe('0');

    fireEvent.change(weekly, { target: { value: 'NaN' } });
    expect(getByTestId('weekly-goal').textContent).toBe('0');

    fireEvent.change(weekly, { target: { value: '500' } });
    expect(getByTestId('weekly-goal').textContent).toBe('250');

    fireEvent.click(container.querySelector('#open-danger')!);
    await waitFor(() => {
      const cancelBtn = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find(
        (b) => b.textContent?.trim() === 'Cancelar'
      );
      expect(cancelBtn).toBeDefined();
      expect(cancelBtn?.hasAttribute('data-autofocus')).toBe(true);
    });
    await flushRaf();
    const cancelBtn = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.textContent?.trim() === 'Cancelar'
    );
    expect(document.activeElement).toBe(cancelBtn);
  });
});
