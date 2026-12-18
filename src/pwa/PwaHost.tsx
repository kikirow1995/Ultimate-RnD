/**
 * Service-worker registration (update-available and offline-ready toasts), the install
 * sheet, the offline pill, notification-click routing and the Web Share Target.
 * Mounted once in App.
 */
import { useEffect, useRef } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { go, paths } from '@/app/paths';
import { getSettings } from '@/stores/settings';
import { toast, useUI } from '@/stores/ui';
import { closeInstallSheet, getInstallState, openInstallSheet, setInstallOverride } from './install';
import { InstallSheet } from './InstallSheet';
import { DATA_CHANNEL, NAVIGATE_MESSAGE, isInAppPath } from './messages';
import { OfflinePill } from './OfflinePill';
import { parseShareTarget, stripShareParams } from './shareTarget';
import { connectUpdates, reportUpdateState } from './updates';

const HOUR = 60 * 60 * 1000;
/** Visibility-triggered checks at most this often. */
const VISIBLE_CHECK_GAP = 10 * 60 * 1000;
const OFFLINE_READY_SHOWN = 'urnd-offline-ready-shown';
const LAUNCHES = 'urnd-launches';
const INSTALL_NUDGED = 'urnd-install-nudged';

function storageGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function storageSet(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* private mode */
  }
}

/** If the app was opened by a share (?title=&text=&url=), start a research run about it. */
export function consumeShareTarget(): boolean {
  const share = parseShareTarget(location.search);
  if (!share) return false;
  // Remove the parameters first: hash navigation keeps the search part of the URL.
  history.replaceState(history.state, '', stripShareParams(location));
  useUI.getState().setComposerPrefill({ topic: share.topic });
  go(paths.newResearch);
  return true;
}

export function PwaHost() {
  const registration = useRef<ServiceWorkerRegistration | null>(null);
  const lastCheck = useRef(0);
  const updateToast = useRef<string | null>(null);

  const {
    needRefresh: [needRefresh, setNeedRefresh],
    offlineReady: [offlineReady, setOfflineReady],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, reg) {
      if (reg) registration.current = reg;
    },
    onRegisterError() {
      // Unsupported or blocked (private mode, file://): the app still works, just not offline.
      connectUpdates(null);
    },
  });

  // Look for a new version every hour and whenever the app comes back to the foreground.
  useEffect(() => {
    const check = async () => {
      const reg = registration.current;
      if (!reg || reg.installing || !navigator.onLine) return;
      lastCheck.current = Date.now();
      try {
        await reg.update();
      } catch {
        /* offline or the server is unreachable: try again later */
      }
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastCheck.current > VISIBLE_CHECK_GAP) void check();
    };
    const timer = setInterval(() => void check(), HOUR);
    document.addEventListener('visibilitychange', onVisible);
    connectUpdates({
      check: async () => {
        const reg = registration.current ?? (await navigator.serviceWorker?.getRegistration().catch(() => undefined)) ?? null;
        if (!reg) throw new Error('No service worker');
        registration.current = reg;
        lastCheck.current = Date.now();
        await reg.update();
      },
      apply: () => updateServiceWorker(true),
    });
    // No service worker in development (or in this browser): nothing to check.
    if (import.meta.env.DEV || !('serviceWorker' in navigator)) connectUpdates(null);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      connectUpdates(null);
    };
  }, [updateServiceWorker]);

  // A new version is waiting: a sticky toast until the person reloads.
  useEffect(() => {
    reportUpdateState({ needRefresh });
    if (needRefresh && !updateToast.current) {
      updateToast.current = toast({
        tone: 'accent',
        title: 'A new version is ready',
        description: 'Reload to get the latest Ultimate R&D.',
        duration: 0,
        action: { label: 'Reload', onClick: () => void updateServiceWorker(true) },
      });
    } else if (!needRefresh && updateToast.current) {
      useUI.getState().dismissToast(updateToast.current);
      updateToast.current = null;
    }
  }, [needRefresh, updateServiceWorker]);

  // First time the app is fully cached: say so, once.
  useEffect(() => {
    reportUpdateState({ offlineReady });
    if (!offlineReady || storageGet(OFFLINE_READY_SHOWN)) return;
    storageSet(OFFLINE_READY_SHOWN, '1');
    toast({ tone: 'success', title: 'Ready to work offline', description: 'Your library now opens even without a connection.' });
  }, [offlineReady]);

  // Notification clicks: the service worker asks an open window to show the right page.
  useEffect(() => {
    const sw = typeof navigator !== 'undefined' ? navigator.serviceWorker : undefined;
    if (!sw) return;
    const onMessage = (e: MessageEvent) => {
      const data = e.data as { type?: unknown; url?: unknown } | null;
      if (data?.type === NAVIGATE_MESSAGE && isInAppPath(data.url)) go(data.url);
    };
    sw.addEventListener('message', onMessage);
    return () => sw.removeEventListener('message', onMessage);
  }, []);

  // Shared to the app (Web Share Target): research it.
  useEffect(() => {
    consumeShareTarget();
  }, []);

  // Another window erased everything: start again here too.
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel(DATA_CHANNEL);
    channel.onmessage = (e: MessageEvent) => {
      if ((e.data as { type?: string } | null)?.type !== 'erased') return;
      history.replaceState(null, '', `${location.pathname}${location.search}#/welcome`);
      location.reload();
    };
    return () => channel.close();
  }, []);

  // A gentle, one-time suggestion to install, once the app has become a habit.
  useEffect(() => {
    const launches = Number(storageGet(LAUNCHES) ?? 0) + 1;
    storageSet(LAUNCHES, String(launches));
    if (launches < 3 || storageGet(INSTALL_NUDGED)) return;
    const t = setTimeout(() => {
      const s = getInstallState();
      if (s.installed || s.inApp || !getSettings().onboarded || /^#\/welcome/.test(location.hash)) return;
      if (s.platform === 'desktop' && !s.canPrompt) return;
      storageSet(INSTALL_NUDGED, '1');
      toast({
        title: s.platform === 'desktop' ? 'Install Ultimate R&D' : 'Add Ultimate R&D to your Home Screen',
        description: 'Full screen, offline reading and a notification when research finishes.',
        action: { label: 'Show me', onClick: openInstallSheet },
        duration: 12000,
      });
    }, 25_000);
    return () => clearTimeout(t);
  }, []);

  // Development helpers for screenshots and manual testing (stripped from production builds).
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const w = window as Window & { __urndPwa?: Record<string, unknown> };
    w.__urndPwa = {
      openInstallSheet,
      closeInstallSheet,
      setInstallOverride,
      simulateUpdate: () => setNeedRefresh(true),
      simulateOfflineReady: () => {
        localStorage.removeItem(OFFLINE_READY_SHOWN);
        setOfflineReady(true);
      },
      consumeShareTarget,
    };
    return () => {
      delete w.__urndPwa;
    };
  }, [setNeedRefresh, setOfflineReady]);

  return (
    <>
      <OfflinePill />
      <InstallSheet />
    </>
  );
}
