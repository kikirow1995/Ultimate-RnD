import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MotionGlobalConfig } from 'motion/react';
import { parseBlock, scanFencedBlocks, type BlockLang, type BlockSpecs } from '@/doc/spec';
import { SAMPLE_DOC } from '@/lib/sample';
import { CalculatorBlock } from '@/doc/blocks/CalculatorBlock';
import { QuizBlock } from '@/doc/blocks/QuizBlock';
import { FlashcardsBlock } from '@/doc/blocks/FlashcardsBlock';
import { FaqBlock } from '@/doc/blocks/FaqBlock';
import { TimelineBlock } from '@/doc/blocks/TimelineBlock';
import { ScorecardBlock } from '@/doc/blocks/ScorecardBlock';
import { StatsBlock } from '@/doc/blocks/StatsBlock';
import { formatValue } from '@/doc/blocks/parts/format';

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  // happy-dom's Web Animations stub rejects on cancel; finish motion animations at once instead.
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

async function mount(node: ReactNode): Promise<HTMLElement> {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  mounted.push({ root, container });
  await act(async () => root.render(node));
  return container;
}

function sample<K extends BlockLang>(lang: K): { spec: BlockSpecs[K]; raw: string } {
  const block = scanFencedBlocks(SAMPLE_DOC.content).find((b) => b.lang === lang);
  if (!block) throw new Error(`no ${lang} block in the sample`);
  const res = parseBlock(lang, block.body);
  if (!res.ok) throw new Error(res.error);
  return { spec: res.spec, raw: block.body };
}

function spec<K extends BlockLang>(lang: K, json: unknown): { spec: BlockSpecs[K]; raw: string } {
  const raw = JSON.stringify(json);
  const res = parseBlock(lang, raw);
  if (!res.ok) throw new Error(res.error);
  return { spec: res.spec, raw };
}

const click = (el: Element | null | undefined) =>
  act(async () => {
    if (!el) throw new Error('element not found');
    (el as HTMLElement).click();
  });

const setInput = (input: HTMLInputElement, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });

const button = (root: HTMLElement, text: string | RegExp) =>
  [...root.querySelectorAll('button')].find((b) => (typeof text === 'string' ? b.textContent?.trim() === text : text.test(b.textContent ?? '')));

describe('CalculatorBlock', () => {
  const balance = (principal: number, monthly: number, rate: number, years: number) => {
    const r = rate / 1200;
    const n = years * 12;
    return principal * (1 + r) ** n + (monthly * ((1 + r) ** n - 1)) / r;
  };

  it('shows the sample results and recalculates live as inputs change', async () => {
    const el = await mount(<CalculatorBlock {...sample('calculator')} />);
    const text = () => el.textContent ?? '';
    expect(text()).toContain(formatValue(325159, { prefix: '$', decimals: 0 }));
    expect(text()).toContain(formatValue(243159, { prefix: '$', decimals: 0 }));
    expect(text()).toContain('74.8%');

    const fields = el.querySelectorAll<HTMLInputElement>('input[type="text"]');
    expect(fields).toHaveLength(4);
    await setInput(fields[3], '10');
    expect(text()).toContain(formatValue(balance(10000, 200, 7, 10), { prefix: '$', decimals: 0 }));

    const sliders = el.querySelectorAll<HTMLInputElement>('input[type="range"]');
    expect(sliders).toHaveLength(4);
    expect(sliders[2].getAttribute('aria-valuetext')).toBe('7.0%');
    await setInput(sliders[2], '5');
    expect(text()).toContain(formatValue(balance(10000, 200, 5, 10), { prefix: '$', decimals: 0 }));

    // Typed values are kept inside the input's range.
    await setInput(fields[3], '500');
    expect(text()).toContain(formatValue(balance(10000, 200, 5, 50), { prefix: '$', decimals: 0 }));

    await click(button(el, 'Reset'));
    expect(text()).toContain(formatValue(325159, { prefix: '$', decimals: 0 }));
  });

  it('keeps one broken formula from affecting the others', async () => {
    const el = await mount(
      <CalculatorBlock
        {...spec('calculator', {
          title: 'Broken',
          inputs: [
            { id: 'a', label: 'A', value: 2 },
            { id: 'b', label: 'B', value: 0 },
          ],
          outputs: [
            { id: 'x', label: 'Typo', formula: 'a * rat' },
            { label: 'Uses the typo', formula: 'x + 1' },
            { label: 'Division by zero', formula: 'a / b' },
            { label: 'Fine', formula: 'a * 21', highlight: true },
          ],
        })}
      />,
    );
    const text = el.textContent ?? '';
    expect(text).toMatch(/Unknown name "rat".*Did you mean "a"\?/);
    expect(text).toContain('Needs "x", which could not be calculated');
    expect(el.querySelector('[role="tooltip"]')?.textContent).toMatch(/division by zero/);
    expect(text).toContain('42');
  });
});

describe('QuizBlock', () => {
  it('locks each answer, shows the right one and scores the round', async () => {
    const el = await mount(<QuizBlock {...sample('quiz')} />);
    const radios = () => [...el.querySelectorAll<HTMLElement>('[role="radio"]')];
    expect(el.querySelector('[role="radiogroup"]')).not.toBeNull();
    expect(radios()).toHaveLength(4);

    await click(radios()[2]); // wrong
    expect(radios()[2].getAttribute('aria-checked')).toBe('true');
    expect(radios()[0].getAttribute('aria-disabled')).toBe('true');
    expect(el.textContent).toContain('Not quite. The answer is B.');
    expect(el.textContent).toContain('Right answer');
    await click(radios()[0]); // locked: ignored
    expect(radios()[0].getAttribute('aria-checked')).toBe('false');

    await click(button(el, 'Next question'));
    expect(el.textContent).toContain('Question 2 of 3');
    await click(radios()[1]); // right
    expect(el.textContent).toContain('Correct');
    await click(button(el, 'Next question'));
    await click(radios()[1]); // right
    await click(button(el, 'See results'));
    expect(el.textContent).toContain('You scored 2/3');

    await click(button(el, 'Try again'));
    expect(el.textContent).toContain('Question 1 of 3');
    expect(radios().every((r) => r.getAttribute('aria-checked') === 'false')).toBe(true);
  });
});

describe('FlashcardsBlock', () => {
  it('flips, marks and summarises the deck', async () => {
    const { spec: cards, raw } = sample('flashcards');
    const el = await mount(<FlashcardsBlock spec={cards} raw={raw} />);
    const faces = () => [...el.querySelectorAll('[aria-hidden]')].filter((n) => /Question|Answer/.test(n.querySelector('p')?.textContent ?? ''));
    const visibleFace = () => faces().find((f) => f.getAttribute('aria-hidden') === 'false')?.textContent ?? '';
    expect(visibleFace()).toContain('Principal');

    await click(button(el, 'Show answer'));
    expect(visibleFace()).toContain('The amount you start with');

    for (let i = 0; i < cards.cards.length; i++) {
      if (!button(el, 'Know it')) await click(button(el, 'Show answer'));
      await click(button(el, i === 1 ? 'Again' : 'Know it'));
    }
    expect(el.textContent).toContain(`You knew ${cards.cards.length - 1} of ${cards.cards.length}`);
    await click(button(el, /Practise 1 again/));
    expect(el.textContent).toContain('Practice round');
    expect(visibleFace()).toContain(cards.cards[1].front);
  });
});

describe('FaqBlock and TimelineBlock', () => {
  it('opens answers with proper button semantics', async () => {
    const el = await mount(
      <FaqBlock
        {...spec('faq', {
          items: [
            { q: 'First?', a: 'One.' },
            { q: 'Second?', a: 'Two.' },
          ],
        })}
      />,
    );
    const toggles = [...el.querySelectorAll<HTMLButtonElement>('li button[aria-expanded]')];
    expect(toggles.map((t) => t.getAttribute('aria-expanded'))).toEqual(['true', 'false']);
    await click(toggles[1]);
    expect(toggles[1].getAttribute('aria-expanded')).toBe('true');
    expect(document.getElementById(toggles[1].getAttribute('aria-controls') ?? '')?.textContent).toContain('Two.');
  });

  it('collapses long timelines behind "Show all"', async () => {
    const items = Array.from({ length: 10 }, (_, i) => ({ date: `${2010 + i}`, title: `Milestone ${i + 1}` }));
    const el = await mount(<TimelineBlock {...spec('timeline', { items })} />);
    const shown = () => [...el.querySelectorAll('li')].filter((li) => !li.closest('[hidden]')).length;
    expect(shown()).toBeLessThan(10);
    const toggle = button(el, /Show all 10/);
    expect(toggle?.getAttribute('aria-expanded')).toBe('false');
    await click(toggle);
    expect(shown()).toBe(10);
    expect(button(el, /Show fewer/)).toBeTruthy();
  });
});

describe('ScorecardBlock and StatsBlock', () => {
  it('ranks options and badges the top pick', async () => {
    const el = await mount(
      <ScorecardBlock
        {...spec('scorecard', {
          criteria: ['Price', 'Battery'],
          weights: [2, 1],
          options: [
            { name: 'Alpha', scores: [8, 7] },
            { name: 'Beta', scores: [6, 9] },
          ],
        })}
      />,
    );
    expect(el.textContent).toContain('Top pick');
    expect(el.textContent).toContain('7.7');
    expect(el.textContent).toContain('7.0');
  });

  it('announces the final stat values', async () => {
    const el = await mount(
      <StatsBlock {...spec('stats', { items: [{ label: 'Market', value: '$4.2bn', change: '+12%' }, { label: 'Users', value: '1,250' }] })} />,
    );
    expect(el.textContent).toContain('$4.2bn');
    expect(el.textContent).toContain('1,250');
    expect(el.textContent).toContain('+12%');
  });

  it('keeps citation-only notes beside the change and gives every tile the same rows', async () => {
    const el = await mount(
      <StatsBlock
        {...spec('stats', {
          items: [
            { label: 'Market', value: '$4.2bn', change: '+12%', note: '[3]' },
            { label: 'Users', value: '1,250', note: 'Monthly actives [2]' },
          ],
        })}
      />,
    );
    const tiles = [...el.querySelectorAll('li')];
    expect(tiles).toHaveLength(2);
    // label, value, change row, note row in both tiles, so values and notes line up.
    for (const tile of tiles) expect(tile.children).toHaveLength(4);
    expect(tiles[0].children[2].textContent).toContain('+12%');
    expect(tiles[0].children[2].textContent).toContain('3');
    expect(tiles[0].children[3].textContent).toBe('');
    expect(tiles[1].children[3].textContent).toContain('Monthly actives');
  });
});
