/** Importer step three: what was created (live titles, so Claude's renames show) and what was skipped. */
import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowUpRight, CircleCheck, FileX, Info, Sparkles } from 'lucide-react';
import { db } from '@/db/db';
import type { ImportResult } from '@/features/data/importFiles';
import { cn } from '@/lib/utils';
import type { DocSummary, ID } from '@/types';
import { groupSkipped, namesLabel } from '../../logic/files';

const SHOWN = 8;

export interface EnrichNote {
  ok: boolean;
  text: string;
}

export function ResultStep({
  result,
  enrichNote,
  destination,
  onOpenDoc,
}: {
  result: ImportResult;
  enrichNote: EnrichNote | null;
  destination: string;
  onOpenDoc: (id: ID) => void;
}) {
  const ids = result.created.map((d) => d.id);
  const live = useLiveQuery(async () => (await db.docList.bulkGet(ids.slice(0, SHOWN))).filter((d): d is DocSummary => !!d && !d.deletedAt), [ids.join()]);
  const docs = live ?? result.created.slice(0, SHOWN);
  const n = result.created.length;
  const groups = groupSkipped(result.skipped);

  return (
    <div className="flex flex-col gap-5 pt-1">
      <div className="flex flex-col items-center pt-3 text-center animate-fade-up">
        <div className={cn('grid size-16 place-items-center rounded-[22px]', n ? 'bg-success-soft text-success' : 'bg-warning-soft text-warning')}>
          {n ? <CircleCheck size={30} strokeWidth={1.9} aria-hidden /> : <FileX size={28} strokeWidth={1.9} aria-hidden />}
        </div>
        <h3 className="mt-4 font-display text-[24px] leading-tight text-fg">
          {n ? `Imported ${n} ${n === 1 ? 'document' : 'documents'}` : 'Nothing was imported'}
        </h3>
        <p className="mt-1 text-[14px] text-fg-muted">{n ? `Saved to ${destination}.` : 'The reasons are below.'}</p>
      </div>

      {enrichNote && (
        <div
          className={cn(
            'flex items-start gap-2.5 rounded-[14px] border p-3 text-[13px] leading-snug',
            enrichNote.ok ? 'border-transparent bg-accent-soft text-accent-ink' : 'border-warning/30 bg-warning-soft text-fg-muted',
          )}
        >
          {enrichNote.ok ? <Sparkles size={16} className="mt-px shrink-0" aria-hidden /> : <Info size={16} className="mt-px shrink-0 text-warning" aria-hidden />}
          {enrichNote.text}
        </div>
      )}

      {n > 0 && (
        <section>
          <h4 className="mb-2 text-[13px] font-medium text-fg-muted">Added</h4>
          <ul className="divide-y divide-line overflow-hidden rounded-[16px] border border-line">
            {docs.map((d) => (
              <li key={d.id}>
                <button
                  type="button"
                  onClick={() => onOpenDoc(d.id)}
                  className="group flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-surface-2"
                >
                  <span className="grid size-8 shrink-0 place-items-center rounded-[10px] bg-surface-2 text-[17px] leading-none" aria-hidden>
                    {d.emoji ?? '📄'}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-medium text-fg">{d.title}</span>
                    {d.summary && <span className="block truncate text-[12.5px] text-fg-subtle">{d.summary}</span>}
                  </span>
                  <ArrowUpRight size={16} className="shrink-0 text-fg-faint transition-colors group-hover:text-fg" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
          {n > SHOWN && <p className="mt-2 text-[12.5px] text-fg-subtle">and {n - SHOWN} more</p>}
        </section>
      )}

      {groups.length > 0 && (
        <section>
          <h4 className="mb-2 text-[13px] font-medium text-fg-muted">Skipped</h4>
          <ul className="divide-y divide-line overflow-hidden rounded-[16px] border border-line">
            {groups.map((g) => (
              <li key={g.reason} className="flex items-start gap-3 px-3 py-2.5">
                <FileX size={17} className="mt-0.5 shrink-0 text-warning" aria-hidden />
                <div className="min-w-0">
                  <p className="truncate text-[14px] text-fg">{namesLabel(g.names)}</p>
                  <p className="text-[12.5px] leading-snug text-fg-subtle">{g.reason}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
