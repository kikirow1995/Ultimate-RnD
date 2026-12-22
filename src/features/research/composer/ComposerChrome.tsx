import { BookmarkPlus, Clock, Coins, MoreHorizontal, RefreshCw, RotateCcw, Save, Sparkles, Telescope, X } from 'lucide-react';
import type { ID } from '@/types';
import { Button, IconButton, Kbd, Menu, Skeleton } from '@/components/ui';
import { DocCover } from '@/components/Brand';
import { useDoc } from '@/db/hooks';
import { useDebounced } from '@/lib/hooks';
import { HOSTED } from '@/lib/hosted';
import { cn } from '@/lib/utils';
import { useScrolled } from '../ui/hooks';
import { FROSTED } from '../ui/surfaces';
import { MOD_KEY } from './TopicFields';

/** Sticky top bar: close, a title that appears on scroll, and a menu to keep or reset the settings. */
export function ComposerTopBar({
  title,
  onClose,
  onSaveTemplate,
  onSaveDefaults,
  onResetDefaults,
}: {
  title: string;
  onClose: () => void;
  onSaveTemplate?: () => void;
  onSaveDefaults: () => void;
  onResetDefaults: () => void;
}) {
  const scrolled = useScrolled(8);
  const showTitle = useScrolled(56);
  return (
    <header className={cn('sticky top-0 z-30 pt-safe transition-[background,box-shadow] duration-200', scrolled && `${FROSTED} hairline-b`)}>
      <div className="mx-auto flex h-14 max-w-[760px] items-center gap-2 px-2 sm:px-4">
        <IconButton icon={X} label="Close" onClick={onClose} />
        <p
          className={cn(
            'min-w-0 flex-1 truncate text-center text-[15px] font-semibold text-fg transition-[opacity,transform] duration-200',
            showTitle ? 'translate-y-0 opacity-100' : 'translate-y-1 opacity-0',
          )}
          aria-hidden={!showTitle}
        >
          {title}
        </p>
        <Menu
          title="These settings"
          items={[
            ...(onSaveTemplate ? [{ label: 'Save as template…', icon: BookmarkPlus, onSelect: onSaveTemplate }] : []),
            { label: 'Save as my defaults', icon: Save, onSelect: onSaveDefaults },
            { label: 'Reset to my defaults', icon: RotateCcw, onSelect: onResetDefaults },
          ]}
        >
          <IconButton icon={MoreHorizontal} label="More options" />
        </Menu>
      </div>
    </header>
  );
}

/** "Going deeper on <doc>" - shown when the composer will add to an existing document, or bring it up to date. */
export function DeepenBanner({ docId, update, onExit }: { docId: ID; update: boolean; onExit: () => void }) {
  const doc = useDoc(docId);
  return (
    <div className="mb-7 flex animate-fade-up items-center gap-3 rounded-[20px] border border-accent/25 bg-accent-soft/50 p-2.5 pr-2">
      {doc ? (
        <DocCover hue={doc.hue} seed={doc.title} emoji={doc.emoji} variant="thumb" className="size-12 shrink-0 rounded-[13px]" />
      ) : (
        <Skeleton className="size-12 shrink-0 rounded-[13px]" />
      )}
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1.5 text-[12px] font-semibold tracking-wide text-accent-ink uppercase">
          {update ? <RefreshCw size={13} aria-hidden /> : <Telescope size={13} aria-hidden />}
          {update ? 'Bringing up to date' : 'Going deeper on'}
        </p>
        <p className="truncate text-[15px] font-semibold text-fg">{doc ? doc.title : doc === null ? 'A document that no longer exists' : '…'}</p>
        <p className="text-[12.5px] text-fg-subtle">{update ? 'What has changed is rewritten.' : 'New sections are added to this document.'} The current version is kept in its history.</p>
      </div>
      <IconButton icon={X} label="Start a new document instead" size="sm" onClick={onExit} />
    </div>
  );
}

/** The sticky bottom bar: live estimate and the Start button. Safe-area aware. */
export function ActionBar({
  cost,
  time,
  label,
  starting,
  onStart,
}: {
  cost: string;
  time: string;
  label: string;
  starting: boolean;
  onStart: () => void;
}) {
  // The estimate changes with every step of a slider: read out once it settles.
  const spoken = useDebounced(HOSTED ? `Estimated time ${time}` : `Estimated cost ${cost}, estimated time ${time}`, 700);
  return (
    <div data-bottom-bar className="fixed inset-x-0 bottom-0 z-30 lg:left-[var(--sidebar-w)]">
      <div className="pointer-events-none h-8 bg-gradient-to-t from-bg/90 to-transparent" aria-hidden />
      <div className={cn(FROSTED, 'hairline-t pb-safe')}>
        <div className="mx-auto flex max-w-[760px] items-center gap-3 px-4 py-3 sm:px-6">
          <p className="sr-only" role="status">
            {spoken}
          </p>
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5 text-[16px] font-semibold whitespace-nowrap text-fg tabular">
              {HOSTED ? <Clock size={15} className="shrink-0 text-fg-subtle" aria-hidden /> : <Coins size={15} className="shrink-0 text-fg-subtle" aria-hidden />}
              <span className="sr-only">Estimated {HOSTED ? 'time' : 'cost'}: </span>
              {HOSTED ? time : cost}
            </p>
            <p className="mt-0.5 flex items-center gap-1.5 text-[12.5px] text-fg-subtle tabular">
              {HOSTED ? (
                <span className="truncate">Uses your Claude plan</span>
              ) : (
                <>
                  <Clock size={13} className="shrink-0" aria-hidden />
                  <span className="truncate">
                    <span className="sr-only">Estimated time: </span>
                    {time} · estimate<span className="hidden sm:inline">, billed to your Claude account</span>
                  </span>
                </>
              )}
            </p>
          </div>
          <Button variant="primary" size="lg" icon={Sparkles} loading={starting} onClick={onStart}>
            {/* The narrowest phones need the room for the estimate. */}
            <span className="min-[360px]:hidden">Start</span>
            <span className="hidden min-[360px]:inline">{label}</span>
          </Button>
          <span className="hidden items-center gap-1 text-[12px] text-fg-faint xl:flex" aria-hidden>
            <Kbd>{MOD_KEY}</Kbd>
            <Kbd>↵</Kbd>
          </span>
        </div>
      </div>
    </div>
  );
}
