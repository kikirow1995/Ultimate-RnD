import { describe, expect, it } from 'vitest';
import type { ScorecardSpec } from '@/doc/spec';
import { formatScore, formatTotal, scoreOptions, strength } from '@/doc/blocks/parts/scorecard';
import { easeOut, formatPart, splitNumeric } from '@/doc/blocks/parts/countUp';

const gallery: ScorecardSpec = {
  title: 'Scorecard',
  criteria: ['Price', 'Battery', 'Camera', 'Support'],
  max: 10,
  weights: [2, 1, 1, 1],
  options: [
    { name: 'Phone A', scores: [8, 7, 9, 6], verdict: 'Best all-rounder' },
    { name: 'Phone B', scores: [9, 6, 6, 8] },
    { name: 'Phone C', scores: [5, 9, 8, null], note: 'No support data' },
  ],
  source: 'Example [4], [5]',
};

describe('scorecard maths', () => {
  it('computes weighted totals over the scored criteria', () => {
    const m = scoreOptions(gallery);
    const [a, b, c] = m.options;
    expect(a.total).toBeCloseTo((2 * 8 + 7 + 9 + 6) / 5, 10); // 7.6
    expect(b.total).toBeCloseTo((2 * 9 + 6 + 6 + 8) / 5, 10); // 7.6
    expect(c.total).toBeCloseTo((2 * 5 + 9 + 8) / 4, 10); // 6.75 (support missing)
    expect(c.covered).toBe(3);
    expect(m.weighted).toBe(true);
  });

  it('ranks with shared ranks for ties and picks every top option', () => {
    const m = scoreOptions(gallery);
    expect(m.options.map((o) => o.rank)).toEqual([1, 1, 3]);
    expect(m.topPicks).toEqual([0, 1]);
    expect(m.ranked.map((o) => o.name)).toEqual(['Phone A', 'Phone B', 'Phone C']);
  });

  it('defaults to equal weights and a 0-10 scale', () => {
    const m = scoreOptions({ criteria: ['x', 'y'], options: [{ name: 'A', scores: [4, 8] }, { name: 'B', scores: [9, 9] }] });
    expect(m.max).toBe(10);
    expect(m.weighted).toBe(false);
    expect(m.options[0].total).toBe(6);
    expect(m.topPicks).toEqual([1]);
  });

  it('respects higherIsBetter: false', () => {
    const m = scoreOptions({
      criteria: ['Cost', 'Risk'],
      higherIsBetter: false,
      max: 5,
      options: [
        { name: 'Cheap', scores: [1, 2] },
        { name: 'Pricey', scores: [4, 5] },
      ],
    });
    expect(m.ranked[0].name).toBe('Cheap');
    expect(m.topPicks).toEqual([0]);
    expect(strength(1, 5, false)).toBeCloseTo(0.8);
    expect(strength(5, 5, true)).toBe(1);
    expect(strength(12, 10, true)).toBe(1);
  });

  it('puts unscored options last and ignores invalid weights', () => {
    const m = scoreOptions({
      criteria: ['a', 'b'],
      weights: [-1, 2],
      options: [
        { name: 'Empty', scores: [null, null] },
        { name: 'Half', scores: [10, 4] },
      ],
    });
    expect(m.weights).toEqual([0, 2]);
    expect(m.options[1].total).toBe(4);
    expect(m.options[0].rank).toBeNull();
    expect(m.ranked.map((o) => o.name)).toEqual(['Half', 'Empty']);
    expect(m.topPicks).toEqual([]);
  });

  it('formats scores and totals', () => {
    expect(formatScore(8)).toBe('8');
    expect(formatScore(7.256)).toBe('7.26');
    expect(formatTotal(7.6)).toBe('7.6');
    expect(formatTotal(8)).toBe('8.0');
  });
});

describe('stat count-up parsing', () => {
  it.each([
    ['$4.2bn', { prefix: '$', value: 4.2, suffix: 'bn', decimals: 1, grouped: false }],
    ['$76,123', { prefix: '$', value: 76123, suffix: '', decimals: 0, grouped: true }],
    ['120+', { prefix: '', value: 120, suffix: '+', decimals: 0 }],
    ['86.9%', { prefix: '', value: 86.9, suffix: '%', decimals: 1 }],
    ['10.2 years', { prefix: '', value: 10.2, suffix: ' years', decimals: 1 }],
    ['~40%', { prefix: '~', value: 40, suffix: '%' }],
    ['+18%', { prefix: '+', value: 18, suffix: '%' }],
    ['\u22124.5%', { value: -4.5, minus: '\u2212' }],
  ])('splits %s', (text, want) => {
    expect(splitNumeric(text)).toMatchObject(want);
  });

  it.each(['High', '2–3 days', '24/7', '1 in 5', 'Q3 2025', '1998', '2025'])('does not animate %s', (text) => {
    expect(splitNumeric(text)).toBeNull();
  });

  it('formats intermediate values in the author’s style', () => {
    const p = splitNumeric('$76,123')!;
    expect(formatPart(0, p)).toBe('$0');
    expect(formatPart(12345.6, p)).toBe('$12,346');
    expect(formatPart(p.value, p)).toBe('$76,123');
    const d = splitNumeric('6.17%')!;
    expect(formatPart(3.1, d)).toBe('3.10%');
    const neg = splitNumeric('\u22124.5%')!;
    expect(formatPart(-2, neg)).toBe('\u22122.0%');
    expect(formatPart(-0.01, neg)).toBe('0.0%');
  });

  it('eases out', () => {
    expect(easeOut(0)).toBe(0);
    expect(easeOut(1)).toBe(1);
    expect(easeOut(0.5)).toBeGreaterThan(0.9);
  });
});
