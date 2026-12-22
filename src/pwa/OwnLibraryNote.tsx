/**
 * On iPhone, iPad and Safari on a Mac the installed app starts empty. Said before installing, so
 * nobody opens the new app and thinks their library is gone, or connects Claude twice.
 */
import { FolderSync } from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { go, paths } from '@/app/paths';
import { Button } from '@/components/ui';
import { db } from '@/db/db';
import { SAMPLE_TAG } from '@/lib/sampleTag';
import { cn } from '@/lib/utils';
import { closeInstallSheet, type InstallState } from './install';
import { browserName, installStartsEmpty } from './platform';

/** Documents of the person's own, the sample aside (undefined while counting). */
export function useOwnDocCount(): number | undefined {
  return useLiveQuery(async () => {
    const rows = await db.docList.toArray();
    return rows.filter((d) => !d.deletedAt && !d.tags.includes(SAMPLE_TAG)).length;
  }, []);
}

export function OwnLibraryNote({ state, className }: { state: InstallState; className?: string }) {
  const docs = useOwnDocCount();
  if (!installStartsEmpty(state) || state.installed || state.inApp || docs === undefined) return null;
  const app = state.platform === 'ios' ? 'Home Screen app' : 'Dock app';
  const browser = browserName(state.browser);
  return (
    <div className={cn('flex gap-3 rounded-2xl bg-accent-soft px-4 py-3.5', className)}>
      <FolderSync size={18} strokeWidth={2} className="mt-0.5 shrink-0 text-accent-ink" aria-hidden />
      <div className="min-w-0 text-[13.5px] leading-relaxed text-fg-muted">
        <p className="font-semibold text-fg">{docs ? 'Take your library with you' : 'Add it before you set things up'}</p>
        <p className="mt-0.5">
          {docs
            ? `The ${app} keeps its own library, separate from ${browser}. Back up here first, then choose “Restore a backup” when you open the app. You’ll add your API key there once more.`
            : `The ${app} keeps its own library and API key, separate from ${browser}. Add it now and set everything up there.`}
        </p>
        {docs > 0 && (
          <Button
            size="sm"
            variant="secondary"
            className="mt-2.5"
            onClick={() => {
              closeInstallSheet();
              go(paths.settings('data'));
            }}
          >
            Back up first
          </Button>
        )}
      </div>
    </div>
  );
}
