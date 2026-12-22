import type { ReactNode } from 'react';
import { BookOpenText, Clock, FileInput, Link2, NotebookPen, Sparkles } from 'lucide-react';
import { getModelInfo } from '@/lib/models';
import { cn, formatDate, formatUsd } from '@/lib/utils';
import type { Doc } from '@/types';
import { timeAgoInline } from '../lib/when';

function Item({ icon: Icon, children, title, className }: { icon?: typeof Clock; children: ReactNode; title?: string; className?: string }) {
  return (
    <li className={cn('inline-flex items-center gap-1.5 whitespace-nowrap', className)} title={title}>
      {Icon && <Icon size={14} strokeWidth={2} className="shrink-0 text-fg-faint" aria-hidden />}
      {children}
    </li>
  );
}

const KIND: Record<Exclude<Doc['kind'], 'research'>, { label: string; icon: typeof Clock }> = {
  note: { label: 'Note', icon: NotebookPen },
  imported: { label: 'Imported', icon: FileInput },
};

/** Date, reading time, sources, the writing model and what the research cost. */
export function DocMeta({ doc, onSources }: { doc: Doc; onSources: () => void }) {
  const made = doc.meta?.generatedAt ?? doc.createdAt;
  const edited = doc.updatedAt - made > 60_000;
  const sources = doc.sources?.length ?? 0;
  const writer = doc.meta?.models?.writer;
  const cost = doc.meta?.usage?.costUsd;
  const kind = doc.kind !== 'research' ? KIND[doc.kind] : null;
  return (
    <ul className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 text-[13px] text-fg-subtle" aria-label="About this document">
      {kind && (
        <Item icon={kind.icon} className="font-medium text-fg-muted">
          {kind.label}
        </Item>
      )}
      <Item title={edited ? `Created ${formatDate(made, true)} · edited ${formatDate(doc.updatedAt, true)}` : formatDate(made, true)}>
        <time dateTime={new Date(made).toISOString()}>{formatDate(made)}</time>
        {edited && <span className="text-fg-faint">· edited {timeAgoInline(doc.updatedAt)}</span>}
      </Item>
      <Item icon={Clock}>{doc.readingMinutes ?? 1} min read</Item>
      {sources > 0 && (
        <li>
          <button type="button" onClick={onSources} className="tap-y inline-flex items-center gap-1.5 rounded-md hover:text-fg">
            <Link2 size={14} strokeWidth={2} className="text-fg-faint" aria-hidden />
            {sources} {sources === 1 ? 'source' : 'sources'}
          </button>
        </li>
      )}
      {writer && (
        <Item icon={Sparkles} title={`Written by ${getModelInfo(writer).name}`}>
          {getModelInfo(writer).name.replace(/^Claude\s+/i, '')}
          {typeof cost === 'number' && cost > 0 && <span className="text-fg-faint">· {formatUsd(cost)}</span>}
        </Item>
      )}
      {!writer && doc.wordCount ? (
        <Item icon={BookOpenText}>{doc.wordCount.toLocaleString('en-GB')} words</Item>
      ) : null}
    </ul>
  );
}
