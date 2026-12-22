import { forwardRef, type ButtonHTMLAttributes } from 'react';
import type { LucideIcon } from 'lucide-react';
import { Download, Ellipsis, ListTree, MessageCircle, NotebookPen, Share } from 'lucide-react';
import { Menu } from '@/components/ui';
import { cn } from '@/lib/utils';
import type { Doc } from '@/types';
import { useDocUI } from '../DocUIContext';
import { useHideOnScroll } from '../hooks/useHideOnScroll';
import { shareDoc } from '../lib/exporting';
import { useDocMenu } from './useDocMenu';
import { HOSTED } from '@/lib/hosted';

interface ToolProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon: LucideIcon;
  label: string;
  active?: boolean;
}

const Tool = forwardRef<HTMLButtonElement, ToolProps>(function Tool({ icon: Icon, label, active, className, ...rest }, ref) {
  return (
    <button
      ref={ref}
      type="button"
      className={cn(
        'flex min-w-0 flex-1 flex-col items-center justify-center gap-[3px] rounded-[16px] text-[11px] font-medium transition-[color,background-color,transform] active:scale-95 disabled:opacity-40',
        active ? 'bg-accent-soft text-accent-ink' : 'text-fg-muted hover:text-fg',
        className,
      )}
      {...rest}
    >
      <Icon size={21} strokeWidth={1.9} aria-hidden />
      <span className="truncate">{label}</span>
    </button>
  );
});

/** Phones and tablets: a floating glass toolbar that steps aside while you read. */
export function PhoneToolbar({ doc, hasToc }: { doc: Doc; hasToc: boolean }) {
  const ui = useDocUI();
  const more = useDocMenu(doc, 'phone');
  const hidden = useHideOnScroll(!ui.panel && !ui.sheet);

  return (
    <nav
      aria-label="Document actions"
      className={cn(
        'doc-chrome fixed inset-x-0 bottom-0 z-40 px-3 pb-[max(10px,var(--safe-bottom))] transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] lg:hidden',
        // Tucked away while reading, but back in view for anyone tabbing to it with a keyboard.
        hidden && 'translate-y-[calc(100%+12px)] focus-within:translate-y-0',
      )}
    >
      <div className="mx-auto flex h-[62px] max-w-[520px] items-stretch gap-0.5 rounded-[22px] border border-line bg-bg-elev/90 p-1 shadow-pop backdrop-blur-xl backdrop-saturate-150">
        <Tool icon={ListTree} label="Contents" disabled={!hasToc} onClick={() => ui.openSheet('contents')} />
        <Tool icon={MessageCircle} label="Ask" active={ui.panel === 'ask'} onClick={() => ui.openPanel('ask')} />
        <Tool icon={NotebookPen} label="Notes" active={ui.panel === 'notes'} onClick={() => ui.openPanel('notes')} />
        {HOSTED ? (
          <Tool icon={Download} label="Export" onClick={() => ui.openSheet('export')} />
        ) : (
          <Tool icon={Share} label="Share" onClick={() => void shareDoc(doc)} />
        )}
        <Menu items={more} title={doc.title}>
          <Tool icon={Ellipsis} label="More" />
        </Menu>
      </div>
    </nav>
  );
}
