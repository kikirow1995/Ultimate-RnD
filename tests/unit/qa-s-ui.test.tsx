/**
 * QA (app shell): keyboard focus in the shared sheet, menu and toast components.
 * A sheet gives focus back to what opened it (even when a field inside took focus as it
 * opened and the parent re-rendered while typing), or to the page when that has gone; a
 * desktop menu moves real focus through its items and back to its button; a toast doesn't
 * time out while the pointer or focus is on it, and hands focus to the page when it closes.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, useState, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MotionGlobalConfig } from 'motion/react';
import { Menu, MenuPopover, type MenuAnchor } from '@/components/ui/Menu';
import { Sheet } from '@/components/ui/Sheet';
import { Toaster } from '@/components/ui/Hosts';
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

const key = async (k: string) => {
  await act(async () => {
    (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
  });
};
const wait = (ms: number) => act(async () => new Promise((r) => setTimeout(r, ms)));

/** A page with a button that opens a sheet holding an autofocus field; the parent holds the field's value. */
function PromptPage({ removeOpener = false }: { removeOpener?: boolean }) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState('');
  return (
    <>
      <main id="main" tabIndex={-1}>
        {!(removeOpener && open) && (
          <button type="button" onClick={() => setOpen(true)}>
            Rename
          </button>
        )}
      </main>
      <Sheet open={open} onClose={() => setOpen(false)} title="Rename">
        <input aria-label="New name" value={value} onChange={(e) => setValue(e.target.value)} autoFocus data-autofocus />
      </Sheet>
    </>
  );
}

describe('Sheet focus', () => {
  it('returns focus to the opener after typing in an autofocus field', async () => {
    const page = await mount(<PromptPage />);
    const opener = page.querySelector('button')!;
    opener.focus();
    await act(async () => opener.click());
    await wait(80);
    const input = document.querySelector<HTMLInputElement>('input[aria-label="New name"]')!;
    expect(document.activeElement).toBe(input);
    // Each keystroke re-renders the parent (a new onClose): focus must stay in the field.
    for (const ch of 'Deep sea') {
      await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
        setter.call(input, input.value + ch);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      expect(document.activeElement).toBe(input);
    }
    expect(input.value).toBe('Deep sea');
    await key('Escape');
    await wait(50);
    expect(document.activeElement).toBe(opener);
  });

  it('falls back to the page when the opener has gone', async () => {
    const page = await mount(<PromptPage removeOpener />);
    const opener = page.querySelector('button')!;
    opener.focus();
    await act(async () => opener.click());
    await wait(80);
    await key('Escape');
    await wait(50);
    expect(document.activeElement?.id).toBe('main');
  });
});

describe('Escape', () => {
  /** A sheet with a menu and a button that opens a second sheet. */
  function Stack() {
    const [outer, setOuter] = useState(true);
    const [inner, setInner] = useState(false);
    return (
      <>
        <Sheet open={outer} onClose={() => setOuter(false)} title="Outer">
          <button type="button" onClick={() => setInner(true)}>
            Open inner
          </button>
          <Menu items={[{ label: 'Rename', onSelect: () => {} }]}>
            <button type="button">Options</button>
          </Menu>
        </Sheet>
        <Sheet open={inner} onClose={() => setInner(false)} title="Inner">
          <p>Inside</p>
        </Sheet>
      </>
    );
  }
  const button = (name: string) => [...document.querySelectorAll('button')].find((b) => b.textContent === name)!;
  // Sheets animate out, so what counts is which ones were asked to close.
  const open = () => ['Outer', 'Inner'].filter((t) => [...document.querySelectorAll('[role="dialog"]')].some((d) => d.textContent?.includes(t)));

  it('closes only the sheet on top, then the one below', async () => {
    await mount(<Stack />);
    await act(async () => button('Open inner').click());
    await wait(80);
    expect(open()).toEqual(['Outer', 'Inner']);
    await key('Escape');
    await wait(600);
    expect(open()).toEqual(['Outer']);
    await key('Escape');
    await wait(600);
    expect(open()).toEqual([]);
  });

  it('closes a menu in a sheet and leaves the sheet', async () => {
    await mount(<Stack />);
    await act(async () => button('Options').click());
    await wait(30);
    expect(document.querySelector('[role="menu"]')).not.toBeNull();
    await key('Escape');
    await wait(600);
    expect(document.querySelector('[role="menu"]')).toBeNull();
    expect(open()).toEqual(['Outer']);
  });
});

describe('Menu keyboard', () => {
  it('moves focus through the items, selects with Enter and returns to the button', async () => {
    const chosen = vi.fn();
    const page = await mount(
      <Menu
        items={[
          { label: 'Newest first', onSelect: () => chosen('newest') },
          { label: 'Oldest first', onSelect: () => chosen('oldest') },
        ]}
      >
        <button type="button">Sort</button>
      </Menu>,
    );
    const trigger = page.querySelector('button')!;
    trigger.focus();
    await act(async () => trigger.click());
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    await key('ArrowDown');
    expect(document.activeElement?.textContent).toBe('Newest first');
    await key('ArrowDown');
    expect(document.activeElement?.textContent).toBe('Oldest first');
    await key('ArrowUp');
    expect(document.activeElement?.textContent).toBe('Newest first');
    // Enter on a focused item clicks it once.
    await act(async () => (document.activeElement as HTMLElement).click());
    expect(chosen).toHaveBeenCalledTimes(1);
    expect(chosen).toHaveBeenCalledWith('newest');
    expect(document.activeElement).toBe(trigger);
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
  });

  it('Escape closes and returns focus; Tab closes', async () => {
    const page = await mount(
      <Menu items={[{ label: 'Rename', onSelect: () => {} }]}>
        <button type="button">More</button>
      </Menu>,
    );
    const trigger = page.querySelector('button')!;
    trigger.focus();
    await act(async () => trigger.click());
    await key('ArrowDown');
    expect(document.activeElement?.getAttribute('role')).toBe('menuitem');
    await key('Escape');
    expect(document.activeElement).toBe(trigger);
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    await act(async () => trigger.click());
    await key('ArrowDown');
    await key('Tab');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(trigger);
  });

  it('a controlled menu (no returnFocus) gives focus back to what opened it', async () => {
    const chosen = vi.fn();
    function Card() {
      const [anchor, setAnchor] = useState<MenuAnchor | null>(null);
      return (
        <>
          <button type="button" onClick={() => setAnchor({ x: 10, y: 10, w: 30, h: 30 })}>
            More actions
          </button>
          <MenuPopover open={!!anchor} anchor={anchor} items={[{ label: 'Rename', onSelect: chosen }]} onClose={() => setAnchor(null)} />
        </>
      );
    }
    const page = await mount(<Card />);
    const trigger = page.querySelector('button')!;
    trigger.focus();
    await act(async () => trigger.click());
    await key('ArrowDown');
    expect(document.activeElement?.textContent).toBe('Rename');
    await key('Escape');
    expect(document.activeElement).toBe(trigger);
    await act(async () => trigger.click());
    await key('ArrowDown');
    await act(async () => (document.activeElement as HTMLElement).click());
    expect(chosen).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(trigger);
  });
});

describe('Toasts', () => {
  afterEach(() => {
    vi.useRealTimers();
    useUI.setState({ toasts: [] });
  });
  const ids = () => useUI.getState().toasts.map((t) => t.id);

  it('waits while held, then closes soon after it is let go', () => {
    vi.useFakeTimers();
    const { pushToast, holdToast } = useUI.getState();
    const undo = pushToast({ title: 'Moved to Trash', action: { label: 'Undo', onClick: () => {} } });
    pushToast({ title: 'Saved' });
    holdToast(undo, true);
    vi.advanceTimersByTime(10_000);
    // The plain toast timed out; the held one is still up long after its 6 seconds.
    expect(ids()).toEqual([undo]);
    holdToast(undo, false);
    vi.advanceTimersByTime(1900);
    expect(ids()).toEqual([undo]);
    vi.advanceTimersByTime(200);
    expect(ids()).toEqual([]);
  });

  it('closes on time when let go before its time ran out', () => {
    vi.useFakeTimers();
    const { pushToast, holdToast } = useUI.getState();
    const id = pushToast({ title: 'Copied', duration: 1000 });
    holdToast(id, true);
    vi.advanceTimersByTime(400);
    holdToast(id, false);
    vi.advanceTimersByTime(601);
    expect(ids()).toEqual([]);
  });

  it('stays while focus is in it, and gives focus to the page when dismissed', async () => {
    await mount(
      <>
        <main id="main" tabIndex={-1} />
        <Toaster />
      </>,
    );
    const undo = vi.fn();
    await act(async () => {
      useUI.getState().pushToast({ title: 'Moved to Trash', action: { label: 'Undo', onClick: undo }, duration: 60 });
    });
    const action = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Undo')!;
    await act(async () => action.focus());
    await wait(200);
    expect(ids()).toHaveLength(1);
    const dismiss = document.querySelector<HTMLButtonElement>('button[aria-label="Dismiss"]')!;
    await act(async () => dismiss.focus());
    await act(async () => dismiss.click());
    await wait(60);
    expect(ids()).toEqual([]);
    expect(undo).not.toHaveBeenCalled();
    expect(document.activeElement?.id).toBe('main');
  });

  it('the action runs once and focus goes to the page', async () => {
    await mount(
      <>
        <main id="main" tabIndex={-1} />
        <Toaster />
      </>,
    );
    const undo = vi.fn();
    await act(async () => {
      useUI.getState().pushToast({ title: 'Moved to Trash', action: { label: 'Undo', onClick: undo } });
    });
    const action = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Undo')!;
    await act(async () => action.focus());
    await act(async () => action.click());
    await wait(60);
    expect(undo).toHaveBeenCalledTimes(1);
    expect(ids()).toEqual([]);
    expect(document.activeElement?.id).toBe('main');
  });
});
