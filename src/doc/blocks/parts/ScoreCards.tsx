/** Narrow scorecard: one card per option with its total, a bar per criterion and the verdict. */
import { Fragment } from 'react';
import { cn } from '@/lib/utils';
import type { Source } from '@/types';
import { InlineMarkdown } from '../../InlineMarkdown';
import { formatScore, formatTotal, strength, type ScorecardModel, type ScoredOption } from './scorecard';
import { StrengthBar, TopPickBadge } from './scoreUi';

interface Props {
  model: ScorecardModel;
  criteria: string[];
  order: ScoredOption[];
  caption: string;
  sources?: Source[];
  onCitationClick?: (n: number) => void;
}

export function ScoreCards({ model, criteria, order, caption, sources, onCitationClick }: Props) {
  const joint = model.topPicks.length > 1;
  return (
    <ol className="m-0 flex list-none flex-col gap-3 p-0" aria-label={caption}>
      {order.map((o) => {
        const top = model.topPicks.includes(o.index);
        return (
          <li
            key={o.index}
            className={cn(
              'rounded-2xl border p-4',
              top ? 'border-accent/35 bg-accent-soft/50 shadow-[0_10px_30px_-18px_var(--accent)]' : 'border-line bg-surface-2/40',
            )}
          >
            <div className="flex items-start gap-3">
              {o.rank !== null && (
                <span
                  className={cn(
                    'mt-0.5 grid size-7 shrink-0 place-items-center rounded-full text-[12.5px] font-semibold tabular',
                    top ? 'bg-accent-gradient text-on-accent' : 'bg-surface-3 text-fg-muted',
                  )}
                  aria-label={`Rank ${o.rank}`}
                >
                  {o.rank}
                </span>
              )}
              <div className="min-w-0 flex-1">
                <p className="text-[15.5px] leading-snug font-semibold text-fg">{o.name}</p>
                {top && <TopPickBadge joint={joint} className="mt-1.5" />}
              </div>
              <p className="shrink-0 text-right">
                {o.total === null ? (
                  <span className="text-fg-faint">–</span>
                ) : (
                  <>
                    <span className="font-display text-[28px] leading-none font-semibold tracking-tight text-fg tabular">{formatTotal(o.total)}</span>
                    <span className="ml-0.5 text-[12.5px] text-fg-subtle">/{formatScore(model.max)}</span>
                    {o.covered < criteria.length && (
                      <span className="mt-1 block text-[11px] text-fg-subtle">
                        {o.covered} of {criteria.length} scored
                      </span>
                    )}
                  </>
                )}
              </p>
            </div>

            <dl className="mt-3.5 grid grid-cols-[minmax(0,42%)_minmax(0,1fr)_2.25rem] items-center gap-x-3 gap-y-2.5">
              {criteria.map((c, ci) => {
                const s = o.scores[ci] ?? null;
                return (
                  <Fragment key={ci}>
                    <dt className="truncate text-[13px] text-fg-muted">
                      {c}
                      {model.weighted && <span className="ml-1 text-[11px] font-semibold text-fg-subtle tabular">×{formatScore(model.weights[ci])}</span>}
                    </dt>
                    <dd className="m-0">
                      {s === null ? (
                        <span className="block h-1.5 rounded-full border border-dashed border-line-strong" aria-hidden />
                      ) : (
                        <StrengthBar value={strength(s, model.max, model.higherIsBetter)} />
                      )}
                    </dd>
                    <dd className="m-0 text-right text-[13px] font-semibold text-fg tabular">
                      {s === null ? (
                        <>
                          <span aria-hidden className="text-fg-faint">
                            –
                          </span>
                          <span className="sr-only">No score</span>
                        </>
                      ) : (
                        formatScore(s)
                      )}
                    </dd>
                  </Fragment>
                );
              })}
            </dl>

            {(o.verdict || o.note) && (
              <div className="mt-3.5 flex flex-col gap-1 border-t border-line pt-3">
                {o.verdict && (
                  <p className="text-[13.5px] leading-snug font-medium text-fg">
                    <InlineMarkdown text={o.verdict} sources={sources} onCitationClick={onCitationClick} inline />
                  </p>
                )}
                {o.note && (
                  <p className="text-[12.5px] leading-snug text-fg-subtle">
                    <InlineMarkdown text={o.note} sources={sources} onCitationClick={onCitationClick} inline />
                  </p>
                )}
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
