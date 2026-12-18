/**
 * The user's Claude API key. Kept only on this device: localStorage when "remember" is on,
 * otherwise sessionStorage (gone when the app is closed). Never written to IndexedDB,
 * backups or exports.
 */
import { useSyncExternalStore } from 'react';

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

export function getApiKey(): string {
  return current;
}

export function setApiKey(key: string, remember = true): void {
  current = key.trim();
  try {
    localStorage.removeItem(KEY);
    sessionStorage.removeItem(KEY);
    if (current) (remember ? localStorage : sessionStorage).setItem(KEY, current);
  } catch {
    /* storage unavailable: keep in memory only */
  }
  listeners.forEach((l) => l());
}

export function clearApiKey(): void {
  setApiKey('');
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

function subscribe(cb: () => void) {
  listeners.add(cb);
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) {
      current = read();
      cb();
    }
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(cb);
    window.removeEventListener('storage', onStorage);
  };
}

/** React hook: the current key ('' when not connected). */
export function useApiKey(): string {
  return useSyncExternalStore(subscribe, getApiKey, getApiKey);
}
