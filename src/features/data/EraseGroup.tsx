/** Danger zone: erase everything on this device (type ERASE to confirm). */
import { useId, useState } from 'react';
import { Download, Trash2, TriangleAlert } from 'lucide-react';
import { Button, Input, Sheet } from '@/components/ui';
import { downloadBlob } from '@/lib/utils';
import { toast } from '@/stores/ui';
import { backupFileName, exportBackup } from './backup';
import { ERASE_WORD, eraseEverything } from './erase';
import { useLibraryCounts } from './StorageCard';
import { Group, Row, plural } from './ui';
import { HOSTED } from '@/lib/hosted';

function EraseSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const counts = useLibraryCounts();
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState<'erase' | 'backup' | null>(null);
  const inputId = useId();
  const confirmed = typed.trim().toUpperCase() === ERASE_WORD;

  const close = () => {
    if (busy === 'erase') return;
    setTyped('');
    onClose();
  };

  const backUpFirst = async () => {
    setBusy('backup');
    try {
      const blob = await exportBackup();
      if (await downloadBlob(blob, backupFileName())) toast({ tone: 'success', title: 'Backup saved', description: 'Check that it downloaded before you erase.' });
    } catch {
      toast({ tone: 'danger', title: 'Couldn’t make a backup', description: 'Nothing was erased.' });
    } finally {
      setBusy(null);
    }
  };

  const erase = async () => {
    if (!confirmed) return;
    setBusy('erase');
    try {
      await eraseEverything();
    } catch (err) {
      setBusy(null);
      toast({ tone: 'danger', title: 'Nothing was erased', description: err instanceof Error ? err.message : 'Try again.' });
    }
  };

  const items = [
    counts
      ? `${plural(counts.docs, 'document')} and ${plural(counts.folders, 'folder')}${counts.trashed ? `, plus ${plural(counts.trashed, 'document')} in the Bin` : ''}`
      : 'All documents and folders',
    'Versions, chats and research history',
    'Usage history and settings',
    ...(HOSTED ? ['The copy in your Claude account, on every device'] : ['Your Claude API key']),
  ];

  return (
    <Sheet
      open={open}
      onClose={close}
      dismissible={busy !== 'erase'}
      size="sm"
      title="Erase everything?"
      description={HOSTED ? 'This removes your whole library, here and in your Claude account. It can’t be undone.' : 'This removes all of Ultimate R&D’s data from this device. It can’t be undone.'}
      footer={
        <>
          <Button variant="ghost" onClick={close} disabled={busy === 'erase'}>
            Cancel
          </Button>
          <Button variant="danger" icon={Trash2} disabled={!confirmed || busy === 'backup'} loading={busy === 'erase'} onClick={() => void erase()}>
            Erase everything
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <ul className="flex flex-col gap-2 rounded-2xl bg-danger-soft px-4 py-3.5">
          {items.map((t) => (
            <li key={t} className="flex gap-2.5 text-[13.5px] leading-snug text-fg-muted">
              <TriangleAlert size={15} strokeWidth={2} className="mt-0.5 shrink-0 text-danger" aria-hidden />
              {t}
            </li>
          ))}
        </ul>
        {!!counts?.docs && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="min-w-[12rem] flex-1 text-[13px] leading-snug text-fg-subtle">Want a copy first? A backup can be restored on any device.</p>
            <Button size="sm" variant="secondary" icon={Download} loading={busy === 'backup'} disabled={busy === 'erase'} onClick={() => void backUpFirst()}>
              Back up first
            </Button>
          </div>
        )}
        <div className="flex flex-col gap-1.5">
          <label htmlFor={inputId} className="text-[13px] font-medium text-fg-muted">
            Type <span className="font-mono font-semibold tracking-wide text-fg">{ERASE_WORD}</span> to confirm
          </label>
          <Input
            id={inputId}
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && confirmed) void erase();
            }}
            placeholder={ERASE_WORD}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="characters"
            spellCheck={false}
            disabled={busy === 'erase'}
            aria-describedby={`${inputId}-hint`}
            data-autofocus
          />
          <span id={`${inputId}-hint`} className="sr-only">
            The erase button turns on when the word matches.
          </span>
        </div>
      </div>
    </Sheet>
  );
}

export function EraseGroup() {
  const [open, setOpen] = useState(false);
  return (
    <Group title="Danger zone">
      <Row
        icon={Trash2}
        tone="danger"
        label="Erase everything"
        description={HOSTED ? 'Delete every document, folder and setting, and start again.' : 'Delete every document, folder, setting and your API key from this device, and start again.'}
      >
        <Button size="sm" variant="danger" onClick={() => setOpen(true)}>
          Erase…
        </Button>
      </Row>
      <EraseSheet open={open} onClose={() => setOpen(false)} />
    </Group>
  );
}
