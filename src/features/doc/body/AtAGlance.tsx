import { memo } from 'react';
import { motion } from 'motion/react';
import { ChevronDown, CircleCheck, Sparkles } from 'lucide-react';
import { InlineMarkdown } from '@/doc/InlineMarkdown';
import { cn } from '@/lib/utils';
import type { Source } from '@/types';
import { useLocalFlag } from '../hooks/useLocalFlag';
import { prefersReducedMotion } from '../lib/dom';
import { sourcesKey } from './DocBody';

interface Props {
  summary: string;
  takeaways: string[];
  sources: Source[];
  onCitation: (n: number) => void;
}

/** Summary and key takeaways in a card. Collapsible; the choice is remembered on this device. */
function AtAGlanceCard({ summary, takeaways, sources, onCitation }: Props) {
  const [collapsed, setCollapsed] = useLocalFlag('urnd-doc-glance-collapsed', false);
  if (!summary.trim() && !takeaways.length) return null;
  const count = takeaways.length;

  return (
    <section aria-labelledby="doc-glance-title" className="doc-glance urnd-measure mt-8 overflow-hidden rounded-[22px] border border-line bg-surface shadow-card">
      <h2 className="m-0">
        <button
          type="button"
          aria-expanded={!collapsed}
          aria-controls="doc-glance-body"
          onClick={() => setCollapsed(!collapsed)}
          className="flex w-full items-center gap-3 px-5 py-4 text-left transition-colors hover:bg-surface-2/60 sm:px-6"
        >
          <span className="grid size-7 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-ink">
            <Sparkles size={14} strokeWidth={2.2} aria-hidden />
          </span>
          <span id="doc-glance-title" className="flex-1 text-[12.5px] font-semibold tracking-[0.09em] text-fg-muted uppercase">
            At a glance
          </span>
          {collapsed && count > 0 && (
            <span className="text-[13px] text-fg-subtle">
              {count} key takeaway{count === 1 ? '' : 's'}
            </span>
          )}
          <ChevronDown size={18} className={cn('doc-print-hide shrink-0 text-fg-subtle transition-transform duration-200', !collapsed && 'rotate-180')} aria-hidden />
        </button>
      </h2>
      <motion.div
        id="doc-glance-body"
        className="doc-glance-body overflow-hidden"
        initial={false}
        animate={collapsed ? { height: 0, opacity: 0 } : { height: 'auto', opacity: 1 }}
        transition={{ duration: prefersReducedMotion() ? 0 : 0.28, ease: [0.16, 1, 0.3, 1] }}
        inert={collapsed}
      >
        <div className="px-5 pb-5 sm:px-6 sm:pb-6">
          {summary.trim() && (
            <InlineMarkdown
              text={summary}
              sources={sources}
              onCitationClick={onCitation}
              className="font-display text-[17.5px] leading-[1.6] text-pretty text-fg sm:text-[18.5px]"
            />
          )}
          {count > 0 && (
            <ul className={cn('flex flex-col gap-2.5', summary.trim() && 'mt-4 border-t border-line pt-4')}>
              {takeaways.map((t, i) => (
                <li key={i} className="flex gap-3 text-[15px] leading-[1.55] text-fg">
                  <CircleCheck size={18} strokeWidth={2} className="mt-[3px] shrink-0 text-accent-ink" aria-hidden />
                  <InlineMarkdown inline text={t} sources={sources} onCitationClick={onCitation} className="min-w-0" />
                </li>
              ))}
            </ul>
          )}
        </div>
      </motion.div>
    </section>
  );
}

export const AtAGlance = memo(
  AtAGlanceCard,
  (a, b) =>
    a.summary === b.summary &&
    a.onCitation === b.onCitation &&
    a.takeaways.join('\u0001') === b.takeaways.join('\u0001') &&
    sourcesKey(a.sources) === sourcesKey(b.sources),
);
