import { useMemo, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { cn } from '@/lib/utils';
import { BlockFrame } from './BlockFrame';
import type { BlockProps } from './types';
import { compileCalculator, defaultValues, evaluateCalculator, type CalcValues } from './parts/calculator';
import { CalcInputRow } from './parts/CalcInputs';
import { CalcResults } from './parts/CalcResults';
import { formatValue } from './parts/format';
import { useAnnouncement } from './parts/hooks';

const eyebrow = 'text-[11.5px] font-semibold tracking-[0.06em] text-fg-subtle uppercase';

export function CalculatorBlock({ spec, raw, sources, onCitationClick }: BlockProps<'calculator'>) {
  const compiled = useMemo(() => compileCalculator(spec), [spec]);
  const defaults = useMemo(() => defaultValues(spec), [spec]);
  // Values belong to one version of the spec: if the block is edited, start again from its defaults.
  const [state, setState] = useState({ defaults, values: defaults });
  const values = state.defaults === defaults ? state.values : defaults;
  const results = useMemo(() => evaluateCalculator(compiled, values), [compiled, values]);
  const dirty = spec.inputs.some((i) => values[i.id] !== i.value);

  const setValue = (id: string, v: number) =>
    setState((s) => {
      const base: CalcValues = s.defaults === defaults ? s.values : defaults;
      return base[id] === v ? s : { defaults, values: { ...base, [id]: v } };
    });
  const reset = () => setState({ defaults, values: defaults });

  const announcement = useAnnouncement(
    spec.outputs
      .map((o, i) => ({ o, r: results[i] }))
      .filter(({ o }, i) => o.highlight || (i === 0 && !spec.outputs.some((x) => x.highlight)))
      .map(({ o, r }) => `${o.label}: ${r?.ok && Number.isFinite(r.value) ? formatValue(r.value, o) : 'not available'}`)
      .join('. '),
    700,
  );

  return (
    <BlockFrame
      lang="calculator"
      title={spec.title}
      subtitle={spec.description}
      note={spec.note}
      raw={raw}
      sources={sources}
      onCitationClick={onCitationClick}
    >
      <div className="not-prose @container">
        <div className="grid gap-4 @min-[38rem]:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] @min-[38rem]:items-start @min-[38rem]:gap-6">
          <section aria-label="Inputs" className="rounded-2xl border border-line bg-surface-2/60 px-4 pt-3 pb-3">
            <div className="mb-2 flex min-h-8 items-center justify-between gap-2">
              <p className={eyebrow}>Your numbers</p>
              <button
                type="button"
                onClick={reset}
                disabled={!dirty}
                className={cn(
                  '-mr-2 inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-[12.5px] font-medium transition-[color,background-color,opacity]',
                  dirty ? 'text-accent-ink hover:bg-accent-soft' : 'pointer-events-none text-fg-faint opacity-0',
                )}
                aria-hidden={!dirty}
                tabIndex={dirty ? 0 : -1}
              >
                <RotateCcw size={14} aria-hidden />
                Reset
              </button>
            </div>
            <div className="flex flex-col gap-4">
              {spec.inputs.map((input) => (
                <CalcInputRow key={input.id} input={input} value={values[input.id] ?? input.value} onChange={(v) => setValue(input.id, v)} />
              ))}
            </div>
          </section>
          <section aria-label="Results" className="@min-[38rem]:pt-1">
            <p className={cn(eyebrow, 'mb-2 px-0.5 @min-[38rem]:hidden')}>Results</p>
            <CalcResults outputs={spec.outputs} results={results} />
          </section>
        </div>
        <p className="sr-only" aria-live="polite">
          {announcement}
        </p>
      </div>
    </BlockFrame>
  );
}
