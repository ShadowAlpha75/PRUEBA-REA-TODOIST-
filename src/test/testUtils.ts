import { vi } from 'vitest';
import type { Task } from '../types/models';

export interface JsdomMockOptions {
  dark?: boolean;
  mobile?: boolean;
  width?: number;
}

export interface InstalledJsdomMocks {
  setDark: (dark: boolean) => void;
  setMobile: (mobile: boolean) => void;
  scrollIntoViewSpy: ReturnType<typeof vi.fn>;
  restore: () => void;
}

export function installJsdomMocks(opts: JsdomMockOptions = {}): InstalledJsdomMocks {
  let dark = Boolean(opts.dark);
  let mobile = Boolean(opts.mobile);
  const listeners = new Map<string, Set<(e: MediaQueryListEvent) => void>>();
  const prevInnerWidth = window.innerWidth;
  const prevMatchMedia = window.matchMedia;
  const prevScrollIntoView = Element.prototype.scrollIntoView;

  const evalQuery = (query: string): boolean => {
    if (query.includes('prefers-color-scheme: dark')) return dark;
    if (query.includes('max-width: 860px')) return mobile;
    return false;
  };

  const notify = (matchKey: string, matches: boolean) => {
    listeners.forEach((set, query) => {
      if (!query.includes(matchKey)) return;
      const evt = { matches, media: query } as MediaQueryListEvent;
      set.forEach((cb) => cb(evt));
    });
  };

  const matchMediaMock = vi.fn((query: string): MediaQueryList => {
    const queryListeners = listeners.get(query) ?? new Set<(e: MediaQueryListEvent) => void>();
    listeners.set(query, queryListeners);
    return {
      get matches() {
        return evalQuery(query);
      },
      media: query,
      onchange: null,
      addListener: vi.fn((cb: (e: MediaQueryListEvent) => void) => {
        queryListeners.add(cb);
      }),
      removeListener: vi.fn((cb: (e: MediaQueryListEvent) => void) => {
        queryListeners.delete(cb);
      }),
      addEventListener: vi.fn((type: string, cb: EventListenerOrEventListenerObject) => {
        if (type === 'change' && typeof cb === 'function') {
          queryListeners.add(cb as (e: MediaQueryListEvent) => void);
        }
      }),
      removeEventListener: vi.fn((type: string, cb: EventListenerOrEventListenerObject) => {
        if (type === 'change' && typeof cb === 'function') {
          queryListeners.delete(cb as (e: MediaQueryListEvent) => void);
        }
      }),
      dispatchEvent: vi.fn(() => false),
    };
  });

  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: matchMediaMock,
  });

  const targetWidth = opts.width ?? (mobile ? 390 : 1280);
  Object.defineProperty(window, 'innerWidth', {
    writable: true,
    configurable: true,
    value: targetWidth,
  });

  const scrollIntoViewSpy = vi.fn();
  Element.prototype.scrollIntoView = scrollIntoViewSpy;

  return {
    setDark(next: boolean) {
      dark = next;
      notify('prefers-color-scheme: dark', next);
    },
    setMobile(next: boolean) {
      mobile = next;
      Object.defineProperty(window, 'innerWidth', {
        writable: true,
        configurable: true,
        value: next ? 390 : 1280,
      });
      notify('max-width: 860px', next);
      window.dispatchEvent(new Event('resize'));
    },
    scrollIntoViewSpy,
    restore() {
      Object.defineProperty(window, 'matchMedia', {
        writable: true,
        configurable: true,
        value: prevMatchMedia,
      });
      Object.defineProperty(window, 'innerWidth', {
        writable: true,
        configurable: true,
        value: prevInnerWidth,
      });
      Element.prototype.scrollIntoView = prevScrollIntoView;
    },
  };
}

export async function flushRaf(): Promise<void> {
  await new Promise<void>((resolve) => {
    window.requestAnimationFrame(() => resolve());
  });
}

export function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: overrides.id ?? 'task_test',
    title: overrides.title ?? 'Tarea de prueba',
    description: overrides.description ?? '',
    projectId: overrides.projectId ?? 'inbox',
    sectionId: overrides.sectionId ?? null,
    parentId: overrides.parentId ?? null,
    priority: overrides.priority ?? 4,
    dueDate: overrides.dueDate ?? null,
    dueTime: overrides.dueTime ?? null,
    durationMinutes: overrides.durationMinutes ?? null,
    recurrence: overrides.recurrence ?? null,
    deadline: overrides.deadline ?? null,
    labelIds: overrides.labelIds ?? [],
    reminders: overrides.reminders ?? [],
    attachments: overrides.attachments ?? [],
    comments: overrides.comments ?? [],
    completed: overrides.completed ?? false,
    completedAt: overrides.completedAt ?? null,
    order: overrides.order ?? 0,
    createdAt: overrides.createdAt ?? '2026-12-22T08:00:00.000Z',
    updatedAt: overrides.updatedAt ?? '2026-12-22T08:00:00.000Z',
  };
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.trim().replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const num = Number.parseInt(full, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function relativeLuminance(rgb: [number, number, number]): number {
  const channels = rgb.map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

export function blendHex(fgHex: string, bgHex: string, alpha: number): string {
  const fg = hexToRgb(fgHex);
  const bg = hexToRgb(bgHex);
  const out = [0, 1, 2].map((i) => Math.round(fg[i] * alpha + bg[i] * (1 - alpha)));
  return `#${out.map((n) => n.toString(16).padStart(2, '0')).join('')}`;
}

export function contrastRatio(fgHex: string, bgHex: string): number {
  const l1 = relativeLuminance(hexToRgb(fgHex));
  const l2 = relativeLuminance(hexToRgb(bgHex));
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}
