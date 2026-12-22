/**
 * Small drawings of browser controls for the install guide: the Safari toolbar and share
 * sheet, Chrome's menu, the desktop address bar and the Mac menu bar. Pure CSS + Lucide.
 */
import type { ReactNode } from 'react';
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Copy,
  Ellipsis,
  EllipsisVertical,
  Lock,
  Menu as MenuIcon,
  MonitorDown,
  RotateCw,
  Share,
  SquarePlus,
  Star,
  type LucideIcon,
} from 'lucide-react';
import { Logo } from '@/components/Brand';
import { cn } from '@/lib/utils';

/** The address people will see in their own browser bar. */
const HOST = (typeof location !== 'undefined' && location.hostname.replace(/^www\./, '')) || 'ultimate-rnd';

/** A screen-like panel the drawings sit in. */
export function ArtFrame({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn('overflow-hidden rounded-[18px] border border-line bg-surface-2 select-none', className)} aria-hidden>
      {children}
    </div>
  );
}

/** A ring that spreads from a control and fades: "tap here". */
const PULSE =
  "relative after:pointer-events-none after:absolute after:inset-0 after:rounded-full after:border-2 after:border-accent after:opacity-0 after:content-[''] motion-safe:after:animate-pulse-ring";

/** A control to tap, with the pulsing ring. */
function Target({ icon: Icon, size = 18, className }: { icon: LucideIcon; size?: number; className?: string }) {
  return (
    <span className={cn('grid size-9 place-items-center rounded-full bg-accent text-on-accent', PULSE, className)}>
      <Icon size={size} strokeWidth={2.2} />
    </span>
  );
}

function Plain({ icon: Icon, size = 18, dim }: { icon: LucideIcon; size?: number; dim?: boolean }) {
  return (
    <span className={cn('grid size-9 place-items-center', dim ? 'text-fg-faint' : 'text-accent-ink')}>
      <Icon size={size} strokeWidth={2} />
    </span>
  );
}

/** iOS 18-style Safari bottom toolbar with the Share button highlighted. */
export function SafariToolbar() {
  return (
    <ArtFrame>
      <div className="mx-3 mt-3 flex h-9 items-center justify-center gap-1.5 rounded-xl bg-surface text-[12.5px] text-fg-muted shadow-[0_1px_0_var(--line)]">
        <Lock size={11} className="text-fg-subtle" />
        {HOST}
      </div>
      <div className="mt-2 flex items-center justify-around px-2 pb-2.5">
        <Plain icon={ChevronLeft} dim />
        <Plain icon={ChevronRight} dim />
        <Target icon={Share} />
        <Plain icon={BookOpen} />
        <Plain icon={Copy} />
      </div>
    </ArtFrame>
  );
}

/** iOS 26 Safari: compact bar with the ⋯ button highlighted. */
export function SafariCompactBar() {
  return (
    <ArtFrame className="px-3 py-3">
      <div className="flex items-center gap-2">
        <Plain icon={ChevronLeft} />
        <div className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-full bg-surface px-3.5 text-[12.5px] text-fg-muted shadow-[0_1px_0_var(--line)]">
          <span className="text-[11px] font-semibold text-fg-subtle">aA</span>
          <span className="min-w-0 flex-1 truncate text-center">{HOST}</span>
          <RotateCw size={12} className="text-fg-subtle" />
        </div>
        <Target icon={Ellipsis} />
      </div>
    </ArtFrame>
  );
}

function MenuRow({ icon: Icon, label, active }: { icon: LucideIcon; label: string; active?: boolean }) {
  return (
    <div
      className={cn(
        'flex h-10 items-center justify-between gap-3 px-3.5 text-[13.5px]',
        active ? 'bg-accent-soft font-semibold text-fg ring-2 ring-accent ring-inset' : 'text-fg-muted',
      )}
    >
      <span className="truncate">{label}</span>
      <Icon size={17} strokeWidth={2} className={active ? 'text-accent-ink' : 'text-fg-subtle'} />
    </div>
  );
}

/** The share sheet's list with "Add to Home Screen" highlighted. */
export function ShareSheetRows() {
  return (
    <ArtFrame className="p-2.5">
      <div className="divide-y divide-line overflow-hidden rounded-xl bg-surface">
        <MenuRow icon={Copy} label="Copy" />
        <MenuRow icon={Star} label="Add to Favourites" />
        <MenuRow icon={SquarePlus} label="Add to Home Screen" active />
      </div>
    </ArtFrame>
  );
}

/** The "Add to Home Screen" confirmation with Add highlighted. */
export function AddConfirm({ webAppToggle }: { webAppToggle?: boolean }) {
  return (
    <ArtFrame>
      <div className="flex items-center justify-between border-b border-line bg-surface px-3.5 py-2 text-[13px]">
        <span className="text-accent-ink">Cancel</span>
        <span className="font-semibold text-fg">Add to Home Screen</span>
        <span className={cn('rounded-full bg-accent px-2.5 py-1 font-semibold text-on-accent', PULSE)}>Add</span>
      </div>
      <div className="flex items-center gap-3 px-3.5 py-3">
        <Logo size={40} />
        <div className="min-w-0 flex-1">
          <div className="text-[13.5px] font-medium text-fg">Ultimate R&amp;D</div>
          <div className="truncate text-[12px] text-fg-subtle">{HOST}</div>
        </div>
      </div>
      {webAppToggle && (
        <div className="flex items-center justify-between border-t border-line px-3.5 py-2.5 text-[13px] text-fg-muted">
          Open as Web App
          <span className="relative h-[22px] w-[38px] rounded-full bg-success">
            <span className="absolute top-[2px] right-[2px] size-[18px] rounded-full bg-white shadow" />
          </span>
        </div>
      )}
    </ArtFrame>
  );
}

/** Chrome-style top bar: address pill and a highlighted control on the right. */
export function BrowserBar({ highlight, desktop }: { highlight: 'menu' | 'install' | 'share' | 'samsung-menu'; desktop?: boolean }) {
  return (
    <ArtFrame className="px-2.5 py-2.5">
      <div className="flex items-center gap-1.5">
        {desktop && (
          <span className="mr-1 flex gap-1.5 pl-1" aria-hidden>
            <span className="size-2.5 rounded-full bg-[#ff5f57]" />
            <span className="size-2.5 rounded-full bg-[#febc2e]" />
            <span className="size-2.5 rounded-full bg-[#28c840]" />
          </span>
        )}
        <div className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-full bg-surface px-3 text-[12.5px] text-fg-muted shadow-[0_1px_0_var(--line)]">
          <Lock size={11} className="shrink-0 text-fg-subtle" />
          <span className="min-w-0 flex-1 truncate">{HOST}</span>
          {highlight === 'install' ? <Target icon={MonitorDown} size={15} className="-mr-2 size-7" /> : desktop && <MonitorDown size={14} className="text-fg-subtle" />}
          {highlight === 'share' && <Target icon={Share} size={15} className="-mr-2 size-7" />}
        </div>
        {highlight === 'menu' ? <Target icon={EllipsisVertical} /> : highlight === 'samsung-menu' ? <Target icon={MenuIcon} /> : <Plain icon={EllipsisVertical} dim />}
      </div>
    </ArtFrame>
  );
}

/** A browser menu with one item highlighted. */
export function BrowserMenu({ items, active }: { items: string[]; active: string }) {
  return (
    <ArtFrame className="p-2.5">
      <div className="ml-auto w-full max-w-[280px] divide-y divide-line overflow-hidden rounded-xl bg-surface shadow-pop">
        {items.map((label) => (
          <MenuRow key={label} icon={label === active ? SquarePlus : ChevronRight} label={label} active={label === active} />
        ))}
      </div>
    </ArtFrame>
  );
}

/** The Mac menu bar with Safari's File menu open on "Add to Dock…". */
export function MacFileMenu() {
  return (
    <ArtFrame>
      <div className="flex h-7 items-center gap-4 bg-surface px-3 text-[12px] text-fg-muted">
        <span className="font-semibold text-fg">Safari</span>
        <span className="rounded bg-accent-soft px-1.5 font-semibold text-fg">File</span>
        <span>Edit</span>
        <span>View</span>
      </div>
      <div className="px-3 pb-3">
        <div className="ml-[52px] w-[190px] divide-y divide-line overflow-hidden rounded-lg bg-surface shadow-pop">
          <div className="px-3 py-1.5 text-[12.5px] text-fg-muted">New Window</div>
          <div className="px-3 py-1.5 text-[12.5px] font-semibold text-fg ring-2 ring-accent ring-inset">Add to Dock…</div>
          <div className="px-3 py-1.5 text-[12.5px] text-fg-muted">Share</div>
        </div>
      </div>
    </ArtFrame>
  );
}
