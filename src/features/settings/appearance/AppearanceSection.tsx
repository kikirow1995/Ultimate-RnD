/** Settings → Appearance: theme, accent colour, reading size and font (with a live preview), motion. */
import { Check } from 'lucide-react';
import { Segmented } from '@/components/ui';
import { cn } from '@/lib/utils';
import { ACCENTS, useSettings, type AccentId, type ReadingSize } from '@/stores/settings';
import { SettingsGroup, SettingsRow, SwitchRow, radioGroupKeys } from '../ui';
import { ThemePicker } from './ThemePicker';

const SIZES: { value: ReadingSize; label: string }[] = [
  { value: 'sm', label: 'Small' },
  { value: 'md', label: 'Default' },
  { value: 'lg', label: 'Large' },
  { value: 'xl', label: 'Larger' },
];

function AccentPicker({ value, onChange }: { value: AccentId; onChange: (id: AccentId) => void }) {
  return (
    <div
      role="radiogroup"
      aria-label="Accent colour"
      className="grid grid-cols-4 gap-x-2 gap-y-4 sm:grid-cols-7"
      onKeyDown={radioGroupKeys(
        ACCENTS.map((a) => a.id),
        value,
        onChange,
      )}
    >
      {ACCENTS.map((a) => {
        const selected = a.id === value;
        return (
          <button
            key={a.id}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(a.id)}
            className="group flex flex-col items-center gap-2 rounded-xl py-1"
          >
            <span
              className="grid size-11 place-items-center rounded-full forced-color-adjust-none transition-transform duration-200 group-hover:scale-105 group-active:scale-95"
              style={{
                background: `linear-gradient(135deg, ${a.from}, ${a.to})`,
                boxShadow: selected ? `0 0 0 3px var(--surface), 0 0 0 5px ${a.from}, 0 8px 22px -8px ${a.to}` : `0 4px 14px -8px ${a.to}`,
              }}
            >
              {selected && <Check size={19} strokeWidth={3} className="text-black/75" aria-hidden />}
            </span>
            <span className={cn('text-[12px] font-medium', selected ? 'text-fg' : 'text-fg-subtle')}>{a.name}</span>
          </button>
        );
      })}
    </div>
  );
}

function ReadingPreview() {
  return (
    <div className="px-4 pt-1 pb-5 sm:px-5">
      <div className="rounded-2xl border border-line bg-bg-elev px-5 py-5 sm:px-6">
        <p className="text-[11px] font-semibold tracking-[0.08em] text-fg-subtle uppercase">Preview</p>
        <p className="mt-2 font-display text-[22px] leading-tight font-medium tracking-[-0.01em] text-fg">The quiet power of compound interest</p>
        <p className="mt-2.5 leading-[1.7] text-fg-muted" style={{ fontFamily: 'var(--reading-font)', fontSize: 'var(--reading-size)' }}>
          Compound interest means you earn interest on your interest. Each year the gain joins the balance, so the next year’s
          interest is worked out on a bigger number. Over decades, that small loop does most of the work.
        </p>
      </div>
    </div>
  );
}

export function AppearanceSection() {
  const theme = useSettings((s) => s.theme);
  const accent = useSettings((s) => s.accent);
  const readingSize = useSettings((s) => s.readingSize);
  const readingFont = useSettings((s) => s.readingFont);
  const reduceMotion = useSettings((s) => s.reduceMotion);
  const set = useSettings((s) => s.set);

  return (
    <div className="flex flex-col gap-7">
      <SettingsGroup title="Theme" footer="System follows your device’s light or dark setting.">
        <div className="px-4 py-4 sm:px-5">
          <ThemePicker value={theme} onChange={(v) => set({ theme: v })} />
        </div>
      </SettingsGroup>

      <SettingsGroup title="Accent colour">
        <div className="px-3 py-4 sm:px-4">
          <AccentPicker value={accent} onChange={(v) => set({ accent: v })} />
        </div>
      </SettingsGroup>

      <SettingsGroup title="Reading" footer="Applies to documents. The rest of the app keeps its usual size.">
        <SettingsRow label="Text size" stack>
          <Segmented ariaLabel="Text size" fullWidth value={readingSize} onChange={(v) => set({ readingSize: v })} options={SIZES} />
        </SettingsRow>
        <SettingsRow label="Font" stack>
          <Segmented
            ariaLabel="Reading font"
            fullWidth
            value={readingFont}
            onChange={(v) => set({ readingFont: v })}
            options={[
              { value: 'serif', label: <span className="font-display text-[15px]">Serif</span>, title: 'Newsreader' },
              { value: 'sans', label: 'Sans serif', title: 'Inter' },
            ]}
          />
        </SettingsRow>
        <ReadingPreview />
      </SettingsGroup>

      <SettingsGroup title="Motion">
        <SwitchRow
          label="Reduce motion"
          description="Minimise animations across the app. Your device’s own reduce-motion setting is always respected."
          checked={reduceMotion}
          onChange={(v) => set({ reduceMotion: v })}
        />
      </SettingsGroup>
    </div>
  );
}
