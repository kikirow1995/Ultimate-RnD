import { useRef, useState } from 'react';
import { Link } from 'wouter';
import { Check, Plus, X } from 'lucide-react';
import { paths } from '@/app/paths';
import { updateDoc } from '@/db/repo';
import { toast } from '@/stores/ui';
import { cn } from '@/lib/utils';
import type { Doc } from '@/types';
import { addTags, removeTag } from '../logic/tags';

const chip =
  'inline-flex h-7 max-w-full items-center gap-1 rounded-full border border-line bg-surface/70 px-2.5 text-[12.5px] font-medium text-fg-muted transition-colors';

/** Tags as links to their tag page; "Edit tags" adds and removes them in place. */
export function DocTags({ doc }: { doc: Pick<Doc, 'id' | 'tags'> }) {
  const [editing, setEditing] = useState(false);
  const [input, setInput] = useState('');
  const field = useRef<HTMLInputElement>(null);
  const tags = doc.tags ?? [];

  const save = (next: string[]) => {
    updateDoc(doc.id, { tags: next }, { touch: false }).catch((err: unknown) => {
      console.error('[doc] tags failed', err);
      toast({ title: "Couldn't update the tags", description: 'Please try again.', tone: 'danger' });
    });
  };
  const commit = () => {
    if (!input.trim()) return;
    const next = addTags(tags, input);
    setInput('');
    if (next.length !== tags.length) save(next);
  };
  const open = () => {
    setEditing(true);
    requestAnimationFrame(() => field.current?.focus());
  };
  const close = () => {
    commit();
    setEditing(false);
  };

  return (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Tags">
      {tags.map((t) =>
        editing ? (
          <span key={t} className={cn(chip, 'pr-1')}>
            <span className="truncate">#{t}</span>
            <button
              type="button"
              onClick={() => save(removeTag(tags, t))}
              aria-label={`Remove tag ${t}`}
              className="grid size-5 place-items-center rounded-full text-fg-subtle hover:bg-surface-3 hover:text-fg"
            >
              <X size={12} strokeWidth={2.5} aria-hidden />
            </button>
          </span>
        ) : (
          <Link key={t} href={paths.tag(t)} className={cn(chip, 'hover:border-line-strong hover:text-fg')}>
            <span className="truncate">
              <span className="text-fg-faint">#</span>
              {t}
            </span>
          </Link>
        ),
      )}
      {editing ? (
        <>
          <input
            ref={field}
            value={input}
            onChange={(e) => {
              const v = e.target.value;
              if (v.includes(',')) {
                setInput('');
                const next = addTags(tags, v);
                if (next.length !== tags.length) save(next);
              } else setInput(v);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                if (input.trim()) commit();
                else close();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                setInput('');
                setEditing(false);
              } else if (e.key === 'Backspace' && !input && tags.length) {
                save(tags.slice(0, -1));
              }
            }}
            placeholder={tags.length ? 'Add a tag' : 'Add tags, e.g. energy'}
            aria-label="Add a tag"
            enterKeyHint="done"
            autoCapitalize="none"
            className="h-8 w-40 rounded-full border border-accent/50 bg-surface px-3 text-base text-fg outline-none placeholder:text-fg-faint focus:shadow-[0_0_0_3px_color-mix(in_oklab,var(--accent)_16%,transparent)] sm:h-7 sm:text-[13px]"
          />
          <button type="button" onClick={close} className={cn(chip, 'border-transparent bg-accent-soft text-accent-ink')}>
            <Check size={13} strokeWidth={2.5} aria-hidden />
            Done
          </button>
        </>
      ) : (
        <button type="button" onClick={open} className={cn(chip, 'border-dashed text-fg-subtle hover:border-line-strong hover:text-fg')}>
          <Plus size={13} strokeWidth={2.4} aria-hidden />
          {tags.length ? 'Edit tags' : 'Add tags'}
        </button>
      )}
    </div>
  );
}
