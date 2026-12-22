/** Preview a backup, then merge it into the library or replace the library with it. */
import { useState } from 'react';
import { GitMerge, Replace, type LucideIcon } from 'lucide-react';
import { Button, Sheet } from '@/components/ui';
import { STORAGE_COPY, storageProblem } from '@/db/errors';
import { radioGroupKeys, radioTabIndex } from '@/lib/radioKeys';
import { cn, formatDate } from '@/lib/utils';
import { confirmDialog, toast } from '@/stores/ui';
import { applyBackup, type InspectedBackup } from './backup';
import { useLibraryCounts } from './StorageCard';
import { plural } from './ui';
import { HOSTED } from '@/lib/hosted';

type Mode = 'merge' | 'replace';

const MODES: { id: Mode; icon: LucideIcon; title: string; body: string }[] = [
  {
    id: 'merge',
    icon: GitMerge,
    title: 'Merge with my library',
    body: 'Adds what’s missing and keeps the newer copy of anything in both. Nothing here is deleted. Things you deleted for good come back if the backup has them.',
  },
  {
    id: 'replace',
    icon: Replace,
    title: 'Replace my library',
    body: 'Deletes everything on this device first, then restores the backup exactly, settings included.',
  },
];

const MODE_IDS = MODES.map((m) => m.id);

function summaryLine(s: InspectedBackup['summary']): string {
  const parts = [plural(s.docs, 'document'), plural(s.folders, 'folder')];
  if (s.versions) parts.push(plural(s.versions, 'version'));
  if (s.chats) parts.push(plural(s.chats, 'chat'));
  return parts.join(' · ');
}

export function RestoreSheet({ backup, fileName, onClose }: { backup: InspectedBackup | null; fileName: string; onClose: () => void }) {
  const [mode, setMode] = useState<Mode>('merge');
  const [busy, setBusy] = useState(false);
  const current = useLibraryCounts();

  const restore = async () => {
    if (!backup) return;
    if (mode === 'replace') {
      const here = current ? plural(current.docs, 'document') : 'the documents';
      const ok = await confirmDialog({
        title: 'Replace your library?',
        message: `This deletes ${here} on this device and puts the ${plural(backup.summary.docs, 'document')} from the backup in their place. Research that’s running is kept. This can’t be undone.`,
        confirmLabel: 'Replace library',
        danger: true,
      });
      if (!ok) return;
    }
    setBusy(true);
    try {
      const res = await applyBackup(backup.data, mode);
      toast({
        tone: 'success',
        title: 'Backup restored',
        description:
          mode === 'replace'
            ? `Your library now matches the backup: ${plural(backup.summary.docs, 'document')}.`
            : res.docs || res.folders
              ? `${plural(res.docs, 'document')} and ${plural(res.folders, 'folder')} added or updated.`
              : 'Everything in the backup was already here.',
      });
      onClose();
    } catch (err) {
      console.error('[data] restore failed', err);
      const storage = storageProblem(err);
      toast({
        tone: 'danger',
        title: 'Couldn’t restore this backup',
        description: err instanceof Error && err.name === 'BackupError' ? err.message : `Nothing was changed. ${storage ? STORAGE_COPY[storage].message : 'Please try again.'}`,
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet
      open={!!backup}
      onClose={() => !busy && onClose()}
      dismissible={!busy}
      size="sm"
      title="Restore from backup"
      description={backup ? `Made ${formatDate(backup.exportedAt, true)}` : undefined}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant={mode === 'replace' ? 'danger' : 'primary'} loading={busy} onClick={() => void restore()}>
            {mode === 'replace' ? 'Replace library' : 'Merge backup'}
          </Button>
        </>
      }
    >
      {backup && (
        <div className="flex flex-col gap-4">
          <div className="rounded-2xl bg-surface-2 px-4 py-3">
            <p className="truncate text-[13px] text-fg-subtle" title={fileName}>
              {fileName}
            </p>
            <p className="mt-0.5 text-[14.5px] font-medium text-fg">{summaryLine(backup.summary)}</p>
          </div>
          <div role="radiogroup" aria-label="How to restore" onKeyDown={radioGroupKeys(MODE_IDS, mode, setMode)} className="flex flex-col gap-2.5">
            {MODES.map(({ id, icon: Icon, title, body }) => {
              const selected = mode === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  tabIndex={radioTabIndex(MODE_IDS, mode, id)}
                  onClick={() => setMode(id)}
                  disabled={busy}
                  className={cn(
                    'flex w-full items-start gap-3 rounded-2xl border px-4 py-3.5 text-left transition-[border-color,background,box-shadow]',
                    selected
                      ? id === 'replace'
                        ? 'border-danger/60 bg-danger-soft shadow-[0_0_0_3px_color-mix(in_oklab,var(--danger)_14%,transparent)]'
                        : 'border-accent/60 bg-accent-soft shadow-[0_0_0_3px_color-mix(in_oklab,var(--accent)_14%,transparent)]'
                      : 'border-line bg-surface hover:bg-surface-2',
                  )}
                >
                  <Icon size={19} strokeWidth={2} className={cn('mt-0.5 shrink-0', selected ? (id === 'replace' ? 'text-danger' : 'text-accent-ink') : 'text-fg-subtle')} aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[14.5px] font-semibold text-fg">
                      {title}
                      {id === 'merge' && <span className="ml-2 align-middle text-[11.5px] font-medium text-fg-subtle">Recommended</span>}
                    </span>
                    <span className="mt-0.5 block text-[13px] leading-snug text-fg-muted">{body}</span>
                  </span>
                  <span
                    className={cn(
                      'mt-1 grid size-[18px] shrink-0 place-items-center rounded-full border-2',
                      selected ? (id === 'replace' ? 'border-danger' : 'border-accent') : 'border-line-strong',
                    )}
                    aria-hidden
                  >
                    {selected && <span className={cn('size-2 rounded-full', id === 'replace' ? 'bg-danger' : 'bg-accent')} />}
                  </span>
                </button>
              );
            })}
          </div>
          {!HOSTED && <p className="text-[12.5px] leading-relaxed text-fg-subtle">Your API key stays as it is. Backups never contain it.</p>}
        </div>
      )}
    </Sheet>
  );
}
