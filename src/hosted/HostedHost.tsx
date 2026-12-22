/** Inside Claude, in place of PwaHost: the offline pill, and a fresh start when another window erased everything. */
import { useEffect } from 'react';
import { clearAppStorage } from '@/lib/appStorage';
import { DATA_CHANNEL } from '@/pwa/messages';
import { OfflinePill } from '@/pwa/OfflinePill';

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
  return <OfflinePill />;
}
