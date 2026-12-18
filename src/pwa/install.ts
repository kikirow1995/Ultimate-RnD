/**
 * Installing the app: whether it is installed, whether the browser can show its own install
 * prompt (Chrome, Edge, Samsung Internet, Android), and the "Add to Home Screen" sheet with
 * step-by-step instructions everywhere else (iOS Safari above all).
 *
 * `beforeinstallprompt` can fire before this module loads, so a tiny inline script in
 * index.html also catches it and parks it on `window.__urndInstallPrompt`.
 */
import { useSyncExternalStore } from 'react';
import { currentPlatform, type InstallBrowser, type InstallPlatform, type PlatformInfo } from './platform';

export type { InstallBrowser, InstallPlatform } from './platform';

export interface InstallState {
  /** Running as an installed app (standalone display mode), or just installed from this tab. */
  installed: boolean;
  /** The browser offered a native install prompt (Chrome/Edge/Android). */
  canPrompt: boolean;
  platform: InstallPlatform;
  /** Which browser, for the right instructions. */
  browser?: InstallBrowser;
  /** iPad or Android tablet. */
  tablet?: boolean;
  /** In another app's built-in browser, which can't install: open in the real browser first. */
  inApp?: boolean;
  /** This window is the installed app (not a browser tab). */
  standalone?: boolean;
  /** iOS version (major + minor / 100) where known. */
  iosVersion?: number;
}

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform?: string }>;
}

declare global {
  interface Window {
    __urndInstallPrompt?: Event | null;
  }
}

type Override = Partial<Omit<InstallState, 'platform'>> & Partial<Pick<PlatformInfo, 'platform'>>;

const hasWindow = typeof window !== 'undefined';
const listeners = new Set<() => void>();
let deferred: BeforeInstallPromptEvent | null = hasWindow ? ((window.__urndInstallPrompt as BeforeInstallPromptEvent | null | undefined) ?? null) : null;
let installedHere = false;
let sheetOpen = false;
let override: Override | null = null;
let platformInfo: PlatformInfo | null = null;

const DISPLAY_MODES = ['standalone', 'fullscreen', 'minimal-ui', 'window-controls-overlay'];

function isStandalone(): boolean {
  if (!hasWindow) return false;
  try {
    if ((navigator as Navigator & { standalone?: boolean }).standalone === true) return true;
    return DISPLAY_MODES.some((m) => window.matchMedia?.(`(display-mode: ${m})`).matches);
  } catch {
    return false;
  }
}

function compute(): InstallState {
  platformInfo ??= currentPlatform();
  const standalone = isStandalone();
  const base: InstallState = {
    installed: standalone || installedHere,
    canPrompt: !!deferred && !standalone,
    platform: platformInfo.platform,
    browser: platformInfo.browser,
    tablet: platformInfo.tablet,
    inApp: platformInfo.inApp,
    standalone,
    iosVersion: platformInfo.iosVersion,
  };
  return override ? { ...base, ...override } : base;
}

let snapshot: InstallState = compute();
let sheetSnapshot = sheetOpen;

function emit(): void {
  snapshot = compute();
  sheetSnapshot = sheetOpen;
  listeners.forEach((l) => l());
}

if (hasWindow) {
  window.addEventListener('beforeinstallprompt', (e) => {
    // Keep the browser's own mini-infobar away; the app offers install at better moments.
    e.preventDefault();
    deferred = e as BeforeInstallPromptEvent;
    window.__urndInstallPrompt = e;
    emit();
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    window.__urndInstallPrompt = null;
    installedHere = true;
    emit();
  });
  for (const m of DISPLAY_MODES) {
    try {
      window.matchMedia?.(`(display-mode: ${m})`).addEventListener?.('change', emit);
    } catch {
      /* old Safari: no change events on media queries */
    }
  }
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/** Non-React access. */
export function getInstallState(): InstallState {
  return snapshot;
}

export function useInstallState(): InstallState {
  return useSyncExternalStore(subscribe, () => snapshot, () => snapshot);
}

/** Show the native install prompt. Resolves true if the user accepted, false otherwise (or when there is no prompt). */
export async function promptInstall(): Promise<boolean> {
  const event = deferred;
  if (!event) return false;
  try {
    await event.prompt();
    const choice = await event.userChoice;
    // A prompt can only be shown once.
    deferred = null;
    window.__urndInstallPrompt = null;
    if (choice.outcome === 'accepted') installedHere = true;
    emit();
    return choice.outcome === 'accepted';
  } catch {
    deferred = null;
    emit();
    return false;
  }
}

/** Open the "Add to Home Screen" sheet (step-by-step for iOS Safari, native prompt elsewhere). */
export function openInstallSheet(): void {
  sheetOpen = true;
  emit();
}

export function closeInstallSheet(): void {
  sheetOpen = false;
  emit();
}

export function useInstallSheetOpen(): boolean {
  return useSyncExternalStore(subscribe, () => sheetSnapshot, () => false);
}

/**
 * Development only: pretend to be another platform, browser or state (to see each install
 * guide). Pass null to go back to the real values.
 */
export function setInstallOverride(next: Override | null): void {
  override = next;
  emit();
}
