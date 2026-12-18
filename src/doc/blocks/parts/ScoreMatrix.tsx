/** Wide scorecard: criteria as rows, options as columns, totals and verdicts in the footer. */
import { cn } from '@/lib/utils';
import type { Source } from '@/types';
import { InlineMarkdown } from '../../InlineMarkdown';
import { formatScore, formatTotal, strength, type ScorecardModel, type ScoredOption } from './scorecard';
import { ScorePill, StrengthBar, TopPickBadge } from './scoreUi';

interface Props {
  model: ScorecardModel;
  criteria: string[];
  /** Options in display order. */
  order: ScoredOption[];
  caption: string;
  sources?: Source[];
  onCitationClick?: (n: number) => void;
}

const cell = 'border-t border-line px-2 py-2.5 text-center align-middle';
const rowHead = 'sticky left-0 z-[1] border-t border-line bg-surface py-2.5 pr-4 text-left align-middle text-[14px] font-medium text-fg-muted';

export function ScoreMatrix({ model, criteria, order, caption, sources, onCitationClick }: Props) {
  const isTop = (o: ScoredOption) => model.topPicks.includes(o.index);
  const joint = model.topPicks.length > 1;
  const hasVerdicts = order.some((o) => o.verdict);
  const hasNotes = order.some((o) => o.note);
  const lastRow = hasNotes ? 'notes' : hasVerdicts ? 'verdicts' : 'total';
  const colTint = (o: ScoredOption, row?: string) =>
    isTop(o) ? cn('bg-accent-soft/60', row === lastRow && 'rounded-b-2xl') : undefined;

  return (
    <div className="-mx-1 overflow-x-auto overscroll-x-contain px-1 pb-1">
      {/* Text wraps inside columns; the table only scrolls sideways when the columns cannot shrink further. */}
      <table className="w-full border-separate border-spacing-0" style={{ minWidth: `${8.5 + order.length * 6.75}rem` }}>
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            <th
              scope="col"
              className="sticky left-0 z-[1] w-[30%] min-w-[8.5rem] bg-surface pr-4 pb-3 text-left align-bottom text-[11.5px] font-semibold tracking-[0.06em] text-fg-subtle uppercase"
            >
              Criteria
            </th>
            {order.map((o) => (
              <th
                key={o.index}
                scope="col"
                className={cn('min-w-[6.5rem] px-2 pt-3 pb-3 text-center align-bottom', isTop(o) && 'rounded-t-2xl bg-accent-soft/60')}
              >
                <span className="flex flex-col items-center gap-2">
                  {isTop(o) && <TopPickBadge joint={joint} />}
                  <span className="text-[14px] leading-tight font-semibold text-fg">{o.name}</span>
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {criteria.map((c, ci) => (
            <tr key={ci}>
              <th scope="row" className={rowHead}>
                <span className="inline-flex flex-wrap items-baseline gap-x-1.5">
                  {c}
                  {model.weighted && (
                    <span className="text-[11.5px] font-semibold text-fg-subtle tabular" title={`Weight ${formatScore(model.weights[ci])}`}>
                      ×{formatScore(model.weights[ci])}
                    </span>
                  )}
                </span>
              </th>
              {order.map((o) => (
                <td key={o.index} className={cn(cell, colTint(o))}>
                  <ScorePill score={o.scores[ci] ?? null} model={model} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row" className={cn(rowHead, 'border-line-strong text-fg')}>
              {model.weighted ? 'Weighted score' : 'Overall score'}
            </th>
            {order.map((o) => (
              <td key={o.index} className={cn(cell, 'border-line-strong py-3', colTint(o, 'total'))}>
                {o.total === null ? (
                  <span className="text-fg-faint">–</span>
                ) : (
                  <span className="flex flex-col items-center gap-1.5">
                    <span className="font-display text-[23px] leading-none font-semibold tracking-tight text-fg tabular">
                      {formatTotal(o.total)}
                    </span>
                    <StrengthBar value={strength(o.total, model.max, model.higherIsBetter)} className="w-14" />
                    {o.covered < criteria.length && (
                      <span className="text-[11px] leading-tight text-fg-subtle">
                        {o.covered} of {criteria.length} scored
                      </span>
                    )}
                  </span>
                )}
              </td>
            ))}
          </tr>
          {hasVerdicts && (
            <tr>
              <th scope="row" className={rowHead}>
                Verdict
              </th>
              {order.map((o) => (
                <td key={o.index} className={cn(cell, 'text-[13px] leading-snug font-medium text-fg', colTint(o, 'verdicts'))}>
                  {o.verdict ? <InlineMarkdown text={o.verdict} sources={sources} onCitationClick={onCitationClick} inline /> : <span className="text-fg-faint">–</span>}
                </td>
              ))}
            </tr>
          )}
          {hasNotes && (
            <tr>
              <th scope="row" className={rowHead}>
                Notes
              </th>
              {order.map((o) => (
                <td key={o.index} className={cn(cell, 'text-[12.5px] leading-snug text-fg-subtle', colTint(o, 'notes'))}>
                  {o.note ? <InlineMarkdown text={o.note} sources={sources} onCitationClick={onCitationClick} inline /> : <span className="text-fg-faint">–</span>}
                </td>
              ))}
            </tr>
          )}
        </tfoot>
      </table>
    </div>
  );
}
