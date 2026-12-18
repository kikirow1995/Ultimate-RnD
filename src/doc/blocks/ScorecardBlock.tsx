import { useMemo, useRef, useState } from 'react';
import { ArrowDownWideNarrow } from 'lucide-react';
import { cn } from '@/lib/utils';
import { BlockFrame } from './BlockFrame';
import type { BlockProps } from './types';
import { useElementWidth } from './parts/hooks';
import { scoreOptions } from './parts/scorecard';
import { ScaleLegend } from './parts/scoreUi';
import { ScoreMatrix } from './parts/ScoreMatrix';
import { ScoreCards } from './parts/ScoreCards';

/** Below this width each option gets its own card instead of a matrix column. */
const CARDS_BELOW = 520;

export function ScorecardBlock({ spec, raw, sources, onCitationClick }: BlockProps<'scorecard'>) {
  const model = useMemo(() => scoreOptions(spec), [spec]);
  const [sorted, setSorted] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const width = useElementWidth(ref);
  const narrow = width !== undefined && width < CARDS_BELOW;
  const order = sorted ? model.ranked : model.options;
  const canSort = model.options.filter((o) => o.total !== null).length > 1;
  const caption = spec.title ?? 'Scorecard';
  const shared = { model, criteria: spec.criteria, order, caption, sources, onCitationClick };

  const toolbar = canSort ? (
    <button
      type="button"
      aria-pressed={sorted}
      onClick={() => setSorted((v) => !v)}
      title="Sort by score"
      // Icon only on phones, so the frame header stays on one line.
      className={cn(
        'inline-flex h-8 items-center justify-center gap-1.5 rounded-full px-3 text-[12.5px] font-medium transition-colors max-sm:w-8 max-sm:px-0',
        sorted ? 'bg-accent-soft text-accent-ink' : 'text-fg-muted hover:bg-surface-2 hover:text-fg',
      )}
    >
      <ArrowDownWideNarrow size={15} aria-hidden />
      <span className="max-sm:sr-only">Sort by score</span>
    </button>
  ) : undefined;

  return (
    <BlockFrame lang="scorecard" title={spec.title} source={spec.source} raw={raw} sources={sources} onCitationClick={onCitationClick} toolbar={toolbar}>
      <div ref={ref} className="not-prose flex flex-col gap-4">
        {narrow ? <ScoreCards {...shared} /> : <ScoreMatrix {...shared} />}
        <ScaleLegend model={model} />
      </div>
    </BlockFrame>
  );
}
