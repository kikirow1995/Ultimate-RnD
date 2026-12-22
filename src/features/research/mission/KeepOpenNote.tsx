import { useState } from 'react';
import { Smartphone, X } from 'lucide-react';
import { IconButton } from '@/components/ui';
import { HOSTED } from '@/lib/hosted';
import { useMediaQuery } from '@/lib/hooks';

const KEY = 'urnd-keep-open-note';

function wasDismissed(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * Research runs inside the app, and phones pause an app that isn't on screen. Said while a run
 * works, on phones and tablets, until the person has seen it and closes it.
 */
export function KeepOpenNote() {
  const touch = useMediaQuery('(pointer: coarse)') || HOSTED;
  const [hidden, setHidden] = useState(wasDismissed);
  if (!touch || hidden) return null;
  const dismiss = () => {
    setHidden(true);
    try {
      localStorage.setItem(KEY, '1');
    } catch {
      /* storage blocked: it comes back with the next run */
    }
  };
  return (
    <div className="mt-4 flex items-start gap-2.5 rounded-[14px] bg-surface-2/70 py-1.5 pr-1 pl-3 ring-1 ring-line">
      <Smartphone size={16} className="mt-2 shrink-0 text-fg-subtle" aria-hidden />
      <p className="min-w-0 flex-1 py-1.5 text-[13px] leading-snug text-fg-muted">
        {HOSTED
          ? 'Keep this page open until it finishes. If you leave, finished agents’ work is kept, and Resume carries on from there.'
          : 'Keep Ultimate R&D open until this finishes. If you switch apps it pauses, and picks up when you return.'}
      </p>
      <IconButton icon={X} label="Got it" size="sm" onClick={dismiss} />
    </div>
  );
}
