/**
 * Usage records (one per API request and model) and the optional monthly budget alert.
 * Months are calendar months in the device's local time.
 */
import { useLiveQuery } from 'dexie-react-hooks';
import { db, kvGet, kvSet } from '@/db/db';
import { formatUsd } from '@/lib/utils';
import { getSettings } from '@/stores/settings';
import { toast } from '@/stores/ui';
import type { UsageRecord } from '@/types';

/** kv key remembering which budget alerts were shown this month. */
const ALERT_KEY = 'usage.budgetAlert';
const THRESHOLDS = [0.8, 1] as const;

interface AlertState {
  /** "YYYY-MM" (local). */
  month: string;
  /** Highest threshold already shown (0.8 or 1). */
  level: number;
}

/** Midnight on the 1st of the month containing `ts`, local time. */
export function startOfMonth(ts = Date.now()): number {
  const d = new Date(ts);
  return new Date(d.getFullYear(), d.getMonth(), 1).getTime();
}

function monthKey(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

async function spendSince(since: number): Promise<number> {
  let total = 0;
  await db.usage
    .where('at')
    .aboveOrEqual(since)
    .each((r) => {
      total += r.costUsd || 0;
    });
  return total;
}

/** Spend in the current calendar month (USD). */
export async function monthToDateSpend(): Promise<number> {
  return spendSince(startOfMonth());
}

// Requests finish in parallel: check the budget one at a time so an alert shows once.
let budgetCheck: Promise<void> = Promise.resolve();

async function checkBudget(at: number): Promise<void> {
  const budget = getSettings().monthlyBudgetUsd;
  if (!(budget > 0)) return;
  const spent = await spendSince(startOfMonth(at));
  const reached = [...THRESHOLDS].reverse().find((t) => spent >= budget * t);
  if (!reached) return;
  const month = monthKey(at);
  const shown = await kvGet<AlertState>(ALERT_KEY);
  if (shown?.month === month && shown.level >= reached) return;
  await kvSet(ALERT_KEY, { month, level: reached } satisfies AlertState);
  const amounts = `${formatUsd(spent)} of ${formatUsd(budget)} spent this month.`;
  if (reached >= 1)
    toast({
      tone: 'warning',
      title: 'Monthly budget reached',
      description: `${amounts} This is only an alert, nothing is blocked. You can change it in Settings.`,
      duration: 0,
    });
  else toast({ tone: 'warning', title: 'You’ve used 80% of your monthly budget', description: amounts, duration: 10_000 });
}

/** Persist one request's usage (called by callClaude). Also triggers budget alerts. */
export async function recordUsage(rec: Omit<UsageRecord, 'id'>): Promise<void> {
  await db.usage.add(rec);
  const check = budgetCheck.then(() => checkBudget(rec.at));
  budgetCheck = check.catch((err) => console.error('[usage] budget check failed', err));
  await budgetCheck;
}

/** Live usage records since a timestamp (for charts). */
export function useUsageRecords(sinceTs: number): UsageRecord[] | undefined {
  return useLiveQuery(() => db.usage.where('at').aboveOrEqual(sinceTs).toArray(), [sinceTs]);
}

/** Spend in the current calendar month (USD). */
export function useMonthSpend(): number | undefined {
  const since = startOfMonth();
  return useLiveQuery(() => spendSince(since), [since]);
}
