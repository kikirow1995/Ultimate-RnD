import { clsx, type ClassValue } from 'clsx';

/** Join class names (clsx). */
export function cn(...inputs: ClassValue[]): string {
  return clsx(inputs);
}

/** Random, URL-safe id. */
export function uid(prefix = ''): string {
  const raw =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().replace(/-/g, '')
      : Math.random().toString(36).slice(2) + Date.now().toString(36);
  return prefix + raw.slice(0, 20);
}

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** A short fingerprint, to tell whether a text has changed since. */
export function fingerprint(text: string): string {
  let a = 0x811c9dc5;
  let b = 0x1000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b + c, 0x5bd1e995) ^ (b >>> 13);
  }
  return `${text.length}-${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`;
}

/** Deterministic 0-359 hue from a string (cover art, avatars). */
export function hashHue(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h) % 360;
}

export function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

/** The app is in British English, so dates and numbers are too, whatever the device is set to. */
export const LOCALE = 'en-GB';

/** 12345 → "12,345". */
export function formatNumber(n: number): string {
  return n.toLocaleString(LOCALE);
}

/** Between folder names in a path: "Work › Clients". */
export const PATH_SEPARATOR = ' › ';

export function truncate(s: string, max: number): string {
  if (s.length <= max) return s;
  return s.slice(0, Math.max(0, max - 1)).trimEnd() + '…';
}

/** Rough word count of markdown (code fences and JSON blocks excluded, even one still being written). */
export function countWords(markdown: string): number {
  const prose = markdown.replace(/```[\s\S]*?(?:```|$)/g, ' ').replace(/[#>*_`|[\]()-]/g, ' ');
  const words = prose.match(/[\p{L}\p{N}'’]+/gu);
  return words ? words.length : 0;
}

export function readingMinutes(words: number): number {
  return Math.max(1, Math.round(words / 230));
}

/** "just now", "5m ago", "3h ago", "Yesterday", "Mon", "12 Mar", "12 Mar 2024". */
export function timeAgo(ts: number, now = Date.now()): string {
  const diff = now - ts;
  const min = 60_000;
  const hour = 60 * min;
  const day = 24 * hour;
  if (diff < 45_000) return 'just now';
  if (diff < hour) return `${Math.round(diff / min)}m ago`;
  if (diff < day && new Date(ts).getDate() === new Date(now).getDate()) return `${Math.round(diff / hour)}h ago`;
  const d = new Date(ts);
  const n = new Date(now);
  const yesterday = new Date(n.getFullYear(), n.getMonth(), n.getDate() - 1);
  if (d >= yesterday && d < new Date(n.getFullYear(), n.getMonth(), n.getDate())) return 'Yesterday';
  if (diff < 6 * day) return d.toLocaleDateString('en-GB', { weekday: 'short' });
  if (d.getFullYear() === n.getFullYear()) return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function formatDate(ts: number, withTime = false): string {
  const d = new Date(ts);
  return d.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    ...(withTime ? { hour: 'numeric', minute: '2-digit' } : {}),
  });
}

/** 1234 -> "1.2K", 1234567 -> "1.2M". */
export function compactNumber(n: number): string {
  return new Intl.NumberFormat('en-GB', { notation: 'compact', maximumFractionDigits: 1 }).format(n);
}

/** Dollars, with sensible precision for tiny API costs. */
export function formatUsd(n: number): string {
  if (!Number.isFinite(n)) return '$0.00';
  if (n === 0) return '$0.00';
  if (n < 0.01) return '<$0.01';
  if (n < 1000) return `$${n.toFixed(2)}`;
  return `$${Math.round(n).toLocaleString('en-GB')}`;
}

export function formatDuration(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const r = s % 60;
  if (m < 60) return r ? `${m}m ${r}s` : `${m}m`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

/** Hostname without "www.". */
export function domainOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

/** Only allow http(s) links out of AI / web content. */
export function safeHref(url: string | undefined | null): string | undefined {
  if (!url) return undefined;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : undefined;
  } catch {
    return undefined;
  }
}

export function slugify(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

/** Greeting for the time of day. */
export function greeting(date = new Date()): string {
  const h = date.getHours();
  if (h < 5) return 'Burning the midnight oil';
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
}

/** Throttle a function to at most once per `ms` (trailing call guaranteed). */
export function throttle<A extends unknown[]>(fn: (...args: A) => void, ms: number) {
  let last = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: A | null = null;
  const run = () => {
    last = Date.now();
    timer = null;
    if (pending) {
      const args = pending;
      pending = null;
      fn(...args);
    }
  };
  const throttled = (...args: A) => {
    pending = args;
    const wait = ms - (Date.now() - last);
    if (wait <= 0) run();
    else if (!timer) timer = setTimeout(run, wait);
  };
  throttled.flush = () => {
    if (timer) clearTimeout(timer);
    run();
  };
  return throttled;
}

/** Download a Blob as a file (falls back to opening it). */
/** Save a file to the device. Resolves with false when it wasn't saved (inside Claude the person is asked first). */
export async function downloadBlob(blob: Blob, filename: string): Promise<boolean> {
  if (import.meta.env.MODE === 'claude') return (await import('@/hosted/download')).saveFile(blob, filename);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
  return true;
}

/**
 * True while focus is inside an open dialog or sheet. Page-level focus moves (a new route's
 * heading) must not pull focus out from under it, or typing goes nowhere.
 */
export const focusInDialog = (): boolean => typeof document !== 'undefined' && !!document.activeElement?.closest('[aria-modal="true"]');

export const isStandalone = (): boolean =>
  typeof window !== 'undefined' &&
  (window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true);

export const isIOS = (): boolean =>
  typeof navigator !== 'undefined' &&
  (/iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
