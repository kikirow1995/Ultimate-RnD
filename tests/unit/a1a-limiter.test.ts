import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import {
  acquireSlot,
  currentLimit,
  limiterSnapshot,
  MAX_PARALLEL,
  subscribeLimiter,
  useLimiter,
  withSlot,
  type ReleaseSlot,
} from '@/ai/limiter';
import { getSettings } from '@/stores/settings';

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** Track the order in which queued acquires are granted. */
function tracked(order: string[], name: string, signal?: AbortSignal): Promise<ReleaseSlot> {
  return acquireSlot(signal).then((release) => {
    order.push(name);
    return release;
  });
}

beforeEach(() => {
  getSettings().set({ maxParallel: 2 });
});

afterEach(() => {
  expect(limiterSnapshot()).toMatchObject({ active: 0, queued: 0 });
});

describe('limiter', () => {
  it('grants up to the limit at once and queues the rest first in, first out', async () => {
    const queued: string[] = [];
    const r1 = await acquireSlot(undefined, () => queued.push('1'));
    const r2 = await acquireSlot(undefined, () => queued.push('2'));
    expect(limiterSnapshot()).toEqual({ active: 2, queued: 0, limit: 2 });
    const order: string[] = [];
    const p3 = acquireSlot(undefined, () => queued.push('3')).then((r) => (order.push('3'), r));
    const p4 = acquireSlot(undefined, () => queued.push('4')).then((r) => (order.push('4'), r));
    expect(limiterSnapshot()).toEqual({ active: 2, queued: 2, limit: 2 });
    expect(queued).toEqual(['3', '4']);

    r1();
    const r3 = await p3;
    expect(order).toEqual(['3']);
    // Releasing twice frees only one slot.
    r1();
    await tick();
    expect(limiterSnapshot()).toMatchObject({ active: 2, queued: 1 });

    r2();
    const r4 = await p4;
    expect(order).toEqual(['3', '4']);
    r3();
    r4();
  });

  it('never runs more than the limit and starts tasks in order', async () => {
    getSettings().set({ maxParallel: 3 });
    let running = 0;
    let peak = 0;
    const started: number[] = [];
    const tasks = Array.from({ length: 10 }, (_, i) =>
      withSlot(async () => {
        started.push(i);
        running++;
        peak = Math.max(peak, running);
        await new Promise((resolve) => setTimeout(resolve, 5 + ((i * 7) % 4)));
        running--;
        return i * 2;
      }),
    );
    expect(await Promise.all(tasks)).toEqual(Array.from({ length: 10 }, (_, i) => i * 2));
    expect(peak).toBe(3);
    expect(started).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it('removes a waiter whose signal aborts, and refuses an aborted signal', async () => {
    getSettings().set({ maxParallel: 1 });
    const holder = await acquireSlot();
    const order: string[] = [];
    const controller = new AbortController();
    const a = tracked(order, 'a', controller.signal);
    const b = tracked(order, 'b');
    expect(limiterSnapshot().queued).toBe(2);
    controller.abort();
    await expect(a).rejects.toMatchObject({ name: 'AbortError' });
    expect(limiterSnapshot().queued).toBe(1);
    await expect(acquireSlot(AbortSignal.abort())).rejects.toMatchObject({ name: 'AbortError' });
    expect(limiterSnapshot().queued).toBe(1);
    holder();
    const rb = await b;
    expect(order).toEqual(['b']);
    rb();
  });

  it('ignores an abort after the slot was granted', async () => {
    const controller = new AbortController();
    const release = await acquireSlot(controller.signal);
    controller.abort();
    expect(limiterSnapshot().active).toBe(1);
    release();
  });

  it('starts queued requests as soon as the limit is raised', async () => {
    getSettings().set({ maxParallel: 1 });
    const order: string[] = [];
    const r1 = await acquireSlot();
    const p2 = tracked(order, '2');
    const p3 = tracked(order, '3');
    expect(limiterSnapshot()).toEqual({ active: 1, queued: 2, limit: 1 });
    getSettings().set({ maxParallel: 3 });
    const [r2, r3] = await Promise.all([p2, p3]);
    expect(order).toEqual(['2', '3']);
    expect(limiterSnapshot()).toEqual({ active: 3, queued: 0, limit: 3 });

    // Lowering it doesn't stop running requests; new ones wait until enough have finished.
    getSettings().set({ maxParallel: 1 });
    const p4 = tracked(order, '4');
    r1();
    r2();
    await tick();
    expect(order).toEqual(['2', '3']);
    r3();
    const r4 = await p4;
    expect(order).toEqual(['2', '3', '4']);
    r4();
  });

  it('clamps the limit to 1–12', () => {
    const limitFor = (value: number) => {
      getSettings().set({ maxParallel: value });
      return currentLimit();
    };
    expect(limitFor(0)).toBe(1);
    expect(limitFor(-3)).toBe(1);
    expect(limitFor(2.7)).toBe(2);
    expect(limitFor(50)).toBe(MAX_PARALLEL);
    expect(limitFor(Number.NaN)).toBe(1);
    expect(limitFor(12)).toBe(12);
  });

  it('releases the slot when the task throws', async () => {
    await expect(
      withSlot(async () => {
        throw new Error('task failed');
      }),
    ).rejects.toThrow('task failed');
    expect(limiterSnapshot().active).toBe(0);
  });

  it('notifies subscribers only when the numbers change', async () => {
    const seen: { active: number; queued: number }[] = [];
    const unsubscribe = subscribeLimiter(() => seen.push({ active: limiterSnapshot().active, queued: limiterSnapshot().queued }));
    const before = limiterSnapshot();
    getSettings().set({ maxParallel: 2 });
    expect(limiterSnapshot()).toBe(before);
    const release = await acquireSlot();
    release();
    unsubscribe();
    const again = await acquireSlot();
    again();
    expect(seen).toEqual([
      { active: 1, queued: 0 },
      { active: 0, queued: 0 },
    ]);
  });
});

describe('useLimiter', () => {
  it('re-renders with live counts', async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    getSettings().set({ maxParallel: 1 });
    const container = document.createElement('div');
    const root = createRoot(container);
    function Probe() {
      const { active, queued, limit } = useLimiter();
      return createElement('span', null, `${active}/${limit} running, ${queued} waiting`);
    }
    await act(async () => root.render(createElement(Probe)));
    expect(container.textContent).toBe('0/1 running, 0 waiting');
    let r1!: ReleaseSlot;
    let p2!: Promise<ReleaseSlot>;
    await act(async () => {
      r1 = await acquireSlot();
      p2 = acquireSlot();
    });
    expect(container.textContent).toBe('1/1 running, 1 waiting');
    let r2!: ReleaseSlot;
    await act(async () => {
      r1();
      r2 = await p2;
    });
    expect(container.textContent).toBe('1/1 running, 0 waiting');
    await act(async () => r2());
    expect(container.textContent).toBe('0/1 running, 0 waiting');
    await act(async () => root.unmount());
  });
});
