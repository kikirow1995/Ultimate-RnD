/** Inside Claude, in place of PwaHost: the offline pill, the chosen theme, and a fresh start when another window erased everything. */
import { useEffect } from 'react';
import { clearAppStorage } from '@/lib/appStorage';
import { DATA_CHANNEL } from '@/pwa/messages';
import { OfflinePill } from '@/pwa/OfflinePill';
import { getSettings, resolvedTheme } from '@/stores/settings';

export function HostedHost() {
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel(DATA_CHANNEL);
    channel.onmessage = (e: MessageEvent) => {
      if ((e.data as { type?: string } | null)?.type !== 'erased') return;
      clearAppStorage('session');
      location.reload();
    };
    return () => channel.close();
  }, []);
  // Claude's viewer puts its own theme on the page. The one chosen in Settings wins.
  useEffect(() => {
    const html = document.documentElement;
    const keep = () => {
      const theme = resolvedTheme(getSettings().theme);
      if (html.dataset.theme !== theme) html.dataset.theme = theme;
    };
    const observer = new MutationObserver(keep);
    observer.observe(html, { attributeFilter: ['data-theme'] });
    return () => observer.disconnect();
  }, []);
  return <OfflinePill />;
}
