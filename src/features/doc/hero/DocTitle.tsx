import { useLayoutEffect, useRef, useState } from 'react';
import { updateDoc } from '@/db/repo';
import { toast } from '@/stores/ui';
import { cn } from '@/lib/utils';
import type { Doc } from '@/types';

const TYPE = 'font-display text-[31px] leading-[1.08] font-medium tracking-[-0.022em] text-fg sm:text-[40px] lg:text-[44px]';

/** The title in the display face. Click (or press Enter on it) to rename in place. */
export function DocTitle({ doc }: { doc: Pick<Doc, 'id' | 'title'> }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(doc.title);
  const area = useRef<HTMLTextAreaElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const done = useRef(false);

  useLayoutEffect(() => {
    const el = area.current;
    if (!editing || !el) return;
    el.style.height = '0px';
    el.style.height = `${el.scrollHeight}px`;
  }, [editing, value]);

  const start = () => {
    done.current = false;
    setValue(doc.title);
    setEditing(true);
    requestAnimationFrame(() => {
      area.current?.focus();
      area.current?.select();
    });
  };

  /** `refocus`: finished from the keyboard (Enter or Escape), so focus goes back to the title. */
  const finish = (save: boolean, refocus = false) => {
    if (done.current) return;
    done.current = true;
    setEditing(false);
    if (refocus) requestAnimationFrame(() => button.current?.focus());
    const next = value.replace(/\s+/g, ' ').trim();
    if (!save || !next || next === doc.title) return;
    updateDoc(doc.id, { title: next }).catch((err: unknown) => {
      console.error('[doc] rename failed', err);
      toast({ title: 'Couldn’t rename the document', description: 'Please try again.', tone: 'danger' });
    });
  };

  if (editing) {
    return (
      <textarea
        ref={area}
        value={value}
        rows={1}
        aria-label="Document title"
        enterKeyHint="done"
        onChange={(e) => setValue(e.target.value.replace(/\n/g, ' '))}
        onBlur={() => finish(true)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            finish(true, true);
          } else if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            finish(false, true);
          }
        }}
        className={cn(
          TYPE,
          '-mx-2 -my-1 block w-[calc(100%+1rem)] resize-none overflow-hidden rounded-xl bg-surface-2/70 px-2 py-1 text-balance ring-2 ring-accent/45 outline-none',
        )}
      />
    );
  }

  return (
    <h1 id="doc-title" className={cn(TYPE, 'text-balance')}>
      <button
        ref={button}
        type="button"
        onClick={start}
        title="Rename"
        className="-mx-2 -my-1 cursor-text rounded-xl px-2 py-1 text-left transition-colors hover:bg-surface-2/60 focus-visible:bg-surface-2/60"
      >
        {doc.title}
      </button>
    </h1>
  );
}
