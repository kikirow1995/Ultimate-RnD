import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, SlidersHorizontal, Sparkles } from 'lucide-react';
import { Button, IconButton } from '@/components/ui';
import { go, paths } from '@/app/paths';
import { isConnected } from '@/stores/connection';
import { getSettings, useSettings } from '@/stores/settings';
import { useUI } from '@/stores/ui';
import { HOSTED } from '@/lib/hosted';
import { radioGroupKeys, radioTabIndex } from '@/lib/radioKeys';
import { scrollBehavior } from '@/lib/scroll';
import { TEMPLATES, TEMPLATE_IDS, getTemplate } from '@/lib/templates';
import { useModelChoices, useModelInfo } from '@/lib/modelsLive';
import { cn } from '@/lib/utils';
import { haptic } from '@/pwa/system';
import { launchResearch } from './actions';
import { estimateCost, estimateDuration, formatCostRange, formatMinutesRange } from './lib/estimate';
import { buildResearchRequest, effectiveEffort, initialComposerState, prefillFromTemplate } from './lib/request';
import { teamSummary, templateSummary } from './lib/summary';
import { RotatingPlaceholder, exampleTopics, useAutoGrow } from './ui/RotatingPlaceholder';
import { NoKeySheet } from './ui/NoKeySheet';
import { PlainOrb } from './ui/Orbs';

const SHORT_NAME: Record<string, string> = { auto: 'Auto', compare: 'Compare', 'due-diligence': 'Company', plan: 'Plan' };
const topicType = 'font-display text-[21px] leading-[1.35] sm:text-[24px]';

/**
 * The big "What do you want to research?" box (home screen): topic input, template chips,
 * "Research" (start now with defaults) and "Customise" (open the composer pre-filled).
 */
export function QuickResearchBox({ autoFocus, className }: { autoFocus?: boolean; className?: string }) {
  const defaults = useSettings((s) => s.defaults);
  const saved = useSettings((s) => s.templates);
  const [topic, setTopic] = useState('');
  /** A built-in template's id, or the id of one the user saved. */
  const [choice, setChoice] = useState(() => getSettings().defaults.templateId);
  const mine = saved.find((t) => t.id === choice);
  const templateId = mine?.templateId ?? (TEMPLATE_IDS.includes(choice) ? choice : TEMPLATE_IDS[0]);
  const chips = [
    ...saved.map((t) => ({ id: t.id, emoji: getTemplate(t.templateId).emoji, label: t.name, title: templateSummary(t) })),
    ...TEMPLATES.map((t) => ({ id: t.id, emoji: t.emoji, label: SHORT_NAME[t.id] ?? t.name, title: t.tagline })),
  ];
  const chipIds = chips.map((c) => c.id);
  const chosen = mine?.id ?? templateId;
  /** What the composer would start from: the defaults, with the chosen template on top. */
  const prefill = useMemo(() => (mine ? prefillFromTemplate(mine) : { templateId }), [mine, templateId]);
  const setup = useMemo(() => initialComposerState(defaults, prefill), [defaults, prefill]);
  const researchModel = useModelInfo(setup.models.research);
  const [hint, setHint] = useState('');
  const [starting, setStarting] = useState(false);
  const [noKey, setNoKey] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  const mounted = useRef(true);
  const examples = useMemo(() => exampleTopics(templateId), [templateId]);
  const team = teamSummary(setup, researchModel).split(' · ');
  const maxParallel = useSettings((s) => s.maxParallel);
  const estimate = useMemo(() => {
    const input = { ...setup, effort: effectiveEffort(setup.effort, researchModel) };
    return { cost: formatCostRange(estimateCost(input)), time: formatMinutesRange(estimateDuration(input, maxParallel)) };
  }, [setup, researchModel, maxParallel]);
  const choices = useModelChoices();
  const blocked = Object.values(setup.models).some((id) => choices.find((c) => c.id === id)?.available === false);
  useAutoGrow(ref, topic, 220);

  useEffect(() => {
    mounted.current = true;
    if (autoFocus) ref.current?.focus({ preventScroll: true });
    return () => {
      mounted.current = false;
    };
  }, [autoFocus]);

  const customise = (focus?: 'models') => {
    useUI.getState().setComposerPrefill({ ...prefill, topic: topic.trim() || undefined, focus });
    go(paths.newResearch);
  };

  const research = () => {
    if (starting) return;
    const t = topic.trim();
    if (t.length < 3) {
      setHint(t ? 'Add a few more words so the team knows what to look for.' : 'Type a topic first.');
      haptic([10, 40, 10]);
      ref.current?.focus();
      return;
    }
    if (!isConnected()) {
      setNoKey(true);
      return;
    }
    // A run on a model this key can't use would only fail: choose another one first.
    if (blocked) {
      customise('models');
      return;
    }
    setStarting(true);
    void launchResearch(buildResearchRequest({ ...setup, topic: t }, researchModel)).then((res) => {
      if (!mounted.current) return;
      setStarting(false);
      if (res.ok) {
        setTopic('');
        go(paths.job(res.jobId));
      } else if (res.reason === 'no-key') setNoKey(true);
    });
  };

  const connect = () => {
    setNoKey(false);
    go(paths.settings('account'));
    useUI.getState().setComposerPrefill({ ...prefill, topic: topic.trim() });
  };

  return (
    <div
      className={cn(
        'rounded-[26px] bg-line-strong p-px shadow-card transition-shadow duration-300 focus-within:bg-accent-gradient focus-within:shadow-[0_22px_60px_-24px_color-mix(in_oklab,var(--accent)_75%,transparent)]',
        'has-[textarea:focus]:shadow-[0_0_0_1px_var(--focus-ring),0_22px_60px_-24px_color-mix(in_oklab,var(--accent)_75%,transparent)]',
        className,
      )}
    >
      <div className="rounded-[25px] bg-surface forced-colors:border">
        <div className="relative">
          <label htmlFor="quick-research" className="sr-only">
            What do you want to research?
          </label>
          <textarea
            id="quick-research"
            ref={ref}
            value={topic}
            onChange={(e) => {
              setTopic(e.target.value);
              if (hint) setHint('');
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                research();
              }
            }}
            rows={2}
            maxLength={600}
            enterKeyHint="go"
            aria-describedby={hint ? 'quick-research-hint' : undefined}
            aria-invalid={!!hint || undefined}
            className={cn('block w-full resize-none bg-transparent px-5 pt-4 pb-1 text-fg outline-none sm:px-6 sm:pt-5', topicType)}
          />
          <RotatingPlaceholder examples={examples} visible={!topic} className={cn('px-5 pt-4 text-fg-faint sm:px-6 sm:pt-5', topicType)} />
        </div>
        {hint && (
          <p id="quick-research-hint" role="alert" className="px-5 pt-1 text-[13px] font-medium text-danger sm:px-6">
            {hint}
          </p>
        )}

        <div
          className="mt-2 flex gap-1.5 overflow-x-auto px-4 pr-10 pb-1 scrollbar-none [mask-image:linear-gradient(to_right,black_calc(100%-48px),transparent)] sm:px-5 sm:pr-12"
          role="radiogroup"
          aria-label="Template"
          onKeyDown={radioGroupKeys(chipIds, chosen, setChoice)}
        >
          {chips.map((t) => {
            const on = t.id === chosen;
            return (
              <button
                key={t.id}
                type="button"
                role="radio"
                aria-checked={on}
                tabIndex={radioTabIndex(chipIds, chosen, t.id)}
                onClick={(e) => {
                  setChoice(t.id);
                  // One at the edge would stay half hidden under the fade.
                  e.currentTarget.scrollIntoView({ inline: 'center', block: 'nearest', behavior: scrollBehavior() });
                }}
                title={t.title}
                className={cn(
                  'inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[12.5px] font-medium transition-colors',
                  on ? 'border-transparent bg-fg text-bg' : 'border-line bg-surface-2/60 text-fg-muted hover:border-line-strong hover:text-fg',
                )}
              >
                <span aria-hidden>{t.emoji}</span>
                <span className="max-w-[190px] truncate">{t.label}</span>
              </button>
            );
          })}
        </div>

        <div className="mt-2 flex items-center gap-2 border-t border-line px-3 py-3 sm:px-4">
          <button
            type="button"
            onClick={() => customise()}
            className="flex min-w-0 items-center gap-2 rounded-[14px] py-1 pr-2.5 pl-1.5 text-left text-[12.5px] leading-snug text-fg-subtle transition-colors hover:bg-surface-2 hover:text-fg"
            title="Change the team in the full composer"
          >
            {/* On a phone the words need the room more than the picture does. */}
            <span className="hidden -space-x-1.5 sm:flex" aria-hidden>
              {Array.from({ length: Math.min(defaults.agents, 3) }, (_, i) => (
                <span key={i} className="rounded-full border-2 border-surface">
                  <PlainOrb index={i} size={14} ring={false} />
                </span>
              ))}
            </span>
            <span className="min-w-0">
              <span className="block truncate">
                {team.map((part, i) => (
                  <span key={part} className={cn(i === 1 && 'hidden min-[360px]:inline', i === 2 && 'hidden sm:inline')}>
                    {i > 0 && ' · '}
                    {part}
                  </span>
                ))}
              </span>
              <span className="block truncate text-[11.5px] text-fg-faint tabular">
                {HOSTED ? (
                  <>
                    <span className="sr-only">. Estimated time: </span>
                    {estimate.time}
                  </>
                ) : (
                  <>
                    <span className="sr-only">. Estimated cost and time: </span>
                    {estimate.cost}
                    <span className="hidden min-[360px]:inline"> · {estimate.time}</span>
                  </>
                )}
              </span>
            </span>
          </button>
          <div className="ml-auto flex shrink-0 items-center gap-1.5">
            <span className="sm:hidden">
              <IconButton icon={SlidersHorizontal} label="Customise" size="sm" onClick={() => customise()} />
            </span>
            <span className="hidden sm:contents">
              <Button variant="ghost" size="sm" iconRight={ArrowUpRight} onClick={() => customise()}>
                Customise
              </Button>
            </span>
            <Button variant="primary" size="sm" icon={Sparkles} loading={starting} onClick={research}>
              Research
            </Button>
          </div>
        </div>
      </div>
      <NoKeySheet open={noKey} onClose={() => setNoKey(false)} onConnect={connect} />
    </div>
  );
}
