/** Step 5: start a first piece of research, or open the sample document. */
import { useState, type FormEvent, type KeyboardEvent } from 'react';
import { ArrowRight, BookOpen, ChevronRight, KeyRound, Telescope } from 'lucide-react';
import { Badge, Button, Textarea } from '@/components/ui';
import { getTemplate } from '@/lib/templates';
import { useIsDesktop } from '@/lib/hooks';
import { HOSTED } from '@/lib/hosted';
import { cn } from '@/lib/utils';
import { useConnected } from '@/stores/connection';
import { Note } from '@/features/settings/ui';
import { StepHeading, StepLayout } from '../StepLayout';

const EXAMPLE_TEMPLATES = ['auto', 'compare', 'buying', 'literature'];

export function FirstResearchStep({
  onStart,
  onExploreSample,
  onFinish,
  onAddKey,
}: {
  /** Open the composer with this topic (and template). */
  onStart: (topic: string, templateId?: string) => void;
  onExploreSample: () => void;
  onFinish: () => void;
  onAddKey: () => void;
}) {
  const hasKey = useConnected();
  const isDesktop = useIsDesktop();
  const [topic, setTopic] = useState('');
  const trimmed = topic.trim();

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (trimmed) onStart(trimmed);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  };

  return (
    <StepLayout
      wide
      footer={
        trimmed ? (
          <Button variant="primary" size="lg" iconRight={ArrowRight} onClick={() => submit()} className="sm:min-w-[260px]">
            Start research
          </Button>
        ) : (
          <Button variant="secondary" size="lg" onClick={onFinish} className="sm:min-w-[260px]">
            Go to the app
          </Button>
        )
      }
    >
      <StepHeading
        icon={Telescope}
        title="What should we research first?"
        subtitle="Describe a topic in your own words, or pick an example. You can check the plan and settings before it starts."
      />

      <form onSubmit={submit} className="card p-2 dark:focus-within:border-accent/80 light:focus-within:border-accent-ink focus-within:shadow-[0_0_0_3px_color-mix(in_oklab,var(--accent)_14%,transparent)]">
        <label htmlFor="first-topic" className="sr-only">
          Research topic
        </label>
        <Textarea
          id="first-topic"
          rows={2}
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder="For example: the best way to heat an old house"
          enterKeyHint="go"
          autoFocus={isDesktop}
          maxHeight={180}
          className="border-transparent! bg-transparent! text-[16px] shadow-none!"
        />
      </form>

      <h2 className="mt-8 mb-3 px-0.5 text-[13px] font-semibold tracking-[0.06em] text-fg-muted uppercase">Or try one of these</h2>
      <ul className="grid gap-2.5 sm:grid-cols-2">
        {EXAMPLE_TEMPLATES.map((id) => {
          const t = getTemplate(id);
          return (
            <li key={id}>
              <button
                type="button"
                onClick={() => onStart(t.example, t.id)}
                className="group flex h-full w-full items-start gap-3 rounded-[16px] border border-line bg-surface p-3.5 text-left shadow-card transition-[border-color,transform] duration-200 hover:border-line-strong active:scale-[0.99]"
              >
                <span className="grid size-9 shrink-0 place-items-center rounded-[11px] bg-surface-2 text-[18px]" aria-hidden>
                  {t.emoji}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[12px] font-semibold text-fg-subtle">{t.name}</span>
                  <span className="mt-0.5 block text-[14px] leading-snug font-medium text-fg">{t.example}</span>
                </span>
                <ChevronRight size={17} className="mt-2 shrink-0 text-fg-subtle transition-transform group-hover:translate-x-0.5" aria-hidden />
              </button>
            </li>
          );
        })}
      </ul>

      <button
        type="button"
        onClick={onExploreSample}
        className={cn(
          'group relative mt-5 flex w-full items-center gap-3.5 overflow-hidden rounded-[18px] border p-4 text-left shadow-card transition-[border-color,transform] duration-200 active:scale-[0.99]',
          hasKey ? 'border-line bg-surface hover:border-line-strong' : 'border-accent/45 bg-[color-mix(in_oklab,var(--accent)_7%,var(--surface))]',
        )}
      >
        <span className="relative grid size-11 shrink-0 place-items-center rounded-[13px] bg-accent-gradient text-on-accent shadow-glow" aria-hidden>
          <BookOpen size={20} strokeWidth={2.1} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="text-[15px] font-semibold text-fg">Explore the sample document</span>
            {!hasKey && <Badge tone="accent">Start here</Badge>}
          </span>
          <span className="mt-0.5 block text-[13px] leading-snug text-fg-muted">
            See what a finished report looks like, with charts, a calculator and sources.
          </span>
        </span>
        <ChevronRight size={18} className="shrink-0 text-fg-subtle transition-transform group-hover:translate-x-0.5" aria-hidden />
      </button>

      {!hasKey && !HOSTED && (
        <Note icon={KeyRound} tone="neutral" className="mt-4">
          Research needs your Claude API key.{' '}
          <button type="button" onClick={onAddKey} className="font-semibold text-accent-ink underline-offset-2 hover:underline">
            Add it now
          </button>{' '}
          or any time in Settings.
        </Note>
      )}
    </StepLayout>
  );
}
