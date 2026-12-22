/** The organiser's review step: Claude's summary, what changes, warnings and a before/after tree. */
import { AlertTriangle, PartyPopper, Sparkles } from 'lucide-react';
import { Segmented, Switch } from '@/components/ui';
import type { PreviewNode } from '@/db/organize';
import { cn } from '@/lib/utils';
import type { FolderColor, ID, OrganizePlan } from '@/types';
import type { PlanChoiceGroup, PlanStats } from '../../logic/plan';
import { ChangeList } from './ChangeList';
import { PlanTree } from './PlanTree';

export type ReviewView = 'after' | 'before' | 'changes';

interface ReviewProps {
  plan: OrganizePlan;
  warnings: string[];
  stats: PlanStats;
  after: PreviewNode;
  before: PreviewNode;
  view: ReviewView;
  onView: (v: ReviewView) => void;
  open: ReadonlySet<string>;
  onToggle: (ref: string) => void;
  colorOf: (ref: string) => FolderColor | undefined;
  destinationOf: (docId: ID) => string | undefined;
  oldNameOf: (ref: string) => string | undefined;
  newNameOf?: (ref: string) => string | undefined;
  folderDestinationOf?: (ref: string) => string | undefined;
  /** Empty folders the original plan wanted to remove. */
  emptyCount: number;
  removeEmpty: boolean;
  onRemoveEmpty: (v: boolean) => void;
  removed: ReadonlySet<string>;
  /** Every change, for ticking and unticking. */
  choices: PlanChoiceGroup[];
  onToggleChoice: (key: string) => void;
  onGroupChoice: (group: PlanChoiceGroup, skipped: boolean) => void;
  /** Summaries, tags and titles Claude wrote while planning (saved only with the plan). */
  metadata: { docs: number; summaries: number; tags: number; titles: number };
  saveMetadata: boolean;
  onSaveMetadata: (v: boolean) => void;
}

/** "Summaries for 12 documents, tags for 9 and titles for 2 untitled." */
export function describeMetadata(m: ReviewProps['metadata']): string {
  const parts = [
    m.summaries && `summaries for ${m.summaries} ${m.summaries === 1 ? 'document' : 'documents'}`,
    m.tags && `tags for ${m.tags}`,
    m.titles && `titles for ${m.titles} untitled`,
  ].filter(Boolean);
  const text = parts.join(', ').replace(/, ([^,]*)$/, ' and $1');
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
}

function Stat({ n, label }: { n: number; label: string }) {
  return (
    <div className={cn('rounded-[16px] border border-line bg-surface-2/50 px-3.5 py-3', !n && 'opacity-55')}>
      <div className="font-display text-[26px] leading-none text-fg tabular">{n.toLocaleString('en-GB')}</div>
      <div className="mt-1.5 text-[12.5px] leading-tight text-fg-subtle">{label}</div>
    </div>
  );
}

export function NothingToChange({ summary, metadata }: { summary?: string; metadata: ReviewProps['metadata'] }) {
  return (
    <div className="flex flex-col items-center px-4 py-12 text-center animate-fade-up">
      <div className="grid size-16 place-items-center rounded-[22px] bg-success-soft text-success">
        <PartyPopper size={28} strokeWidth={1.8} aria-hidden />
      </div>
      <h3 className="mt-4 font-display text-[22px] text-fg">Already tidy</h3>
      <p className="mt-1.5 max-w-[360px] text-[14px] leading-relaxed text-fg-muted">
        {summary || 'Claude didn’t find anything worth changing. Try different instructions if you had something in mind.'}
      </p>
      {metadata.docs > 0 && (
        <div className="mt-6 w-full max-w-[420px] rounded-[18px] border border-line bg-surface-2/50 p-4 text-left">
          <p className="flex items-center gap-1.5 text-[13.5px] font-medium text-fg">
            <Sparkles size={15} className="text-accent-ink" aria-hidden /> Claude also wrote something for you
          </p>
          <p className="mt-1 text-[13px] leading-snug text-fg-muted">{describeMetadata(metadata)} Save them to make your documents easier to find.</p>
        </div>
      )}
    </div>
  );
}

export function Review(p: ReviewProps) {
  const { stats } = p;
  return (
    <div className="flex flex-col gap-4 pt-1">
      {p.plan.summary && (
        <div className="rounded-[20px] border border-line bg-[linear-gradient(135deg,color-mix(in_oklab,var(--accent)_14%,transparent),transparent_75%)] p-4">
          <div className="flex items-center gap-1.5 text-[11.5px] font-semibold tracking-wide text-accent-ink uppercase">
            <Sparkles size={13} aria-hidden /> Claude’s plan
          </div>
          <p className="mt-1.5 text-[14.5px] leading-relaxed text-fg">{p.plan.summary}</p>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat n={stats.movedDocs} label={stats.movedDocs === 1 ? 'document moved' : 'documents moved'} />
        <Stat n={stats.newFolders} label={stats.newFolders === 1 ? 'new folder' : 'new folders'} />
        <Stat n={stats.movedFolders} label={stats.movedFolders === 1 ? 'folder moved' : 'folders moved'} />
        <Stat n={stats.renamed + stats.removed} label="renamed or removed" />
      </div>

      {p.warnings.length > 0 && (
        <div className="rounded-[16px] border border-warning/30 bg-warning-soft p-3.5" role="note">
          <p className="flex items-center gap-2 text-[13.5px] font-medium text-fg">
            <AlertTriangle size={16} className="text-warning" aria-hidden />
            {p.warnings.length === 1 ? 'One thing to know' : `${p.warnings.length} things to know`}
          </p>
          <ul className="mt-1.5 list-disc space-y-1 pl-9 text-[13px] leading-snug text-fg-muted">
            {p.warnings.slice(0, 6).map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <Segmented
          size="sm"
          ariaLabel="Show the structure"
          value={p.view}
          onChange={p.onView}
          options={[
            { value: 'after', label: 'After' },
            { value: 'before', label: 'Before' },
            { value: 'changes', label: 'Pick changes' },
          ]}
        />
        <span className="text-[12.5px] text-fg-subtle">
          {p.view === 'after' ? 'Changes are highlighted' : p.view === 'before' ? 'Arrows show where things go' : 'Untick anything to leave as it is'}
        </span>
      </div>

      <div className="rounded-[18px] border border-line bg-surface-2/35 p-1.5">
        {p.view === 'changes' ? (
          <ChangeList groups={p.choices} onToggle={p.onToggleChoice} onGroup={p.onGroupChoice} />
        ) : (
          <PlanTree
            key={p.view}
            root={p.view === 'after' ? p.after : p.before}
            mode={p.view}
            open={p.open}
            onToggle={p.onToggle}
            colorOf={p.colorOf}
            destinationOf={p.destinationOf}
            oldNameOf={p.oldNameOf}
            newNameOf={p.newNameOf}
            folderDestinationOf={p.folderDestinationOf}
            removed={p.view === 'before' ? p.removed : undefined}
          />
        )}
      </div>

      {p.emptyCount > 0 && (
        <Switch
          checked={p.removeEmpty}
          onChange={p.onRemoveEmpty}
          label={p.emptyCount === 1 ? 'Remove the empty folder' : `Remove ${p.emptyCount} empty folders`}
          description="Folders left with nothing inside after the move."
        />
      )}

      {p.metadata.docs > 0 && (
        <Switch
          checked={p.saveMetadata}
          onChange={p.onSaveMetadata}
          label="Keep what Claude wrote about your documents"
          description={`${describeMetadata(p.metadata)} Undo takes them back too.`}
        />
      )}
    </div>
  );
}
