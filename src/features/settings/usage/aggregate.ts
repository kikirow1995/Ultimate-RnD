/**
 * Pure helpers behind Settings → Usage & spending: time ranges and buckets, totals,
 * grouping by model and activity, chart specs (rendered by the document ChartBlock so
 * charts look the same as in documents), CSV export and simple budget maths.
 */
import type { ChartSpec } from '@/doc/spec';
import { addUsage, emptyUsage, getModelInfo } from '@/lib/models';
import type { UsageKind, UsageRecord, UsageTotals } from '@/types';

/* ───────────── Ranges and buckets ───────────── */

export type UsageRange = '7d' | '30d' | '90d' | 'all';

export const RANGES: { value: UsageRange; label: string; days: number | null }[] = [
  { value: '7d', label: '7 days', days: 7 },
  { value: '30d', label: '30 days', days: 30 },
  { value: '90d', label: '90 days', days: 90 },
  { value: 'all', label: 'All time', days: null },
];

export type Bucket = 'day' | 'week' | 'month';

const DAY_MS = 86_400_000;
/** Safety cap on generated buckets (about 30 years of months). */
const MAX_BUCKETS = 400;

/** Local midnight of the day containing `ts`. */
export function startOfDay(ts: number): number {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** First timestamp in a range: local midnight (days - 1) days ago, or 0 for all time. */
export function rangeStart(range: UsageRange, now = Date.now()): number {
  const days = RANGES.find((r) => r.value === range)?.days;
  if (!days) return 0;
  const d = new Date(startOfDay(now));
  d.setDate(d.getDate() - (days - 1));
  return d.getTime();
}

/** Daily bars up to about three months, then weekly, then monthly. */
export function bucketFor(spanDays: number): Bucket {
  if (spanDays <= 92) return 'day';
  if (spanDays <= 400) return 'week';
  return 'month';
}

/** Start of the bucket containing `ts` (weeks start on Monday). */
export function bucketStart(ts: number, bucket: Bucket): number {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  if (bucket === 'week') d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  if (bucket === 'month') d.setDate(1);
  return d.getTime();
}

function nextBucket(ts: number, bucket: Bucket): number {
  const d = new Date(ts);
  if (bucket === 'day') d.setDate(d.getDate() + 1);
  else if (bucket === 'week') d.setDate(d.getDate() + 7);
  else d.setMonth(d.getMonth() + 1);
  return d.getTime();
}

export function bucketLabel(ts: number, bucket: Bucket, locale?: string): string {
  const d = new Date(ts);
  return bucket === 'month'
    ? d.toLocaleDateString(locale, { month: 'short', year: 'numeric' })
    : d.toLocaleDateString(locale, { day: 'numeric', month: 'short' });
}

export interface TimePoint {
  start: number;
  label: string;
  costUsd: number;
  /** Prompt tokens, including cache reads and writes. */
  inputTokens: number;
  outputTokens: number;
  requests: number;
}

/** Zero-filled buckets from `from` to `to` (inclusive) with the records summed into them. */
export function aggregateByTime(records: UsageRecord[], opts: { from: number; to: number; bucket: Bucket; locale?: string }): TimePoint[] {
  const points: TimePoint[] = [];
  const index = new Map<number, TimePoint>();
  for (let t = bucketStart(opts.from, opts.bucket); t <= opts.to && points.length < MAX_BUCKETS; t = nextBucket(t, opts.bucket)) {
    const p: TimePoint = { start: t, label: bucketLabel(t, opts.bucket, opts.locale), costUsd: 0, inputTokens: 0, outputTokens: 0, requests: 0 };
    points.push(p);
    index.set(t, p);
  }
  for (const r of records) {
    const p = index.get(bucketStart(r.at, opts.bucket));
    if (!p) continue;
    p.costUsd += r.costUsd;
    p.inputTokens += r.inputTokens + r.cacheReadTokens + r.cacheWriteTokens;
    p.outputTokens += r.outputTokens;
    p.requests += 1;
  }
  return points;
}

/** The window a set of records covers, for the chosen range (all time starts at the first record). */
export function rangeWindow(records: UsageRecord[], since: number, now = Date.now()): { from: number; to: number; days: number } {
  const from = since > 0 ? since : startOfDay(records.reduce((min, r) => Math.min(min, r.at), now));
  const days = Math.max(1, Math.round((startOfDay(now) - from) / DAY_MS) + 1);
  return { from, to: now, days };
}

/* ───────────── Totals and groups ───────────── */

export const KIND_LABELS: Record<UsageKind, string> = {
  plan: 'Planning',
  research: 'Web research',
  write: 'Writing',
  review: 'Fact-checking',
  finalize: 'Titles & filing',
  chat: 'Chat',
  organize: 'Organising',
  edit: 'AI edits',
  test: 'Key checks',
  other: 'Other',
};

export function recordTotals(r: UsageRecord): UsageTotals {
  return {
    inputTokens: r.inputTokens,
    outputTokens: r.outputTokens,
    cacheReadTokens: r.cacheReadTokens,
    cacheWriteTokens: r.cacheWriteTokens,
    webSearches: r.webSearches,
    webFetches: r.webFetches,
    requests: 1,
    costUsd: r.costUsd,
  };
}

export function totalsOf(records: UsageRecord[]): UsageTotals {
  return records.reduce((acc, r) => addUsage(acc, recordTotals(r)), emptyUsage());
}

export interface UsageGroup {
  key: string;
  label: string;
  totals: UsageTotals;
}

/** Group records, biggest spend first. */
export function groupUsage(records: UsageRecord[], keyOf: (r: UsageRecord) => string, labelOf: (key: string) => string): UsageGroup[] {
  const groups = new Map<string, UsageGroup>();
  for (const r of records) {
    const key = keyOf(r);
    const g = groups.get(key) ?? { key, label: labelOf(key), totals: emptyUsage() };
    g.totals = addUsage(g.totals, recordTotals(r));
    groups.set(key, g);
  }
  return [...groups.values()].sort((a, b) => b.totals.costUsd - a.totals.costUsd || a.label.localeCompare(b.label));
}

export const byModel = (records: UsageRecord[], nameOf: (id: string) => string = (id) => getModelInfo(id).name) =>
  groupUsage(records, (r) => r.model, nameOf);

export const byKind = (records: UsageRecord[]) =>
  groupUsage(records, (r) => r.kind, (k) => KIND_LABELS[k as UsageKind] ?? KIND_LABELS.other);

/** Keep the first `max - 1` groups and fold the rest into "Other" (so a chart never needs a 9th bar). */
export function foldTail(groups: UsageGroup[], max = 8): UsageGroup[] {
  if (groups.length <= max) return groups;
  const head = groups.slice(0, max - 1);
  const totals = groups.slice(max - 1).reduce((acc, g) => addUsage(acc, g.totals), emptyUsage());
  return [...head, { key: '__other', label: 'Other', totals }];
}

/* ───────────── Chart specs ───────────── */

const round = (n: number, places: number) => Math.round(n * 10 ** places) / 10 ** places;

const BUCKET_WORD: Record<Bucket, string> = { day: 'Daily', week: 'Weekly', month: 'Monthly' };

export function spendOverTimeSpec(points: TimePoint[], bucket: Bucket): ChartSpec {
  return {
    type: 'bar',
    title: `${BUCKET_WORD[bucket]} spend`,
    valuePrefix: '$',
    decimals: 2,
    x: points.map((p) => p.label),
    series: [{ name: 'Spend', data: points.map((p) => round(p.costUsd, 4)) }],
  };
}

export function spendByGroupSpec(title: string, groups: UsageGroup[]): ChartSpec {
  return {
    type: 'horizontalBar',
    title,
    valuePrefix: '$',
    decimals: 2,
    x: groups.map((g) => g.label),
    series: [{ name: 'Spend', data: groups.map((g) => round(g.totals.costUsd, 4)) }],
  };
}

export function tokensOverTimeSpec(points: TimePoint[], bucket: Bucket): ChartSpec {
  return {
    type: 'line',
    title: `${BUCKET_WORD[bucket]} tokens`,
    subtitle: 'Input includes cached prompt tokens.',
    x: points.map((p) => p.label),
    series: [
      { name: 'Input', data: points.map((p) => p.inputTokens) },
      { name: 'Output', data: points.map((p) => p.outputTokens) },
    ],
  };
}

/* ───────────── CSV export ───────────── */

const CSV_HEADER = [
  'Date',
  'Model',
  'Model name',
  'Activity',
  'Input tokens',
  'Output tokens',
  'Cache read tokens',
  'Cache write tokens',
  'Web searches',
  'Web fetches',
  'Cost (USD)',
  'Job',
  'Document',
];

/** One CSV cell: quoted when needed, and guarded against spreadsheet formula injection. */
export function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  const guarded = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(guarded) ? `"${guarded.replace(/"/g, '""')}"` : guarded;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** "2026-12-18 14:03:22" in local time (spreadsheets parse it as a date). */
export function localDateTime(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/** All records as CSV (oldest first, CRLF line endings). */
export function usageCsv(records: UsageRecord[], nameOf: (id: string) => string = (id) => getModelInfo(id).name): string {
  const rows = [...records]
    .sort((a, b) => a.at - b.at)
    .map((r) => [
      localDateTime(r.at),
      r.model,
      nameOf(r.model),
      KIND_LABELS[r.kind] ?? r.kind,
      r.inputTokens,
      r.outputTokens,
      r.cacheReadTokens,
      r.cacheWriteTokens,
      r.webSearches,
      r.webFetches,
      round(r.costUsd, 6),
      r.jobId,
      r.docId,
    ]);
  return [CSV_HEADER, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

/* ───────────── Budget ───────────── */

export type BudgetLevel = 'off' | 'ok' | 'near' | 'over';

/** Matches the alerts: 80% is "near", 100% is "over". */
export function budgetLevel(spent: number, budget: number): BudgetLevel {
  if (!(budget > 0)) return 'off';
  const ratio = spent / budget;
  if (ratio >= 1) return 'over';
  if (ratio >= 0.8) return 'near';
  return 'ok';
}

/** Straight-line projection of this month's spend to the month's end (null in the first two days). */
export function projectMonthEnd(spent: number, now = Date.now()): number | null {
  const d = new Date(now);
  if (spent <= 0 || d.getDate() < 3) return null;
  const monthStart = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
  const daysInMonth = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  const elapsedDays = (now - monthStart) / DAY_MS;
  return (spent / elapsedDays) * daysInMonth;
}

/** Parse a budget typed by a person: "$25", "1,000", "12.5". Null when it isn't a usable amount. */
export function parseBudget(text: string): number | null {
  const cleaned = text.replace(/[$,\s]/g, '');
  if (cleaned === '') return 0;
  if (!/^(\d+\.?\d*|\.\d+)$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return n <= 1_000_000 ? Math.round(n * 100) / 100 : null;
}
