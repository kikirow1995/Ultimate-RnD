/**
 * Number formatting shared by the interactive blocks (calculator results, slider bubbles,
 * scorecard totals). Uses Intl for grouping, the true minus sign and sensible automatic
 * precision; prefixes ("$", "USD") and units ("%", "years", "/month") are attached with the
 * spacing a careful typesetter would use.
 */
import { LOCALE } from '@/lib/utils';

export interface NumberStyle {
  prefix?: string;
  unit?: string;
  /** Fixed decimal places; automatic when undefined. */
  decimals?: number;
}

const MINUS = '\u2212';
const formatters = new Map<string, Intl.NumberFormat>();

function formatter(locale = LOCALE, min: number, max: number): Intl.NumberFormat {
  const key = `${locale}|${min}|${max}`;
  let f = formatters.get(key);
  if (!f) {
    f = new Intl.NumberFormat(locale, { minimumFractionDigits: min, maximumFractionDigits: max });
    formatters.set(key, f);
  }
  return f;
}

/** Automatic precision: fewer decimals for bigger numbers. */
export function autoDecimals(value: number): number {
  const abs = Math.abs(value);
  if (abs >= 100) return 0;
  if (abs >= 10) return 1;
  if (abs >= 1) return 2;
  return 3;
}

/** Decimal places written in a number (0.25 → 2, 1e-3 → 3, 40 → 0). */
export function decimalsOf(n: number): number {
  if (!Number.isFinite(n)) return 0;
  const [mantissa, exp] = String(n).toLowerCase().split('e');
  const frac = mantissa.split('.')[1]?.length ?? 0;
  return Math.min(10, Math.max(0, frac - Number(exp ?? 0)));
}

/** Grouped number without prefix/unit, e.g. 325159.2 → "325,159". Negative uses "−". */
export function formatNumber(value: number, decimals?: number, locale?: string): string {
  const abs = Math.abs(value);
  const text =
    decimals === undefined
      ? formatter(locale, 0, autoDecimals(value)).format(abs)
      : formatter(locale, decimals, decimals).format(abs);
  // No "−0" after rounding.
  const isZero = Number(text.replace(/[^\d]/g, '')) === 0;
  return value < 0 && !isZero ? MINUS + text : text;
}

/** A unit that reads as a word ("years", "kg") takes a space; symbols ("%", "/mo", "×") don't. */
export function unitSuffix(unit: string | undefined): string {
  if (!unit) return '';
  const u = unit.trim();
  if (!u) return '';
  return /^[\p{L}\p{N}]/u.test(u) && u !== 'x' ? `\u00a0${u}` : u;
}

/** "$" sticks to the number; a word prefix ("USD", "Rs") takes a space. */
export function prefixText(prefix: string | undefined): string {
  if (!prefix) return '';
  const p = prefix.trim();
  return /\p{L}$/u.test(p) ? `${p}\u00a0` : p;
}

/** Full display string: sign, prefix, grouped number and unit ("−$1,200", "7.5%", "30 years"). */
export function formatValue(value: number, style: NumberStyle = {}, locale?: string): string {
  const num = formatNumber(value, style.decimals, locale);
  const negative = num.startsWith(MINUS);
  const body = negative ? num.slice(1) : num;
  return `${negative ? MINUS : ''}${prefixText(style.prefix)}${body}${unitSuffix(style.unit)}`;
}

/** The decimal separator of a locale ("." or ","). */
export function decimalSeparator(locale?: string): string {
  return formatter(locale, 1, 1).formatToParts(1.5).find((p) => p.type === 'decimal')?.value ?? '.';
}

/**
 * Parse what someone typed into a number field: "1,250.5", "$300", " 7 % ", "−4" → number.
 * Honours the locale's decimal comma ("7,5" in de-DE), and reads a lone comma followed by
 * one or two digits as a decimal point anywhere ("7,5" → 7.5, "1,250" → 1250).
 */
export function parseTyped(text: string, locale?: string): number | null {
  let s = text.trim().replace(/[\u2212\u2013]/g, '-').replace(/[\s\u00a0\u202f_']/g, '');
  const commaDecimal = decimalSeparator(locale) === ',' || (/^[^.]*,\d{1,2}$/.test(s) && (s.match(/,/g) ?? []).length === 1);
  s = commaDecimal ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  s = s.replace(/[^\d.eE+-]/g, '');
  if (!/\d/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}
