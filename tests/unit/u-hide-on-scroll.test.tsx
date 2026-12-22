/** The phone toolbar hides while the reader scrolls down, and only then: not when the page is moved along with a block that grew above. */
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { useHideOnScroll } from '@/features/doc/hooks/useHideOnScroll';

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

let root: Root | null = null;
afterEach(async () => {
  await act(async () => root?.unmount());
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

function Bar() {
  return <p id="bar">{useHideOnScroll() ? 'hidden' : 'shown'}</p>;
}

it('tells scrolling from a page that is moved along', async () => {
  document.body.innerHTML = '<article class="doc-article"><p id="text">Text</p></article><div id="app"></div>';
  let y = 1000;
  let top = 400;
  let height = 10_000;
  const text = document.getElementById('text')!;
  text.getBoundingClientRect = () => ({ top }) as DOMRect;
  document.elementFromPoint = () => text;
  vi.spyOn(window, 'scrollY', 'get').mockImplementation(() => y);
  vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockImplementation(() => height);
  root = createRoot(document.getElementById('app')!);
  await act(async () => root!.render(<Bar />));
  const bar = () => document.getElementById('bar')!.textContent;
  /** The page scrolls by `by`; `grew` is what a block above the screen grew by at the same time. */
  const scroll = (by: number, grew = 0) =>
    act(async () => {
      y += by + grew;
      top -= by;
      height += grew;
      window.dispatchEvent(new Event('scroll'));
      await new Promise((r) => setTimeout(r, 40));
    });

  expect(bar()).toBe('shown');
  await scroll(0, 60);
  expect(bar()).toBe('shown');
  await scroll(40);
  expect(bar()).toBe('hidden');
  // Back up a little while something above grows by more than that.
  await scroll(-30, 51);
  expect(bar()).toBe('shown');
  await scroll(3, 200);
  expect(bar()).toBe('shown');
  await scroll(20, -80);
  expect(bar()).toBe('hidden');
});
