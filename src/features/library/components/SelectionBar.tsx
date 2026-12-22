import type { ButtonHTMLAttributes } from 'react';
import { AnimatePresence, motion, useReducedMotionConfig } from 'motion/react';
import { FolderInput, MoreHorizontal, Sparkles, Star, StarOff, Tag, Trash2, X, type LucideIcon } from 'lucide-react';
import { Menu } from '@/components/ui';
import { useMediaQuery } from '@/lib/hooks';
import { cn } from '@/lib/utils';

function Action({
  icon: Icon,
  label,
  onClick,
  disabled,
  danger,
  ...rest
}: {
  icon: LucideIcon;
  label: string;
  onClick?: () => void;
  disabled?: boolean;
  danger?: boolean;
} & Pick<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-haspopup' | 'aria-expanded'>) {
  return (
    <button
      type="button"
      {...rest}
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'flex h-12 min-w-[58px] flex-col items-center justify-center gap-0.5 rounded-[14px] px-2 text-[10.5px] font-medium transition-colors disabled:opacity-35',
        'sm:h-10 sm:min-w-0 sm:flex-row sm:gap-2 sm:px-3.5 sm:text-[13.5px]',
        danger ? 'text-danger hover:bg-danger-soft' : 'text-fg hover:bg-surface-2',
      )}
    >
      <Icon size={18} strokeWidth={2} aria-hidden className="shrink-0" />
      <span>{label}</span>
    </button>
  );
}

/** Floating bar with bulk actions while items are selected. */
export function SelectionBar({
  open,
  count,
  docCount,
  allFavorite,
  onClose,
  onMove,
  onFavorite,
  onTag,
  onOrganize,
  onTrash,
  canOrganize,
}: {
  open: boolean;
  count: number;
  docCount: number;
  allFavorite: boolean;
  onClose: () => void;
  onMove: () => void;
  onFavorite: () => void;
  onTag: () => void;
  onOrganize: () => void;
  onTrash: () => void;
  canOrganize: boolean;
}) {
  const reduce = useReducedMotionConfig();
  // Phones have room for four actions: Favourite and Tag share a "More" menu when Organise is there too.
  const compact = !useMediaQuery('(min-width: 640px)') && canOrganize;
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={reduce ? { opacity: 0 } : { opacity: 0, y: 24, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={reduce ? { opacity: 0 } : { opacity: 0, y: 24, scale: 0.98 }}
          transition={{ type: 'spring', damping: 30, stiffness: 420 }}
          data-bottom-bar
          className="pointer-events-none fixed inset-x-0 bottom-[calc(var(--tabbar-h)+var(--safe-bottom)+12px)] z-50 flex justify-center px-3 lg:bottom-6 lg:left-[var(--sidebar-w)]"
        >
          <div
            role="toolbar"
            aria-label="Selected items"
            className="glass pointer-events-auto flex max-w-full items-center gap-0.5 rounded-[22px] border border-line-strong p-1.5 shadow-pop"
          >
            <button
              type="button"
              onClick={onClose}
              aria-label="Clear selection"
              className="grid size-10 shrink-0 place-items-center rounded-full text-fg-muted hover:bg-surface-2 hover:text-fg"
            >
              <X size={18} />
            </button>
            {/* Phones stack the count over its label, like the action buttons beside it. */}
            <div
              className="flex min-w-[50px] flex-col items-center justify-center gap-1 pr-1 leading-none sm:min-w-[92px] sm:flex-row sm:justify-start sm:gap-1 sm:pr-3 sm:pl-0.5"
              aria-live="polite"
            >
              <span className="text-[16px] font-semibold text-fg tabular sm:text-[13.5px]">{count}</span>
              <span className="text-[10.5px] font-medium text-fg-muted sm:text-[13.5px]">selected</span>
            </div>
            <div className="mx-0.5 h-7 w-px shrink-0 bg-line-strong" aria-hidden />
            <Action icon={FolderInput} label="Move" onClick={onMove} disabled={!count} />
            {compact ? (
              <Menu
                title="Selected documents"
                items={[
                  { label: allFavorite ? 'Remove from Favourites' : 'Add to Favourites', icon: allFavorite ? StarOff : Star, onSelect: onFavorite, disabled: !docCount },
                  { label: 'Add tag…', icon: Tag, onSelect: onTag, disabled: !docCount },
                ]}
              >
                <Action icon={MoreHorizontal} label="More" disabled={!count} />
              </Menu>
            ) : (
              <>
                <Action
                  icon={allFavorite ? StarOff : Star}
                  label={allFavorite ? 'Unstar' : 'Favourite'}
                  onClick={onFavorite}
                  disabled={!docCount}
                />
                <Action icon={Tag} label="Tag" onClick={onTag} disabled={!docCount} />
              </>
            )}
            {canOrganize && <Action icon={Sparkles} label="Organise" onClick={onOrganize} disabled={count < 2} />}
            <Action icon={Trash2} label="Bin" onClick={onTrash} disabled={!count} danger />
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
