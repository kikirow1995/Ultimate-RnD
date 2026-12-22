import { useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, MessageCircle } from 'lucide-react';
import { Skeleton } from '@/components/ui';
import { suggestQuestions } from '@/ai/chat';
import { extractToc } from '@/doc/toc';
import { HOSTED } from '@/lib/hosted';
import { useConnected } from '@/stores/connection';
import type { Doc } from '@/types';
import { fallbackQuestions } from '../logic/suggestions';

/** Starter questions: Claude's suggestions when it can be asked, otherwise ones made from the headings. */
function useStarters(doc: Doc): { questions: string[]; loading: boolean } {
  // On the viewer's own plan nothing is sent that they didn't ask for.
  const suggest = useConnected() && !HOSTED;
  const fallback = useMemo(() => fallbackQuestions(extractToc(doc.content, 'h-')), [doc.content]);
  const [suggested, setSuggested] = useState<string[] | null>(null);
  const [loading, setLoading] = useState(suggest);

  useEffect(() => {
    if (!suggest) {
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    suggestQuestions(doc.id, controller.signal)
      .then((list) => {
        if (!controller.signal.aborted) setSuggested(list.filter((q) => q.trim()).slice(0, 4));
      })
      .catch(() => {})
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [doc.id, suggest]);

  return { questions: suggested?.length ? suggested : fallback, loading };
}

/** What to ask before the first question: a short explanation and starter questions. */
export function AskEmpty({ doc, onPick }: { doc: Doc; onPick: (question: string) => void }) {
  const { questions, loading } = useStarters(doc);

  return (
    <div className="flex flex-col py-6">
      <span className="grid size-12 place-items-center rounded-[16px] bg-accent-soft text-accent-ink">
        <MessageCircle size={22} aria-hidden />
      </span>
      <h3 className="mt-4 text-[18px] font-semibold tracking-[-0.01em] text-fg">What would you like to know?</h3>
      <p className="mt-1 text-[14px] leading-relaxed text-fg-muted">
        Claude answers from the document and its sources, and says when it’s unsure. Turn on web search for anything newer.
      </p>
      <p className="mt-6 text-[12px] font-semibold tracking-[0.08em] text-fg-subtle uppercase">Try asking</p>
      <ul className="mt-2 flex flex-col gap-1.5">
        {loading
          ? [0, 1, 2].map((i) => (
              <li key={i}>
                <Skeleton className="h-11 rounded-[14px]" />
              </li>
            ))
          : questions.map((q) => (
              <li key={q}>
                <button
                  type="button"
                  onClick={() => onPick(q)}
                  className="group flex w-full items-center gap-3 rounded-[14px] border border-line bg-surface px-3.5 py-2.5 text-left text-[14px] leading-snug text-fg transition-colors hover:border-line-strong hover:bg-surface-2"
                >
                  <span className="min-w-0 flex-1">{q}</span>
                  <ArrowUpRight size={15} className="shrink-0 text-fg-faint transition-colors group-hover:text-accent-ink" aria-hidden />
                </button>
              </li>
            ))}
      </ul>
    </div>
  );
}
