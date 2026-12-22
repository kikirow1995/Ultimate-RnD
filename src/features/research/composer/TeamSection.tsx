import { useEffect, useId, useRef, useState, type Dispatch, type ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotionConfig } from 'motion/react';
import { BookOpenText, Brain, ChevronDown, Gauge, Globe, ShieldCheck, TriangleAlert, Users, type LucideIcon } from 'lucide-react';
import type { RoleModels } from '@/types';
import { Slider, Stepper, Switch } from '@/components/ui';
import { HOSTED } from '@/lib/hosted';
import { ROLE_INFO, WEB_SEARCH_PRICE } from '@/lib/models';
import { useModelChoices } from '@/lib/modelsLive';
import { TEAM_PRESETS, presetForModels } from '@/lib/teamPresets';
import { cn, formatUsd } from '@/lib/utils';
import { usePlan } from '@/hosted/plan';
import { EffortPicker, ModelSelect } from '../pickers';
import { MAX_AGENTS, MAX_SEARCHES, MIN_AGENTS, MIN_SEARCHES, type ComposerState } from '../lib/request';
import { allSameModel, modelSummary, shortModelName } from '../lib/summary';
import { PlainOrb } from '../ui/Orbs';
import type { ComposerAction } from './useComposer';
import { IconTile, SectionHeading, optionCard } from './parts';

const ROLES: (keyof RoleModels)[] = ['lead', 'research', 'writer', 'utility'];

function Row({
  icon,
  title,
  description,
  trailing,
  labelFor,
  children,
}: {
  icon: LucideIcon;
  title: ReactNode;
  description?: ReactNode;
  trailing?: ReactNode;
  /** id of the control the title names (a switch has no visible label of its own). */
  labelFor?: string;
  children?: ReactNode;
}) {
  return (
    <div className="px-4 py-4 sm:px-5">
      <div className="flex items-center gap-3.5">
        <IconTile icon={icon} />
        <div className="min-w-0 flex-1">
          {labelFor ? (
            <label htmlFor={labelFor} className="block cursor-pointer text-[15px] font-semibold text-fg">
              {title}
            </label>
          ) : (
            <div className="text-[15px] font-semibold text-fg">{title}</div>
          )}
          {description && <div className="mt-0.5 text-[13px] leading-snug text-fg-subtle">{description}</div>}
        </div>
        {trailing}
      </div>
      {children && <div className="mt-4">{children}</div>}
    </div>
  );
}

/** A breathing row of orbs, one per research agent. */
function TeamOrbs({ count }: { count: number }) {
  const reduce = useReducedMotionConfig();
  return (
    <div className="flex min-h-[34px] flex-wrap items-center gap-1.5" aria-hidden>
      <AnimatePresence initial={false}>
        {Array.from({ length: count }, (_, i) => (
          <motion.span
            key={i}
            layout
            initial={{ scale: 0, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0, opacity: 0, transition: { duration: 0.15 } }}
            transition={{ type: 'spring', stiffness: 520, damping: 26 }}
          >
            <motion.span
              className="block"
              animate={reduce ? undefined : { y: [0, -2.5, 0] }}
              transition={{ duration: 2.6 + (i % 4) * 0.35, repeat: Infinity, ease: 'easeInOut', delay: (i % 6) * 0.22 }}
            >
              <PlainOrb index={i} size={30} />
            </motion.span>
          </motion.span>
        ))}
      </AnimatePresence>
    </div>
  );
}

function ModelsRow({ models, dispatch, focus }: { models: RoleModels; dispatch: Dispatch<ComposerAction>; focus: boolean }) {
  const choices = useModelChoices();
  const [open, setOpen] = useState(focus);
  const [single, setSingle] = useState(() => allSameModel(models));
  const row = useRef<HTMLDivElement>(null);
  const nameOf = (id: string) => choices.find((c) => c.id === id)?.name ?? id;
  const unavailable = (id: string) => choices.find((c) => c.id === id)?.available === false;
  const blocked = [...new Set(ROLES.map((r) => models[r]))].filter(unavailable);
  const preset = presetForModels(models);
  // Models this key can't use aren't offered, unless one is chosen already.
  const presets = TEAM_PRESETS.filter((p) => p.id === preset || !unavailable(p.model));

  useEffect(() => {
    if (focus) row.current?.scrollIntoView({ block: 'center' });
  }, [focus]);

  return (
    <div ref={row} className="px-4 py-4 sm:px-5">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-center gap-3.5 text-left">
        <IconTile icon={Brain} />
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-semibold text-fg">Models</span>
          <span className="mt-0.5 block text-[13px] leading-snug text-fg-subtle">{modelSummary(models, nameOf)}</span>
        </span>
        <span className="flex shrink-0 items-center gap-1 text-[13px] font-semibold text-accent-ink">
          {open ? 'Done' : 'Change'}
          <ChevronDown size={16} className={cn('transition-transform duration-200', open && 'rotate-180')} aria-hidden />
        </span>
      </button>
      <div role="group" aria-label="Model for the whole team" className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {presets.map((p) => (
          <button
            key={p.id}
            type="button"
            aria-pressed={p.id === preset}
            title={p.blurb}
            onClick={() => {
              setSingle(true);
              dispatch({ type: 'model', role: 'all', value: p.model });
            }}
            className={cn(optionCard(p.id === preset), 'rounded-[14px] px-3 py-2 text-left')}
          >
            <span className="block text-[13px] font-semibold text-fg">{p.label}</span>
            <span className="mt-px block text-[12px] text-fg-subtle">{shortModelName(nameOf(p.model))}</span>
          </button>
        ))}
      </div>
      {blocked.length > 0 && (
        <p className="mt-3 flex items-start gap-2 rounded-xl bg-warning-soft px-3 py-2 text-[12.5px] leading-snug text-warning">
          <TriangleAlert size={15} className="mt-px shrink-0" aria-hidden />
          Your key cannot use {blocked.map(nameOf).join(' or ')}. Pick another model so the run does not fail.
        </p>
      )}
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
            className="overflow-hidden"
          >
            <div className="flex flex-col gap-5 pt-5">
              <Switch
                checked={single}
                onChange={(v) => {
                  setSingle(v);
                  if (v) dispatch({ type: 'model', role: 'all', value: models.research });
                }}
                label="Use one model for all roles"
                description="Simplest. Turn off to pick a model for each job."
              />
              {single ? (
                <ModelSelect value={models.research} onChange={(id) => dispatch({ type: 'model', role: 'all', value: id })} label="Model" />
              ) : (
                ROLES.map((r) => (
                  <ModelSelect
                    key={r}
                    value={models[r]}
                    onChange={(id) => dispatch({ type: 'model', role: r, value: id })}
                    label={ROLE_INFO[r].label}
                    help={ROLE_INFO[r].help}
                  />
                ))
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** "Your research team": how many agents, which models, effort and tools. `focusModels` opens the models, in view. */
export function TeamSection({ state, dispatch, focusModels = false }: { state: ComposerState; dispatch: Dispatch<ComposerAction>; focusModels?: boolean }) {
  const totalSearches = state.agents * state.searchesPerAgent;
  const ids = useId();
  const searchable = usePlan((s) => !HOSTED || s.webSearch);
  return (
    <section className="animate-fade-up" style={{ animationDelay: '150ms' }}>
      <SectionHeading title="Your research team" hint="Who does the work, and how hard they think." />
      <div className="card divide-y divide-line">
        <Row
          icon={Users}
          title="Research agents"
          description={state.agents === 1 ? 'One agent researches on its own.' : `${state.agents} agents research different angles in parallel.`}
          trailing={
            <Stepper value={state.agents} onChange={(v) => dispatch({ type: 'agents', value: v })} min={MIN_AGENTS} max={MAX_AGENTS} label="Number of research agents" />
          }
        >
          <TeamOrbs count={state.agents} />
        </Row>
        <ModelsRow models={state.models} dispatch={dispatch} focus={focusModels} />
        <Row icon={Gauge} title="Effort" description="How long the agents think before they act.">
          <EffortPicker value={state.effort} onChange={(e) => dispatch({ type: 'patch', patch: { effort: e } })} modelId={state.models.research} />
        </Row>
        <Row
          icon={Globe}
          title="Search the web"
          description={searchable ? 'Agents look up current sources and cite them.' : 'Web search isn’t available on your Claude account right now, so agents would use what they already know.'}
          labelFor={state.update ? undefined : `${ids}-web`}
          // An update can't do without.
          trailing={!state.update && <Switch id={`${ids}-web`} checked={state.webSearch} onChange={(v) => dispatch({ type: 'patch', patch: { webSearch: v } })} />}
        >
          {state.webSearch ? (
            <div>
              <div className="flex items-center justify-between text-[13px]">
                <span id="searches-label" className="font-medium text-fg-muted">
                  Searches per agent
                </span>
                <span className="text-[15px] font-semibold text-fg tabular">{state.searchesPerAgent}</span>
              </div>
              <Slider
                value={state.searchesPerAgent}
                onChange={(v) => dispatch({ type: 'searches', value: v })}
                min={MIN_SEARCHES}
                max={MAX_SEARCHES}
                ariaLabel="Searches per agent"
                className="mt-3"
              />
              <p className="mt-2.5 text-[12.5px] text-fg-subtle tabular">
                Up to {totalSearches} searches in all{!HOSTED && <> · {formatUsd(totalSearches * WEB_SEARCH_PRICE)} in search fees at most</>}
              </p>
            </div>
          ) : undefined}
        </Row>
        {!HOSTED && (
          <Row
            icon={BookOpenText}
            title="Read full pages"
            description="Agents open the most useful pages and read them in full. Slower, more thorough."
            labelFor={`${ids}-fetch`}
            trailing={<Switch id={`${ids}-fetch`} checked={state.webFetch} onChange={(v) => dispatch({ type: 'patch', patch: { webFetch: v } })} />}
          />
        )}
        <Row
          icon={ShieldCheck}
          title="Fact-check"
          description="A reviewer checks every claim against the findings before filing."
          labelFor={`${ids}-check`}
          trailing={<Switch id={`${ids}-check`} checked={state.factCheck} onChange={(v) => dispatch({ type: 'factCheck', value: v })} />}
        />
      </div>
    </section>
  );
}
