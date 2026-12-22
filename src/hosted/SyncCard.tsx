/** Settings → Data inside Claude: is the library safe in the account, and what it holds. */
import { useState } from 'react';
import { CloudCheck, CloudOff, CloudUpload, RefreshCw, type LucideIcon } from 'lucide-react';
import { Badge, Button, Skeleton } from '@/components/ui';
import { useLibraryCounts } from '@/features/data/StorageCard';
import { Stat } from '@/features/data/ui';
import { SectionHeading } from '@/features/settings/ui';
import { timeAgo } from '@/lib/utils';
import { isMemoryOnly } from './storage';
import { useSync, type SyncPhase } from './syncState';

export const SYNC_COPY: Record<SyncPhase, { title: string; text: string; tone: 'success' | 'warning' | 'neutral'; badge: string; icon: LucideIcon }> = {
  connecting: { title: 'Finding your library…', text: 'Connecting to your Claude account.', tone: 'neutral', badge: 'Connecting', icon: CloudUpload },
  syncing: { title: 'Saving to your Claude account…', text: 'You can carry on while this happens.', tone: 'neutral', badge: 'Saving', icon: CloudUpload },
  saved: { title: 'Saved in your Claude account', text: 'Only you can see it. Open this page on another device and your library is there too.', tone: 'success', badge: 'Up to date', icon: CloudCheck },
  waiting: { title: 'Not saved to your account yet', text: 'Your Claude account couldn’t be reached. Your work is safe on this device, and the app keeps trying.', tone: 'warning', badge: 'Waiting', icon: CloudOff },
  full: { title: 'Your library’s space is full', text: 'New work stays on this device only. Empty the Bin or delete old documents to make room, and make a backup.', tone: 'warning', badge: 'Full', icon: CloudOff },
  off: { title: 'Only on this device', text: 'This page has no private storage in your Claude account here, so your library isn’t copied anywhere. Make a backup now and then.', tone: 'warning', badge: 'Not saved', icon: CloudOff },
};

/** What to say when nothing on this device lasts either. */
const MEMORY_TEXT = 'This browser doesn’t let the page keep anything, so what isn’t in your Claude account is lost when you close it. Make a backup first.';

export function SyncCard() {
  const { phase, pending, savedAt } = useSync();
  const counts = useLibraryCounts();
  const [busy, setBusy] = useState(false);
  const copy = SYNC_COPY[phase];
  const Icon = copy.icon;
  const lost = isMemoryOnly() && copy.tone === 'warning';

  const sync = async () => {
    setBusy(true);
    await (await import('./sync')).syncNow({ pull: true });
    setBusy(false);
  };

  return (
    <section>
      <SectionHeading className="mb-2 px-1 text-[13px] font-semibold tracking-[-0.005em] text-fg-muted">Your library</SectionHeading>
      <div className="card p-5">
        <div className="flex flex-wrap items-start gap-x-4 gap-y-4">
          <div className="flex min-w-[15rem] flex-1 gap-3.5">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent-ink" aria-hidden>
              <Icon size={20} />
            </span>
            <div className="min-w-0" role="status">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <p className="text-[15.5px] font-semibold tracking-tight text-fg">{copy.title}</p>
                <Badge tone={copy.tone} dot>
                  {copy.badge}
                </Badge>
              </div>
              <p className="mt-1 text-[13.5px] leading-relaxed text-fg-muted">{lost ? MEMORY_TEXT : copy.text}</p>
              {(savedAt > 0 || pending > 0) && (
                <p className="mt-1 text-[12.5px] text-fg-subtle">
                  {pending > 0 ? `${pending.toLocaleString('en-GB')} ${pending === 1 ? 'change' : 'changes'} to save` : `Last saved ${timeAgo(savedAt)}`}
                </p>
              )}
            </div>
          </div>
          {phase !== 'off' && phase !== 'connecting' && (
            <Button size="sm" variant="secondary" icon={RefreshCw} loading={busy} onClick={() => void sync()}>
              Sync now
            </Button>
          )}
        </div>
        <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {counts ? (
            <>
              <Stat value={counts.docs.toLocaleString('en-GB')} label="Documents" />
              <Stat value={counts.folders.toLocaleString('en-GB')} label="Folders" />
              <Stat value={counts.versions.toLocaleString('en-GB')} label="Versions" />
              <Stat value={counts.trashed.toLocaleString('en-GB')} label="In the Bin" />
            </>
          ) : (
            Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-[62px] rounded-2xl" />)
          )}
        </div>
      </div>
    </section>
  );
}

/** On the home screen, only when the library isn't getting to the account. */
export function SyncNotice() {
  const phase = useSync((s) => s.phase);
  const copy = SYNC_COPY[phase];
  if (copy.tone !== 'warning') return null;
  const Icon = copy.icon;
  return (
    <div className="card flex gap-3.5 p-4 sm:px-5" role="status">
      <Icon size={19} className="mt-0.5 shrink-0 text-warning" aria-hidden />
      <div className="min-w-0">
        <p className="text-[14.5px] font-semibold text-fg">{copy.title}</p>
        <p className="mt-0.5 text-[13px] leading-relaxed text-fg-muted">{isMemoryOnly() ? MEMORY_TEXT : copy.text}</p>
      </div>
    </div>
  );
}
