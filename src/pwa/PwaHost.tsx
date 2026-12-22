/// <reference types="vite-plugin-pwa/vanillajs" />
/**
 * Service-worker registration (update-available and offline-ready toasts), the install
 * sheet, the offline pill, notification-click routing and the Web Share Target.
 * Mounted once in App.
 */
import { useEffect, useRef, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';
import { go, paths } from '@/app/paths';
import { useActiveJobs } from '@/db/hooks';
import { clearAppStorage } from '@/lib/appStorage';
import { getSettings } from '@/stores/settings';
import { toast, useUI } from '@/stores/ui';
import { closeInstallSheet, getInstallState, openInstallSheet, setInstallOverride } from './install';
import { browserName, installStartsEmpty } from './platform';
import { InstallSheet } from './InstallSheet';
import { DATA_CHANNEL, NAVIGATE_MESSAGE, isInAppPath } from './messages';
import { OfflinePill } from './OfflinePill';
import { parseShareTarget, stripShareParams } from './shareTarget';
import { applyUpdate, connectUpdates, reportUpdateState, useUpdateState } from './updates';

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

interface ServiceWorkerHandle {
  registration: ServiceWorkerRegistration | null;
  failed: boolean;
  /** Activate the waiting version (the page reloads once it takes over). */
  update: (reloadPage?: boolean) => Promise<void>;
}

let serviceWorker: ServiceWorkerHandle | null = null;

/**
 * Register the service worker once per page. Not while rendering (as the useRegisterSW hook does):
 * React may render a component several times before keeping one, each render registered again,
 * and the copy that was kept could miss "installed", so the app never said it was ready offline.
 */
function startServiceWorker(): ServiceWorkerHandle {
  if (serviceWorker) return serviceWorker;
  const sw: ServiceWorkerHandle = { registration: null, failed: false, update: async () => {} };
  serviceWorker = sw;
  sw.update = registerSW({
    immediate: true,
    onRegisteredSW(_url, reg) {
      if (reg) sw.registration = reg;
    },
    onRegisterError() {
      // Unsupported or blocked (private mode, file://): the app still works, just not offline.
      sw.failed = true;
      connectUpdates(null);
    },
    onNeedRefresh: () => reportUpdateState({ needRefresh: true }),
    onOfflineReady: () => reportUpdateState({ offlineReady: true }),
  });
  return sw;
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
  const lastCheck = useRef(0);
  const updateToast = useRef<string | null>(null);
  const { needRefresh, offlineReady } = useUpdateState();
  /** Asked to wait for running research: the update is offered again when that has finished. */
  const [postponed, setPostponed] = useState(false);
  const researching = !!useActiveJobs()?.some((j) => j.status !== 'interrupted');

  // Look for a new version every hour and whenever the app comes back to the foreground.
  useEffect(() => {
    const sw = startServiceWorker();
    const check = async () => {
      const reg = sw.registration;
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
        const reg = sw.registration ?? (await navigator.serviceWorker?.getRegistration().catch(() => undefined)) ?? null;
        if (!reg) throw new Error('No service worker');
        sw.registration = reg;
        lastCheck.current = Date.now();
        await reg.update();
      },
      apply: () => sw.update(true),
    });
    // No service worker in development (or in this browser): nothing to check.
    if (import.meta.env.DEV || !('serviceWorker' in navigator) || sw.failed) connectUpdates(null);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      connectUpdates(null);
    };
  }, []);

  // A new version is waiting: a sticky toast until the person reloads.
  const offer = needRefresh && !(postponed && researching);
  useEffect(() => {
    if (offer && !updateToast.current) {
      setPostponed(false);
      updateToast.current = toast({
        tone: 'accent',
        title: 'A new version is ready',
        description: 'Reload to get the latest Ultimate R&D.',
        duration: 0,
        action: {
          label: 'Reload',
          onClick: () =>
            void applyUpdate().then((result) => {
              if (result === 'later') setPostponed(true);
            }),
        },
      });
    } else if (!offer && updateToast.current) {
      useUI.getState().dismissToast(updateToast.current);
      updateToast.current = null;
    }
  }, [offer]);

  // First time the app is fully cached: say so, once.
  useEffect(() => {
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
      // Each window has its own session storage, which outlives a reload.
      clearAppStorage('session');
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
        description: installStartsEmpty(s)
          ? `Full screen, and your library is safe there: ${browserName(s.browser)} may delete it here after a week without a visit.`
          : 'Full screen, offline reading and a notification when research finishes.',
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
      simulateUpdate: () => reportUpdateState({ needRefresh: true }),
      simulateOfflineReady: () => {
        localStorage.removeItem(OFFLINE_READY_SHOWN);
        reportUpdateState({ offlineReady: true });
      },
      consumeShareTarget,
    };
    return () => {
      delete w.__urndPwa;
    };
  }, []);

  return (
    <>
      <OfflinePill />
      <InstallSheet />
    </>
  );
}
