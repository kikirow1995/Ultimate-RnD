/** Which top-level destination a location belongs to (for active states in the sidebar and tab bar). */
export type NavKey = 'home' | 'library' | 'new' | 'activity' | 'favorites' | 'trash' | 'settings' | 'search';

export function isActivePath(key: NavKey, location: string): boolean {
  switch (key) {
    case 'home':
      return location === '/' || location === '';
    case 'library':
      return location.startsWith('/library') || location.startsWith('/doc/') || location.startsWith('/tags/');
    case 'new':
      return location.startsWith('/new');
    case 'activity':
      return location.startsWith('/activity') || location.startsWith('/job/');
    case 'favorites':
      return location.startsWith('/favorites');
    case 'trash':
      return location.startsWith('/trash');
    case 'settings':
      return location.startsWith('/settings');
    case 'search':
      return location.startsWith('/search');
  }
}

/** Routes that hide the phone tab bar (they provide their own bottom actions). */
export function hidesTabBar(location: string): boolean {
  return /^\/(welcome|new)(\/|$)/.test(location) || location.startsWith('/doc/');
}

/** Routes rendered without any app chrome. */
export function isChromeless(location: string): boolean {
  return /^\/welcome(\/|$)/.test(location);
}
