/**
 * Headline figures and charts for the selected range. Charts go through the document
 * ChartBlock (same look, tooltips and table view as charts in research documents).
 */
import { ChartBlock } from '@/doc/blocks/ChartBlock';
import type { ChartSpec } from '@/doc/spec';
import { ErrorBoundary } from '@/app/ErrorBoundary';
import { WEB_SEARCH_PRICE } from '@/lib/models';
import { cn, compactNumber } from '@/lib/utils';
import type { UsageTotals } from '@/types';
import { formatMoney } from '../format';

function Kpi({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="card px-4 py-3.5">
      <p className="text-[12.5px] font-medium text-fg-subtle">{label}</p>
      <p className="mt-1 text-[24px] leading-tight font-semibold tracking-[-0.02em] text-fg">{value}</p>
      {hint && <p className="mt-0.5 truncate text-[12px] text-fg-subtle">{hint}</p>}
    </div>
  );
}

export function KpiRow({ totals, days }: { totals: UsageTotals; days: number }) {
  const prompt = totals.inputTokens + totals.cacheReadTokens + totals.cacheWriteTokens;
  const perDay = totals.costUsd / Math.max(1, days);
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Kpi label="Spend" value={formatMoney(totals.costUsd)} hint={`About ${formatMoney(perDay)} a day`} />
      <Kpi label="Requests" value={totals.requests.toLocaleString('en-GB')} hint={`${compactNumber(totals.requests / Math.max(1, days))} a day`} />
      <Kpi label="Tokens" value={compactNumber(prompt + totals.outputTokens)} hint={`${compactNumber(totals.outputTokens)} written`} />
      <Kpi label="Web searches" value={totals.webSearches.toLocaleString('en-GB')} hint={`${formatMoney(totals.webSearches * WEB_SEARCH_PRICE)} in search fees`} />
    </div>
  );
}

function ChartCell({ spec, className }: { spec: ChartSpec; className?: string }) {
  return (
    <div className={cn('min-w-0 [&>*]:my-0', className)}>
      <ErrorBoundary inline>
        <ChartBlock spec={spec} raw={JSON.stringify(spec, null, 2)} />
      </ErrorBoundary>
    </div>
  );
}

export function UsageCharts({ overTime, byModel, byKind, tokens }: { overTime: ChartSpec; byModel: ChartSpec; byKind: ChartSpec; tokens: ChartSpec }) {
  return (
    <div className="grid gap-5 2xl:grid-cols-2">
      <ChartCell spec={overTime} className="2xl:col-span-2" />
      <ChartCell spec={byModel} />
      <ChartCell spec={byKind} />
      <ChartCell spec={tokens} className="2xl:col-span-2" />
    </div>
  );
}
