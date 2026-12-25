import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { registerServiceWorker } from '../pwa';

describe('pwa y public/sw.js', () => {
  it('limpia los listeners de load y controllerchange al desmontar', () => {
    const origReadyState = Object.getOwnPropertyDescriptor(document, 'readyState');
    Object.defineProperty(document, 'readyState', {
      configurable: true,
      get: () => 'loading',
    });

    const swListeners = {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      register: vi.fn().mockResolvedValue({ waiting: null, addEventListener: vi.fn() }),
    };
    const origSw = Object.getOwnPropertyDescriptor(navigator, 'serviceWorker');
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: swListeners,
    });

    const winAdd = vi.spyOn(window, 'addEventListener');
    const winRemove = vi.spyOn(window, 'removeEventListener');

    try {
      const cleanup = registerServiceWorker(vi.fn());
      const loadCall = winAdd.mock.calls.find(([evt]) => evt === 'load');
      expect(loadCall).toBeDefined();
      expect(swListeners.addEventListener).toHaveBeenCalledWith(
        'controllerchange',
        expect.any(Function)
      );

      cleanup();
      expect(winRemove).toHaveBeenCalledWith('load', loadCall?.[1]);
      expect(swListeners.removeEventListener).toHaveBeenCalledWith(
        'controllerchange',
        expect.any(Function)
      );
    } finally {
      winAdd.mockRestore();
      winRemove.mockRestore();
      if (origReadyState) Object.defineProperty(document, 'readyState', origReadyState);
      if (origSw) Object.defineProperty(navigator, 'serviceWorker', origSw);
      else Reflect.deleteProperty(navigator, 'serviceWorker');
    }
  });

  it('public/sw.js responde HTTP 503 offline sin lanzar TypeError para recursos no cacheados', async () => {
    const swPath = resolve(process.cwd(), 'public/sw.js');
    const code = readFileSync(swPath, 'utf8');

    const handlers = new Map<string, (event: unknown) => void>();
    const fakeSelf = {
      registration: { scope: 'https://example.test/app/' },
      location: { origin: 'https://example.test' },
      clients: { claim: vi.fn().mockResolvedValue(undefined) },
      skipWaiting: vi.fn(),
      addEventListener: (type: string, cb: (event: unknown) => void) => {
        handlers.set(type, cb);
      },
    };
    const fakeCaches = {
      open: vi.fn().mockResolvedValue({
        addAll: vi.fn().mockResolvedValue(undefined),
        put: vi.fn().mockResolvedValue(undefined),
      }),
      keys: vi.fn().mockResolvedValue([]),
      delete: vi.fn().mockResolvedValue(true),
      match: vi.fn().mockResolvedValue(undefined),
    };
    const fakeFetch = vi.fn().mockRejectedValue(new TypeError('Network error'));

    const runner = new Function('self', 'caches', 'fetch', 'URL', 'Response', code);
    runner(fakeSelf, fakeCaches, fakeFetch, URL, Response);

    const fetchHandler = handlers.get('fetch');
    expect(fetchHandler).toBeDefined();

    const cases = [
      { url: 'https://example.test/app/', mode: 'navigate' },
      { url: 'https://example.test/app/sw.js', mode: 'cors' },
      { url: 'https://example.test/app/api/ping', mode: 'cors' },
      { url: 'https://example.test/app/assets/main.js', mode: 'cors' },
    ];

    for (const c of cases) {
      let responded: Promise<Response> | undefined;
      fetchHandler?.({
        request: { url: c.url, method: 'GET', mode: c.mode },
        respondWith: (p: Promise<Response>) => {
          responded = p;
        },
      });
      expect(responded).toBeDefined();
      const res = await responded!;
      expect(res.status).toBe(503);
    }
  });
});
