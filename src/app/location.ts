/**
 * Where the app is, kept in the address's hash. On its own site that is "#/doc/abc" (wouter's
 * hash routing). Inside Claude only a plain name of letters, digits and hyphens reaches the
 * address people see and share, so the same path is spelled "#p--doc--abc" there.
 */
import { useSyncExternalStore } from 'react';
import { navigate as hashNavigate, useHashLocation } from 'wouter/use-hash-location';
import { HOSTED } from '@/lib/hosted';

/** "/doc/a_b" → "p--doc--a-5fb": "/" becomes "--", anything but letters and digits "-" and its code. */
export function pathToName(path: string): string {
  let out = 'p';
  for (const byte of new TextEncoder().encode(path)) {
    const c = String.fromCharCode(byte);
    out += c === '/' ? '--' : /[A-Za-z0-9]/.test(c) ? c : `-${byte.toString(16).padStart(2, '0')}`;
  }
  return out;
}

/** The path in a name made by pathToName, or null for anything else. */
export function nameToPath(name: string): string | null {
  if (!/^p--(?:--|-[0-9a-f]{2}|[A-Za-z0-9])*$/.test(name)) return null;
  const bytes: number[] = [];
  for (const [part] of name.slice(1).matchAll(/--|-[0-9a-f]{2}|[A-Za-z0-9]/g)) {
    bytes.push(part === '--' ? 0x2f : part.length === 3 ? parseInt(part.slice(1), 16) : part.charCodeAt(0));
  }
  return new TextDecoder().decode(new Uint8Array(bytes));
}

/** The part of the address after "#" for a path. */
const hashFor = (path: string): string => `#${pathToName(path.startsWith('/') ? path : `/${path}`)}`;

/** Where the frame's own address can't be changed, the path is only kept here. */
let unlisted: string | null = null;

function hostedPath(): string {
  if (unlisted !== null) return unlisted;
  const hash = location.hash.slice(1);
  if (hash.startsWith('/')) return hash;
  return nameToPath(hash) ?? '/';
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener('hashchange', onChange);
  return () => window.removeEventListener('hashchange', onChange);
}

function hostedNavigate(to: string, { replace = false, state = null }: { replace?: boolean; state?: unknown } = {}): void {
  const oldURL = location.href;
  try {
    const url = new URL(oldURL);
    url.hash = hashFor(to);
    if (replace) history.replaceState(state, '', url);
    else history.pushState(state, '', url);
    unlisted = null;
  } catch {
    unlisted = to;
  }
  window.dispatchEvent(new HashChangeEvent('hashchange', { oldURL, newURL: location.href }));
}

const useHostedLocation: typeof useHashLocation = Object.assign(
  (): [string, typeof hostedNavigate] => [useSyncExternalStore(subscribe, hostedPath, () => '/'), hostedNavigate],
  { hrefs: hashFor },
);

/** For wouter's Router. */
export const useAppLocation = HOSTED ? useHostedLocation : useHashLocation;

/** Navigate from anywhere, including non-React code. */
export const navigateTo: (to: string, opts?: { replace?: boolean }) => void = HOSTED ? hostedNavigate : hashNavigate;

/** The path the address shows now. */
export const currentPath = (): string => (HOSTED ? hostedPath() : location.hash.replace(/^#/, '') || '/');

/** The full address of a path in this window, to reload into. */
export const addressOf = (path: string): string => `${location.pathname}${location.search}${HOSTED ? hashFor(path) : `#${path}`}`;
