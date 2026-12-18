/** Dark / Light / System cards, each with a miniature of the app in that theme. */
import { Check, Moon, Sun, SunMoon, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { ThemeMode } from '@/stores/settings';
import { radioGroupKeys } from '../ui';

const PALETTE = {
  dark: { bg: '#0a0b0e', surface: '#16181e', line: 'rgba(255,255,255,0.09)', ink: 'rgba(238,240,243,0.86)', faint: 'rgba(238,240,243,0.22)' },
  light: { bg: '#f6f5f1', surface: '#ffffff', line: 'rgba(24,20,12,0.1)', ink: 'rgba(21,23,28,0.8)', faint: 'rgba(21,23,28,0.16)' },
};

/** A tiny, static sketch of the app: sidebar, title, text lines, an accent button and a card. */
function Miniature({ mode, className }: { mode: 'dark' | 'light'; className?: string }) {
  const c = PALETTE[mode];
  return (
    <div className={cn('absolute inset-0 flex', className)} style={{ background: c.bg }}>
      <div className="flex w-[24%] flex-col gap-1 border-r p-1.5" style={{ background: c.surface, borderColor: c.line }}>
        <span className="mb-0.5 size-2.5 rounded-[3px] bg-accent-gradient" />
        {[70, 55, 62].map((w) => (
          <span key={w} className="h-1 rounded-full" style={{ width: `${w}%`, background: c.faint }} />
        ))}
      </div>
      <div className="flex flex-1 flex-col p-2">
        <span className="h-[7px] w-[64%] rounded-full" style={{ background: c.ink }} />
        <span className="mt-1.5 h-1 w-[86%] rounded-full" style={{ background: c.faint }} />
        <span className="mt-1 h-1 w-[72%] rounded-full" style={{ background: c.faint }} />
        <span className="mt-2 h-2.5 w-[38%] rounded-full bg-accent-gradient" />
        <span className="mt-auto h-[30%] rounded-[5px] border" style={{ background: c.surface, borderColor: c.line }} />
      </div>
    </div>
  );
}

const OPTIONS: { value: ThemeMode; label: string; icon: LucideIcon }[] = [
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'system', label: 'System', icon: SunMoon },
];

export function ThemePicker({ value, onChange }: { value: ThemeMode; onChange: (mode: ThemeMode) => void }) {
  return (
    <div
      role="radiogroup"
      aria-label="Theme"
      className="grid grid-cols-3 gap-3 sm:gap-4"
      onKeyDown={radioGroupKeys(
        OPTIONS.map((o) => o.value),
        value,
        onChange,
      )}
    >
      {OPTIONS.map(({ value: mode, label, icon: Icon }) => {
        const selected = mode === value;
        return (
          <button
            key={mode}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(mode)}
            className="group flex min-w-0 flex-col gap-2.5 rounded-[16px] text-left"
          >
            <span
              className={cn(
                'relative block aspect-[16/11] w-full overflow-hidden rounded-[14px] border transition-[box-shadow,border-color,transform] duration-200 group-active:scale-[0.98]',
                selected
                  ? 'border-transparent shadow-[0_0_0_2px_var(--accent),0_10px_30px_-12px_color-mix(in_oklab,var(--accent)_60%,transparent)]'
                  : 'border-line-strong group-hover:border-fg-faint',
              )}
            >
              {mode === 'system' ? (
                <>
                  <Miniature mode="dark" />
                  <Miniature mode="light" className="[clip-path:polygon(100%_0,100%_100%,0_100%)]" />
                </>
              ) : (
                <Miniature mode={mode} />
              )}
              {selected && (
                <span className="absolute top-1.5 right-1.5 grid size-5 place-items-center rounded-full bg-accent-gradient text-on-accent shadow-md">
                  <Check size={12} strokeWidth={3} aria-hidden />
                </span>
              )}
            </span>
            <span className={cn('flex items-center gap-1.5 px-0.5 text-[13.5px] font-medium', selected ? 'text-fg' : 'text-fg-muted')}>
              <Icon size={15} strokeWidth={2} aria-hidden className={selected ? 'text-accent-ink' : 'text-fg-subtle'} />
              {label}
            </span>
          </button>
        );
      })}
    </div>
  );
}
