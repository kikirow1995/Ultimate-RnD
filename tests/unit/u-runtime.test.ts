import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runtime, useRuntime } from '@/stores/runtime';

const agent = (id = 'a1') => useRuntime.getState().jobs.j?.agents[id];

beforeEach(() => {
  vi.useFakeTimers();
  runtime().clear('j');
});
afterEach(() => {
  runtime().clear('j');
  vi.useRealTimers();
});

describe('live agent text', () => {
  it('gathers what streams in and applies it a few times a second', () => {
    const changes = vi.fn();
    const stop = useRuntime.subscribe(changes);
    for (const word of ['Grid ', 'batteries ', 'grew.']) runtime().appendAgent('j', 'a1', 'text', word);
    runtime().appendAgent('j', 'a2', 'thinking', 'Compare the sources.');
    expect(changes).not.toHaveBeenCalled();
    vi.advanceTimersByTime(200);
    stop();
    expect(changes).toHaveBeenCalledOnce();
    expect(agent()?.text).toBe('Grid batteries grew.');
    expect(agent('a2')?.thinking).toBe('Compare the sources.');
  });

  it('keeps the order when something else about the agent changes', () => {
    runtime().appendAgent('j', 'a1', 'text', 'First try');
    runtime().patchAgent('j', 'a1', { text: '' });
    runtime().appendAgent('j', 'a1', 'text', 'Second try');
    vi.advanceTimersByTime(200);
    expect(agent()?.text).toBe('Second try');
  });

  it('shows everything when a run ends, and nothing comes back after it is cleared', () => {
    runtime().appendAgent('j', 'a1', 'text', 'The end.');
    runtime().detach('j');
    expect(agent()?.text).toBe('The end.');
    runtime().appendAgent('j', 'a1', 'text', ' More.');
    runtime().clear('j');
    vi.advanceTimersByTime(200);
    expect(useRuntime.getState().jobs.j).toBeUndefined();
  });
});
