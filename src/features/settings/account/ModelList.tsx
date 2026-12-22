/** The models the saved key can use, with what each one can do and what it costs. */
import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { Badge } from '@/components/ui';
import { HOSTED } from '@/lib/hosted';
import { useModelChoices, type PickerModel } from '@/lib/modelsLive';
import { cn, compactNumber } from '@/lib/utils';
import { familyTint, formatPrice } from '../format';
import { SettingsGroup } from '../ui';

const COLLAPSED_COUNT = 5;

function capabilities(m: PickerModel): string[] {
  if (HOSTED) return m.efforts.length ? ['Effort levels'] : [];
  const caps = [`${compactNumber(m.contextWindow)} context`, `${compactNumber(m.maxOutput)} output`];
  if (m.efforts.length) caps.push('Effort levels');
  if (m.adaptiveThinking) caps.push('Adaptive thinking');
  if (m.serverFallback && !HOSTED) caps.push('Safety fallback');
  return caps;
}

function ModelRow({ model }: { model: PickerModel }) {
  const unavailable = model.available === false;
  return (
    <li className={cn('flex gap-3.5 px-4 py-3.5 sm:px-5', unavailable && 'opacity-55')}>
      <span
        className="grid size-9 shrink-0 place-items-center rounded-[11px] text-[15px] font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.28)]"
        style={{ background: familyTint(model.family) }}
        aria-hidden
      >
        {model.name.replace(/^Claude\s+/i, '').charAt(0).toUpperCase()}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-[14.5px] font-semibold text-fg">{model.name}</span>
          {unavailable ? (
            <Badge>Not on your key</Badge>
          ) : model.deprecated ? (
            <Badge tone="warning">Retiring</Badge>
          ) : (
            model.badge && <Badge tone={model.badge === 'Recommended' ? 'accent' : 'neutral'}>{model.badge}</Badge>
          )}
        </div>
        <p className="mt-0.5 font-mono text-[11.5px] text-fg-subtle">{model.id}</p>
        <p className="mt-1 text-[13px] leading-snug text-fg-muted">
          {model.blurb}
          {model.note && <span className="mt-0.5 block text-[12.5px] text-fg-subtle">{model.note}</span>}
        </p>
        {!HOSTED && (
          <p className="mt-1.5 text-[12.5px] text-fg-subtle sm:hidden">
            <span className="font-semibold text-fg">
              {formatPrice(model.inputPrice)} / {formatPrice(model.outputPrice)}
            </span>{' '}
            per million tokens in / out
          </p>
        )}
        <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Capabilities">
          {capabilities(model).map((c) => (
            <li key={c} className="rounded-md border border-line bg-surface-2 px-1.5 py-0.5 text-[11.5px] font-medium text-fg-muted">
              {c}
            </li>
          ))}
        </ul>
      </div>
      {!HOSTED && (
        <div className="hidden shrink-0 text-right sm:block">
          <p className="text-[13px] font-semibold text-fg tabular">
            {formatPrice(model.inputPrice)} <span className="font-normal text-fg-subtle">/</span> {formatPrice(model.outputPrice)}
          </p>
          <p className="mt-0.5 text-[11px] leading-tight text-fg-subtle">
            in / out
            <br />
            per M tokens
          </p>
        </div>
      )}
    </li>
  );
}

/** Live list when the key has been checked; the featured catalogue otherwise. */
export function ModelList({ connected }: { connected: boolean }) {
  const choices = useModelChoices();
  const [expanded, setExpanded] = useState(false);
  const checked = choices.some((m) => m.available !== null);
  const sorted = [...choices].sort((a, b) => Number(b.available !== false) - Number(a.available !== false));
  const shown = expanded ? sorted : sorted.slice(0, COLLAPSED_COUNT);
  const hidden = sorted.length - shown.length;
  const availableCount = choices.filter((m) => m.available).length;

  return (
    <SettingsGroup
      title={checked ? `Models on your key (${availableCount})` : 'Models'}
      footer={
        HOSTED
          ? 'If your plan doesn’t include the model you pick, Claude answers with the closest one it has, and the activity log says so.'
          : checked
          ? 'Prices are Anthropic’s public list prices per million tokens. Web searches cost $10 per 1,000.'
          : connected
            ? 'Refresh your models to see exactly which ones your key can use.'
            : 'Connect your key to see which of these you can use.'
      }
    >
      <ul className="divide-y divide-line">
        {shown.map((m) => (
          <ModelRow key={m.id} model={m} />
        ))}
      </ul>
      {(hidden > 0 || expanded) && sorted.length > COLLAPSED_COUNT && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          className="flex w-full items-center justify-center gap-1.5 px-4 py-3 text-[13.5px] font-medium text-accent-ink transition-colors hover:bg-surface-2"
        >
          {expanded ? 'Show fewer' : `Show ${hidden} more`}
          <ChevronDown size={16} className={cn('transition-transform', expanded && 'rotate-180')} aria-hidden />
        </button>
      )}
    </SettingsGroup>
  );
}
