/**
 * Keyboard focus in the document's blocks: a calculator field selects its text when it gets
 * focus, but must not pull focus back if Tab has already moved on (select() also focuses the
 * field in Chrome, which trapped fast keyboard users on the calculator).
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MotionGlobalConfig } from 'motion/react';
import { parseBlock, scanFencedBlocks } from '@/doc/spec';
import { SAMPLE_DOC } from '@/lib/sample';
import { CalculatorBlock } from '@/doc/blocks/CalculatorBlock';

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

async function mount(node: ReactNode): Promise<HTMLElement> {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  mounted.push({ root, container });
  await act(async () => root.render(node));
  return container;
}

const frames = () => act(async () => new Promise((r) => setTimeout(r, 60)));

function calculator() {
  const block = scanFencedBlocks(SAMPLE_DOC.content).find((b) => b.lang === 'calculator');
  if (!block) throw new Error('no calculator in the sample');
  const res = parseBlock('calculator', block.body);
  if (!res.ok) throw new Error(res.error);
  return { spec: res.spec, raw: block.body };
}

describe('calculator number fields and the keyboard', () => {
  it('selects the text of a field that keeps focus', async () => {
    const el = await mount(<CalculatorBlock {...calculator()} />);
    const field = el.querySelector<HTMLInputElement>('input[inputmode="decimal"]');
    expect(field).toBeTruthy();
    const select = vi.spyOn(HTMLInputElement.prototype, 'select');
    await act(async () => field!.focus());
    await frames();
    expect(select.mock.contexts).toContain(field);
  });

  it('does not select (and so refocus) a field that Tab has already left', async () => {
    const el = await mount(
      <>
        <CalculatorBlock {...calculator()} />
        <button type="button">After the calculator</button>
      </>,
    );
    const field = el.querySelector<HTMLInputElement>('input[inputmode="decimal"]')!;
    const after = [...el.querySelectorAll('button')].find((b) => b.textContent === 'After the calculator')!;
    const select = vi.spyOn(HTMLInputElement.prototype, 'select');
    await act(async () => {
      field.focus();
      after.focus();
    });
    await frames();
    expect(select.mock.contexts).not.toContain(field);
    expect(document.activeElement).toBe(after);
  });
});
