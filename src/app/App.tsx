import { lazy, Suspense, useEffect, useRef, type ReactNode } from 'react';
import { MotionConfig } from 'motion/react';
import { Redirect, Route, Router, Switch, useLocation } from 'wouter';
import { useShallow } from 'zustand/react/shallow';
import { ConfirmHost, PromptHost, Skeleton, Toaster } from '@/components/ui';
import { useSettings, resolvedTheme } from '@/stores/settings';
import { useUI } from '@/stores/ui';
import { useHotkeys } from '@/lib/hooks';
import { HOSTED } from '@/lib/hosted';
import { focusInDialog } from '@/lib/utils';
import { useDoc, useFolder, useJob, useUnseenFinishedJobs } from '@/db/hooks';
import { OpeningScreen } from '@/hosted/OpeningScreen';
import { useSync } from '@/hosted/syncState';
import { setAppBadge } from '@/pwa/system';
import { ErrorBoundary } from './ErrorBoundary';
import { useAppLocation } from './location';
import { NotFoundPage } from './NotFoundPage';
import { Sidebar } from './Sidebar';
import { StorageNotice } from './StorageNotice';
import { TabBar } from './TabBar';
import { hidesTabBar, isChromeless } from './nav';
import { decodeParam, go, paths, type SettingsSection } from './paths';
import { documentTitle, routeItem } from './title';
/*
 * Every screen and global host loads on demand: the service worker precaches the chunks,
 * and a failure in one feature module cannot take down the rest of the app.
 */
const HomePage = lazy(() => import('@/features/home/HomePage').then((m) => ({ default: m.HomePage })));
const LibraryPage = lazy(() => import('@/features/library/LibraryPage').then((m) => ({ default: m.LibraryPage })));
const LibraryHost = lazy(() => import('@/features/library/LibraryHost').then((m) => ({ default: m.LibraryHost })));
const CommandPalette = lazy(() => import('@/features/search/CommandPalette').then((m) => ({ default: m.CommandPalette })));
// (Inside Claude there is no service worker, and nothing to install.)
const PwaHost = import.meta.env.MODE === 'claude'
  ? lazy(() => import('@/hosted/HostedHost').then((m) => ({ default: m.HostedHost })))
  : lazy(() => import('@/pwa/PwaHost').then((m) => ({ default: m.PwaHost })));
const DocPage = lazy(() => import('@/features/doc/DocPage').then((m) => ({ default: m.DocPage })));
const NewResearchPage = lazy(() => import('@/features/research/NewResearchPage').then((m) => ({ default: m.NewResearchPage })));
const MissionControlPage = lazy(() => import('@/features/research/MissionControlPage').then((m) => ({ default: m.MissionControlPage })));
const ActivityPage = lazy(() => import('@/features/research/ActivityPage').then((m) => ({ default: m.ActivityPage })));
const SearchPage = lazy(() => import('@/features/search/SearchPage').then((m) => ({ default: m.SearchPage })));
const SettingsPage = lazy(() => import('@/features/settings/SettingsPage').then((m) => ({ default: m.SettingsPage })));
const WelcomePage = lazy(() => import('@/features/onboarding/WelcomePage').then((m) => ({ default: m.WelcomePage })));
const TrashPage = lazy(() => import('@/features/library/TrashPage').then((m) => ({ default: m.TrashPage })));
const TagPage = lazy(() => import('@/features/library/TagPage').then((m) => ({ default: m.TagPage })));
const FavoritesPage = lazy(() => import('@/features/library/FavoritesPage').then((m) => ({ default: m.FavoritesPage })));

/** Mirror appearance settings onto <html> data attributes (read by CSS). */
function useDocumentAppearance(location: string) {
  const s = useSettings(
    useShallow((st) => ({
      theme: st.theme,
      accent: st.accent,
      reduceMotion: st.reduceMotion,
      readingSize: st.readingSize,
      readingFont: st.readingFont,
    })),
  );
  const sidebarCollapsed = useUI((st) => st.sidebarCollapsed);

  useEffect(() => {
    const html = document.documentElement;
    const apply = () => {
      const t = resolvedTheme(s.theme);
      html.dataset.theme = t;
      html.style.colorScheme = t;
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t === 'light' ? '#f6f5f1' : '#0a0b0e');
    };
    apply();
    html.dataset.accent = s.accent;
    html.dataset.reduceMotion = String(s.reduceMotion);
    html.dataset.readingSize = s.readingSize;
    html.dataset.readingFont = s.readingFont;
    if (s.theme !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [s.theme, s.accent, s.reduceMotion, s.readingSize, s.readingFont]);

  useEffect(() => {
    const html = document.documentElement;
    html.dataset.sidebar = isChromeless(location) ? 'hidden' : sidebarCollapsed ? 'collapsed' : 'open';
    html.dataset.tabbar = isChromeless(location) || hidesTabBar(location) ? 'hidden' : 'visible';
  }, [location, sidebarCollapsed]);
}

/** Scroll to top on forward navigation; restore the previous position on back/forward. */
function useScrollRestoration(location: string) {
  const positions = useRef(new Map<string, number>());
  const popped = useRef(false);
  const last = useRef(location);

  useEffect(() => {
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
    const onPop = () => {
      popped.current = true;
    };
    const onScroll = () => positions.current.set(last.current, window.scrollY);
    window.addEventListener('popstate', onPop);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('popstate', onPop);
      window.removeEventListener('scroll', onScroll);
    };
  }, []);

  useEffect(() => {
    if (last.current === location) return;
    last.current = location;
    const target = popped.current ? (positions.current.get(location) ?? 0) : 0;
    popped.current = false;
    if (target === 0) {
      window.scrollTo(0, 0);
      return;
    }
    // Lazy screens may need a few frames to reach their full height.
    let tries = 0;
    const tick = () => {
      window.scrollTo(0, target);
      if (Math.abs(window.scrollY - target) > 2 && tries++ < 20) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, [location]);
}

/** Keeps document.title in step with the route (its own component, so title lookups don't re-render the shell). */
function DocumentTitle({ location }: { location: string }) {
  const item = routeItem(location);
  const doc = useDoc(item?.kind === 'doc' ? item.id : undefined);
  const folder = useFolder(item?.kind === 'folder' ? item.id : undefined);
  const job = useJob(item?.kind === 'job' ? item.id : undefined);
  const title = documentTitle(location, { doc: doc?.title || undefined, folder: folder?.name || undefined, job: job?.title || undefined });
  useEffect(() => {
    document.title = title;
  }, [title]);
  return null;
}

/**
 * After in-app navigation, move keyboard and screen-reader focus to the new page, as a
 * full page load would. A page that focused something itself (a search field) keeps it.
 */
function useFocusOnNavigate(location: string) {
  const last = useRef(location);
  useEffect(() => {
    if (last.current === location) return;
    last.current = location;
    const main = document.getElementById('main');
    const active = document.activeElement;
    if (!main || focusInDialog() || (active && active !== main && main.contains(active))) return;
    main.focus({ preventScroll: true });
  }, [location]);
}

function RouteFallback() {
  return (
    <div className="mx-auto w-full max-w-[1240px] px-4 pt-[calc(var(--safe-top)+76px)] sm:px-6 lg:px-10" aria-busy="true">
      <Skeleton className="h-10 w-2/3 max-w-md rounded-xl" />
      <Skeleton className="mt-4 h-4 w-1/2 max-w-sm rounded-lg" />
      <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 3 }, (_, i) => (
          <Skeleton key={i} className="h-40 rounded-2xl" />
        ))}
      </div>
    </div>
  );
}

function Routes() {
  const onboarded = useSettings((s) => s.onboarded);
  const [location] = useLocation();
  if (!onboarded && !isChromeless(location)) return <Redirect to={paths.welcome} replace />;
  return (
    <Switch>
      <Route path="/" component={HomePage} />
      <Route path="/welcome" component={WelcomePage} />
      <Route path="/library">{() => <LibraryPage />}</Route>
      <Route path="/library/:folderId">{(p) => <LibraryPage key={p.folderId} folderId={p.folderId} />}</Route>
      <Route path="/doc/:docId">{(p) => <DocPage key={p.docId} docId={p.docId} />}</Route>
      <Route path="/new" component={NewResearchPage} />
      <Route path="/job/:jobId">{(p) => <MissionControlPage key={p.jobId} jobId={p.jobId} />}</Route>
      <Route path="/activity" component={ActivityPage} />
      <Route path="/search" component={SearchPage} />
      <Route path="/settings">{() => <SettingsPage />}</Route>
      <Route path="/settings/:section">{(p) => <SettingsPage section={p.section as SettingsSection} />}</Route>
      <Route path="/trash" component={TrashPage} />
      <Route path="/favorites" component={FavoritesPage} />
      <Route path="/tags/:tag">{(p) => <TagPage key={p.tag} tag={decodeParam(p.tag)} />}</Route>
      <Route component={NotFoundPage} />
    </Switch>
  );
}

function Shell() {
  const [location] = useLocation();
  const chromeless = isChromeless(location);
  const setPaletteOpen = useUI((s) => s.setPaletteOpen);
  const unseen = useUnseenFinishedJobs();

  useDocumentAppearance(location);
  useScrollRestoration(location);
  useFocusOnNavigate(location);

  useEffect(() => {
    setAppBadge(unseen?.length ?? 0);
  }, [unseen?.length]);

  useHotkeys({
    'mod+k': () => setPaletteOpen(!useUI.getState().paletteOpen),
    '/': () => setPaletteOpen(true),
    n: () => go(paths.newResearch),
  });

  return (
    <>
      <div className="app-backdrop" aria-hidden />
      <DocumentTitle location={location} />
      <a
        href="#main"
        onClick={(e) => {
          // Hash routing owns the URL fragment, so move focus by hand instead of navigating.
          e.preventDefault();
          document.getElementById('main')?.focus();
        }}
        className="fixed top-2 left-2 z-[100] -translate-y-16 rounded-[10px] bg-surface px-4 py-2 text-[14px] font-semibold text-fg shadow-lg ring-1 ring-line transition-transform focus:translate-y-0"
      >
        Skip to content
      </a>
      {!chromeless && (
        <ErrorBoundary inline>
          <Sidebar />
        </ErrorBoundary>
      )}
      <main id="main" tabIndex={-1} className="relative min-h-dvh outline-none lg:pl-[var(--sidebar-w)]">
        <ErrorBoundary resetKey={location}>
          <Suspense fallback={<RouteFallback />}>
            <div key={location} className="animate-fade-in">
              <Routes />
            </div>
          </Suspense>
        </ErrorBoundary>
      </main>
      {!chromeless && !hidesTabBar(location) && <TabBar />}
      <ErrorBoundary inline>
        <Suspense fallback={null}>
          <LibraryHost />
        </Suspense>
      </ErrorBoundary>
      <ErrorBoundary inline>
        <Suspense fallback={null}>
          <CommandPalette />
        </Suspense>
      </ErrorBoundary>
      <ErrorBoundary inline>
        <Suspense fallback={null}>
          <PwaHost />
        </Suspense>
      </ErrorBoundary>
      <ConfirmHost />
      <PromptHost />
      <Toaster />
    </>
  );
}

/**
 * Animations follow the device's reduce-motion setting, and the in-app "Reduce motion" switch
 * turns movement off everywhere (CSS covers transitions; this covers sheets, menus and toasts).
 */
function MotionPreferences({ children }: { children: ReactNode }) {
  const reduce = useSettings((s) => s.reduceMotion);
  return <MotionConfig reducedMotion={reduce ? 'always' : 'user'}>{children}</MotionConfig>;
}

/** Inside Claude, a new device first fetches the library from the account. */
const useLibraryOpened: () => boolean = HOSTED ? () => useSync((s) => s.opened) : () => true;

export function App() {
  const openProblem = useUI((s) => s.openProblem);
  const opened = useLibraryOpened();
  if (openProblem) return <StorageNotice problem={openProblem} />;
  if (!opened) return <OpeningScreen />;
  return (
    <MotionPreferences>
      <Router hook={useAppLocation}>
        <Shell />
      </Router>
    </MotionPreferences>
  );
}
