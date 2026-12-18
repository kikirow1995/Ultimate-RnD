import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { NAVIGATE_MESSAGE, isInAppPath } from '@/pwa/messages';

const SCRIPT = readFileSync(resolve(__dirname, '../../public/sw-notifications.js'), 'utf8');
const SCOPE = 'https://example.com/app/';

interface FakeClient {
  url: string;
  focused: boolean;
  visibilityState: string;
  focus: ReturnType<typeof vi.fn>;
  postMessage: ReturnType<typeof vi.fn>;
}

function client(url: string, extra: Partial<FakeClient> = {}): FakeClient {
  const c: FakeClient = { url, focused: false, visibilityState: 'hidden', focus: vi.fn(), postMessage: vi.fn(), ...extra };
  c.focus.mockImplementation(async () => c);
  return c;
}

async function click(clients: FakeClient[], data: unknown) {
  const handlers: Record<string, (e: unknown) => void> = {};
  const openWindow = vi.fn(async () => null);
  const self = {
    addEventListener: (type: string, fn: (e: unknown) => void) => (handlers[type] = fn),
    registration: { scope: SCOPE },
    clients: { matchAll: vi.fn(async () => clients), openWindow },
  };
  new Function('self', SCRIPT)(self);
  let done: Promise<unknown> = Promise.resolve();
  const close = vi.fn();
  handlers.notificationclick({ notification: { data, close }, waitUntil: (p: Promise<unknown>) => (done = p) });
  await done;
  return { openWindow, close };
}

describe('sw-notifications.js', () => {
  it('focuses an open window and asks it to navigate', async () => {
    const other = client('https://other.com/');
    const app = client(`${SCOPE}#/library`, { visibilityState: 'visible' });
    const { openWindow, close } = await click([other, app], { url: '/doc/abc' });
    expect(close).toHaveBeenCalled();
    expect(app.focus).toHaveBeenCalled();
    expect(app.postMessage).toHaveBeenCalledWith({ type: NAVIGATE_MESSAGE, url: '/doc/abc' });
    expect(other.focus).not.toHaveBeenCalled();
    expect(openWindow).not.toHaveBeenCalled();
  });

  it('prefers the focused window', async () => {
    const a = client(`${SCOPE}#/`, { visibilityState: 'visible' });
    const b = client(`${SCOPE}#/new`, { focused: true, visibilityState: 'visible' });
    await click([a, b], { url: '/job/1' });
    expect(b.postMessage).toHaveBeenCalled();
    expect(a.postMessage).not.toHaveBeenCalled();
  });

  it('opens the app on the page when no window is open', async () => {
    const { openWindow } = await click([], { url: '/doc/abc' });
    expect(openWindow).toHaveBeenCalledWith(`${SCOPE}#/doc/abc`);
  });

  it('ignores unsafe URLs', async () => {
    const { openWindow } = await click([], { url: 'https://evil.example/' });
    expect(openWindow).toHaveBeenCalledWith(SCOPE);
    const app = client(SCOPE);
    await click([app], { url: '//evil.example' });
    expect(app.focus).toHaveBeenCalled();
    expect(app.postMessage).not.toHaveBeenCalled();
  });

  it('isInAppPath matches the service worker rules', () => {
    expect(isInAppPath('/doc/abc')).toBe(true);
    expect(isInAppPath('//evil')).toBe(false);
    expect(isInAppPath('https://x')).toBe(false);
    expect(isInAppPath('/a b')).toBe(false);
    expect(isInAppPath(42)).toBe(false);
  });
});
