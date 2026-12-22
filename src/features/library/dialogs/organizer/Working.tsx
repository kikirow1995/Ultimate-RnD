/** The organiser's "Claude is thinking" step: a calm animation, live progress and tips. */
import { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotionConfig } from 'motion/react';
import { Sparkles } from 'lucide-react';
import { FolderGlyph } from '@/components/Brand';
import { ProgressBar } from '@/components/ui';
import type { FolderColor } from '@/types';

const TIPS = [
  'Nothing changes until you approve the plan.',
  'You can undo an organisation later, from this same screen.',
  'Claude reads titles, summaries and tags, not just file names.',
  'Documents without a summary get one first, so Claude knows what’s inside.',
];

const ORBIT: { color: FolderColor; emoji: string; angle: number }[] = [
  { color: 'violet', emoji: '🧠', angle: 0 },
  { color: 'amber', emoji: '📈', angle: 120 },
  { color: 'teal', emoji: '🔬', angle: 240 },
];

function useElapsed(): string {
  const [start] = useState(() => Date.now());
  const [now, setNow] = useState(start);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const s = Math.floor((now - start) / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function Working({ message, scopeLabel }: { message: string; scopeLabel: string }) {
  const reduce = useReducedMotionConfig();
  const elapsed = useElapsed();
  const [tip, setTip] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTip((i) => (i + 1) % TIPS.length), 5200);
    return () => clearInterval(t);
  }, []);

  return (
    <div className="flex flex-col items-center px-2 pt-4 pb-6 text-center sm:pt-6" aria-live="polite">
      <div className="relative grid size-[168px] place-items-center" aria-hidden>
        <div className="absolute inset-3 rounded-full border border-dashed border-line-strong opacity-70" />
        <div className="absolute inset-0 animate-[spin_16s_linear_infinite] motion-reduce:animate-none">
          {ORBIT.map((o) => (
            <div
              key={o.color}
              className="absolute top-1/2 left-1/2"
              style={{ transform: `rotate(${o.angle}deg) translateY(-72px) rotate(${-o.angle}deg)` }}
            >
              <div className="-translate-x-1/2 -translate-y-1/2">
                <div className="animate-[spin_16s_linear_infinite_reverse] motion-reduce:animate-none">
                  <FolderGlyph color={o.color} emoji={o.emoji} size={38} className="drop-shadow-[0_8px_14px_rgba(0,0,0,0.3)]" />
                </div>
              </div>
            </div>
          ))}
        </div>
        <div className="relative grid size-[76px] place-items-center rounded-[26px] bg-accent-gradient text-on-accent shadow-glow animate-breathe motion-reduce:animate-none">
          <Sparkles size={32} strokeWidth={1.8} />
        </div>
      </div>

      <h3 className="mt-5 font-display text-[22px] leading-tight text-fg">Organising {scopeLabel}</h3>
      <div className="mt-2 h-6 min-w-0 max-w-full">
        <AnimatePresence mode="wait" initial={false}>
          <motion.p
            key={message}
            initial={reduce ? false : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduce ? undefined : { opacity: 0, y: -6 }}
            transition={{ duration: 0.22 }}
            className="truncate text-[14.5px] text-fg-muted"
          >
            {message}
          </motion.p>
        </AnimatePresence>
      </div>
      <div className="mt-5 flex w-full max-w-[320px] items-center gap-3">
        <ProgressBar label="Organising" value={0} indeterminate className="flex-1" />
        <span className="w-10 shrink-0 text-right text-[12.5px] text-fg-subtle tabular">{elapsed}</span>
      </div>
      <p key={tip} className="mt-6 max-w-[340px] text-[13px] leading-relaxed text-fg-subtle animate-fade-up">
        {TIPS[tip]}
      </p>
    </div>
  );
}
