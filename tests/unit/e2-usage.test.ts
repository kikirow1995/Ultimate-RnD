import { describe, expect, it } from 'vitest';
import { chartSpec } from '@/doc/spec';
import { emptyUsage } from '@/lib/models';
import type { UsageRecord } from '@/types';
import {
  aggregateByTime,
  bucketFor,
  bucketStart,
  budgetLevel,
  byKind,
  byModel,
  csvCell,
  foldTail,
  localDateTime,
  parseBudget,
  projectMonthEnd,
  rangeStart,
  rangeWindow,
  spendByGroupSpec,
  spendOverTimeSpec,
  startOfDay,
  tokensOverTimeSpec,
  totalsOf,
  usageCsv,
  type UsageGroup,
} from '@/features/settings/usage/aggregate';

/** Local time, so the tests pass in any time zone. */
const at = (y: number, m: number, d: number, h = 12, min = 0, s = 0) => new Date(y, m - 1, d, h, min, s).getTime();

function rec(p: Partial<UsageRecord> & Pick<UsageRecord, 'at'>): UsageRecord {
  return {
    model: 'claude-opus-5-5',
    kind: 'research',
    inputTokens: 1000,
    outputTokens: 200,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    webSearches: 0,
    webFetches: 0,
    costUsd: 0.01,
    ...p,
  };
}

const NOW = at(2026, 12, 18, 15, 30); // a Friday

describe('ranges and buckets', () => {
  it('starts a range at local midnight and counts today as one of its days', () => {
    expect(rangeStart('7d', NOW)).toBe(at(2026, 12, 12, 0));
    expect(rangeStart('30d', NOW)).toBe(at(2026, 11, 19, 0));
    expect(rangeStart('90d', NOW)).toBe(at(2026, 9, 20, 0));
    expect(rangeStart('all', NOW)).toBe(0);
  });

  it('uses daily bars up to about three months, then weekly, then monthly', () => {
    expect(bucketFor(1)).toBe('day');
    expect(bucketFor(92)).toBe('day');
    expect(bucketFor(93)).toBe('week');
    expect(bucketFor(400)).toBe('week');
    expect(bucketFor(401)).toBe('month');
  });

  it('starts weeks on Monday and months on the 1st', () => {
    expect(bucketStart(NOW, 'day')).toBe(at(2026, 12, 18, 0));
    expect(bucketStart(NOW, 'week')).toBe(at(2026, 12, 14, 0));
    expect(bucketStart(at(2026, 12, 20, 23, 59), 'week')).toBe(at(2026, 12, 14, 0)); // Sunday
    expect(bucketStart(at(2026, 12, 21, 0, 1), 'week')).toBe(at(2026, 12, 21, 0)); // next Monday
    expect(bucketStart(NOW, 'month')).toBe(at(2026, 12, 1, 0));
    expect(startOfDay(NOW)).toBe(at(2026, 12, 18, 0));
  });

  it('describes the window of a range, and of all time from the first record', () => {
    expect(rangeWindow([], rangeStart('7d', NOW), NOW)).toEqual({ from: at(2026, 12, 12, 0), to: NOW, days: 7 });
    const records = [rec({ at: at(2026, 12, 9, 18) }), rec({ at: at(2026, 12, 17) })];
    expect(rangeWindow(records, 0, NOW)).toEqual({ from: at(2026, 12, 9, 0), to: NOW, days: 10 });
    expect(rangeWindow([], 0, NOW).days).toBe(1);
  });
});

describe('aggregateByTime', () => {
  it('fills every day with zeros and sums records into their day', () => {
    const records = [
      rec({ at: at(2026, 12, 12, 9), costUsd: 0.5 }),
      rec({ at: at(2026, 12, 12, 22), costUsd: 0.25, cacheReadTokens: 500, cacheWriteTokens: 100 }),
      rec({ at: at(2026, 12, 15, 1), costUsd: 1, outputTokens: 50 }),
      rec({ at: at(2026, 12, 1), costUsd: 9 }), // before the range: ignored
    ];
    const points = aggregateByTime(records, { from: at(2026, 12, 12, 0), to: NOW, bucket: 'day', locale: 'en-GB' });
    expect(points).toHaveLength(7);
    expect(points.map((p) => p.costUsd)).toEqual([0.75, 0, 0, 1, 0, 0, 0]);
    expect(points[0]).toMatchObject({ start: at(2026, 12, 12, 0), label: '12 Dec', requests: 2, inputTokens: 2600, outputTokens: 400 });
    expect(points[3]).toMatchObject({ requests: 1, inputTokens: 1000, outputTokens: 50 });
    expect(points.at(-1)?.start).toBe(at(2026, 12, 18, 0));
  });

  it('groups by week and by month', () => {
    const records = [
      rec({ at: at(2026, 12, 6, 23) }), // Sunday: week of 30 Nov
      rec({ at: at(2026, 12, 7, 0, 30) }), // Monday
      rec({ at: at(2026, 12, 18) }),
    ];
    const weeks = aggregateByTime(records, { from: at(2026, 12, 2, 0), to: NOW, bucket: 'week' });
    expect(weeks.map((w) => w.start)).toEqual([at(2026, 11, 30, 0), at(2026, 12, 7, 0), at(2026, 12, 14, 0)]);
    expect(weeks.map((w) => w.requests)).toEqual([1, 1, 1]);

    const months = aggregateByTime(records, { from: at(2026, 10, 15, 0), to: NOW, bucket: 'month', locale: 'en-GB' });
    expect(months.map((m) => m.start)).toEqual([at(2026, 10, 1, 0), at(2026, 11, 1, 0), at(2026, 12, 1, 0)]);
    expect(months.map((m) => m.requests)).toEqual([0, 0, 3]);
    expect(months[2].label).toContain('2026');
  });

  it('returns nothing when the window is empty', () => {
    expect(aggregateByTime([rec({ at: NOW })], { from: NOW + 86_400_000 * 2, to: NOW, bucket: 'day' })).toEqual([]);
  });
});

describe('totals and groups', () => {
  const records = [
    rec({ at: at(2026, 12, 10), model: 'claude-opus-5-5', kind: 'research', costUsd: 1, webSearches: 3 }),
    rec({ at: at(2026, 12, 11), model: 'claude-haiku-5-5', kind: 'finalize', costUsd: 0.25, webFetches: 2 }),
    rec({ at: at(2026, 12, 12), model: 'claude-opus-5-5', kind: 'write', costUsd: 2, cacheReadTokens: 10 }),
  ];

  it('adds up every field and counts requests', () => {
    expect(totalsOf(records)).toEqual({
      inputTokens: 3000,
      outputTokens: 600,
      cacheReadTokens: 10,
      cacheWriteTokens: 0,
      webSearches: 3,
      webFetches: 2,
      requests: 3,
      costUsd: 3.25,
    });
    expect(totalsOf([])).toEqual(emptyUsage());
  });

  it('groups by model, biggest spend first, with readable names', () => {
    const groups = byModel(records);
    expect(groups.map((g) => g.key)).toEqual(['claude-opus-5-5', 'claude-haiku-5-5']);
    expect(groups[0].label).toContain('Opus');
    expect(groups[0].totals).toMatchObject({ requests: 2, costUsd: 3 });
    expect(byModel(records, (id) => id.toUpperCase())[1].label).toBe('CLAUDE-HAIKU-5-5');
  });

  it('groups by activity with plain-English labels', () => {
    const groups = byKind([...records, rec({ at: NOW, kind: 'mystery' as UsageRecord['kind'], costUsd: 0 })]);
    expect(groups.map((g) => g.label)).toEqual(['Writing', 'Web research', 'Titles & filing', 'Other']);
  });

  it('folds everything after the seventh group into "Other"', () => {
    const groups: UsageGroup[] = Array.from({ length: 10 }, (_, i) => ({
      key: `m${i}`,
      label: `Model ${i}`,
      totals: { ...emptyUsage(), requests: 1, costUsd: 10 - i },
    }));
    const folded = foldTail(groups);
    expect(folded).toHaveLength(8);
    expect(folded[7]).toMatchObject({ key: '__other', label: 'Other' });
    expect(folded[7].totals).toMatchObject({ requests: 3, costUsd: 3 + 2 + 1 });
    expect(foldTail(groups.slice(0, 8))).toHaveLength(8);
    expect(foldTail(groups.slice(0, 8)).some((g) => g.key === '__other')).toBe(false);
  });
});

describe('chart specs', () => {
  const points = aggregateByTime([rec({ at: at(2026, 12, 13), costUsd: 0.123456789 })], {
    from: at(2026, 12, 12, 0),
    to: NOW,
    bucket: 'day',
    locale: 'en-GB',
  });

  it('builds valid document charts', () => {
    const specs = [
      spendOverTimeSpec(points, 'day'),
      tokensOverTimeSpec(points, 'week'),
      spendByGroupSpec('Spend by model', byModel([rec({ at: NOW })])),
    ];
    for (const spec of specs) expect(chartSpec.safeParse(spec).success).toBe(true);
  });

  it('labels the bucket and rounds money', () => {
    const spend = spendOverTimeSpec(points, 'day');
    expect(spend).toMatchObject({ type: 'bar', title: 'Daily spend', valuePrefix: '$' });
    expect(spend.type === 'bar' && spend.series[0].data[1]).toBe(0.1235);
    expect(tokensOverTimeSpec(points, 'month').title).toBe('Monthly tokens');
  });
});

describe('CSV export', () => {
  it('quotes cells only when needed', () => {
    expect(csvCell(undefined)).toBe('');
    expect(csvCell(null)).toBe('');
    expect(csvCell(42)).toBe('42');
    expect(csvCell(Number.NaN)).toBe('');
    expect(csvCell('plain')).toBe('plain');
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('two\nlines')).toBe('"two\nlines"');
  });

  it('stops spreadsheets from running text as a formula', () => {
    expect(csvCell('=SUM(A1:A9)')).toBe("'=SUM(A1:A9)");
    expect(csvCell('+44 20')).toBe("'+44 20");
    expect(csvCell('-5')).toBe("'-5");
    expect(csvCell('@cmd')).toBe("'@cmd");
    expect(csvCell('=1,2')).toBe(`"'=1,2"`);
    expect(csvCell(-5)).toBe('-5');
  });

  it('formats local date and time', () => {
    expect(localDateTime(at(2026, 3, 4, 5, 6, 7))).toBe('2026-03-04 05:06:07');
  });

  it('writes a header and one row per record, oldest first, with CRLF line endings', () => {
    const csv = usageCsv(
      [
        rec({ at: at(2026, 12, 18, 9), kind: 'write', costUsd: 0.1234567891, jobId: 'job_1', docId: 'doc_1' }),
        rec({ at: at(2026, 12, 17, 8), model: 'claude-haiku-5-5', kind: 'test', costUsd: 0 }),
      ],
      (id) => (id === 'claude-haiku-5-5' ? 'Haiku, small' : 'Opus'),
    );
    expect(csv.endsWith('\r\n')).toBe(true);
    const lines = csv.trimEnd().split('\r\n');
    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe(
      'Date,Model,Model name,Activity,Input tokens,Output tokens,Cache read tokens,Cache write tokens,Web searches,Web fetches,Cost (USD),Job,Document',
    );
    expect(lines[1]).toBe('2026-12-17 08:00:00,claude-haiku-5-5,"Haiku, small",Key checks,1000,200,0,0,0,0,0,,');
    expect(lines[2]).toBe('2026-12-18 09:00:00,claude-opus-5-5,Opus,Writing,1000,200,0,0,0,0,0.123457,job_1,doc_1');
  });
});

describe('budget', () => {
  it('matches the 80% and 100% alerts', () => {
    expect(budgetLevel(5, 0)).toBe('off');
    expect(budgetLevel(5, -1)).toBe('off');
    expect(budgetLevel(5, Number.NaN)).toBe('off');
    expect(budgetLevel(7.99, 10)).toBe('ok');
    expect(budgetLevel(8, 10)).toBe('near');
    expect(budgetLevel(10, 10)).toBe('over');
    expect(budgetLevel(12, 10)).toBe('over');
  });

  it('projects the month only once there is something to go on', () => {
    expect(projectMonthEnd(0, NOW)).toBeNull();
    expect(projectMonthEnd(10, at(2026, 12, 2, 12))).toBeNull();
    // 15 full days gone in a 31-day month.
    expect(projectMonthEnd(10, at(2026, 12, 16, 0))).toBeCloseTo((10 / 15) * 31, 6);
  });

  it('reads amounts the way people type them', () => {
    expect(parseBudget('')).toBe(0);
    expect(parseBudget('   ')).toBe(0);
    expect(parseBudget('$25')).toBe(25);
    expect(parseBudget('1,000')).toBe(1000);
    expect(parseBudget(' $ 12.5 ')).toBe(12.5);
    expect(parseBudget('0.125')).toBe(0.13);
    expect(parseBudget('.5')).toBe(0.5);
    expect(parseBudget('5.')).toBe(5);
    expect(parseBudget('abc')).toBeNull();
    expect(parseBudget('-5')).toBeNull();
    expect(parseBudget('1e3')).toBeNull();
    expect(parseBudget('2000000')).toBeNull();
  });
});
