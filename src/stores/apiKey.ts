/**
 * The user's Claude API key. Kept only on this device: localStorage when "remember" is on,
 * otherwise sessionStorage (gone when the app is closed). Never written to IndexedDB,
 * backups or exports.
 */
import { useSyncExternalStore } from 'react';
import { DATA_CHANNEL } from '@/pwa/messages';

const KEY = 'urnd-api-key';
const listeners = new Set<() => void>();

function read(): string {
  try {
    return localStorage.getItem(KEY) ?? sessionStorage.getItem(KEY) ?? '';
  } catch {
    return '';
  }
}

let current = read();

function changeTo(key: string): void {
  if (key === current) return;
  current = key;
  listeners.forEach((l) => l());
}

export function getApiKey(): string {
  return current;
}

export function setApiKey(key: string, remember = true): void {
  const next = key.trim();
  try {
    localStorage.removeItem(KEY);
    sessionStorage.removeItem(KEY);
    if (next) (remember ? localStorage : sessionStorage).setItem(KEY, next);
  } catch {
    /* storage unavailable: keep in memory only */
  }
  changeTo(next);
}

/** Forget the key, in every window of the app. */
export function clearApiKey(): void {
  setApiKey('');
  windows?.postMessage({ type: 'key-removed' });
}

/** Masked for display: "sk-ant-…a1b2". */
export function maskKey(key: string): string {
  if (!key) return '';
  if (key.length <= 12) return '••••';
  return `${key.slice(0, 7)}…${key.slice(-4)}`;
}

export function looksLikeApiKey(key: string): boolean {
  return /^sk-ant-[A-Za-z0-9_-]{20,}$/.test(key.trim());
}

/* ───────────── Other windows ───────────── */

/**
 * A remembered key is shared by every window, which the browser reports. A key for one session
 * is in its own window only, so removing it everywhere takes a message.
 */
const windows = listenToOtherWindows();

function listenToOtherWindows(): BroadcastChannel | null {
  if (typeof window === 'undefined') return null;
  window.addEventListener('storage', (e) => {
    if (e.key === KEY || e.key === null) changeTo(read());
  });
  if (typeof BroadcastChannel === 'undefined') return null;
  try {
    const channel = new BroadcastChannel(DATA_CHANNEL);
    channel.onmessage = (e: MessageEvent) => {
      if ((e.data as { type?: unknown } | null)?.type === 'key-removed') setApiKey('');
    };
    return channel;
  } catch {
    return null;
  }
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

/** React hook: the current key ('' when not connected). */
export function useApiKey(): string {
  return useSyncExternalStore(subscribe, getApiKey, getApiKey);
}
