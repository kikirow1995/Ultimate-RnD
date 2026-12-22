import { memo } from 'react';
import { PenLine, Sparkles } from 'lucide-react';
import { DocRenderer } from '@/doc/DocRenderer';
import { Button, EmptyState } from '@/components/ui';
import type { Doc, Source } from '@/types';
import { useDocUI } from '../DocUIContext';

/** Cheap identity for a source list: the doc object changes on every save, its sources rarely. */
export const sourcesKey = (sources: readonly Source[] | undefined): string =>
  (sources ?? []).map((s) => [s.n, s.url, s.title, s.site ?? '', s.snippet ?? '', s.pageAge ?? ''].join('\u0001')).join('\u0002');

interface RendererProps {
  content: string;
  sources: Source[];
  streaming: boolean;
  onCitation: (n: number) => void;
}

/**
 * The document itself. Re-renders only when the text or the sources change, not when the
 * reading position, notes or tags are saved.
 */
const Renderer = memo(
  function Renderer({ content, sources, streaming, onCitation }: RendererProps) {
    return <DocRenderer content={content} sources={sources} streaming={streaming} onCitationClick={onCitation} idPrefix="h-" />;
  },
  (a, b) => a.content === b.content && a.streaming === b.streaming && a.onCitation === b.onCitation && sourcesKey(a.sources) === sourcesKey(b.sources),
);

function EmptyBody({ doc }: { doc: Doc }) {
  const ui = useDocUI();
  if (doc.status === 'generating')
    return (
      <div className="urnd-measure mt-10 space-y-3" aria-label="Writing the document" role="status">
        {[92, 100, 84, 96, 60].map((w, i) => (
          <div key={i} className="skeleton h-4 rounded-md" style={{ width: `${w}%` }} aria-hidden />
        ))}
      </div>
    );
  return (
    <EmptyState
      className="urnd-measure mt-8 rounded-[22px] border border-dashed border-line-strong py-12"
      icon={PenLine}
      title={doc.kind === 'note' ? 'This note is empty' : 'Nothing written here yet'}
      description="Write it yourself in Markdown, or ask Claude to draft it."
      action={
        <>
          <Button variant="primary" icon={PenLine} onClick={() => ui.setEditor(true)}>
            Start writing
          </Button>
          <Button variant="secondary" icon={Sparkles} onClick={() => ui.openSheet('ai-edit')}>
            Draft with AI
          </Button>
        </>
      }
    />
  );
}

/** `content` is the document's text without a heading that repeats its title. */
export function DocBody({ doc, content, onCitation }: { doc: Doc; content: string; onCitation: (n: number) => void }) {
  if (!content.trim()) return <EmptyBody doc={doc} />;
  return (
    <div className="mt-10 sm:mt-12">
      <Renderer content={content} sources={doc.sources} streaming={doc.status === 'generating'} onCitation={onCitation} />
    </div>
  );
}
