import { useMemo, useRef, type RefObject } from 'react';
import { Check, Plus } from 'lucide-react';
import { Chip, Kbd } from '@/components/ui';
import { cn } from '@/lib/utils';
import { INSTRUCTION_CHIPS, hasInstruction, toggleInstruction } from '../lib/request';
import { RotatingPlaceholder, exampleTopics, useAutoGrow } from '../ui/RotatingPlaceholder';

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
export const MOD_KEY = isMac ? '⌘' : 'Ctrl';

const topicType = 'font-display text-[21px] leading-[1.38] sm:text-[25px]';

/** The big "What should we research?" prompt with an auto-growing field. */
export function TopicField({
  value,
  onChange,
  error,
  deepen,
  templateId,
  inputRef,
}: {
  value: string;
  onChange: (v: string) => void;
  error?: string;
  deepen: boolean;
  templateId: string;
  inputRef: RefObject<HTMLTextAreaElement | null>;
}) {
  useAutoGrow(inputRef, value, 300);
  const examples = useMemo(() => (deepen ? ['A follow-up question about this document…'] : exampleTopics(templateId)), [deepen, templateId]);
  return (
    <section className="animate-fade-up">
      <h1 className="font-display text-[34px] leading-[1.04] font-medium tracking-[-0.025em] text-balance text-fg sm:text-[46px]">
        <label htmlFor="research-topic" className="block">
          {deepen ? 'What should we dig into next?' : 'What should we research?'}
        </label>
      </h1>
      <div
        className={cn(
          'relative mt-5 rounded-[24px] p-px transition-shadow duration-300',
          error ? 'bg-danger/70' : 'bg-line-strong focus-within:bg-accent-gradient',
          'focus-within:shadow-[0_0_0_1px_var(--focus-ring),0_18px_50px_-22px_color-mix(in_oklab,var(--accent)_70%,transparent)]',
        )}
      >
        <div className="rounded-[23px] bg-surface forced-colors:border">
          <div className="relative">
            <textarea
              id="research-topic"
              ref={inputRef}
              value={value}
              onChange={(e) => onChange(e.target.value)}
              rows={2}
              maxLength={600}
              aria-invalid={!!error || undefined}
              aria-describedby={error ? 'research-topic-error' : 'research-topic-hint'}
              className={cn('block w-full resize-none bg-transparent px-5 pt-4 pb-1 text-fg outline-none sm:px-6 sm:pt-5', topicType)}
            />
            <RotatingPlaceholder examples={examples} visible={!value} className={cn('px-5 pt-4 text-fg-faint sm:px-6 sm:pt-5', topicType)} />
          </div>
          <div id="research-topic-hint" className="flex items-center justify-between gap-3 px-5 pt-1 pb-3.5 text-[12.5px] text-fg-faint sm:px-6">
            <span>{deepen ? 'Ask a follow-up, or name a gap to fill.' : 'A question, a decision, a market, a person, an idea.'}</span>
            <span className="hidden shrink-0 items-center gap-1 sm:flex">
              <Kbd>{MOD_KEY}</Kbd>
              <Kbd>↵</Kbd>
              <span className="ml-0.5">to start</span>
            </span>
          </div>
        </div>
      </div>
      {error && (
        <p id="research-topic-error" role="alert" className="mt-2 pl-1 text-[13px] font-medium text-danger">
          {error}
        </p>
      )}
    </section>
  );
}

/** "What do you want in the document?" with chips that add (or remove) common asks. An update only asks what matters most. */
export function InstructionsField({ update, value, onChange }: { update: boolean; value: string; onChange: (v: string) => void }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useAutoGrow(ref, value, 260);
  return (
    <section className="animate-fade-up" style={{ animationDelay: '60ms' }}>
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <label htmlFor="research-instructions" className="text-[17px] font-semibold tracking-[-0.01em] text-fg">
          {update ? 'Anything to look at in particular?' : 'What do you want in the document?'}
        </label>
        <span className="shrink-0 text-[12.5px] text-fg-faint">Optional</span>
      </div>
      <textarea
        id="research-instructions"
        ref={ref}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        rows={2}
        maxLength={2000}
        placeholder={update ? 'For example: prices, new models or changes in the law. Everything is checked either way.' : 'Sections, angle, audience or format. Leave it empty and the AI decides.'}
        className="block w-full resize-none rounded-[18px] border border-line bg-surface px-4 py-3.5 text-[15px] leading-relaxed text-fg transition-[border-color,box-shadow] outline-none placeholder:text-fg-faint focus:border-[var(--focus-ring)] focus:shadow-[0_0_0_4px_color-mix(in_oklab,var(--accent)_14%,transparent)]"
      />
      {!update && (
        <div className="-mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-1 scrollbar-none sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0" role="group" aria-label="Quick additions">
          {INSTRUCTION_CHIPS.map((c) => {
            const on = hasInstruction(value, c.text);
            return (
              <Chip key={c.label} selected={on} icon={on ? Check : Plus} onClick={() => onChange(toggleInstruction(value, c.text))} title={c.text}>
                {c.label}
              </Chip>
            );
          })}
        </div>
      )}
    </section>
  );
}
