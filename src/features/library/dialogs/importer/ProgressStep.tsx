/** Importer step two: overall progress plus a per-file checklist. */
import { ProgressRing } from '@/components/ui';
import { describeFile, fileId } from '../../logic/files';
import { FileRow } from './FileRow';

export interface ImportProgress {
  done: number;
  total: number;
  name: string;
}

export function ProgressStep({ phase, progress, files, pdfAI }: { phase: 'importing' | 'enriching'; progress: ImportProgress; files: File[]; pdfAI: boolean }) {
  const { done, total } = progress;
  const pct = total ? done / total : 0;
  const title =
    phase === 'importing'
      ? `Importing ${Math.min(done + 1, total)} of ${total}`
      : `Claude is reading ${total === 1 ? 'your new document' : `${total} new documents`}`;
  const detail = phase === 'importing' ? progress.name || 'Getting ready…' : `Adding titles, tags and summaries · ${done} of ${total}`;
  return (
    <div className="flex flex-col gap-5 pt-1" aria-live="polite">
      <div className="flex items-center gap-4 rounded-[20px] border border-line bg-[linear-gradient(135deg,color-mix(in_oklab,var(--accent)_12%,transparent),transparent_70%)] p-4">
        <ProgressRing value={pct} size={58} stroke={5} indeterminate={phase === 'enriching' && done === 0}>
          <span className="text-[13px] font-semibold text-fg tabular">{Math.round(pct * 100)}%</span>
        </ProgressRing>
        <div className="min-w-0 flex-1">
          <p className="text-[15.5px] font-semibold text-fg tabular">{title}</p>
          <p className="mt-0.5 truncate text-[13px] text-fg-subtle">{detail}</p>
        </div>
      </div>
      {phase === 'importing' && (
        <ul data-no-drag className="max-h-[340px] divide-y divide-line overflow-y-auto overscroll-contain rounded-[16px] border border-line">
          {files.map((f, i) => (
            <FileRow key={fileId(f)} file={f} info={describeFile(f, { pdfWithClaude: pdfAI })} status={i < done ? 'done' : i === done ? 'working' : 'waiting'} />
          ))}
        </ul>
      )}
    </div>
  );
}
