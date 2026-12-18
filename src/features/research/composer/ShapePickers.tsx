import { useRef } from 'react';
import { Check } from 'lucide-react';
import type { Depth } from '@/types';
import { TEMPLATES } from '@/lib/templates';
import { DEPTH_PRESETS } from '@/stores/settings';
import { cn } from '@/lib/utils';
import { SectionHeading, optionCard, radioKeyDown } from './parts';

const TEMPLATE_IDS = TEMPLATES.map((t) => t.id);

function SelectedTick({ show }: { show: boolean }) {
  return (
    <span
      className={cn(
        'absolute top-2.5 right-2.5 grid size-5 place-items-center rounded-full bg-accent-gradient text-on-accent transition-[opacity,transform] duration-200',
        show ? 'scale-100 opacity-100' : 'scale-50 opacity-0',
      )}
      aria-hidden
    >
      <Check size={12} strokeWidth={3.2} />
    </span>
  );
}

/** Horizontally scrollable template cards on phones, a grid on desktop. */
export function TemplatePicker({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  return (
    <section className="animate-fade-up" style={{ animationDelay: '90ms' }}>
      <SectionHeading id="template-heading" title="Shape of the document" hint="Pick a template, or let the AI choose the structure." />
      <div
        ref={ref}
        role="radiogroup"
        aria-labelledby="template-heading"
        onKeyDown={radioKeyDown(TEMPLATE_IDS, value, onChange, ref)}
        className="-mx-4 flex snap-x snap-mandatory scroll-px-4 gap-2.5 overflow-x-auto px-4 pt-1 pb-2 scrollbar-none sm:-mx-6 sm:scroll-px-6 sm:px-6 lg:mx-0 lg:grid lg:grid-cols-5 lg:overflow-visible lg:px-0"
      >
        {TEMPLATES.map((t) => {
          const selected = t.id === value;
          return (
            <button
              key={t.id}
              type="button"
              role="radio"
              aria-checked={selected}
              tabIndex={selected ? 0 : -1}
              onClick={() => onChange(t.id)}
              className={cn(optionCard(selected), 'flex w-[156px] shrink-0 snap-start flex-col p-3.5 text-left lg:w-auto')}
            >
              <SelectedTick show={selected} />
              <span className="text-[26px] leading-none" aria-hidden>
                {t.emoji}
              </span>
              <span className="mt-3 block pr-4 text-[14px] leading-tight font-semibold text-fg">{t.id === 'auto' ? 'Auto' : t.name}</span>
              <span className="mt-1 line-clamp-3 text-[12.5px] leading-snug text-fg-subtle lg:line-clamp-none">{t.tagline}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

const DEPTHS: Depth[] = ['quick', 'standard', 'deep'];

/** Steps going down: one lit step per depth level. */
function DepthGlyph({ level, selected }: { level: number; selected: boolean }) {
  return (
    <span className={cn('grid size-10 shrink-0 place-items-center rounded-[12px] ring-1 transition-colors', selected ? 'bg-accent-gradient ring-transparent' : 'bg-surface-2 ring-line')} aria-hidden>
      <svg width="22" height="20" viewBox="0 0 22 20" fill="none">
        {[0, 1, 2].map((i) => (
          <rect
            key={i}
            x={1 + i * 5}
            y={2 + i * 6.5}
            width={10}
            height={3.2}
            rx={1.6}
            className={cn('transition-colors', i <= level ? (selected ? 'fill-on-accent' : 'fill-fg-muted') : selected ? 'fill-on-accent/35' : 'fill-line-strong')}
          />
        ))}
      </svg>
    </span>
  );
}

/** Quick brief / Standard / Deep dive, with what each means. */
export function DepthPicker({ value, onChange }: { value: Depth; onChange: (d: Depth) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  return (
    <section className="animate-fade-up" style={{ animationDelay: '120ms' }}>
      <SectionHeading id="depth-heading" title="How deep?" hint="Sets the team size and length. You can fine-tune both below." />
      <div ref={ref} role="radiogroup" aria-labelledby="depth-heading" onKeyDown={radioKeyDown(DEPTHS, value, onChange, ref)} className="grid gap-2.5 sm:grid-cols-3">
        {DEPTHS.map((d, i) => {
          const p = DEPTH_PRESETS[d];
          const selected = d === value;
          return (
            <button
              key={d}
              type="button"
              role="radio"
              aria-checked={selected}
              tabIndex={selected ? 0 : -1}
              onClick={() => onChange(d)}
              className={cn(optionCard(selected), 'flex items-start gap-3.5 p-4 text-left sm:flex-col sm:gap-3')}
            >
              <DepthGlyph level={i} selected={selected} />
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-semibold text-fg">{p.label}</span>
                <span className="mt-0.5 block text-[13px] leading-snug text-fg-muted">{p.blurb}</span>
                <span className="mt-2 block text-[12px] text-fg-subtle tabular">
                  {p.words} words · {p.agents} agents
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
