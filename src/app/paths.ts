/**
 * Route paths. Always build links with these helpers so every module agrees.
 *
 * The app uses hash routing (`#/doc/abc`) so it works on any static host or sub-path,
 * including GitHub Pages. Do NOT put query strings in routes: with hash routing they
 * end up in the real URL's search part and stick around. Keep such state in a store.
 */
import { navigate } from 'wouter/use-hash-location';
import { ROOT_ID, type ID } from '@/types';

export type SettingsSection = 'account' | 'research' | 'appearance' | 'usage' | 'data' | 'install' | 'about';

export const paths = {
  home: '/',
  welcome: '/welcome',
  /** Library root, or one folder. */
  library: (folderId?: ID) => (folderId && folderId !== ROOT_ID ? `/library/${folderId}` : '/library'),
  doc: (id: ID) => `/doc/${id}`,
  /** The research composer. Pre-fill it with useUI().setComposerPrefill(...) before navigating. */
  newResearch: '/new',
  /** Live "mission control" view of one research run. */
  job: (id: ID) => `/job/${id}`,
  activity: '/activity',
  search: '/search',
  settings: (section?: SettingsSection) => (section ? `/settings/${section}` : '/settings'),
  trash: '/trash',
  favorites: '/favorites',
  tag: (tag: string) => `/tags/${encodeURIComponent(tag)}`,
} as const;

/** Navigate from anywhere, including non-React code (job runner, toasts). */
export function go(to: string, opts?: { replace?: boolean }): void {
  navigate(to, opts);
}
