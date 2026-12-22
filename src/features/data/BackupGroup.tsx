/** Back up the whole library to a .zip, and restore from one. */
import { useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { ArchiveRestore, Download, FolderDown, Share } from 'lucide-react';
import { Button, Sheet } from '@/components/ui';
import { kvGet } from '@/db/db';
import { cn, downloadBlob, isIOS, timeAgo } from '@/lib/utils';
import { toast } from '@/stores/ui';
import { LAST_BACKUP_KEY, backupFileName, exportBackup, inspectBackup, type InspectedBackup } from './backup';
import { formatBytes } from './fileKinds';
import { RestoreSheet } from './RestoreSheet';
import { useLibraryCounts } from './StorageCard';
import { Group, Row } from './ui';

const RESTORE_ACCEPT = '.zip,.json,application/zip,application/x-zip-compressed,application/json';
const REMIND_AFTER = 30 * 24 * 60 * 60 * 1000;

/** Sharing a file needs a fresh tap on iPhone, so the finished backup waits in a small sheet there. */
function canShareFile(file: File): boolean {
  try {
    return typeof navigator.share === 'function' && !!navigator.canShare?.({ files: [file] });
  } catch {
    return false;
  }
}

function BackupReadySheet({ file, onClose }: { file: File | null; onClose: () => void }) {
  const share = async () => {
    if (!file) return;
    try {
      await navigator.share({ files: [file], title: 'Ultimate R&D backup' });
      onClose();
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') return;
      downloadBlob(file, file.name);
      onClose();
    }
  };
  return (
    <Sheet
      open={!!file}
      onClose={onClose}
      size="sm"
      title="Your backup is ready"
      description={file ? `${file.name} · ${formatBytes(file.size)}` : undefined}
      footer={
        <>
          <Button variant="ghost" icon={Download} onClick={() => file && (downloadBlob(file, file.name), onClose())}>
            Download
          </Button>
          <Button variant="primary" icon={Share} onClick={() => void share()} data-autofocus>
            Save to Files
          </Button>
        </>
      }
    >
      <p className="text-[14px] leading-relaxed text-fg-muted">
        Choose <b className="font-semibold text-fg">Save to Files</b> to keep it in iCloud Drive or on this device, or send it to another app. Restore it any time from
        Settings → Data.
      </p>
    </Sheet>
  );
}

export function BackupGroup() {
  // 0 = never backed up on this device; undefined = still loading.
  const lastBackup = useLiveQuery(async () => (await kvGet<number>(LAST_BACKUP_KEY)) ?? 0, []);
  const counts = useLibraryCounts();
  const [exporting, setExporting] = useState(false);
  const [ready, setReady] = useState<File | null>(null);
  const [reading, setReading] = useState(false);
  const [inspected, setInspected] = useState<{ backup: InspectedBackup; name: string } | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const backUp = async () => {
    setExporting(true);
    try {
      const blob = await exportBackup();
      const name = backupFileName();
      const file = new File([blob], name, { type: 'application/zip' });
      if (isIOS() && canShareFile(file)) {
        setReady(file);
      } else {
        downloadBlob(blob, name);
        toast({ tone: 'success', title: 'Backup saved', description: `${name} · ${formatBytes(blob.size)}. Keep it somewhere safe, like cloud storage.` });
      }
    } catch (err) {
      console.error('[data] backup failed', err);
      toast({ tone: 'danger', title: 'Couldn’t make a backup', description: 'Your device may be low on memory or storage. Close other apps and try again.' });
    } finally {
      setExporting(false);
    }
  };

  const pick = async (file: File | undefined) => {
    if (input.current) input.current.value = '';
    if (!file) return;
    setReading(true);
    try {
      setInspected({ backup: await inspectBackup(file), name: file.name });
    } catch (err) {
      toast({
        tone: 'danger',
        title: 'Couldn’t read this backup',
        description: err instanceof Error && err.name === 'BackupError' ? err.message : 'The file couldn’t be opened. Choose a .zip or .json made with “Back up now”.',
        duration: 8000,
      });
    } finally {
      setReading(false);
    }
  };

  const overdue = !!counts?.docs && lastBackup !== undefined && (!lastBackup || Date.now() - lastBackup > REMIND_AFTER);
  const lastText =
    lastBackup === undefined ? '' : lastBackup ? `Last backup on this device: ${timeAgo(lastBackup)}.` : 'You haven’t backed up on this device yet.';

  return (
    <Group
      title="Backup"
      footer="Backups hold your documents (also as Markdown files you can open anywhere), folders, versions, chats, research history and settings. Your API key is never included."
    >
      <Row
        icon={FolderDown}
        label="Back up now"
        description={
          <>
            {lastText && <span className={cn(overdue && 'text-warning')}>{lastText} </span>}
            Saves everything as a .zip file.
          </>
        }
      >
        <Button size="sm" variant="primary" icon={Download} loading={exporting} onClick={() => void backUp()}>
          Back up
        </Button>
      </Row>
      <Row icon={ArchiveRestore} label="Restore from backup" description="Bring back a .zip or .json backup. You’ll choose whether to merge it or replace your library.">
        <Button size="sm" variant="secondary" loading={reading} onClick={() => input.current?.click()}>
          Restore…
        </Button>
        <input ref={input} type="file" accept={RESTORE_ACCEPT} className="hidden" onChange={(e) => void pick(e.target.files?.[0])} tabIndex={-1} aria-hidden />
      </Row>
      <BackupReadySheet file={ready} onClose={() => setReady(null)} />
      <RestoreSheet backup={inspected?.backup ?? null} fileName={inspected?.name ?? ''} onClose={() => setInspected(null)} />
    </Group>
  );
}
