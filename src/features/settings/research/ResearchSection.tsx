/** Settings → Research defaults: the team, how hard it thinks, sources, documents and run behaviour. */
import { useState } from 'react';
import { Segmented, Select, Stepper } from '@/components/ui';
import { EffortPicker, ModelSelect } from '@/features/research/pickers';
import { HOSTED } from '@/lib/hosted';
import { ROLE_INFO } from '@/lib/models';
import { TEMPLATES, getTemplate } from '@/lib/templates';
import { DEPTH_PRESETS, useSettings } from '@/stores/settings';
import type { Depth, RoleModels } from '@/types';
import { SettingsGroup, SettingsRow, SwitchRow } from '../ui';
import { NotificationRows } from './notifications';
import { depthPatch } from './team';
import { AgentDots, TeamSummary } from './TeamSummary';

const ROLES = Object.keys(ROLE_INFO) as (keyof RoleModels)[];
const DEPTHS = Object.keys(DEPTH_PRESETS) as Depth[];

const allSame = (m: RoleModels) => new Set(Object.values(m)).size === 1;
const oneModel = (id: string): RoleModels => ({ lead: id, research: id, writer: id, utility: id });

function ModelsGroup({ models, onChange }: { models: RoleModels; onChange: (m: RoleModels) => void }) {
  const [mode, setMode] = useState<'one' | 'roles'>(() => (allSame(models) ? 'one' : 'roles'));

  const switchMode = (next: 'one' | 'roles') => {
    setMode(next);
    if (next === 'one' && !allSame(models)) onChange(oneModel(models.lead));
  };

  return (
    <SettingsGroup
      title="Models"
      footer="Use one model for everything, or mix them: for example a top model to plan and write, and a faster one for the agents."
    >
      <div className="px-4 py-3.5 sm:px-5">
        <Segmented
          ariaLabel="Model choice"
          fullWidth
          value={mode}
          onChange={switchMode}
          options={[
            { value: 'one', label: 'One model', title: 'Use one model for everything' },
            { value: 'roles', label: 'Per role', title: 'Choose a model for each role' },
          ]}
        />
      </div>
      {mode === 'one' ? (
        <div className="px-4 py-4 sm:px-5">
          <ModelSelect
            value={models.lead}
            onChange={(id) => onChange(oneModel(id))}
            label="Model"
            help="Plans the research, runs the agents, writes the document and files it."
          />
        </div>
      ) : (
        ROLES.map((role) => (
          <div key={role} className="px-4 py-4 sm:px-5">
            <ModelSelect
              value={models[role]}
              onChange={(id) => onChange({ ...models, [role]: id })}
              label={ROLE_INFO[role].label}
              help={ROLE_INFO[role].help}
            />
          </div>
        ))
      )}
    </SettingsGroup>
  );
}

export function ResearchSection() {
  const d = useSettings((s) => s.defaults);
  const setDefaults = useSettings((s) => s.setDefaults);
  const maxParallel = useSettings((s) => s.maxParallel);
  const serverFallbacks = useSettings((s) => s.serverFallbacks);
  const showThinking = useSettings((s) => s.showThinking);
  const keepAwake = useSettings((s) => s.keepAwake);
  const autoResume = useSettings((s) => s.autoResume);
  const set = useSettings((s) => s.set);
  const depth = DEPTH_PRESETS[d.depth];

  return (
    <div className="flex flex-col gap-7">
      <TeamSummary className="sticky top-[calc(var(--safe-top)+56px)] z-20" />

      <ModelsGroup models={d.models} onChange={(models) => setDefaults({ models })} />

      <SettingsGroup title="Effort" footer="Effort applies to every role. Models that don’t offer a level use the nearest one they support.">
        <div className="px-4 py-4 sm:px-5">
          <EffortPicker value={d.effort} onChange={(effort) => setDefaults({ effort })} modelId={d.models.research} />
        </div>
      </SettingsGroup>

      <SettingsGroup title="Team and depth" footer="Choosing a depth also sets the number of agents, searches and fact-checking. You can fine-tune them after.">
        <SettingsRow label="Depth" description={`${depth.blurb} About ${depth.words} words.`} stack>
          <Segmented
            ariaLabel="Depth"
            fullWidth
            value={d.depth}
            onChange={(v) => setDefaults(depthPatch(v))}
            options={DEPTHS.map((k) => ({ value: k, label: DEPTH_PRESETS[k].label }))}
          />
        </SettingsRow>
        <SettingsRow label="Research agents" description={HOSTED ? 'How many agents search the web, two at a time. More agents cover more angles and use more of your plan.' : 'How many agents search the web in parallel. More agents cover more angles and cost more.'}>
          <div className="flex items-center gap-3">
            <AgentDots count={d.agents} className="max-sm:hidden" />
            <Stepper label="Research agents" min={1} max={12} value={d.agents} onChange={(agents) => setDefaults({ agents })} />
          </div>
        </SettingsRow>
      </SettingsGroup>

      <SettingsGroup title="Sources">
        <SwitchRow
          label="Search the web"
          description="Agents find current sources and cite them in the document."
          checked={d.webSearch}
          onChange={(webSearch) => setDefaults({ webSearch })}
        />
        <SettingsRow
          label="Searches per agent"
          description={d.webSearch ? `The most searches each agent may run.${HOSTED ? '' : ' Each search costs about a cent.'}` : 'Turn on web search to use this.'}
        >
          <fieldset disabled={!d.webSearch} className="disabled:opacity-50">
            <Stepper label="Searches per agent" min={1} max={20} value={d.searchesPerAgent} onChange={(searchesPerAgent) => setDefaults({ searchesPerAgent })} />
          </fieldset>
        </SettingsRow>
        {!HOSTED && (
          <SwitchRow
            label="Read full pages"
            description={d.webSearch ? 'Agents can open and read whole pages, not just search results. Better evidence, more tokens.' : 'Needs web search.'}
            checked={d.webFetch && d.webSearch}
            disabled={!d.webSearch}
            onChange={(webFetch) => setDefaults({ webFetch })}
          />
        )}
        <SwitchRow
          label="Fact-check"
          description="A reviewer checks the document’s claims against the findings before it’s saved. Takes a little longer."
          checked={d.factCheck}
          onChange={(factCheck) => setDefaults({ factCheck })}
        />
      </SettingsGroup>

      <SettingsGroup title="Documents">
        <SettingsRow label="Default template" description={getTemplate(d.templateId).tagline} htmlFor="settings-template" stack>
          <Select id="settings-template" value={d.templateId} onChange={(e) => setDefaults({ templateId: e.target.value })}>
            {TEMPLATES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.emoji} {t.name}
              </option>
            ))}
          </Select>
        </SettingsRow>
        <SwitchRow
          label="File new documents with AI"
          description="Claude picks the right folder for each new document, or creates one."
          checked={d.autoFile}
          onChange={(autoFile) => setDefaults({ autoFile })}
        />
      </SettingsGroup>

      {!HOSTED && (
        <SettingsGroup title="Performance">
          <SettingsRow
            label="Requests at once"
            description="How many requests can run at the same time across all research. Lower it if you see rate-limit errors; raise it if your account allows more."
          >
            <Stepper label="Requests at once" min={1} max={12} value={maxParallel} onChange={(v) => set({ maxParallel: v })} />
          </SettingsRow>
          <SwitchRow
            label="Safety fallbacks"
            description="Fable, Opus 5 and later, and Sonnet 5.5 and later can decline a request that trips their safety checks, even a harmless one. With this on, Anthropic re-runs it on a fallback model in the same request, billed at that model’s price, so your research keeps going. With it off, that step stops."
            checked={serverFallbacks}
            onChange={(v) => set({ serverFallbacks: v })}
          />
        </SettingsGroup>
      )}

      <SettingsGroup title="While research runs">
        {!HOSTED && (
          <SwitchRow
            label="Show agents’ thinking"
            description="See a live summary of each agent’s reasoning in mission control."
            checked={showThinking}
            onChange={(v) => set({ showThinking: v })}
          />
        )}
        <SwitchRow
          label="Keep the screen awake"
          description="Stops your device going to sleep while research runs with the app open."
          checked={keepAwake}
          onChange={(v) => set({ keepAwake: v })}
        />
        {!HOSTED && (
          <SwitchRow
            label="Resume interrupted research"
            description="If the app closes mid-run, carry on automatically the next time you open it."
            checked={autoResume}
            onChange={(v) => set({ autoResume: v })}
          />
        )}
        {!HOSTED && <NotificationRows />}
      </SettingsGroup>
    </div>
  );
}
