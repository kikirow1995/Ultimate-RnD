/**
 * Scorecard maths: weighted totals on the block's own scale, ranking that respects
 * `higherIsBetter`, ties, and a 0..1 "strength" per score for the sequential tint.
 */
import type { ScorecardSpec } from '../../spec';

export interface ScoredOption {
  /** Position in the spec (stable key, original order). */
  index: number;
  name: string;
  scores: (number | null)[];
  note?: string;
  verdict?: string;
  /** Σ(w·s) / Σw over the criteria that have a score, on the 0..max scale. */
  total: number | null;
  /** How many criteria have a score. */
  covered: number;
  /** 1-based competition ranking (ties share a rank); null without any score. */
  rank: number | null;
}

export interface ScorecardModel {
  max: number;
  higherIsBetter: boolean;
  /** Effective weight per criterion (negative or invalid weights count as 0). */
  weights: number[];
  /** True when the author's weights differ between criteria. */
  weighted: boolean;
  /** Options in the author's order. */
  options: ScoredOption[];
  /** Options from best to worst (unscored last). */
  ranked: ScoredOption[];
  /** Indices of the best option(s); empty when there is nothing to compare. */
  topPicks: number[];
}

/** Totals within this distance are a tie (avoids floating-point noise). */
const EPSILON = 1e-9;

export function scoreOptions(spec: ScorecardSpec): ScorecardModel {
  const max = spec.max !== undefined && spec.max > 0 ? spec.max : 10;
  const higherIsBetter = spec.higherIsBetter !== false;
  const given = spec.criteria.map((_, i) => {
    const w = spec.weights?.[i];
    return w !== undefined && Number.isFinite(w) && w > 0 ? w : spec.weights ? 0 : 1;
  });
  const weights = given.some((w) => w > 0) ? given : given.map(() => 1);
  const weighted = !!spec.weights && new Set(weights).size > 1;

  const options: ScoredOption[] = spec.options.map((o, index) => {
    let sum = 0;
    let weightSum = 0;
    let covered = 0;
    o.scores.forEach((s, i) => {
      if (s === null || s === undefined) return;
      covered++;
      const w = weights[i] ?? 0;
      sum += w * s;
      weightSum += w;
    });
    const total = weightSum > 0 ? sum / weightSum : null;
    return { index, name: o.name, scores: o.scores, note: o.note, verdict: o.verdict, total, covered, rank: null };
  });

  const better = (a: number, b: number) => (higherIsBetter ? b - a : a - b);
  const ranked = [...options].sort((a, b) => {
    if (a.total === null || b.total === null) return a.total === null ? (b.total === null ? a.index - b.index : 1) : -1;
    return Math.abs(a.total - b.total) < EPSILON ? a.index - b.index : better(a.total, b.total);
  });
  ranked.forEach((o, i) => {
    if (o.total === null) return;
    const prev = ranked[i - 1];
    o.rank = prev && prev.total !== null && Math.abs(prev.total - o.total) < EPSILON ? prev.rank : i + 1;
  });

  const scoredCount = options.filter((o) => o.total !== null).length;
  const topPicks = scoredCount >= 2 ? options.filter((o) => o.rank === 1).map((o) => o.index) : [];
  return { max, higherIsBetter, weights, weighted, options, ranked, topPicks };
}

/** 0..1: how good a score is on the block's scale (1 = best), for the sequential tint. */
export function strength(score: number, max: number, higherIsBetter: boolean): number {
  const t = Math.min(1, Math.max(0, score / max));
  return higherIsBetter ? t : 1 - t;
}

/** "8", "7.5", "7.25": at most two decimals, no trailing zeros. */
export function formatScore(n: number): string {
  return String(Math.round(n * 100) / 100);
}

/** Totals always show one decimal ("7.6") so columns line up. */
export function formatTotal(n: number): string {
  return (Math.round(n * 10) / 10).toFixed(1);
}
