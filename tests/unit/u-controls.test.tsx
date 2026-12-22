/**
 * The shared controls: arrow keys and one Tab stop in every group of options, switches named by
 * their title alone, named progress bars, dialogs that keep Tab inside and hand focus back to
 * the button behind the menu that opened them, F8 for notifications, and a crash screen that
 * folds its technical details away.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, useState, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MotionGlobalConfig } from 'motion/react';
import { ErrorBoundary } from '@/app/ErrorBoundary';
import { ProgressBar, Segmented, Sheet, Switch } from '@/components/ui';
import { Menu } from '@/components/ui/Menu';
import { Toaster } from '@/components/ui/Hosts';
import { nextRadioIndex, radioGroupKeys, radioTabIndex } from '@/lib/radioKeys';
import { countWords, formatDate, formatNumber, timeAgo } from '@/lib/utils';
import { useUI } from '@/stores/ui';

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
  document.body.innerHTML = '';
});

async function mount(node: ReactNode): Promise<HTMLElement> {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  mounted.push({ root, container });
  await act(async () => root.render(node));
  return container;
}

const key = async (k: string, init: KeyboardEventInit = {}) => {
  const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init });
  await act(async () => {
    (document.activeElement ?? document.body).dispatchEvent(e);
  });
  return e;
};
const wait = (ms: number) => act(async () => new Promise((r) => setTimeout(r, ms)));

describe('groups of options', () => {
  function Size() {
    const [v, setV] = useState('m');
    return (
      <Segmented
        ariaLabel="Size"
        value={v}
        onChange={setV}
        options={[
          { value: 's', label: 'Small' },
          { value: 'm', label: 'Medium' },
          { value: 'l', label: 'Large' },
        ]}
      />
    );
  }

  it('is one Tab stop, and arrows, Home and End choose and move focus', async () => {
    const el = await mount(<Size />);
    const radios = [...el.querySelectorAll<HTMLElement>('[role="radio"]')];
    const state = () => radios.map((r) => `${r.getAttribute('aria-checked')}/${r.tabIndex}`).join(' ');
    expect(state()).toBe('false/-1 true/0 false/-1');
    radios[1].focus();
    await key('ArrowRight');
    expect(state()).toBe('false/-1 false/-1 true/0');
    expect(document.activeElement).toBe(radios[2]);
    await key('ArrowRight'); // wraps
    expect(document.activeElement).toBe(radios[0]);
    await key('End');
    expect(document.activeElement).toBe(radios[2]);
    await key('Home');
    expect(state()).toBe('true/0 false/-1 false/-1');
    // Browser shortcuts such as Alt+Left (Back) are left alone.
    expect((await key('ArrowLeft', { altKey: true })).defaultPrevented).toBe(false);
    expect(state()).toBe('true/0 false/-1 false/-1');
  });

  it('lets Tab in at the first option while nothing is chosen', () => {
    expect(['a', 'b'].map((v) => radioTabIndex(['a', 'b'], null, v))).toEqual([0, -1]);
    expect(['a', 'b'].map((v) => radioTabIndex(['a', 'b'], 'b', v))).toEqual([-1, 0]);
    expect(nextRadioIndex('ArrowDown', -1, 3)).toBe(1);
    expect(nextRadioIndex('ArrowDown', 0, 0)).toBeNull();
    expect(radioGroupKeys([], null, () => {})).toBeTypeOf('function');
  });
});

describe('names for screen readers', () => {
  it('names a switch by its title and keeps the explanation as a description', async () => {
    const el = await mount(<Switch checked onChange={() => {}} label="Fact-check" description="A second pass over the claims." />);
    const sw = el.querySelector('[role="switch"]')!;
    const text = (attr: string) => document.getElementById(sw.getAttribute(attr)!)?.textContent;
    expect(text('aria-labelledby')).toBe('Fact-check');
    expect(text('aria-describedby')).toBe('A second pass over the claims.');
  });

  it('still toggles from anywhere on its row', async () => {
    const onChange = vi.fn();
    const el = await mount(<Switch checked={false} onChange={onChange} label="Fact-check" description="A second pass." />);
    await act(async () => el.querySelector<HTMLElement>('label')!.click());
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it('names progress bars', async () => {
    const el = await mount(<ProgressBar label="Progress of Heat pumps" value={0.4} />);
    const bar = el.querySelector('[role="progressbar"]')!;
    expect([bar.getAttribute('aria-label'), bar.getAttribute('aria-valuenow')]).toEqual(['Progress of Heat pumps', '40']);
  });
});

describe('focus in dialogs', () => {
  it('keeps Tab inside when the last options are not Tab stops', async () => {
    await mount(
      <Sheet open onClose={() => {}} title="Reading">
        <Segmented value="a" onChange={() => {}} options={[{ value: 'a', label: 'Aa' }, { value: 'b', label: 'Bb' }]} />
      </Sheet>,
    );
    await wait(80);
    const close = document.querySelector<HTMLElement>('[aria-label="Close"]')!;
    const chosen = document.querySelector<HTMLElement>('[aria-checked="true"]')!;
    // The chosen option is the last Tab stop, although an unchosen one follows it.
    chosen.focus();
    expect((await key('Tab')).defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(close);
    await key('Tab', { shiftKey: true });
    expect(document.activeElement).toBe(chosen);
  });

  it('returns focus to the menu’s button when a dialog opened from an item closes', async () => {
    function Page() {
      const [open, setOpen] = useState(false);
      return (
        <main id="main" tabIndex={-1}>
          <Menu items={[{ label: 'Move to…', onSelect: () => setOpen(true) }]}>
            <button type="button">More</button>
          </Menu>
          <Sheet open={open} onClose={() => setOpen(false)} title="Move">
            <button type="button">Library</button>
          </Sheet>
        </main>
      );
    }
    const page = await mount(<Page />);
    const more = page.querySelector('button')!;
    await act(async () => more.click());
    const item = document.querySelector<HTMLElement>('[role="menuitem"]')!;
    // A tap or a mouse click moves focus to the item first.
    item.focus();
    await act(async () => item.click());
    await wait(80);
    expect(document.querySelector('[role="dialog"]')?.contains(document.activeElement)).toBe(true);
    await key('Escape');
    await wait(20);
    expect(document.activeElement).toBe(more);
  });
});

describe('notifications', () => {
  it('F8 goes to the latest one', async () => {
    await mount(<Toaster />);
    await act(async () => {
      useUI.getState().pushToast({ title: 'First', duration: 10_000 });
      useUI.getState().pushToast({ title: 'Second', action: { label: 'Undo', onClick: () => {} }, duration: 10_000 });
    });
    await key('F8');
    expect(document.activeElement?.textContent).toBe('Undo');
    await act(async () => useUI.getState().toasts.forEach((t) => useUI.getState().dismissToast(t.id)));
  });
});

describe('the crash screen', () => {
  it('says the library is safe and folds the details away', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const Broken = (): ReactNode => {
      throw new TypeError('Cannot read properties of undefined (reading ‘length’)');
    };
    const el = await mount(
      <ErrorBoundary>
        <Broken />
      </ErrorBoundary>,
    );
    log.mockRestore();
    expect(el.textContent).toContain('Your library is safe.');
    const details = el.querySelector('details')!;
    expect(details.open).toBe(false);
    expect(details.querySelector('pre')?.textContent).toBe('TypeError: Cannot read properties of undefined (reading ‘length’)');
  });
});

describe('words, dates and numbers', () => {
  it('leaves out a block that is still being written, so the count never drops', () => {
    const before = 'One two three.\n\n';
    const open = `${before}\`\`\`chart\n{"type": "bar", "title": "Four five six`;
    expect([before, open, `${open}"}\n\`\`\`\n`].map(countWords)).toEqual([3, 3, 3]);
  });

  it('is British whatever the device is set to', () => {
    const day = new Date(2026, 11, 17, 9, 5).getTime();
    expect(formatDate(day)).toBe('17 December 2026');
    expect(formatNumber(1234567)).toBe('1,234,567');
    expect(timeAgo(day, new Date(2027, 2, 1).getTime())).toBe('17 Dec 2026');
  });
});
