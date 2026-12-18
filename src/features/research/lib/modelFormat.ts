/** Compact labels for model facts shown in pickers. */
import type { Effort } from '@/types';
import { EFFORT_INFO, EFFORT_ORDER, type ModelInfo } from '@/lib/models';

/** $4 → "$4", $0.1 → "$0.10", $2.5 → "$2.50". */
export function formatPrice(usd: number): string {
  if (Number.isInteger(usd)) return `$${usd}`;
  return `$${usd.toFixed(2)}`;
}

/** "$4 / $20" (input / output per million tokens). */
export const priceLabel = (m: Pick<ModelInfo, 'inputPrice' | 'outputPrice'>): string =>
  `${formatPrice(m.inputPrice)} / ${formatPrice(m.outputPrice)}`;

/** 1_000_000 → "1M", 200_000 → "200K". */
export function formatContext(tokens: number): string {
  if (tokens >= 1_000_000) return `${+(tokens / 1_000_000).toFixed(1)}M`;
  return `${Math.round(tokens / 1000)}K`;
}

/** "Effort low to max", or "No effort control". */
export function effortRangeLabel(efforts: Effort[]): string {
  if (!efforts.length) return 'No effort control';
  const sorted = EFFORT_ORDER.filter((e) => efforts.includes(e));
  const first = EFFORT_INFO[sorted[0]].label.toLowerCase();
  const last = EFFORT_INFO[sorted[sorted.length - 1]].label.toLowerCase();
  return sorted.length === 1 ? `Effort ${first} only` : `Effort ${first} to ${last}`;
}
