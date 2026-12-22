/**
 * One quiz question as a radio group. Arrow keys move between options and Space or Enter
 * chooses (choosing locks the question, so focus alone never answers). Once chosen, the
 * right answer is shown with an icon and a label, never by colour alone.
 */
import { useId, useRef, useState, type KeyboardEvent, type Ref } from 'react';
import { Check, CircleCheck, CircleX, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { Source } from '@/types';
import { InlineMarkdown } from '../../InlineMarkdown';
import { optionLetter, type QuizQuestion as Question } from './quiz';

interface Props {
  question: Question;
  choice: number | null;
  onChoose: (choice: number) => void;
  headingRef?: Ref<HTMLParagraphElement>;
  sources?: Source[];
  onCitationClick?: (n: number) => void;
}

type OptionState = 'idle' | 'right' | 'answer' | 'wrong' | 'other';

const optionClass: Record<OptionState, string> = {
  idle: 'cursor-pointer border-line bg-surface text-fg hover:border-line-strong hover:bg-surface-2',
  right: 'border-success/55 bg-success-soft text-fg',
  answer: 'border-dashed border-success/55 bg-success-soft/50 text-fg',
  wrong: 'border-danger/55 bg-danger-soft text-fg',
  other: 'border-line bg-surface text-fg-subtle opacity-60',
};

const badgeClass: Record<OptionState, string> = {
  idle: 'border border-line bg-surface-2 text-fg-muted group-hover:border-line-strong',
  right: 'bg-success text-surface',
  answer: 'bg-success text-surface',
  wrong: 'bg-danger text-surface',
  other: 'border border-line bg-surface-2 text-fg-faint',
};

const tag: Partial<Record<OptionState, { text: string; className: string }>> = {
  right: { text: 'Correct', className: 'text-success' },
  answer: { text: 'Right answer', className: 'text-success' },
  wrong: { text: 'Your answer', className: 'text-danger' },
};

/** Options are short labels: show them as plain text (no nested links or buttons). */
const plain = (md: string) => md.replace(/\*\*|__|`/g, '').trim();

export function QuizQuestion({ question, choice, onChoose, headingRef, sources, onCitationClick }: Props) {
  const id = useId();
  const locked = choice !== null;
  const [focusIdx, setFocusIdx] = useState(0);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const count = question.options.length;

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const keys: Record<string, number> = {
      ArrowDown: (i + 1) % count,
      ArrowRight: (i + 1) % count,
      ArrowUp: (i - 1 + count) % count,
      ArrowLeft: (i - 1 + count) % count,
      Home: 0,
      End: count - 1,
    };
    const next = keys[e.key];
    if (next === undefined) return;
    e.preventDefault();
    e.stopPropagation();
    setFocusIdx(next);
    refs.current[next]?.focus();
  };

  const stateOf = (i: number): OptionState => {
    if (!locked) return 'idle';
    if (i === question.answer) return choice === i ? 'right' : 'answer';
    return choice === i ? 'wrong' : 'other';
  };

  return (
    <div>
      <p
        id={`${id}-q`}
        ref={headingRef}
        tabIndex={-1}
        className="font-display text-[20px] leading-snug font-semibold tracking-tight text-fg outline-none @min-[30rem]:text-[22px]"
      >
        <InlineMarkdown text={question.q} sources={sources} onCitationClick={onCitationClick} inline />
      </p>
      <div role="radiogroup" aria-labelledby={`${id}-q`} className="mt-4 flex flex-col gap-2">
        {question.options.map((option, i) => {
          const state = stateOf(i);
          const label = tag[state];
          const focusable = locked ? choice === i : i === focusIdx;
          return (
            <button
              key={i}
              ref={(el) => {
                refs.current[i] = el;
              }}
              type="button"
              role="radio"
              aria-checked={choice === i}
              aria-disabled={locked && choice !== i ? true : undefined}
              tabIndex={focusable ? 0 : -1}
              onClick={() => !locked && onChoose(i)}
              onFocus={() => setFocusIdx(i)}
              onKeyDown={(e) => onKeyDown(e, i)}
              className={cn(
                'group flex w-full items-center gap-3 rounded-2xl border px-3 py-2.5 text-left text-[15px] leading-snug transition-[background-color,border-color,color,opacity] duration-200 outline-none',
                'focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:ring-offset-2 focus-visible:ring-offset-surface',
                optionClass[state],
              )}
            >
              <span aria-hidden className={cn('grid size-7 shrink-0 place-items-center rounded-full text-[12.5px] font-semibold transition-colors', badgeClass[state])}>
                {state === 'right' || state === 'answer' ? (
                  <Check size={15} strokeWidth={3} />
                ) : state === 'wrong' ? (
                  <X size={15} strokeWidth={3} />
                ) : (
                  optionLetter(i)
                )}
              </span>
              <span className="min-w-0 flex-1 py-0.5">{plain(option)}</span>
              {label && <span className={cn('shrink-0 text-[12px] font-semibold', label.className)}>{label.text}</span>}
            </button>
          );
        })}
      </div>
      {locked && (
        <div className="mt-3 animate-fade-up rounded-2xl border border-line bg-surface-2/70 px-4 py-3">
          {choice === question.answer ? (
            <p className="flex items-center gap-2 text-[14.5px] font-semibold text-fg">
              <CircleCheck size={18} className="shrink-0 text-success" aria-hidden />
              Correct
            </p>
          ) : (
            <p className="flex items-center gap-2 text-[14.5px] font-semibold text-fg">
              <CircleX size={18} className="shrink-0 text-danger" aria-hidden />
              Not quite. The answer is {optionLetter(question.answer)}.
            </p>
          )}
          {question.explanation && (
            <div className="mt-1 pl-[26px] text-[14.5px] leading-relaxed text-fg-muted">
              <InlineMarkdown text={question.explanation} sources={sources} onCitationClick={onCitationClick} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
