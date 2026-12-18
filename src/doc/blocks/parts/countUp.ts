/**
 * Splitting a stat value like "$4.2bn" into prefix / number / suffix so the number can
 * count up while the text around it stays put.
 */

export interface NumericParts {
  prefix: string;
  value: number;
  suffix: string;
  decimals: number;
  /** The author wrote thousands separators ("76,123"). */
  grouped: boolean;
  /** The minus character the author used ("-" or "−"). */
  minus: string;
}

const NUMBER_RE = /([-\u2212])?((?:\d{1,3}(?:,\d{3})+)|\d+)(?:\.(\d+))?/;

/**
 * Null when there is nothing sensible to animate: no number, two numbers ("2–3 days",
 * "24/7"), or a bare year ("1998").
 */
export function splitNumeric(text: string): NumericParts | null {
  const m = NUMBER_RE.exec(text);
  if (!m || m.index === undefined) return null;
  const prefix = text.slice(0, m.index);
  const suffix = text.slice(m.index + m[0].length);
  if (/\d/.test(suffix) || /\d/.test(prefix)) return null;
  const intPart = m[2];
  const fraction = m[3] ?? '';
  if (!prefix.trim() && !suffix.trim() && !m[1] && !fraction && /^(1\d|2\d)\d{2}$/.test(intPart)) return null;
  const value = Number(`${intPart.replace(/,/g, '')}${fraction ? `.${fraction}` : ''}`) * (m[1] ? -1 : 1);
  if (!Number.isFinite(value)) return null;
  return { prefix, value, suffix, decimals: fraction.length, grouped: intPart.includes(','), minus: m[1] ?? '-' };
}

/** The value text for an intermediate number, in the author's own style. */
export function formatPart(n: number, parts: NumericParts): string {
  const fixed = Math.abs(n).toFixed(parts.decimals);
  const [int, frac] = fixed.split('.');
  const body = parts.grouped ? int.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : int;
  const sign = n < 0 && Number(fixed) !== 0 ? parts.minus : '';
  return `${parts.prefix}${sign}${body}${frac ? `.${frac}` : ''}${parts.suffix}`;
}

/** Smooth deceleration (easeOutQuart). */
export const easeOut = (t: number) => 1 - (1 - t) ** 4;
