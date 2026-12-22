/** One picked file in the importer, with a type icon, size or problem, and status. */
import type { LucideIcon } from 'lucide-react';
import { Braces, Check, FileArchive, FileSpreadsheet, FileText, FileType, FileX, Globe, Hash, X } from 'lucide-react';
import { folderColorVar } from '@/components/Brand';
import { Spinner } from '@/components/ui';
import { cn } from '@/lib/utils';
import type { FolderColor } from '@/types';
import { KIND_LABELS, formatBytes, type FileInfo, type FileKind } from '../../logic/files';

const KIND_LOOK: Record<FileKind, { icon: LucideIcon; color: FolderColor }> = {
  markdown: { icon: Hash, color: 'violet' },
  text: { icon: FileText, color: 'slate' },
  html: { icon: Globe, color: 'blue' },
  json: { icon: Braces, color: 'amber' },
  docx: { icon: FileType, color: 'indigo' },
  csv: { icon: FileSpreadsheet, color: 'green' },
  xlsx: { icon: FileSpreadsheet, color: 'green' },
  pdf: { icon: FileText, color: 'red' },
  zip: { icon: FileArchive, color: 'teal' },
  unsupported: { icon: FileX, color: 'slate' },
};

export function KindIcon({ kind, size = 36 }: { kind: FileKind; size?: number }) {
  const look = KIND_LOOK[kind];
  const c = folderColorVar(look.color);
  const Icon = look.icon;
  return (
    <span
      className="grid shrink-0 place-items-center rounded-[11px]"
      style={{ width: size, height: size, background: `color-mix(in oklab, ${c} 17%, transparent)`, color: c }}
      aria-hidden
    >
      <Icon size={Math.round(size * 0.5)} strokeWidth={2} />
    </span>
  );
}

export type RowStatus = 'idle' | 'waiting' | 'working' | 'done';

export function FileRow({ file, info, status = 'idle', onRemove }: { file: File; info: FileInfo; status?: RowStatus; onRemove?: () => void }) {
  return (
    <li className={cn('flex items-center gap-3 px-3 py-2.5 transition-opacity', status === 'waiting' && 'opacity-55')}>
      <KindIcon kind={info.kind} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[14px] text-fg">{file.name}</p>
        <p className={cn('truncate text-[12.5px]', info.problem ? 'text-warning' : 'text-fg-subtle')}>
          {info.problem ?? `${KIND_LABELS[info.kind]} · ${formatBytes(file.size)}`}
        </p>
      </div>
      {status === 'idle' && onRemove ? (
        <button
          type="button"
          onClick={onRemove}
          aria-label={`Remove ${file.name}`}
          title="Remove"
          className="grid size-8 shrink-0 place-items-center rounded-full text-fg-subtle transition-colors hover:bg-surface-2 hover:text-fg"
        >
          <X size={16} aria-hidden />
        </button>
      ) : status === 'working' ? (
        <Spinner size={18} className="shrink-0 text-accent-ink" />
      ) : status === 'done' ? (
        <span className="grid size-6 shrink-0 place-items-center rounded-full bg-success-soft text-success" aria-label="Done">
          <Check size={14} strokeWidth={3} aria-hidden />
        </span>
      ) : null}
    </li>
  );
}
