import { MoreHorizontal, Pencil, Trash2 } from 'lucide-react';
import type { SavedTemplate } from '@/types';
import { Menu } from '@/components/ui';
import { deleteTemplate, renameTemplate } from '@/lib/savedTemplates';
import { getTemplate } from '@/lib/templates';
import { cn } from '@/lib/utils';
import { useSettings } from '@/stores/settings';
import { promptDialog, toast } from '@/stores/ui';
import { matchesTemplate, type ComposerState } from '../lib/request';
import { templateSummary } from '../lib/summary';
import { SectionHeading, optionCard } from './parts';

const rename = async (t: SavedTemplate) => {
  const name = (await promptDialog({ title: 'Rename template', label: 'Name', initialValue: t.name }))?.trim().slice(0, 60);
  if (name && !renameTemplate(t.id, name)) toast({ title: `There is already a template called “${name}”`, tone: 'warning' });
};

const remove = (t: SavedTemplate) => {
  const undo = deleteTemplate(t.id);
  toast({ title: `Deleted “${t.name}”`, action: { label: 'Undo', onClick: undo } });
};

/** "Your templates": set-ups saved from here. One tap fills in everything but the topic. */
export function SavedTemplates({ state, onUse }: { state: ComposerState; onUse: (t: SavedTemplate) => void }) {
  const templates = useSettings((s) => s.templates);
  if (!templates.length) return null;
  return (
    <section className="animate-fade-up" style={{ animationDelay: '45ms' }}>
      <SectionHeading id="saved-heading" title="Your templates" hint="Fills in everything below. You only add the topic." />
      <ul
        aria-labelledby="saved-heading"
        className="-mx-4 flex snap-x scroll-px-4 gap-2.5 overflow-x-auto px-4 pt-1 pb-2 scrollbar-none sm:-mx-6 sm:scroll-px-6 sm:px-6 lg:mx-0 lg:grid lg:grid-cols-2 lg:overflow-visible lg:px-0"
      >
        {templates.map((t) => {
          const on = matchesTemplate(state, t);
          return (
            <li key={t.id} className={cn(optionCard(on), 'flex w-[276px] shrink-0 snap-start items-center lg:w-auto')}>
              <button type="button" aria-pressed={on} onClick={() => onUse(t)} className="flex min-w-0 flex-1 items-center gap-3 rounded-[18px] py-3 pl-3.5 text-left">
                <span className="text-[22px] leading-none" aria-hidden>
                  {getTemplate(t.templateId).emoji}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-semibold text-fg">{t.name}</span>
                  <span className="mt-0.5 block truncate text-[12px] text-fg-subtle tabular">{templateSummary(t)}</span>
                </span>
              </button>
              <Menu
                title={t.name}
                items={[
                  { label: 'Rename…', icon: Pencil, onSelect: () => void rename(t) },
                  { label: 'Delete', icon: Trash2, danger: true, onSelect: () => remove(t) },
                ]}
              >
                <button
                  type="button"
                  aria-label={`Options for “${t.name}”`}
                  className="mr-1.5 grid size-10 shrink-0 place-items-center rounded-xl text-fg-subtle transition-colors hover:bg-surface-2 hover:text-fg"
                >
                  <MoreHorizontal size={17} aria-hidden />
                </button>
              </Menu>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
