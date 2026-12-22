import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/hosted', () => ({ HOSTED: true }));

import { currentPath, nameToPath, navigateTo, pathToName } from '@/app/location';

describe('addresses inside Claude', () => {
  it('spells any path as a plain name and back', () => {
    for (const path of ['/', '/doc/ab12', '/settings/data', '/tags/caf%C3%A9%20%26%20tea', '/doc/d_1-2', '/tags/é–ü', '/a//b']) {
      const name = pathToName(path);
      expect(name).toMatch(/^[A-Za-z0-9-]+$/);
      expect(nameToPath(name)).toBe(path);
    }
  });

  it('ignores names that are not its own', () => {
    for (const name of ['', 'main', 'settings', 'p', 'pricing', 'p--doc-zz', 'comment-12']) expect(nameToPath(name)).toBeNull();
  });

  beforeEach(() => history.replaceState(null, '', '/'));

  it('navigates, and reads ordinary addresses too', () => {
    const seen: string[] = [];
    const listen = () => seen.push(currentPath());
    window.addEventListener('hashchange', listen);
    navigateTo('/doc/abc');
    expect(location.hash).toBe('#p--doc--abc');
    expect(seen).toContain('/doc/abc');
    window.removeEventListener('hashchange', listen);
    history.replaceState(null, '', '#/library');
    expect(currentPath()).toBe('/library');
  });

  it('keeps working where the address cannot be changed', () => {
    const push = vi.spyOn(history, 'pushState').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    navigateTo('/search');
    expect(currentPath()).toBe('/search');
    push.mockRestore();
    navigateTo('/library');
    expect(currentPath()).toBe('/library');
  });
});
