/** The organiser's first step: what to organise, how, and recent organisations to undo. */
import { useMemo, useState, type ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { AlertTriangle, History, KeyRound, Sparkles, Undo2 } from 'lucide-react';
import { FolderGlyph } from '@/components/Brand';
import { Button, Chip, Switch, Textarea } from '@/components/ui';
import { useOrganizeSnapshots } from '@/db/organize';
import { CONNECT_COPY } from '@/stores/connection';
import { confirmDialog } from '@/stores/ui';
import { radioGroupKeys, radioTabIndex } from '@/lib/radioKeys';
import { cn, timeAgo } from '@/lib/utils';
import type { Folder, OrganizeSnapshot } from '@/types';
import { ORGANISE_PRESETS, hasSentence, toggleSentence } from '../../logic/instructions';
import { undoOrganisation } from '../../ops';
import type { AiProblem } from '../aiProblem';
import { HOSTED } from '@/lib/hosted';

export type ScopeKind = 'selection' | 'folder' | 'library';

export interface ScopeOption {
  kind: ScopeKind;
  title: string;
  detail: string;
  icon?: LucideIcon;
  folder?: Folder;
}

interface SetupProps {
  options: ScopeOption[];
  scope: ScopeKind;
  onScope: (kind: ScopeKind) => void;
  showDeep: boolean;
  deep: boolean;
  onDeep: (v: boolean) => void;
  deepHint: string;
  instructions: string;
  onInstructions: (v: string) => void;
  hasKey: boolean;
  problem: AiProblem | null;
  onConnect: () => void;
  /** Too little in scope to organise. */
  tooSmall: boolean;
}

export function Setup(p: SetupProps) {
  const scopes = p.options.map((o) => o.kind);
  return (
    <div className="flex flex-col gap-6 pt-1">
      <div className="flex items-start gap-3.5 rounded-[20px] border border-line bg-[linear-gradient(135deg,color-mix(in_oklab,var(--accent)_15%,transparent),transparent_72%)] p-4">
        <div className="grid size-11 shrink-0 place-items-center rounded-[15px] bg-accent-gradient text-on-accent shadow-glow" aria-hidden>
          <Sparkles size={21} strokeWidth={1.9} />
        </div>
        <p className="text-[14px] leading-relaxed text-fg-muted">
          Claude reads your documents and suggests a tidy set of folders. <span className="font-medium text-fg">Nothing moves until you approve it</span>, and
          you can undo it afterwards.
        </p>
      </div>

      {!p.hasKey ? (
        <Callout
          tone="warning"
          icon={KeyRound}
          title={HOSTED ? CONNECT_COPY.title : 'Connect Claude to organise'}
          text={HOSTED ? CONNECT_COPY.message : 'Add your Claude API key once. It stays on this device.'}
          action={
            <Button size="sm" variant="primary" onClick={p.onConnect}>
              {HOSTED ? CONNECT_COPY.action : 'Connect'}
            </Button>
          }
        />
      ) : p.problem ? (
        <Callout
          tone="danger"
          icon={AlertTriangle}
          title={p.problem.title}
          text={p.problem.message}
          action={
            p.problem.needsKey ? (
              <Button size="sm" variant="secondary" onClick={p.onConnect}>
                Open settings
              </Button>
            ) : undefined
          }
        />
      ) : null}

      <section>
        <h3 className="mb-2.5 text-[13px] font-medium text-fg-muted">What to organise</h3>
        <div
          role="radiogroup"
          aria-label="What to organise"
          onKeyDown={radioGroupKeys(scopes, p.scope, p.onScope)}
          className="grid grid-cols-[repeat(auto-fit,minmax(190px,1fr))] gap-2"
        >
          {p.options.map((o) => (
            <ScopeCard key={o.kind} option={o} selected={o.kind === p.scope} tabIndex={radioTabIndex(scopes, p.scope, o.kind)} onSelect={() => p.onScope(o.kind)} />
          ))}
        </div>
        {p.showDeep && <Switch className="mt-4" checked={p.deep} onChange={p.onDeep} label="Include subfolders" description={p.deepHint} />}
        {p.tooSmall && <p className="mt-3 text-[13px] text-fg-subtle">There isn’t enough here to organise yet. Pick a bigger scope, or add a few documents first.</p>}
      </section>

      <section>
        <h3 className="mb-2.5 text-[13px] font-medium text-fg-muted">
          How should it be organised? <span className="font-normal text-fg-faint">Optional</span>
        </h3>
        <div className="mb-3 flex flex-wrap gap-2">
          {ORGANISE_PRESETS.map((preset) => (
            <Chip
              key={preset.id}
              selected={hasSentence(p.instructions, preset.text)}
              onClick={() => p.onInstructions(toggleSentence(p.instructions, preset.text))}
              title={preset.text}
            >
              {preset.label}
            </Chip>
          ))}
        </div>
        <Textarea
          value={p.instructions}
          onChange={(e) => p.onInstructions(e.target.value)}
          placeholder="Anything else? For example: keep personal and work separate."
          aria-label="Instructions for Claude"
          rows={3}
          maxLength={1200}
        />
      </section>

      <RecentOrganisations />
    </div>
  );
}

function ScopeCard({ option, selected, tabIndex, onSelect }: { option: ScopeOption; selected: boolean; tabIndex: number; onSelect: () => void }) {
  const Icon = option.icon;
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      tabIndex={tabIndex}
      onClick={onSelect}
      className={cn(
        'flex min-h-[64px] items-center gap-3 rounded-[16px] border p-3 text-left transition-[border-color,background-color,box-shadow] duration-150',
        selected ? 'border-accent bg-accent-soft/60 ring-1 ring-accent' : 'border-line bg-surface-2/50 hover:border-line-strong',
      )}
    >
      {option.folder ? (
        <FolderGlyph color={option.folder.color} emoji={option.folder.emoji} size={36} />
      ) : (
        <span className={cn('grid size-9 shrink-0 place-items-center rounded-[12px]', selected ? 'bg-accent text-on-accent' : 'bg-surface-3 text-fg-muted')}>
          {Icon && <Icon size={18} aria-hidden />}
        </span>
      )}
      <span className="min-w-0">
        <span className="block truncate text-[14px] font-semibold text-fg">{option.title}</span>
        <span className="block truncate text-[12.5px] text-fg-subtle">{option.detail}</span>
      </span>
    </button>
  );
}

function Callout({
  tone,
  icon: Icon,
  title,
  text,
  action,
}: {
  tone: 'warning' | 'danger';
  icon: LucideIcon;
  title: string;
  text: string;
  action?: ReactNode;
}) {
  return (
    <div
      role={tone === 'danger' ? 'alert' : undefined}
      className={cn(
        'flex flex-wrap items-center gap-3 rounded-[16px] border p-3.5 animate-fade-up',
        tone === 'warning' ? 'border-warning/30 bg-warning-soft' : 'border-danger/30 bg-danger-soft',
      )}
    >
      <Icon size={20} className={cn('shrink-0', tone === 'warning' ? 'text-warning' : 'text-danger')} aria-hidden />
      <div className="min-w-0 flex-1 basis-[200px]">
        <p className="text-[14px] font-medium text-fg">{title}</p>
        <p className="mt-0.5 text-[13px] leading-snug text-fg-muted">{text}</p>
      </div>
      {action}
    </div>
  );
}

function RecentOrganisations() {
  const snapshots = useOrganizeSnapshots();
  const [busy, setBusy] = useState<string | null>(null);
  const recent = useMemo(() => [...(snapshots ?? [])].sort((a, b) => b.createdAt - a.createdAt).slice(0, 3), [snapshots]);
  if (!recent.length) return null;

  const undo = async (s: OrganizeSnapshot) => {
    const ok = await confirmDialog({
      title: 'Undo this organisation?',
      message: 'Folders, where documents are, and any summaries and tags saved with it go back to how they were. Documents added since then stay where they are.',
      confirmLabel: 'Undo',
    });
    if (!ok) return;
    setBusy(s.id);
    await undoOrganisation(s.id, s.label);
    setBusy(null);
  };

  return (
    <section>
      <h3 className="mb-2 text-[13px] font-medium text-fg-muted">Recent organisations</h3>
      <ul className="divide-y divide-line overflow-hidden rounded-[16px] border border-line">
        {recent.map((s) => (
          <li key={s.id} className="flex items-center gap-3 px-3.5 py-2.5">
            <History size={17} className="shrink-0 text-fg-subtle" aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[14px] text-fg">{s.label}</p>
              <p className="text-[12px] text-fg-subtle">{timeAgo(s.createdAt)}</p>
            </div>
            <Button size="sm" variant="ghost" icon={Undo2} loading={busy === s.id} onClick={() => void undo(s)}>
              Undo
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
