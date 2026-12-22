/** The organiser's "Changes" view: every proposed change as a row that can be unticked. */
import { useState } from 'react';
import { Check, FileText } from 'lucide-react';
import { FolderGlyph } from '@/components/Brand';
import { cn } from '@/lib/utils';
import type { PlanChoice, PlanChoiceGroup } from '../../logic/plan';

const ROW_CAP = 40;

export function ChangeList({
  groups,
  onToggle,
  onGroup,
}: {
  groups: PlanChoiceGroup[];
  onToggle: (key: string) => void;
  /** Tick (`skipped` false) or untick every row in a group. */
  onGroup: (group: PlanChoiceGroup, skipped: boolean) => void;
}) {
  return (
    <div className="flex flex-col gap-1 py-1">
      {groups.map((g) => (
        <Group key={g.id} group={g} onToggle={onToggle} onGroup={onGroup} />
      ))}
    </div>
  );
}

function Group({ group, onToggle, onGroup }: { group: PlanChoiceGroup; onToggle: (key: string) => void; onGroup: (group: PlanChoiceGroup, skipped: boolean) => void }) {
  const [showAll, setShowAll] = useState(false);
  const on = group.items.filter((i) => i.on).length;
  const allOn = on === group.items.filter((i) => !i.blockedBy).length;
  const visible = showAll ? group.items : group.items.slice(0, ROW_CAP);
  const headingId = `plan-group-${group.id}`;
  return (
    <section aria-labelledby={headingId}>
      <div className="flex items-center justify-between gap-2 px-2.5 pt-2 pb-1">
        <h4 id={headingId} className="text-[12px] font-semibold tracking-wide text-fg-subtle uppercase">
          {group.title}{' '}
          <span className="font-normal tabular">
            {on === group.items.length ? group.items.length.toLocaleString('en-GB') : `${on.toLocaleString('en-GB')} of ${group.items.length.toLocaleString('en-GB')}`}
          </span>
        </h4>
        <button
          type="button"
          onClick={() => onGroup(group, allOn)}
          className="rounded-md px-1.5 py-0.5 text-[12.5px] font-medium text-accent-ink outline-none hover:underline focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
        >
          {allOn ? 'Untick all' : 'Tick all'}
          <span className="sr-only"> {group.title.toLowerCase()}</span>
        </button>
      </div>
      <div className="flex flex-col">
        {visible.map((item) => (
          <Row key={item.key} item={item} onToggle={onToggle} />
        ))}
      </div>
      {group.items.length > ROW_CAP && !showAll && (
        <button type="button" onClick={() => setShowAll(true)} className="px-2.5 py-1.5 text-[12.5px] font-medium text-accent-ink hover:underline">
          Show {(group.items.length - ROW_CAP).toLocaleString('en-GB')} more
        </button>
      )}
    </section>
  );
}

function Row({ item, onToggle }: { item: PlanChoice; onToggle: (key: string) => void }) {
  const blocked = !!item.blockedBy;
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={item.on}
      disabled={blocked}
      onClick={() => onToggle(item.key)}
      className={cn(
        'flex min-h-12 w-full items-center gap-3 rounded-[12px] px-2.5 py-1.5 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]',
        blocked ? 'cursor-not-allowed opacity-60' : 'hover:bg-surface-2',
      )}
    >
      <span
        className={cn(
          'grid size-5 shrink-0 place-items-center rounded-[6px] border-[1.5px] transition-colors duration-150',
          item.on ? 'border-transparent bg-accent text-on-accent' : 'border-line-strong bg-surface text-transparent',
        )}
        aria-hidden
      >
        <Check size={13} strokeWidth={3.2} />
      </span>
      {item.kind === 'folder' ? (
        <FolderGlyph color={item.color} emoji={item.emoji} size={26} />
      ) : (
        <span className="grid size-[26px] shrink-0 place-items-center text-[15px] leading-none" aria-hidden>
          {item.emoji || <FileText size={15} className="text-fg-subtle" />}
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className={cn('block truncate text-[14px]', item.on ? 'font-medium text-fg' : 'text-fg-subtle line-through')}>{item.title}</span>
        {item.detail && <span className="block truncate text-[12.5px] text-fg-subtle">{item.detail}</span>}
      </span>
    </button>
  );
}
