import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/pwa/system', () => ({ notify: vi.fn(async () => true) }));

import { announceDone, announceError, announceResume, dismissResumeToast } from '@/ai/research/announce';
import { getSettings } from '@/stores/settings';
import { useUI } from '@/stores/ui';
import type { Job } from '@/types';

const job = (id: string, title: string): Job => ({ id, title, docId: `doc_${id}`, kind: 'research', request: {} }) as unknown as Job;
const toasts = () => useUI.getState().toasts;

beforeEach(() => {
  getSettings().set({ notifyOnComplete: false });
  useUI.setState({ toasts: [] });
});

describe('research announcements', () => {
  it('combines runs that finish while an earlier announcement is still up', () => {
    announceDone(job('a', 'Heat pumps'));
    expect(toasts()).toHaveLength(1);
    expect(toasts()[0]).toMatchObject({ title: 'Research ready', description: 'Heat pumps', action: { label: 'Open' } });
    announceDone(job('b', 'Tidal power'));
    announceDone(job('c', 'Grid batteries'));
    expect(toasts()).toHaveLength(1);
    expect(toasts()[0]).toMatchObject({ title: '3 research runs are finished', action: { label: 'View' } });

    // Once it is gone, the next run is announced on its own again.
    useUI.getState().dismissToast(toasts()[0].id);
    announceDone(job('d', 'Solar'));
    expect(toasts()[0]).toMatchObject({ title: 'Research ready', description: 'Solar' });
  });

  it('keeps finished and failed runs apart', () => {
    announceDone(job('a', 'Heat pumps'));
    announceError(job('b', 'Tidal power'), { kind: 'network', title: 'x', message: 'Check your connection.', retryable: true });
    expect(toasts().map((t) => t.tone)).toEqual(['success', 'danger']);
  });

  it('keeps quiet when the result has just appeared on the run’s own page', () => {
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    location.hash = '#/job/a';
    announceDone(job('a', 'Heat pumps'));
    announceError(job('a', 'Heat pumps'), { kind: 'network', title: 'x', message: 'Check your connection.', retryable: true });
    expect(toasts()).toHaveLength(0);

    // Another run, another page, further down the page or a hidden window: the toast is needed.
    announceDone(job('b', 'Tidal power'));
    expect(toasts().map((t) => t.description)).toEqual(['Tidal power']);
    useUI.setState({ toasts: [] });
    visibility.mockReturnValue('hidden');
    announceError(job('a', 'Heat pumps'), { kind: 'network', title: 'x', message: 'Check your connection.', retryable: true });
    expect(toasts()).toHaveLength(1);
    useUI.setState({ toasts: [] });
    visibility.mockReturnValue('visible');
    vi.stubGlobal('scrollY', 900);
    announceDone(job('c', 'Grid batteries'));
    location.hash = '#/job/d';
    announceDone(job('d', 'Solar'));
    expect(toasts()).toHaveLength(1);
    vi.unstubAllGlobals();
    visibility.mockRestore();
    location.hash = '';
  });

  it('takes the resume toast away only when no resumed run is left', () => {
    const cancel = vi.fn();
    announceResume(job('a', 'Heat pumps'), cancel);
    toasts()[0].action?.onClick();
    expect(cancel).toHaveBeenCalledOnce();
    announceResume(job('b', 'Tidal power'), cancel);
    expect(toasts()).toHaveLength(1);
    expect(toasts()[0].title).toBe('Picking up 2 research runs');
    dismissResumeToast('a');
    expect(toasts()).toHaveLength(1);
    dismissResumeToast('b');
    expect(toasts()).toHaveLength(0);
  });
});
