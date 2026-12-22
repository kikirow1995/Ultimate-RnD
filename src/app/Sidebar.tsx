import { lazy, Suspense, type ReactNode } from 'react';
import { Link, useLocation } from 'wouter';
import {
  Activity,
  FolderPlus,
  House,
  LibraryBig,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings2,
  Sparkles,
  Star,
  Trash2,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { IconButton, Kbd } from '@/components/ui';
import { Logo, Wordmark } from '@/components/Brand';
import { useUI } from '@/stores/ui';
import { useActiveJobs } from '@/db/hooks';
import { ROOT_ID } from '@/types';
import { paths } from './paths';
import { isActivePath, type NavKey } from './nav';
import { ErrorBoundary } from './ErrorBoundary';

const SidebarFolderTree = lazy(() => import('@/features/library/SidebarFolderTree').then((m) => ({ default: m.SidebarFolderTree })));
const SidebarJobs = lazy(() => import('@/features/research/SidebarJobs').then((m) => ({ default: m.SidebarJobs })));
const newTopLevelFolder = () => void import('@/features/library/sheets').then((m) => m.openFolderEditor({ parentId: ROOT_ID }));

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

function NavItem({
  href,
  icon: Icon,
  label,
  navKey,
  collapsed,
  trailing,
}: {
  href: string;
  icon: LucideIcon;
  label: string;
  navKey: NavKey;
  collapsed: boolean;
  trailing?: ReactNode;
}) {
  const [location] = useLocation();
  const active = isActivePath(navKey, location);
  return (
    <Link
      href={href}
      title={collapsed ? label : undefined}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'group relative flex h-9 items-center gap-3 rounded-[10px] text-[14px] font-medium transition-colors',
        collapsed ? 'justify-center px-0' : 'px-2.5',
        active ? 'bg-surface-2 text-fg' : 'text-fg-muted hover:bg-surface-2/60 hover:text-fg',
      )}
    >
      {active && <span className="absolute top-2 bottom-2 -left-3 w-[3px] rounded-r-full bg-accent" aria-hidden />}
      <Icon size={18} strokeWidth={active ? 2.2 : 1.9} className={cn('shrink-0', active ? 'text-accent-ink' : 'text-fg-subtle group-hover:text-fg-muted')} />
      {!collapsed && <span className="min-w-0 flex-1 truncate">{label}</span>}
      {!collapsed && trailing}
    </Link>
  );
}

/** Desktop navigation rail (≥1024px). Phones use the bottom TabBar instead. */
export function Sidebar() {
  const collapsed = useUI((s) => s.sidebarCollapsed);
  const setCollapsed = useUI((s) => s.setSidebarCollapsed);
  const setPaletteOpen = useUI((s) => s.setPaletteOpen);
  const activeJobs = useActiveJobs();
  const running = activeJobs?.filter((j) => j.status !== 'interrupted').length ?? 0;

  return (
    <aside
      className="fixed inset-y-0 left-0 z-30 hidden w-[var(--sidebar-w)] flex-col border-r border-line bg-bg-elev/85 backdrop-blur-xl transition-[width] duration-200 lg:flex"
      aria-label="Sidebar"
    >
      <div className={cn('flex h-16 shrink-0 items-center', collapsed ? 'justify-center px-2' : 'justify-between pr-2 pl-4')}>
        {collapsed ? (
          <button type="button" onClick={() => setCollapsed(false)} aria-label="Expand sidebar" className="rounded-[10px]">
            <Logo size={32} />
          </button>
        ) : (
          <>
            <Link href={paths.home} aria-label="Home">
              <Wordmark />
            </Link>
            <IconButton icon={PanelLeftClose} label="Collapse sidebar" size="sm" onClick={() => setCollapsed(true)} />
          </>
        )}
      </div>

      <div className={cn('flex flex-col gap-2 pb-3', collapsed ? 'px-2' : 'px-3')}>
        <Link
          href={paths.newResearch}
          title={collapsed ? 'New research' : undefined}
          className={cn(
            'bg-accent-gradient flex h-10 items-center gap-2 rounded-xl text-[14px] font-semibold text-on-accent shadow-glow transition-transform active:scale-[0.98]',
            collapsed ? 'justify-center' : 'px-3',
          )}
        >
          <Sparkles size={17} strokeWidth={2.2} aria-hidden />
          {!collapsed && <span className="flex-1">New research</span>}
          {!collapsed && <Kbd className="border-white/25 bg-white/15 text-on-accent/90">N</Kbd>}
        </Link>
        <button
          type="button"
          onClick={() => setPaletteOpen(true)}
          title={collapsed ? 'Search' : undefined}
          className={cn(
            'flex h-9 items-center gap-2.5 rounded-[10px] border border-line bg-surface/70 text-[13.5px] text-fg-subtle transition-colors hover:border-line-strong hover:text-fg-muted',
            collapsed ? 'justify-center' : 'px-2.5',
          )}
        >
          <Search size={16} aria-hidden />
          {!collapsed && <span className="flex-1 text-left">Search…</span>}
          {!collapsed && <Kbd>{isMac ? '⌘K' : 'Ctrl K'}</Kbd>}
        </button>
      </div>

      <nav aria-label="Main" className={cn('flex flex-col gap-0.5', collapsed ? 'px-2' : 'px-3')}>
        <NavItem href={paths.home} icon={House} label="Home" navKey="home" collapsed={collapsed} />
        <NavItem href={paths.library()} icon={LibraryBig} label="Library" navKey="library" collapsed={collapsed} />
        <NavItem
          href={paths.activity}
          icon={Activity}
          label="Activity"
          navKey="activity"
          collapsed={collapsed}
          trailing={
            running > 0 ? (
              <>
                <span className="flex items-center gap-1.5 rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-semibold text-accent-ink tabular" aria-hidden>
                  <span className="size-1.5 animate-pulse rounded-full bg-accent" />
                  {running}
                </span>
                <span className="sr-only">, {running} running</span>
              </>
            ) : null
          }
        />
        <NavItem href={paths.favorites} icon={Star} label="Favourites" navKey="favorites" collapsed={collapsed} />
        <NavItem href={paths.trash} icon={Trash2} label="Bin" navKey="trash" collapsed={collapsed} />
      </nav>

      <div className="relative mt-4 flex min-h-0 flex-1 flex-col">
        {!collapsed && (
          <div className="mb-1 flex h-7 shrink-0 items-center justify-between pr-3 pl-[22px]">
            <span className="text-[11px] font-semibold tracking-[0.08em] text-fg-subtle uppercase">Folders</span>
            <IconButton icon={FolderPlus} label="New folder" size="xs" onClick={newTopLevelFolder} />
          </div>
        )}
        <div className={cn('min-h-0 flex-1 overflow-y-auto overscroll-contain pb-3', collapsed ? 'px-2' : 'px-3')}>
          <ErrorBoundary inline>
            <Suspense fallback={null}>
              <SidebarFolderTree collapsed={collapsed} />
            </Suspense>
          </ErrorBoundary>
        </div>
      </div>

      <ErrorBoundary inline>
        <Suspense fallback={null}>
          <SidebarJobs collapsed={collapsed} />
        </Suspense>
      </ErrorBoundary>

      <div className={cn('hairline-t flex shrink-0 flex-col gap-0.5 py-3', collapsed ? 'px-2' : 'px-3')}>
        <NavItem href={paths.settings()} icon={Settings2} label="Settings" navKey="settings" collapsed={collapsed} />
        {collapsed && (
          <button
            type="button"
            onClick={() => setCollapsed(false)}
            aria-label="Expand sidebar"
            className="flex h-9 items-center justify-center rounded-[10px] text-fg-subtle hover:bg-surface-2/60 hover:text-fg"
          >
            <PanelLeftOpen size={18} />
          </button>
        )}
      </div>
    </aside>
  );
}
