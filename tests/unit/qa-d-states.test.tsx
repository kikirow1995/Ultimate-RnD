/**
 * Document states: the "still being written" banner only says so while its run is running (a
 * paused or failed run says what happened instead), and relative times read correctly in the
 * middle of a sentence ("edited yesterday", "moved to the Trash on 9 Dec").
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { db } from '@/db/db';
import { timeAgo } from '@/lib/utils';
import type { Doc, Job, ResearchRequest } from '@/types';
import { StatusBanners } from '@/features/doc/body/StatusBanners';
import { DocTrashed } from '@/features/doc/DocStates';
import { timeAgoInline } from '@/features/doc/lib/when';

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

let mounted: { root: Root; container: HTMLElement }[] = [];
afterEach(async () => {
  for (const { root, container } of mounted) {
    await act(async () => root.unmount());
    container.remove();
  }
  mounted = [];
});

const settle = async () => {
  for (let i = 0; i < 4; i++) await act(async () => new Promise((r) => setTimeout(r, 20)));
};

async function mount(node: ReactNode): Promise<HTMLElement> {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  mounted.push({ root, container });
  await act(async () => root.render(node));
  await settle();
  return container;
}

const doc = (patch: Partial<Doc> = {}): Doc =>
  ({ id: 'd_qa', title: 'Heat pumps', content: '## Early findings\n\nText.', sources: [], tags: [], status: 'generating', kind: 'research', meta: { jobId: 'j_qa' }, createdAt: 1, updatedAt: 1, deletedAt: null, ...patch }) as Doc;

const job = (patch: Partial<Job> = {}): Job =>
  ({ id: 'j_qa', kind: 'research', status: 'researching', request: { topic: 'Heat pumps' } as ResearchRequest, title: 'Heat pumps', agents: [], sources: [], log: [], usage: {}, createdAt: 1, updatedAt: 1, ...patch }) as Job;

describe('StatusBanners for a document that is still being written', () => {
  beforeEach(async () => {
    await db.jobs.clear();
  });

  it('names the phase and links to the run while it runs', async () => {
    await db.jobs.put(job());
    const el = await mount(<StatusBanners doc={doc()} />);
    expect(el.textContent).toContain('This document is still being written');
    expect(el.textContent).toContain('Agents are researching. It updates here as soon as it is ready.');
    const link = el.querySelector('a');
    expect(link?.textContent).toContain('Watch live');
    expect(link?.getAttribute('href')).toMatch(/\/job\/j_qa$/);
  });

  it('says the writing is paused when the run was interrupted', async () => {
    await db.jobs.put(job({ status: 'interrupted' }));
    const el = await mount(<StatusBanners doc={doc()} />);
    expect(el.textContent).toContain('Writing paused');
    expect(el.textContent).toContain('The app was closed while it ran. Open the run to resume it.');
    expect(el.textContent).not.toContain('still being written');
    expect(el.querySelector('a')?.textContent).toContain('Open the run');
  });

  it('says the research stopped when the run failed or was cancelled', async () => {
    await db.jobs.put(job({ status: 'error', error: 'Claude is overloaded right now.' }));
    const el = await mount(<StatusBanners doc={doc()} />);
    expect(el.textContent).toContain('The research stopped before it finished');
    expect(el.textContent).toContain('Claude is overloaded right now.');
    expect(el.textContent).not.toContain('still being written');

    await act(async () => {
      await db.jobs.put(job({ status: 'cancelled' }));
    });
    await settle();
    expect(el.textContent).toContain('What was written so far is below.');
  });

  it('follows the run live: paused, then running again', async () => {
    await db.jobs.put(job({ status: 'interrupted' }));
    const el = await mount(<StatusBanners doc={doc()} />);
    expect(el.textContent).toContain('Writing paused');
    await act(async () => {
      await db.jobs.update('j_qa', { status: 'writing' });
    });
    await settle();
    expect(el.textContent).toContain('Writing it up. It updates here as soon as it is ready.');
  });

  it('does not wait for a run that is not there (an imported or very old document)', async () => {
    const el = await mount(<StatusBanners doc={doc({ meta: undefined })} />);
    expect(el.textContent).toBe('');
    expect((await mount(<StatusBanners doc={doc({ meta: { jobId: 'j_gone' } as Doc['meta'] })} />)).textContent).toBe('');
  });
});

describe('timeAgoInline', () => {
  const now = new Date(2026, 11, 19, 15, 0).getTime();
  const DAY = 86_400_000;

  it('reads well after a verb', () => {
    expect(timeAgoInline(now - 10_000, { now })).toBe('just now');
    expect(timeAgoInline(now - 5 * 60_000, { now })).toBe('5m ago');
    expect(timeAgoInline(now - 3 * 3_600_000, { now })).toBe('3h ago');
    expect(timeAgoInline(now - 20 * 3_600_000, { now })).toBe('yesterday');
    expect(timeAgoInline(now - 3 * DAY, { now })).toBe(`on ${timeAgo(now - 3 * DAY, now)}`);
    expect(timeAgoInline(now - 40 * DAY, { now })).toBe(`on ${timeAgo(now - 40 * DAY, now)}`);
  });

  it('reads well after "from"', () => {
    expect(timeAgoInline(now - 20 * 3_600_000, { now, on: false })).toBe('yesterday');
    expect(timeAgoInline(now - 3 * DAY, { now, on: false })).toBe(timeAgo(now - 3 * DAY, now));
    expect(timeAgoInline(now - 5 * 60_000, { now, on: false })).toBe('5m ago');
  });

  it('is used by the Trash state', async () => {
    const el = await mount(<DocTrashed doc={doc({ status: 'ready', deletedAt: Date.now() - 10 * DAY })} />);
    expect(el.textContent).toMatch(/Heat pumps was moved to the Trash on [^.]+\. Restore it to read and edit it again\./);
    const yesterday = await mount(<DocTrashed doc={doc({ status: 'ready', deletedAt: new Date(new Date().setHours(0, 0, 0, 0)).getTime() - 3_600_000 })} />);
    expect(yesterday.textContent).toContain('was moved to the Trash yesterday.');
  });
});
