/** Messages between the service worker (public/sw-notifications.js) and the app. */

/** The service worker asks an open window to show an in-app path (after a notification click). */
export const NAVIGATE_MESSAGE = 'urnd:navigate';

/** An in-app hash path such as "/doc/abc" (never a full URL or protocol-relative path). */
export function isInAppPath(value: unknown): value is string {
  return typeof value === 'string' && value.length < 2048 && /^\/(?!\/)/.test(value) && !/[\s\\]/.test(value);
}

/**
 * BroadcastChannel between windows of the app. `{ type: 'erased' }`: all data was erased;
 * `{ type: 'key-removed' }`: the API key was removed.
 */
export const DATA_CHANNEL = 'urnd-data';
