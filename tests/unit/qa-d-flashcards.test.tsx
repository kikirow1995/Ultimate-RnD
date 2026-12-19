/**
 * Flashcards keep keyboard focus in the deck: moving to another card, flipping or marking
 * replaces the focused card or button, and focus must not fall back to the page.
 */
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MotionGlobalConfig } from 'motion/react';
import { parseBlock, type FlashcardsSpec } from '@/doc/spec';
import { FlashcardsBlock } from '@/doc/blocks/FlashcardsBlock';

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  MotionGlobalConfig.skipAnimations = true;
});

let mounted: { root: Root; container: HTMLElement }[] = [];
afterEach(async () => {
  for (const { root, container } of mounted) {
    await act(async () => root.unmount());
    container.remove();
  }
  mounted = [];
});

const raw = JSON.stringify({
  title: 'Deck',
  cards: [
    { front: 'Front one', back: 'Back one' },
    { front: 'Front two', back: 'Back two' },
  ],
});

async function mountDeck(): Promise<HTMLElement> {
  const parsed = parseBlock('flashcards', raw);
  if (!parsed.ok) throw new Error(parsed.error);
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  mounted.push({ root, container });
  await act(async () => root.render(<FlashcardsBlock spec={parsed.spec as FlashcardsSpec} raw={raw} />));
  return container;
}

const card = (el: HTMLElement) => el.querySelector<HTMLElement>('[aria-roledescription="flashcard"]')!;
const button = (el: HTMLElement, name: string | RegExp) =>
  [...el.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
    typeof name === 'string' ? (b.getAttribute('aria-label') ?? b.textContent?.trim()) === name : name.test(b.getAttribute('aria-label') ?? b.textContent ?? ''),
  )!;
const press = async (target: HTMLElement, key: string) =>
  act(async () => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  });
const click = async (b: HTMLElement) =>
  act(async () => {
    b.focus();
    b.click();
  });

describe('Flashcards keyboard focus', () => {
  it('stays on the card when arrow keys move between cards', async () => {
    const el = await mountDeck();
    card(el).focus();
    await press(card(el), 'ArrowRight');
    expect(el.textContent).toContain('Front two');
    expect(document.activeElement).toBe(card(el));
    await press(card(el), 'ArrowLeft');
    expect(el.textContent).toContain('Front one');
    expect(document.activeElement).toBe(card(el));
  });

  it('moves to the card when "Next card" becomes disabled at the end', async () => {
    const el = await mountDeck();
    await click(button(el, 'Next card'));
    expect(button(el, 'Next card').disabled).toBe(true);
    expect(document.activeElement).toBe(card(el));
  });

  it('keeps focus on an action through flipping, marking and the summary', async () => {
    const el = await mountDeck();
    await click(button(el, 'Show answer'));
    expect(el.contains(document.activeElement)).toBe(true);
    await click(button(el, 'Know it'));
    expect(el.textContent).toContain('Front two');
    expect(document.activeElement?.textContent).toContain('Show answer');
    await click(button(el, 'Show answer'));
    await click(button(el, 'Again'));
    expect(el.textContent).toContain('You knew 1 of 2');
    expect(document.activeElement?.textContent).toMatch(/Practise 1 again/);
    await click(button(el, /Practise 1 again/));
    expect(el.textContent).toContain('Practice round');
    expect(document.activeElement?.textContent).toContain('Show answer');
  });

  it('does not steal focus when the deck was not focused', async () => {
    const el = await mountDeck();
    const outside = document.createElement('button');
    document.body.appendChild(outside);
    outside.focus();
    await act(async () => button(el, 'Next card').click());
    expect(document.activeElement).toBe(outside);
    outside.remove();
  });
});
