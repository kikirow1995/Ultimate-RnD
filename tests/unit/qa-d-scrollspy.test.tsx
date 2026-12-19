/**
 * The contents' scroll-spy must end up on the right section after any scroll, including a
 * jump that carries headings from below the screen to above the reading line between two
 * frames (the IntersectionObserver never sees them cross, so it reports nothing).
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { useScrollSpy } from '@/features/doc/hooks/useScrollSpy';

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const IDS = ['h-one', 'h-two', 'h-three'];
let root: Root | null = null;
let container: HTMLElement | null = null;

afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  container?.remove();
  for (const id of IDS) document.getElementById(id)?.remove();
  root = null;
  container = null;
  vi.unstubAllGlobals();
  delete (window as { scrollY?: number }).scrollY;
  delete (document.documentElement as { scrollHeight?: number }).scrollHeight;
});

function Probe() {
  const active = useScrollSpy(IDS, 'v1');
  return <p id="spy-active">{active ?? ''}</p>;
}

const wait = (ms: number) => act(async () => new Promise((r) => setTimeout(r, ms)));

describe('useScrollSpy', () => {
  it('works out the section once the page rests, even when the observer reported nothing', async () => {
    // An observer that never reports, like one that saw no heading cross the line.
    class SilentObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
      takeRecords() {
        return [];
      }
    }
    vi.stubGlobal('IntersectionObserver', SilentObserver);
    const tops: Record<string, number> = { 'h-one': 400, 'h-two': 1400, 'h-three': 2400 };
    for (const id of IDS) {
      const h = document.createElement('h2');
      h.id = id;
      h.getBoundingClientRect = () => ({ top: tops[id], bottom: tops[id] + 40, left: 0, right: 600, width: 600, height: 40, x: 0, y: tops[id], toJSON: () => ({}) });
      document.body.appendChild(h);
    }
    Object.defineProperty(document.documentElement, 'scrollHeight', { configurable: true, get: () => 10_000 });
    Object.defineProperty(window, 'scrollY', { configurable: true, writable: true, value: 0 });

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => root!.render(<Probe />));
    await wait(50);
    const active = () => document.getElementById('spy-active')?.textContent;
    expect(active()).toBe('');

    // One jump: the first two headings are now above the reading line.
    tops['h-one'] = -1600;
    tops['h-two'] = 88;
    tops['h-three'] = 1000;
    window.scrollY = 2000;
    window.dispatchEvent(new Event('scroll'));
    await wait(400);
    expect(active()).toBe('h-two');

    // And back up past the first heading.
    tops['h-one'] = 300;
    tops['h-two'] = 1300;
    tops['h-three'] = 2300;
    window.scrollY = 100;
    window.dispatchEvent(new Event('scroll'));
    await wait(400);
    expect(active()).toBe('');
  });
});
