import type { ModelFamily } from '@/lib/models';

/** Dollars and cents: "$0.42", "$14.80", "$1,234" (whole dollars from $1,000), "<$0.01" for tiny amounts. */
export function formatMoney(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '$0.00';
  if (n < 0.01) return '<$0.01';
  if (n < 1000) return `$${n.toFixed(2)}`;
  return `$${Math.round(n).toLocaleString('en-US')}`;
}

/** "$0.62–$1.80" for a cost estimate range. */
export function formatCostRange(range: { low: number; high: number }): string {
  return `${formatMoney(range.low)}–${formatMoney(range.high)}`;
}

/** "Claude Opus 5.6" → "Opus 5.6". */
export function shortModelName(name: string): string {
  return name.replace(/^Claude\s+/i, '');
}

/** Price per million tokens: 4 → "$4", 0.1 → "$0.10", 2.5 → "$2.50". */
export function formatPrice(perMillion: number): string {
  return Number.isInteger(perMillion) ? `$${perMillion}` : `$${perMillion.toFixed(2)}`;
}

/** "⌘" on Apple devices, "Ctrl" elsewhere. */
export function modKeyLabel(): string {
  const platform = typeof navigator === 'undefined' ? '' : navigator.platform || navigator.userAgent;
  return /Mac|iPhone|iPad/.test(platform) ? '⌘' : 'Ctrl';
}

/** Same family hues as the model picker, so a model looks the same everywhere. */
export const FAMILY_HUE: Record<ModelFamily, number> = { fable: 268, mythos: 322, opus: 22, sonnet: 208, haiku: 152, other: 220 };

/** Gradient fill for a model family's tile. */
export function familyTint(family: ModelFamily): string {
  const h = FAMILY_HUE[family];
  return `linear-gradient(140deg, hsl(${h} 92% 66%), hsl(${(h + 28) % 360} 78% 42%))`;
}
