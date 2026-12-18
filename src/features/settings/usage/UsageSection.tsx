/** Settings → Usage & spending: this month against the budget, then charts and totals for a range. */
import { useMemo, useState } from 'react';
import { ChartColumn, Download, Info } from 'lucide-react';
import { Button, EmptyState, Segmented, Skeleton } from '@/components/ui';
import { useMonthSpend, useUsageRecords } from '@/ai/usage';
import { liveModelInfo } from '@/lib/modelsLive';
import { cn, downloadBlob } from '@/lib/utils';
import type { UsageRecord } from '@/types';
import { Note } from '../ui';
import {
  RANGES,
  aggregateByTime,
  bucketFor,
  byKind,
  byModel,
  foldTail,
  rangeStart,
  rangeWindow,
  spendByGroupSpec,
  spendOverTimeSpec,
  startOfDay,
  tokensOverTimeSpec,
  totalsOf,
  usageCsv,
  type UsageRange,
} from './aggregate';
import { BudgetCard } from './BudgetCard';
import { KpiRow, UsageCharts } from './UsageCharts';
import { UsageTable } from './UsageTable';

const modelName = (id: string) => liveModelInfo(id).name;

/**
 * The records for a start time, holding on to the last loaded set while a new range loads
 * (so the dashboard dims instead of flashing).
 */
function useHeldRecords(since: number) {
  const fresh = useUsageRecords(since);
  const [held, setHeld] = useState<{ since: number; records: UsageRecord[] } | null>(null);
  if (fresh && (held?.records !== fresh || held.since !== since)) setHeld({ since, records: fresh });
  const current = fresh ? { since, records: fresh } : held;
  return { data: current, refreshing: !fresh && !!held };
}

function Dashboard({ records, since }: { records: UsageRecord[]; since: number }) {
  const view = useMemo(() => {
    const now = Date.now();
    const win = rangeWindow(records, since, now);
    const bucket = bucketFor(win.days);
    const points = aggregateByTime(records, { from: win.from, to: now, bucket });
    const models = byModel(records, modelName);
    return {
      days: win.days,
      totals: totalsOf(records),
      models,
      specs: {
        overTime: spendOverTimeSpec(points, bucket),
        byModel: spendByGroupSpec('Spend by model', foldTail(models)),
        byKind: spendByGroupSpec('Spend by activity', foldTail(byKind(records))),
        tokens: tokensOverTimeSpec(points, bucket),
      },
    };
  }, [records, since]);

  return (
    <>
      <KpiRow totals={view.totals} days={view.days} />
      <UsageCharts {...view.specs} />
      <UsageTable groups={view.models} total={view.totals} />
    </>
  );
}

export function UsageSection() {
  const [range, setRange] = useState<UsageRange>('30d');
  const today = startOfDay(Date.now());
  const since = useMemo(() => rangeStart(range, today), [range, today]);
  const { data, refreshing } = useHeldRecords(since);
  const monthSpend = useMonthSpend();
  const records = data?.records;

  const exportCsv = () => {
    if (!records?.length) return;
    const csv = usageCsv(records, modelName);
    const stamp = new Date().toISOString().slice(0, 10);
    downloadBlob(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }), `ultimate-rnd-usage-${range}-${stamp}.csv`);
  };

  const label = RANGES.find((r) => r.value === range)?.label.toLowerCase() ?? '';

  return (
    <div className="flex flex-col gap-7">
      <BudgetCard spent={monthSpend} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented ariaLabel="Time range" value={range} onChange={setRange} options={RANGES.map(({ value, label: l }) => ({ value, label: l }))} />
        <Button size="sm" variant="secondary" icon={Download} onClick={exportCsv} disabled={!records?.length}>
          Export CSV
        </Button>
      </div>

      {!data ? (
        <div className="flex flex-col gap-5" aria-busy="true">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {Array.from({ length: 4 }, (_, i) => (
              <Skeleton key={i} className="h-[92px] rounded-[20px]" />
            ))}
          </div>
          <Skeleton className="h-[340px] rounded-[20px]" />
        </div>
      ) : data.records.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={ChartColumn}
            title={range === 'all' ? 'No usage yet' : `Nothing in the last ${label}`}
            description={
              range === 'all'
                ? 'Costs and token counts show up here after your first research run.'
                : 'There were no Claude requests in this period. Try a longer range.'
            }
            action={
              range !== 'all' && (
                <Button size="sm" variant="secondary" onClick={() => setRange('all')}>
                  Show all time
                </Button>
              )
            }
          />
        </div>
      ) : (
        <div className={cn('flex flex-col gap-7 transition-opacity duration-200', refreshing && 'opacity-60')} aria-busy={refreshing || undefined}>
          <Dashboard records={data.records} since={data.since} />
        </div>
      )}

      <Note icon={Info}>
        Costs are estimates from Anthropic’s public prices and the token counts each response reports. Your Claude Console shows
        what you were actually billed.
      </Note>
    </div>
  );
}
