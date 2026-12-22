/**
 * Calculator results, in the order the spec lists them. Highlighted results get a large
 * figure; the rest read as label/value rows. A result that cannot be shown (infinite, not a
 * number, or a broken formula) explains itself without affecting the others.
 */
import { useId, useState } from 'react';
import { Info, TriangleAlert } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { CalcOutput, OutputResult } from './calculator';
import { formatValue } from './format';

interface Props {
  outputs: readonly CalcOutput[];
  results: readonly OutputResult[];
}

export function CalcResults({ outputs, results }: Props) {
  return (
    <dl className="flex flex-col">
      {outputs.map((output, i) =>
        output.highlight ? (
          <div
            key={i}
            className="relative mb-2 rounded-2xl bg-accent-soft px-4 pt-3 pb-3.5 ring-1 ring-[color-mix(in_oklab,var(--accent)_22%,transparent)] ring-inset [&:not(:first-child)]:mt-2"
          >
            <dt className="text-[13px] font-semibold text-accent-ink">{output.label}</dt>
            <dd className="mt-1 font-display text-[34px] leading-[1.1] font-semibold tracking-tight text-fg tabular @min-[38rem]:text-[40px]">
              <ResultValue output={output} result={results[i]} />
            </dd>
          </div>
        ) : (
          <div key={i} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-line py-3 [&:not(:first-child)]:border-t">
            <dt className="min-w-0 text-[14px] leading-snug text-fg-muted">{output.label}</dt>
            <dd className="text-[16.5px] font-semibold text-fg tabular">
              <ResultValue output={output} result={results[i]} />
            </dd>
          </div>
        ),
      )}
    </dl>
  );
}

function ResultValue({ output, result }: { output: CalcOutput; result: OutputResult | undefined }) {
  if (!result) return <NotShown reason="Not calculated yet" />;
  if (!result.ok)
    return (
      <span className="flex max-w-full flex-col items-start gap-0.5 font-sans tracking-normal">
        <span className="inline-flex items-center gap-1.5 text-[13.5px] font-semibold text-danger">
          <TriangleAlert size={15} aria-hidden className="shrink-0" />
          Can’t calculate
        </span>
        <span className="text-[12px] leading-snug font-normal text-fg-subtle">{result.error}</span>
      </span>
    );
  if (!Number.isFinite(result.value))
    return (
      <NotShown
        reason={
          Number.isNaN(result.value)
            ? 'No answer for these numbers, for example 0 divided by 0'
            : 'Too large to show for these numbers, usually a division by zero'
        }
      />
    );
  return <>{formatValue(result.value, { prefix: output.prefix, unit: output.unit, decimals: output.decimals })}</>;
}

/** An em dash with a tooltip that also opens on tap and keyboard focus. */
function NotShown({ reason }: { reason: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <span className="relative inline-flex">
      <button
        type="button"
        aria-describedby={id}
        onClick={() => setOpen(true)}
        onPointerEnter={(e) => e.pointerType === 'mouse' && setOpen(true)}
        onPointerLeave={(e) => e.pointerType === 'mouse' && setOpen(false)}
        onFocus={(e) => e.currentTarget.matches(':focus-visible') && setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}
        className="inline-flex cursor-help items-center gap-1.5 rounded-md px-1 text-fg-faint transition-colors hover:text-fg-subtle"
      >
        <span aria-hidden>—</span>
        <Info size={14} strokeWidth={2.2} aria-hidden className="shrink-0" />
        <span className="sr-only">Not available</span>
      </button>
      <span
        role="tooltip"
        id={id}
        className={cn(
          'pointer-events-none absolute right-0 bottom-full z-10 mb-2 w-max max-w-[15rem] rounded-lg bg-fg px-2.5 py-1.5 text-left font-sans text-[12px] leading-snug font-medium tracking-normal text-surface shadow-lg transition-[opacity,translate] duration-150',
          open ? 'translate-y-0 opacity-100' : 'invisible translate-y-1 opacity-0',
        )}
      >
        {reason}
      </span>
    </span>
  );
}
