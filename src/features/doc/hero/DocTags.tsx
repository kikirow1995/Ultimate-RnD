import { useRef, useState } from 'react';
import { Link } from 'wouter';
import { Check, Plus, X } from 'lucide-react';
import { paths } from '@/app/paths';
import { updateDoc } from '@/db/repo';
import { toast } from '@/stores/ui';
import { cn } from '@/lib/utils';
import type { Doc } from '@/types';
import { addTags, removeTag } from '../logic/tags';

const sameTags = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((t, i) => t === b[i]);

const chip =
  'relative inline-flex h-7 max-w-full items-center gap-1 rounded-full border border-line bg-surface/70 px-2.5 text-[12.5px] font-medium text-fg-muted transition-colors';
/** On touch screens the rows sit further apart and each chip can be tapped up to halfway to the next. */
const tappable = "pointer-coarse:after:absolute pointer-coarse:after:-inset-x-[3px] pointer-coarse:after:-inset-y-[8px] pointer-coarse:after:content-['']";

/** Tags as links to their tag page; "Edit tags" adds and removes them in place. */
export function DocTags({ doc }: { doc: Pick<Doc, 'id' | 'tags'> }) {
  const [editing, setEditing] = useState(false);
  const [input, setInput] = useState('');
  const field = useRef<HTMLInputElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  // What we just saved, shown (and built on) until the database catches up, so quick edits
  // (typing "a, b", holding Backspace) never work from stale tags.
  const [pending, setPending] = useState<string[] | null>(null);
  const stored = doc.tags ?? [];
  if (pending && sameTags(pending, stored)) setPending(null);
  const tags = pending ?? stored;

  const save = (next: string[]) => {
    setPending(next);
    updateDoc(doc.id, { tags: next }, { touch: false }).catch((err: unknown) => {
      console.error('[doc] tags failed', err);
      setPending(null);
      toast({ title: 'Couldn’t update the tags', description: 'Please try again.', tone: 'danger' });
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
  // Closing removes the field (and maybe the button that was pressed): hand focus back to "Edit tags".
  const close = (keep = true) => {
    if (keep) commit();
    else setInput('');
    setEditing(false);
    requestAnimationFrame(() => toggle.current?.focus());
  };

  return (
    <div className="flex flex-wrap items-center gap-1.5 pointer-coarse:gap-y-4" role="group" aria-label="Tags">
      {tags.map((t) =>
        editing ? (
          <span key={t} className={cn(chip, 'pr-1')}>
            <span className="truncate">#{t}</span>
            <button
              type="button"
              onClick={() => {
                // The chip (and this button) goes away: keep focus in the tag field.
                field.current?.focus();
                save(removeTag(tags, t));
              }}
              aria-label={`Remove tag ${t}`}
              // A bigger, invisible hit area than the 20px circle, for fingers.
              className="relative grid size-5 place-items-center rounded-full text-fg-subtle after:absolute after:-inset-1.5 hover:bg-surface-3 hover:text-fg"
            >
              <X size={12} strokeWidth={2.5} aria-hidden />
            </button>
          </span>
        ) : (
          <Link key={t} href={paths.tag(t)} className={cn(chip, tappable, 'hover:border-line-strong hover:text-fg')}>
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
                close(false);
              } else if (e.key === 'Backspace' && !input && tags.length) {
                save(tags.slice(0, -1));
              }
            }}
            placeholder={tags.length ? 'Add a tag' : 'Add tags, like energy'}
            aria-label="Add a tag"
            enterKeyHint="done"
            autoCapitalize="none"
            className="h-8 w-40 rounded-full border border-accent/50 bg-surface px-3 text-base text-fg outline-none placeholder:text-fg-faint focus:shadow-[0_0_0_3px_color-mix(in_oklab,var(--accent)_16%,transparent)] sm:h-7 sm:text-[13px]"
          />
          <button type="button" onClick={() => close()} className={cn(chip, tappable, 'border-transparent bg-accent-soft text-accent-ink')}>
            <Check size={13} strokeWidth={2.5} aria-hidden />
            Done
          </button>
        </>
      ) : (
        <button ref={toggle} type="button" onClick={open} className={cn(chip, tappable, 'border-dashed text-fg-subtle hover:border-line-strong hover:text-fg')}>
          <Plus size={13} strokeWidth={2.4} aria-hidden />
          {tags.length ? 'Edit tags' : 'Add tags'}
        </button>
      )}
    </div>
  );
}
