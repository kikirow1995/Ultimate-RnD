import { useEffect, useLayoutEffect, useState, type RefObject } from 'react';
import { AnimatePresence, motion, useReducedMotionConfig } from 'motion/react';
import { TEMPLATES } from '@/lib/templates';
import { cn } from '@/lib/utils';

/** Example topics from every template, starting with `firstId`'s. */
export function exampleTopics(firstId?: string): string[] {
  const all = TEMPLATES.map((t) => t.example);
  const first = TEMPLATES.find((t) => t.id === firstId)?.example;
  return first ? [first, ...all.filter((e) => e !== first)] : all;
}

/**
 * An animated placeholder laid over an empty text field: example topics fade through one
 * after another. Give it the same padding and type styles as the field.
 */
export function RotatingPlaceholder({
  examples,
  visible,
  className,
  interval = 3800,
}: {
  examples: string[];
  visible: boolean;
  className?: string;
  interval?: number;
}) {
  const reduce = useReducedMotionConfig();
  const [index, setIndex] = useState(0);
  const key = examples.join('\n');

  useEffect(() => setIndex(0), [key]);

  useEffect(() => {
    if (!visible || reduce || examples.length < 2) return;
    const t = setInterval(() => setIndex((i) => (i + 1) % examples.length), interval);
    return () => clearInterval(t);
  }, [visible, reduce, examples.length, interval, key]);

  return (
    <div className={cn('pointer-events-none absolute inset-0 overflow-hidden', className)} aria-hidden>
      <AnimatePresence mode="wait" initial={false}>
        {visible && (
          <motion.span
            key={index}
            className="line-clamp-2"
            initial={reduce ? false : { opacity: 0, y: 10, filter: 'blur(4px)' }}
            animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, y: -8, filter: 'blur(4px)' }}
            transition={{ duration: 0.38, ease: [0.16, 1, 0.3, 1] }}
          >
            {examples[index % examples.length]}
          </motion.span>
        )}
      </AnimatePresence>
    </div>
  );
}

/** Grow a textarea with its content, up to `max` px. */
export function useAutoGrow(ref: RefObject<HTMLTextAreaElement | null>, value: string, max = 360) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight + 2, max)}px`;
    el.style.overflowY = el.scrollHeight + 2 > max ? 'auto' : 'hidden';
  }, [ref, value, max]);
}
