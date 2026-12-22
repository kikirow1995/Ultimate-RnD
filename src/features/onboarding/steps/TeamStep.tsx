/** Step 3: choose the research team: which model, how many agents, how hard they think. */
import { useState } from 'react';
import { ArrowRight, Check, Ellipsis, Gem, PiggyBank, Sparkles, UsersRound, Zap, type LucideIcon } from 'lucide-react';
import { Button, Stepper } from '@/components/ui';
import { EffortPicker } from '@/features/research/pickers';
import { useModelChoices } from '@/lib/modelsLive';
import { getModelInfo } from '@/lib/models';
import { cn } from '@/lib/utils';
import { DEPTH_PRESETS, useSettings, type ResearchDefaults } from '@/stores/settings';
import { familyTint, formatCostRange, shortModelName } from '@/features/settings/format';
import { DEPTH_NOUN, estimateFor } from '@/features/settings/research/team';
import { AgentDots } from '@/features/settings/research/TeamSummary';
import { radioGroupKeys } from '@/features/settings/ui';
import { StepHeading, StepLayout } from '../StepLayout';
import {
  MAX_AGENTS,
  MIN_AGENTS,
  TEAM_PRESETS,
  TEAM_SIZES,
  presetCost,
  presetForModels,
  presetModels,
  teamSizePatch,
  type TeamPreset,
  type TeamPresetId,
} from '../presets';
import { HOSTED } from '@/lib/hosted';

const PRESET_ICON: Record<TeamPresetId, LucideIcon> = { best: Gem, recommended: Sparkles, faster: Zap, budget: PiggyBank };

type SizeChoice = (typeof TEAM_SIZES)[number] | 'custom';
const SIZE_CHOICES: SizeChoice[] = [...TEAM_SIZES, 'custom'];

function SectionTitle({ id, children, hint }: { id: string; children: string; hint?: string }) {
  return (
    <div className="mb-3 flex items-baseline justify-between gap-3 px-0.5">
      <h2 id={id} className="text-[13px] font-semibold tracking-[0.06em] text-fg-muted uppercase">
        {children}
      </h2>
      {hint && <span className="text-[12.5px] text-fg-subtle">{hint}</span>}
    </div>
  );
}

function PresetCard({
  preset,
  selected,
  focusable,
  available,
  defaults,
  onSelect,
}: {
  preset: TeamPreset;
  selected: boolean;
  focusable: boolean;
  available: boolean | null;
  defaults: ResearchDefaults;
  onSelect: () => void;
}) {
  const Icon = PRESET_ICON[preset.id];
  const info = getModelInfo(preset.model);
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      tabIndex={focusable ? 0 : -1}
      onClick={onSelect}
      className={cn(
        'relative flex w-full items-start gap-3.5 rounded-[18px] border bg-surface p-4 text-left shadow-card transition-[border-color,box-shadow,background] duration-200',
        selected
          ? 'border-accent/60 bg-[color-mix(in_oklab,var(--accent)_7%,var(--surface))] shadow-[0_0_0_3px_color-mix(in_oklab,var(--accent)_16%,transparent)]'
          : 'border-line hover:border-line-strong',
      )}
    >
      <span
        className="grid size-11 shrink-0 place-items-center rounded-[13px] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.28)]"
        style={{ background: familyTint(info.family) }}
        aria-hidden
      >
        <Icon size={20} strokeWidth={2.1} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] leading-tight font-semibold text-fg">{preset.label}</span>
        <span className="mt-0.5 block text-[12.5px] font-medium text-fg-muted">{shortModelName(info.name)}</span>
        <span className="mt-1.5 block text-[13px] leading-snug text-fg-subtle">{preset.blurb}</span>
        {!HOSTED && <span className="mt-2.5 block text-[12.5px] text-fg-muted">
          About <span className="font-semibold text-fg">{formatCostRange(presetCost(preset.id, defaults))}</span> a report
        </span>}
        {available === false && <span className="mt-1 block text-[12.5px] font-medium text-warning">Not available on your key</span>}
      </span>
      <span
        className={cn(
          'grid size-[22px] shrink-0 place-items-center rounded-full border transition-colors',
          selected ? 'border-transparent bg-accent-gradient text-on-accent' : 'border-line-strong',
        )}
        aria-hidden
      >
        {selected && <Check size={13} strokeWidth={3} />}
      </span>
    </button>
  );
}

function SizeOption({ choice, agents, selected, focusable, onSelect }: { choice: SizeChoice; agents: number; selected: boolean; focusable: boolean; onSelect: () => void }) {
  const n = choice === 'custom' ? agents : choice;
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      aria-label={choice === 'custom' ? `Custom team size, ${agents} agents` : `${choice} agents`}
      tabIndex={focusable ? 0 : -1}
      onClick={onSelect}
      className={cn(
        'flex h-[76px] min-w-0 flex-col items-center justify-center gap-2 rounded-[14px] border px-1 transition-[border-color,background,box-shadow] duration-200',
        selected
          ? 'border-accent/60 bg-[color-mix(in_oklab,var(--accent)_8%,var(--surface))] shadow-[0_0_0_3px_color-mix(in_oklab,var(--accent)_14%,transparent)]'
          : 'border-line bg-surface hover:border-line-strong',
      )}
    >
      {choice === 'custom' && !selected ? (
        <Ellipsis size={18} className="text-fg-muted" aria-hidden />
      ) : (
        <AgentDots count={n} size={choice === 'custom' && n > 6 ? 9 : 12} />
      )}
      <span className={cn('text-[13px] font-semibold', selected ? 'text-fg' : 'text-fg-muted')}>{choice === 'custom' ? 'Custom' : `${choice} agents`}</span>
    </button>
  );
}

export function TeamStep({ onNext }: { onNext: () => void }) {
  const defaults = useSettings((s) => s.defaults);
  const setDefaults = useSettings((s) => s.setDefaults);
  const choices = useModelChoices();
  const [customSize, setCustomSize] = useState(() => !(TEAM_SIZES as readonly number[]).includes(defaults.agents));

  const presetId = presetForModels(defaults.models);
  const presetValues = TEAM_PRESETS.map((p) => p.id);
  const focusPreset = presetId ?? 'recommended';
  const pickPreset = (id: TeamPresetId) => setDefaults({ models: presetModels(id) });

  const sizeChoice: SizeChoice = customSize ? 'custom' : (defaults.agents as SizeChoice);
  const pickSize = (choice: SizeChoice) => {
    if (choice === 'custom') {
      setCustomSize(true);
      return;
    }
    setCustomSize(false);
    setDefaults(teamSizePatch(choice));
  };

  const depth = DEPTH_PRESETS[defaults.depth];
  const cost = formatCostRange(estimateFor(defaults));

  return (
    <StepLayout
      wide
      footer={
        <div className="flex w-full flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
          <p className="flex items-center justify-center gap-2.5 text-[13.5px] text-fg-muted sm:justify-start" aria-live="polite">
            <AgentDots count={defaults.agents} size={12} />
            <span>
              {HOSTED ? (
                `${defaults.agents} ${defaults.agents === 1 ? 'agent' : 'agents'}, on your own Claude plan`
              ) : (
                <>
                  {DEPTH_NOUN[defaults.depth].replace(/^a /, 'A ')} costs about <span className="font-semibold whitespace-nowrap text-fg">{cost}</span>
                </>
              )}
            </span>
          </p>
          <Button variant="primary" size="lg" iconRight={ArrowRight} onClick={onNext} className="sm:min-w-[200px]">
            Continue
          </Button>
        </div>
      }
    >
      <StepHeading
        icon={UsersRound}
        title="Your research team"
        subtitle="Choose who does the work. You can change this any time in Settings, or for a single piece of research."
      />

      <div className="space-y-8">
        <section>
          <SectionTitle id="team-model">Model</SectionTitle>
          <div
            role="radiogroup"
            aria-labelledby="team-model"
            onKeyDown={radioGroupKeys(presetValues, focusPreset, pickPreset)}
            className="grid gap-2.5 sm:grid-cols-2"
          >
            {TEAM_PRESETS.map((p) => (
              <PresetCard
                key={p.id}
                preset={p}
                selected={presetId === p.id}
                focusable={focusPreset === p.id}
                available={choices.find((m) => m.id === p.model)?.available ?? null}
                defaults={defaults}
                onSelect={() => pickPreset(p.id)}
              />
            ))}
          </div>
          {presetId === null && (
            <p className="mt-2.5 px-0.5 text-[13px] text-fg-muted">
              You’re using a mix of models. Pick one above to use it everywhere, or fine-tune each role later in Settings.
            </p>
          )}
        </section>

        <section>
          <SectionTitle id="team-size" hint={HOSTED ? 'Two work at a time' : 'Agents research in parallel'}>
            Team size
          </SectionTitle>
          <div
            role="radiogroup"
            aria-labelledby="team-size"
            onKeyDown={radioGroupKeys(SIZE_CHOICES, sizeChoice, pickSize)}
            className="grid grid-cols-4 gap-2"
          >
            {SIZE_CHOICES.map((c) => (
              <SizeOption
                key={c}
                choice={c}
                agents={defaults.agents}
                selected={sizeChoice === c}
                focusable={SIZE_CHOICES.includes(sizeChoice) ? sizeChoice === c : c === 4}
                onSelect={() => pickSize(c)}
              />
            ))}
          </div>
          <div className="mt-3 flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-2 px-0.5">
            <p className="min-w-0 flex-1 text-[13px] leading-snug text-fg-muted" aria-live="polite">
              <span className="font-semibold text-fg">{depth.label}.</span> {depth.blurb}
            </p>
            {customSize && (
              <Stepper
                value={defaults.agents}
                onChange={(n) => setDefaults(teamSizePatch(n))}
                min={MIN_AGENTS}
                max={MAX_AGENTS}
                label="Number of agents"
                format={(n) => `${n} agent${n === 1 ? '' : 's'}`}
              />
            )}
          </div>
        </section>

        <section>
          <SectionTitle id="team-effort">Effort</SectionTitle>
          <EffortPicker value={defaults.effort} onChange={(effort) => setDefaults({ effort })} modelId={defaults.models.research} />
        </section>
      </div>
    </StepLayout>
  );
}
