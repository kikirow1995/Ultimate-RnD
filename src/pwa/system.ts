/**
 * Small wrappers around device APIs used while research runs in the background:
 * screen wake lock, system notifications and the app-icon badge. All of them fail
 * silently where unsupported (e.g. notifications in an iOS browser tab).
 */

/* ───────────── Wake lock ───────────── */

let wakeLock: WakeLockSentinel | null = null;
let wakeHolders = 0;

async function requestLock() {
  try {
    if (!('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
    if (wakeLock && !wakeLock.released) return;
    wakeLock = await navigator.wakeLock.request('screen');
    wakeLock.addEventListener?.('release', () => {
      wakeLock = null;
    });
  } catch {
    wakeLock = null;
  }
}

if (typeof document !== 'undefined') {
  // The browser releases the lock when the page is hidden; take it back on return.
  document.addEventListener('visibilitychange', () => {
    if (wakeHolders > 0 && document.visibilityState === 'visible') void requestLock();
  });
}

/**
 * Keep the screen on while work runs. Returns a release function; the lock is held
 * while at least one holder has not released.
 */
export async function acquireWakeLock(): Promise<() => void> {
  wakeHolders++;
  await requestLock();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    wakeHolders = Math.max(0, wakeHolders - 1);
    if (wakeHolders === 0 && wakeLock) {
      void wakeLock.release().catch(() => {});
      wakeLock = null;
    }
  };
}

/* ───────────── Notifications ───────────── */

export function notificationsSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function notificationPermission(): NotificationPermission | 'unsupported' {
  return notificationsSupported() ? Notification.permission : 'unsupported';
}

/** Ask for permission. Must be called from a user gesture on iOS. */
export async function requestNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (!notificationsSupported()) return 'unsupported';
  if (Notification.permission !== 'default') return Notification.permission;
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

/**
 * Show a system notification (only when the app is not in the foreground).
 * `url` is an in-app hash path (e.g. "/doc/abc") opened when the notification is tapped.
 */
export async function notify(opts: { title: string; body?: string; url?: string; tag?: string; force?: boolean }): Promise<void> {
  if (!notificationsSupported() || Notification.permission !== 'granted') return;
  if (!opts.force && document.visibilityState === 'visible') return;
  const data = { url: opts.url };
  const options: NotificationOptions = {
    body: opts.body,
    tag: opts.tag,
    data,
    icon: './icons/icon-192.png',
    badge: './icons/icon-192.png',
  };
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) {
      await reg.showNotification(opts.title, options);
      return;
    }
  } catch {
    /* fall through */
  }
  try {
    const n = new Notification(opts.title, options);
    n.onclick = () => {
      window.focus();
      if (opts.url) location.hash = opts.url;
      n.close();
    };
  } catch {
    /* Some browsers only allow notifications from a service worker. */
  }
}

/* ───────────── App badge ───────────── */

export function setAppBadge(count: number): void {
  try {
    const nav = navigator as Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
    if (count > 0) void nav.setAppBadge?.(count).catch(() => {});
    else void nav.clearAppBadge?.().catch(() => {});
  } catch {
    /* unsupported */
  }
}

/* ───────────── Haptics ───────────── */

/** A tiny vibration on supporting devices (Android). No-op elsewhere. */
export function haptic(pattern: number | number[] = 8): void {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* unsupported */
  }
}
