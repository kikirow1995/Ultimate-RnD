import { useEffect, useReducer, useRef, type Ref } from 'react';
import { ArrowRight, CircleCheck, CircleX, Flag, RotateCcw } from 'lucide-react';
import { Button, ProgressRing } from '@/components/ui';
import { cn } from '@/lib/utils';
import type { Source } from '@/types';
import { BlockFrame } from './BlockFrame';
import type { BlockProps } from './types';
import { useAnnouncement, useCalmMotion } from './parts/hooks';
import { initQuiz, optionLetter, quizReducer, quizScore, quizVerdict, type QuizQuestion as Question } from './parts/quiz';
import { QuizQuestion } from './parts/QuizQuestion';

export function QuizBlock({ spec, raw, sources, onCitationClick }: BlockProps<'quiz'>) {
  return (
    <BlockFrame lang="quiz" title={spec.title} raw={raw} sources={sources} onCitationClick={onCitationClick}>
      {/* An edited quiz starts again. */}
      <Quiz key={raw} questions={spec.questions} sources={sources} onCitationClick={onCitationClick} />
    </BlockFrame>
  );
}

interface QuizProps {
  questions: Question[];
  sources?: Source[];
  onCitationClick?: (n: number) => void;
}

const plain = (md: string) => md.replace(/[*_`]/g, '').replace(/\[(\d[\d,\s–-]*)\]/g, '').trim();

function Quiz({ questions, sources, onCitationClick }: QuizProps) {
  const [s, dispatch] = useReducer(quizReducer, questions.length, initQuiz);
  const calm = useCalmMotion();
  const q = questions[s.pos];
  const choice = s.answers[s.pos];
  const { correct, answered, total } = quizScore(s.answers, questions);
  const last = s.pos === total - 1;

  // After "Next" or "Try again" the button that had focus disappears: move focus to the new heading.
  const headingRef = useRef<HTMLParagraphElement>(null);
  const moved = useRef(false);
  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    headingRef.current?.focus({ preventScroll: true });
    headingRef.current?.scrollIntoView({ block: 'nearest', behavior: calm ? 'auto' : 'smooth' });
  }, [s.pos, s.finished, calm]);
  const act = (type: 'next' | 'restart') => {
    moved.current = true;
    dispatch({ type });
  };

  const said = useAnnouncement(
    s.finished
      ? `You scored ${correct} out of ${total}.`
      : choice === null
        ? ''
        : choice === q.answer
          ? `Correct. ${plain(q.explanation ?? '')}`
          : `Not quite. The answer is ${optionLetter(q.answer)}, ${plain(q.options[q.answer])}. ${plain(q.explanation ?? '')}`,
    100,
  );

  return (
    <div className="not-prose @container">
      {s.finished ? (
        <Results questions={questions} answers={s.answers} correct={correct} headingRef={headingRef} onRestart={() => act('restart')} />
      ) : (
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-3 text-[13px] text-fg-muted tabular">
              <p>
                Question <span className="font-semibold text-fg">{s.pos + 1}</span> of {total}
              </p>
              {answered > 0 && (
                <p>
                  Score <span className="font-semibold text-fg">{correct}</span>/{answered}
                </p>
              )}
            </div>
            {total > 1 && (
              <div aria-hidden className="flex gap-1">
                {questions.map((_, i) => (
                  <span
                    key={i}
                    className={cn(
                      'h-1 flex-1 rounded-full transition-colors duration-300',
                      i === s.pos ? 'bg-accent' : s.answers[i] !== null ? 'bg-fg-subtle' : 'bg-surface-3',
                    )}
                  />
                ))}
              </div>
            )}
          </div>
          <div key={s.pos} className={cn(!calm && 'animate-fade-up')}>
            <QuizQuestion
              question={q}
              choice={choice}
              onChoose={(c) => dispatch({ type: 'answer', choice: c })}
              headingRef={headingRef}
              sources={sources}
              onCitationClick={onCitationClick}
            />
          </div>
          {choice !== null && (
            <div className="flex justify-end">
              <Button variant="primary" size="sm" iconRight={last ? Flag : ArrowRight} onClick={() => act('next')}>
                {last ? 'See results' : 'Next question'}
              </Button>
            </div>
          )}
        </div>
      )}
      <p className="sr-only" aria-live="polite">
        {said}
      </p>
    </div>
  );
}

function Results({
  questions,
  answers,
  correct,
  headingRef,
  onRestart,
}: {
  questions: Question[];
  answers: (number | null)[];
  correct: number;
  headingRef: Ref<HTMLParagraphElement>;
  onRestart: () => void;
}) {
  const total = questions.length;
  return (
    <div className="flex animate-fade-up flex-col items-center gap-4 text-center">
      <ProgressRing value={total ? correct / total : 0} size={92} stroke={7} className="mt-1">
        <span className="font-display text-[22px] font-semibold text-fg">
          {correct}/{total}
        </span>
      </ProgressRing>
      <div>
        <p ref={headingRef} tabIndex={-1} className="font-display text-[26px] leading-tight font-semibold tracking-tight text-fg outline-none">
          You scored {correct}/{total}
        </p>
        <p className="mt-1 text-[14px] text-fg-muted">{quizVerdict(correct, total)}</p>
      </div>
      <ol className="w-full overflow-hidden rounded-2xl border border-line text-left">
        {questions.map((q, i) => {
          const a = answers[i];
          const right = a === q.answer;
          return (
            <li key={i} className="flex gap-3 border-line px-4 py-3 [&:not(:first-child)]:border-t">
              {right ? (
                <CircleCheck size={18} className="mt-0.5 shrink-0 text-success" aria-label="Correct" />
              ) : (
                <CircleX size={18} className="mt-0.5 shrink-0 text-danger" aria-label="Incorrect" />
              )}
              <div className="min-w-0 text-[14px] leading-snug">
                <p className="font-medium text-fg">{plain(q.q)}</p>
                <p className="mt-0.5 text-fg-muted">
                  {right ? (
                    <>You answered {plain(q.options[q.answer])}</>
                  ) : (
                    <>
                      {a !== null && a !== undefined && <>You answered {plain(q.options[a])}. </>}
                      Answer: <span className="font-medium text-fg">{plain(q.options[q.answer])}</span>
                    </>
                  )}
                </p>
              </div>
            </li>
          );
        })}
      </ol>
      <Button variant="primary" icon={RotateCcw} onClick={onRestart}>
        Try again
      </Button>
    </div>
  );
}
