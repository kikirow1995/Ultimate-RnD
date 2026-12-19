/**
 * The browser tab / window title for each route ("Library · Ultimate R&D"), so history,
 * tab switchers and screen readers can tell pages apart.
 */
import { decodeParam, type SettingsSection } from './paths';

export const APP_NAME = 'Ultimate R&D';

const SETTINGS_TITLES: Record<SettingsSection, string> = {
  account: 'Claude account',
  research: 'Research defaults',
  appearance: 'Appearance',
  usage: 'Usage & spending',
  data: 'Data',
  install: 'Install app',
  about: 'About',
};

/** Names looked up from the database for routes that show one item (undefined while loading). */
export interface TitleNames {
  doc?: string;
  folder?: string;
  job?: string;
}

/** What a location's id points at: `/doc/abc` → { kind: 'doc', id: 'abc' }. */
export function routeItem(location: string): { kind: keyof TitleNames; id: string } | null {
  const m = location.match(/^\/(doc|library|job)\/([^/?#]+)\/?$/);
  if (!m) return null;
  const kind = m[1] === 'library' ? 'folder' : (m[1] as 'doc' | 'job');
  return { kind, id: decodeParam(m[2]) };
}

/** The page part of the title, or null for an unknown route. */
export function pageTitle(location: string, names: TitleNames = {}): string | null {
  const path = location.replace(/\/+$/, '') || '/';
  if (path === '/') return 'Home';
  const segments = path.split('/').slice(1);
  if (segments.length > 2) return null;
  const [first = '', second] = segments;
  switch (first) {
    case 'welcome':
      return second ? null : 'Welcome';
    case 'library':
      return second ? (names.folder ?? 'Folder') : 'Library';
    case 'doc':
      return second ? (names.doc ?? 'Document') : null;
    case 'new':
      return second ? null : 'New research';
    case 'job':
      return second ? (names.job ?? 'Research run') : null;
    case 'activity':
      return second ? null : 'Activity';
    case 'search':
      return second ? null : 'Search';
    case 'settings':
      if (!second) return 'Settings';
      return second in SETTINGS_TITLES ? `${SETTINGS_TITLES[second as SettingsSection]} · Settings` : 'Settings';
    case 'trash':
      return second ? null : 'Trash';
    case 'favorites':
      return second ? null : 'Favourites';
    case 'tags':
      return second ? `#${decodeParam(second)}` : null;
    default:
      return null;
  }
}

/** The full document.title for a location. */
export function documentTitle(location: string, names: TitleNames = {}): string {
  const page = pageTitle(location, names);
  if (page === 'Home') return APP_NAME;
  return `${page ?? 'Page not found'} · ${APP_NAME}`;
}
