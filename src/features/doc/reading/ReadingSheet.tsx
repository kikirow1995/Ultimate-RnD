import type { ReactNode } from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { Segmented, Sheet } from '@/components/ui';
import { useSettings, type ReadingSize, type ThemeMode } from '@/stores/settings';
import { useDocUI } from '../DocUIContext';

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-[13px] font-medium text-fg-muted">{label}</p>
      {children}
    </div>
  );
}

/** A growing "A" to see, and the size's name (as in Settings) for screen readers, not four "A"s. */
const sized = (a: ReactNode, name: string) => (
  <>
    <span aria-hidden>{a}</span>
    <span className="sr-only">{name}</span>
  </>
);

const SIZES: { value: ReadingSize; label: ReactNode }[] = [
  { value: 'sm', label: sized(<span className="text-[12px]">A</span>, 'Small') },
  { value: 'md', label: sized(<span className="text-[14px]">A</span>, 'Default') },
  { value: 'lg', label: sized(<span className="text-[16px]">A</span>, 'Large') },
  { value: 'xl', label: sized(<span className="text-[18px]">A</span>, 'Larger') },
];

/** Type size, typeface and theme for reading. Saved in Settings, so every document uses them. */
export function ReadingSheet() {
  const ui = useDocUI();
  const s = useSettings(useShallow((st) => ({ theme: st.theme, size: st.readingSize, font: st.readingFont, set: st.set })));

  return (
    <Sheet open={ui.sheet === 'reading'} onClose={ui.closeSheet} title="Reading" description="Text size and typeface apply to every document. Theme changes the whole app." size="sm">
      <div className="flex flex-col gap-5 pt-1 pb-2">
        <Row label="Text size">
          <Segmented<ReadingSize> fullWidth ariaLabel="Text size" value={s.size} onChange={(v) => s.set({ readingSize: v })} options={SIZES} />
        </Row>
        <Row label="Typeface">
          <Segmented
            fullWidth
            ariaLabel="Typeface"
            value={s.font}
            onChange={(v) => s.set({ readingFont: v })}
            options={[
              { value: 'serif', label: <span className="font-display text-[15px]">Serif</span> },
              { value: 'sans', label: <span className="font-sans">Sans</span> },
            ]}
          />
        </Row>
        <Row label="Theme">
          <Segmented<ThemeMode>
            fullWidth
            ariaLabel="Theme"
            value={s.theme}
            onChange={(v) => s.set({ theme: v })}
            options={[
              { value: 'light', label: 'Light', icon: Sun },
              { value: 'dark', label: 'Dark', icon: Moon },
              { value: 'system', label: 'System', icon: Monitor },
            ]}
          />
        </Row>
      </div>
    </Sheet>
  );
}
