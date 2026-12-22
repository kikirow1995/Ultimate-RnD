/** How much this device stores, whether the browser may clear it, and what the library holds. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { HardDrive, ShieldAlert, ShieldCheck } from 'lucide-react';
import { Badge, Button, ProgressBar, Skeleton } from '@/components/ui';
import { db, requestPersistentStorage } from '@/db/db';
import { SectionHeading } from '@/features/settings/ui';
import { openInstallSheet, useInstallState } from '@/pwa/install';
import { browserName, mayBeCleared } from '@/pwa/platform';
import { toast } from '@/stores/ui';
import { storageEstimate } from './backup';
import { formatBytes } from './fileKinds';
import { Stat } from './ui';

type Estimate = Awaited<ReturnType<typeof storageEstimate>>;

export interface LibraryCounts {
  docs: number;
  folders: number;
  versions: number;
  trashed: number;
}

/** Live counts of what's in the library (trash counted separately). */
export async function countLibrary(): Promise<LibraryCounts> {
  const [docs, trashedDocs, folders, trashedFolders, versions] = await Promise.all([
    db.docs.count(),
    db.docs.where('deletedAt').above(0).count(),
    db.folders.count(),
    db.folders.where('deletedAt').above(0).count(),
    db.versions.count(),
  ]);
  return { docs: docs - trashedDocs, folders: folders - trashedFolders, versions, trashed: trashedDocs };
}

export function useLibraryCounts(): LibraryCounts | undefined {
  return useLiveQuery(countLibrary, []);
}

export function StorageCard() {
  const counts = useLibraryCounts();
  const install = useInstallState();
  const { installed } = install;
  const [estimate, setEstimate] = useState<Estimate | undefined>(undefined);
  const [asking, setAsking] = useState(false);

  const refresh = useCallback(() => {
    void storageEstimate().then(setEstimate);
  }, []);

  // Measure now, then again shortly after the library changes (the estimate lags writes a little).
  // A busy library (research writing as it goes) must not keep postponing the measurement.
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    refresh();
    return () => {
      if (pending.current) clearTimeout(pending.current);
      pending.current = null;
    };
  }, [refresh]);
  useEffect(() => {
    if (pending.current) return;
    pending.current = setTimeout(() => {
      pending.current = null;
      refresh();
    }, 800);
  }, [counts?.docs, counts?.folders, counts?.versions, counts?.trashed, refresh]);

  const ask = async () => {
    setAsking(true);
    try {
      const granted = await requestPersistentStorage();
      refresh();
      if (granted) {
        toast({ tone: 'success', title: 'Your data is protected', description: 'Your browser won’t clear it to free up space.' });
      } else if (!installed) {
        toast({
          title: 'Your browser said not yet',
          description: 'Browsers protect apps you install or use often. Install Ultimate R&D, then try again.',
          action: { label: 'How to install', onClick: openInstallSheet },
          duration: 9000,
        });
      } else {
        toast({ title: 'Your browser said not yet', description: 'It decides based on how often you use the app. Back up now and then to be safe.', duration: 7000 });
      }
    } finally {
      setAsking(false);
    }
  };

  const ratio = estimate && estimate.quota > 0 ? estimate.usage / estimate.quota : 0;
  const persisted = estimate?.persisted ?? false;
  const weekly = mayBeCleared(install, persisted);

  return (
    <section className="card relative overflow-hidden" aria-labelledby="data-storage-title">
      <div className="pointer-events-none absolute -top-24 -right-20 size-64 rounded-full bg-accent-gradient opacity-[0.1] blur-3xl" aria-hidden />
      <div className="relative p-4 sm:p-5">
        <div className="flex items-start gap-3.5">
          <span className="grid size-11 shrink-0 place-items-center rounded-[14px] bg-accent-gradient text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.25)]" aria-hidden>
            <HardDrive size={21} strokeWidth={2} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <SectionHeading id="data-storage-title" className="text-[16px] font-semibold tracking-tight text-fg">
                Storage on this device
              </SectionHeading>
              {estimate && (
                <Badge tone={persisted ? 'success' : 'neutral'} icon={persisted ? ShieldCheck : undefined}>
                  {persisted ? 'Protected' : 'Not protected'}
                </Badge>
              )}
            </div>
            <div className="mt-0.5 text-[13.5px] text-fg-muted">
              {estimate === undefined ? (
                <Skeleton className="mt-1 h-3.5 w-48" />
              ) : estimate ? (
                <>
                  <span className="font-semibold text-fg tabular-nums">{formatBytes(estimate.usage)}</span> used
                  {estimate.quota > 0 && <> · {formatBytes(Math.max(0, estimate.quota - estimate.usage))} available</>}
                </>
              ) : (
                'Everything is saved on this device only.'
              )}
            </div>
          </div>
        </div>

        {estimate && estimate.quota > 0 && <ProgressBar label="Storage used" value={ratio} className="mt-4" />}

        <div className="mt-4 grid grid-cols-3 gap-2 sm:gap-2.5">
          <Stat value={counts ? counts.docs.toLocaleString('en-GB') : '–'} label={counts?.docs === 1 ? 'Document' : 'Documents'} />
          <Stat value={counts ? counts.folders.toLocaleString('en-GB') : '–'} label={counts?.folders === 1 ? 'Folder' : 'Folders'} />
          <Stat value={counts ? counts.versions.toLocaleString('en-GB') : '–'} label={counts?.versions === 1 ? 'Version' : 'Versions'} />
        </div>

        {estimate && !persisted && (
          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl bg-surface-2 px-4 py-3">
            <div className="flex min-w-[14rem] flex-1 gap-2.5">
              <ShieldAlert size={17} strokeWidth={2} className="mt-0.5 shrink-0 text-warning" aria-hidden />
              <p className="text-[13px] leading-snug text-fg-muted">
                {weekly
                  ? `If you don’t open this library for about a week, ${browserName(install.browser)} may delete it. The installed app doesn’t have that limit.`
                  : 'Your browser may clear this data if the device runs low on space. Ask it to keep your library, and back up now and then.'}
              </p>
            </div>
            {weekly ? (
              <Button size="sm" variant="secondary" onClick={openInstallSheet}>
                How to install
              </Button>
            ) : (
              <Button size="sm" variant="secondary" loading={asking} onClick={() => void ask()}>
                Ask the browser to keep my data
              </Button>
            )}
          </div>
        )}
        {estimate && persisted && (
          <p className="mt-4 flex items-center gap-2 text-[13px] text-fg-subtle">
            <ShieldCheck size={15} className="shrink-0 text-success" aria-hidden />
            Your browser won’t clear this data on its own. Backups still protect you if you lose the device.
          </p>
        )}
      </div>
    </section>
  );
}
