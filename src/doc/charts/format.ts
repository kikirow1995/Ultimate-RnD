/**
 * Number formatting for charts and tables: prefixes ($), units (%, bn, GW), compact
 * notation (1.2k, 3.4M), proper minus signs.
 */

export interface ValueFormat {
  valuePrefix?: string;
  unit?: string;
  decimals?: number;
}

/** Units that attach to the number without a space. */
const TIGHT_UNIT = /^(%|‰|x|×|[kKmMbBtT]|mn|bn|tn|pp|pts?|°[CF]?|″|′)$/;
/** Units that already express magnitude: never compact the number in front of them. */
const MAGNITUDE_UNIT = /^([kKmMbBtT]|mn|bn|tn|thousand|million|billion|trillion)$/i;

const MINUS = '\u2212';
const NBSP = '\u00a0';

export const isMagnitudeUnit = (unit?: string) => !!unit && MAGNITUDE_UNIT.test(unit.trim());

/** Decimal places when the spec does not say: more for small numbers, none for big ones. */
export function autoDecimals(v: number): number {
  const a = Math.abs(v);
  if (a === 0) return 0;
  if (a < 1) return 3;
  if (a < 10) return 2;
  if (a < 100) return 1;
  return 0;
}

function fixed(v: number, decimals: number, trim: boolean): string {
  const s = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: trim ? 0 : decimals,
    maximumFractionDigits: decimals,
  }).format(Math.abs(v));
  return s;
}

const COMPACT: [number, string][] = [
  [1e12, 'T'],
  [1e9, 'B'],
  [1e6, 'M'],
  [1e3, 'k'],
];

function compactBody(v: number, decimals?: number): string {
  const a = Math.abs(v);
  for (const [n, suffix] of COMPACT) {
    if (a >= n * 0.9995) {
      const scaled = a / n;
      const d = decimals ?? (scaled < 100 ? 1 : 0);
      return `${fixed(scaled, d, true)}${suffix}`;
    }
  }
  return fixed(a, decimals ?? autoDecimals(a), true);
}

function decorate(body: string, negative: boolean, fmt: ValueFormat): string {
  const unit = fmt.unit?.trim() ?? '';
  const prefix = fmt.valuePrefix ?? '';
  const sep = unit && !TIGHT_UNIT.test(unit) ? NBSP : '';
  return `${negative ? MINUS : ''}${prefix}${body}${unit ? sep + unit : ''}`;
}

/** Full value for tooltips and tables, e.g. "$76,123", "4.2bn", "12.5 GW". */
export function formatFull(v: number | null | undefined, fmt: ValueFormat = {}): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '–';
  const d = fmt.decimals ?? autoDecimals(v);
  const body = fixed(v, d, fmt.decimals === undefined);
  return decorate(body, v < 0 && body !== '0', fmt);
}

/**
 * Short value for labels on marks, e.g. "$76.1k". Compacts from 10,000 up; pass a lower
 * `from` to keep a set of labels consistent (e.g. "8.2k" next to "12.4k").
 */
export function formatCompact(v: number | null | undefined, fmt: ValueFormat = {}, from = 10_000): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '–';
  if (Math.abs(v) < Math.max(1000, from) || isMagnitudeUnit(fmt.unit)) return formatFull(v, fmt);
  return decorate(compactBody(v), v < 0, fmt);
}

/** The `from` threshold that keeps every label in a set in the same notation. */
export const compactFrom = (maxAbs: number) => (maxAbs >= 10_000 ? 1000 : 10_000);

/**
 * Axis tick formatter: full numbers below 10,000, compact above; decimals only as many as
 * the tick step needs.
 */
export function axisFormatter(maxAbs: number, fmt: ValueFormat = {}, opts: { unit?: boolean } = {}) {
  const compact = maxAbs >= 10_000 && !isMagnitudeUnit(fmt.unit);
  const shown: ValueFormat = { valuePrefix: fmt.valuePrefix, unit: opts.unit === false ? undefined : fmt.unit };
  return (v: number): string => {
    if (!Number.isFinite(v)) return '';
    // Zero needs no magnitude unit ("$0", not "$0bn"); percentages keep theirs ("0%").
    if (v === 0) return decorate('0', false, { valuePrefix: shown.valuePrefix, unit: shown.unit?.trim() === '%' ? '%' : undefined });
    const body = compact ? compactBody(v) : fixed(v, Math.min(4, decimalsOf(v)), true);
    return decorate(body, v < 0, shown);
  };
}

/** Decimal places present in a tick value such as 0.25 (2) or 1.5 (1). */
function decimalsOf(v: number): number {
  const s = String(Math.abs(v));
  if (s.includes('e-')) return Number(s.split('e-')[1]);
  const dot = s.indexOf('.');
  return dot === -1 ? 0 : Math.min(6, s.length - dot - 1);
}

/** Share of a total as a percentage label, e.g. "24.5%". */
export function formatShare(part: number, total: number): string {
  if (!total) return '–';
  const pct = (part / total) * 100;
  const d = Math.abs(pct) < 10 ? 1 : 0;
  return `${new Intl.NumberFormat('en-US', { maximumFractionDigits: d }).format(pct)}%`;
}

/** Plain number for CSV (no grouping, dot decimals). */
export const csvNumber = (v: number | null | undefined) => (v === null || v === undefined || !Number.isFinite(v) ? '' : String(v));

const PLAIN_NUMBER = /^[-+]?(\d+(\.\d*)?|\.\d+)(e[-+]?\d+)?$/i;

/**
 * Text for CSV: quoted when it holds commas, quotes or line breaks, and defused with a
 * leading apostrophe when a spreadsheet would read it as a formula: anything but a plain
 * number that starts with "=", "+", "-" or "@" ("-2+3+cmd|…" is one, too).
 */
export function csvText(value: string | null | undefined): string {
  let s = value ?? '';
  if (/^[=+\-@\t\r]/.test(s) && !PLAIN_NUMBER.test(s.trim())) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Approximate rendered width of a label at a given font size (for layout estimates). */
export function textWidth(text: string, fontSize = 12): number {
  let w = 0;
  for (const ch of text) w += /[ilj.,:;'|!]/.test(ch) ? 0.3 : /[mwMW@]/.test(ch) ? 0.85 : /[A-Z0-9$%]/.test(ch) ? 0.64 : 0.54;
  return w * fontSize;
}
