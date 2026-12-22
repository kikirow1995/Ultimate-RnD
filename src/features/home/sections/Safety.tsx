import { useState } from 'react';
import { ShieldAlert, X } from 'lucide-react';
import { go, paths } from '@/app/paths';
import { Button } from '@/components/ui';
import { backupDue, useLastBackup, usePersisted } from '@/features/data/safety';
import { timeAgo } from '@/lib/utils';
import { openInstallSheet, useInstallState } from '@/pwa/install';
import { browserName, mayBeCleared } from '@/pwa/platform';
import { stagger } from '../ui';

const LATER_KEY = 'urnd-home-safety-later';
/** "Not now" is good for a month. */
const LATER_MS = 30 * 24 * 60 * 60 * 1000;
/** From this many documents on, a library without a recent backup is worth a mention. */
export const BACKUP_WORTH = 5;

function putOff(): boolean {
  try {
    return Date.now() - Number(localStorage.getItem(LATER_KEY)) < LATER_MS;
  } catch {
    return false;
  }
}

/**
 * The library lives on this device only. Speaks up when Safari could delete it, or when a
 * library worth keeping hasn't been backed up for a while. `docs`: the person's own documents.
 */
export function SafetyCard({ docs, step }: { docs: number; step: number }) {
  const install = useInstallState();
  const persisted = usePersisted();
  const lastBackup = useLastBackup();
  const [later, setLater] = useState(putOff);
  if (!docs || later || persisted === undefined || lastBackup === undefined) return null;

  const deletes = mayBeCleared(install, persisted);
  if (!deletes && !(docs >= BACKUP_WORTH && backupDue(lastBackup, persisted))) return null;

  const dismiss = () => {
    setLater(true);
    try {
      localStorage.setItem(LATER_KEY, String(Date.now()));
    } catch {
      /* storage blocked: hidden for this visit only */
    }
  };
  const phone = install.platform === 'ios';
  const what = docs === 1 ? 'Your document is' : `Your ${docs.toLocaleString('en-GB')} documents are`;

  return (
    <section
      aria-labelledby="home-safety"
      className="relative animate-fade-up rounded-[22px] border border-line bg-surface p-4 shadow-card sm:p-5"
      style={stagger(step)}
    >
      <button
        type="button"
        onClick={dismiss}
        aria-label="Not now"
        title="Not now"
        className="absolute top-2.5 right-2.5 grid size-8 place-items-center rounded-full text-fg-faint transition-colors hover:bg-surface-2 hover:text-fg"
      >
        <X size={15} />
      </button>
      <div className="flex items-start gap-3.5 pr-6">
        <span className="grid size-10 shrink-0 place-items-center rounded-[13px] bg-warning-soft text-warning">
          <ShieldAlert size={19} aria-hidden />
        </span>
        <div className="min-w-0">
          <h2 id="home-safety" className="text-[15px] font-semibold text-fg">
            {deletes ? 'Keep your library safe' : lastBackup ? 'Time for a new backup' : 'Your library has no backup yet'}
          </h2>
          <p className="mt-1 max-w-2xl text-[13.5px] leading-relaxed text-fg-muted">
            {deletes
              ? `${what} only here, and ${browserName(install.browser)} may delete ${docs === 1 ? 'it' : 'them'} if you don’t visit for about a week. The ${phone ? 'Home Screen' : 'Dock'} app doesn’t have that limit: back up, add the app, then restore the backup there.`
              : lastBackup
                ? `Last backup: ${timeAgo(lastBackup)}. A new one takes a few seconds, and protects your library if this device is lost or reset.`
                : `${what} only on this device. A backup takes a few seconds, and brings everything back if the device is lost or reset.`}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="soft" size="sm" onClick={() => go(paths.settings('data'))}>
              Back up
            </Button>
            {deletes && (
              <Button variant="ghost" size="sm" onClick={openInstallSheet}>
                {phone ? 'Add to Home Screen' : 'Add to Dock'}
              </Button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
