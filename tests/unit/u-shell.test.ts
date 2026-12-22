/** The app around its screens: storage, start-up, other windows, updates and what each device does with saved data. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Dexie from 'dexie';
import { db, kvSet } from '@/db/db';
import { OPEN_COPY, storageProblem } from '@/db/errors';
import { backupDue } from '@/features/data/safety';
import { clearAppStorage, webStorage } from '@/lib/appStorage';
import { browserName, installStartsEmpty, isSharedPagesAddress, mayBeCleared } from '@/pwa/platform';
import { DATA_CHANNEL } from '@/pwa/messages';
import { clearApiKey, getApiKey, setApiKey } from '@/stores/apiKey';
import { getSettings, useSettings } from '@/stores/settings';
import { useUI } from '@/stores/ui';
import type { Job } from '@/types';

vi.mock('@/ai/jobs', () => ({ initJobRunner: vi.fn() }));
vi.mock('@/ai/client', () => ({ refreshLiveModels: vi.fn() }));

const DAY = 86_400_000;
const KEY = 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz';
const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));

afterEach(() => {
  vi.restoreAllMocks();
  useUI.setState({ openProblem: null, toasts: [], confirm: null });
  setApiKey('');
});

describe('data saved outside the database', () => {
  it('clears the app’s own entries only', () => {
    localStorage.setItem('urnd-doc-draft:1', 'x');
    localStorage.setItem('someone-else', 'y');
    sessionStorage.setItem('urnd-api-key', KEY);
    clearAppStorage('local');
    clearAppStorage('session');
    expect(localStorage.getItem('urnd-doc-draft:1')).toBeNull();
    expect(localStorage.getItem('someone-else')).toBe('y');
    expect(sessionStorage.getItem('urnd-api-key')).toBeNull();
    localStorage.clear();
  });

  it('copes with a browser that refuses to hand storage over', () => {
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new DOMException('no', 'SecurityError');
    });
    expect(webStorage('local')).toBeUndefined();
    expect(() => clearAppStorage('local')).not.toThrow();
  });
});

describe('the API key in several windows', () => {
  it('follows a change made in another window', () => {
    setApiKey(KEY);
    localStorage.removeItem('urnd-api-key');
    window.dispatchEvent(new StorageEvent('storage', { key: 'urnd-api-key', newValue: null }));
    expect(getApiKey()).toBe('');
  });

  it('forgets a key kept for one session when it is removed elsewhere', async () => {
    setApiKey(KEY, false);
    expect(sessionStorage.getItem('urnd-api-key')).toBe(KEY);
    const other = new BroadcastChannel(DATA_CHANNEL);
    other.postMessage({ type: 'key-removed' });
    await vi.waitFor(() => expect(getApiKey()).toBe(''));
    expect(sessionStorage.getItem('urnd-api-key')).toBeNull();
    other.close();
  });

  it('tells the others when it is removed here, without the key', async () => {
    setApiKey(KEY);
    const heard: unknown[] = [];
    const other = new BroadcastChannel(DATA_CHANNEL);
    other.onmessage = (e: MessageEvent) => heard.push(e.data);
    clearApiKey();
    await vi.waitFor(() => expect(heard).toEqual([{ type: 'key-removed' }]));
    other.close();
  });
});

describe('settings in several windows', () => {
  const saved = (theme: string, version: number) => JSON.stringify({ state: { ...getSettings(), theme }, version });
  const changedElsewhere = (value: string) => {
    localStorage.setItem('urnd-settings', value);
    window.dispatchEvent(new StorageEvent('storage', { key: 'urnd-settings', newValue: value }));
  };

  it('takes over what another window saved', async () => {
    getSettings().set({ theme: 'dark' });
    changedElsewhere(saved('light', 1));
    await vi.waitFor(() => expect(getSettings().theme).toBe('light'));
  });

  it('leaves settings of another version of the app alone', async () => {
    getSettings().set({ theme: 'dark' });
    changedElsewhere(saved('light', 2));
    await tick();
    expect(getSettings().theme).toBe('dark');
  });

  it('keeps what still makes sense when the format changes', async () => {
    localStorage.setItem('urnd-settings', JSON.stringify({ state: { theme: 'light', accent: 'nonsense', budgetMonthlyUsd: 25 }, version: 0 }));
    await useSettings.persist.rehydrate();
    expect(getSettings().theme).toBe('light');
    expect(getSettings().accent).not.toBe('nonsense');
    expect(JSON.parse(localStorage.getItem('urnd-settings')!).version).toBe(1);
  });
});

describe('opening the library', () => {
  it('knows storage that is turned off from storage that is full', () => {
    expect(storageProblem(new Dexie.MissingAPIError('IndexedDB API missing'))).toBe('blocked');
    expect(storageProblem(Object.assign(new Error('User denied permission to access the database.'), { name: 'UnknownError' }))).toBe('blocked');
    expect(storageProblem(Object.assign(new Error('Internal error opening backing store'), { name: 'UnknownError' }))).toBeUndefined();
    expect(storageProblem(Object.assign(new Error('full'), { name: 'QuotaExceededError' }))).toBe('full');
  });

  it('tries again when it fails for no clear reason, and carries on when that works', async () => {
    const { openLibrary } = await import('@/app/startup');
    const open = vi.spyOn(db, 'open').mockRejectedValueOnce(new Error('Internal error'));
    expect(await openLibrary(1)).toBe(true);
    expect(open).toHaveBeenCalledTimes(2);
    expect(useUI.getState().openProblem).toBeNull();
  });

  it('says so when it can’t be opened', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { openLibrary } = await import('@/app/startup');
    const open = vi.spyOn(db, 'open').mockRejectedValue(new Error('Internal error'));
    expect(await openLibrary(1)).toBe(false);
    expect(open).toHaveBeenCalledTimes(3);
    expect(useUI.getState().openProblem).toBe('failed');
    expect(OPEN_COPY.failed.message).toContain('Nothing has been deleted');

    open.mockClear().mockRejectedValue(Object.assign(new Error('blocked'), { name: 'SecurityError' }));
    expect(await openLibrary(1)).toBe(false);
    expect(open).toHaveBeenCalledTimes(1);
    expect(useUI.getState().openProblem).toBe('blocked');
  });
});

describe('starting up', () => {
  const job = (id: string, status: Job['status']) => ({ id, status, createdAt: 1, updatedAt: 1, title: id }) as unknown as Job;
  beforeEach(() => db.jobs.clear());

  it('loads the research engine only when research was cut off', async () => {
    const { runStartupTasks } = await import('@/app/startup');
    const { initJobRunner } = await import('@/ai/jobs');
    vi.mocked(initJobRunner).mockClear();
    await db.jobs.put(job('j_done', 'done'));
    void runStartupTasks();
    await tick(60);
    expect(initJobRunner).not.toHaveBeenCalled();

    await db.jobs.put(job('j_running', 'researching'));
    void runStartupTasks();
    await vi.waitFor(() => expect(initJobRunner).toHaveBeenCalledTimes(1));
  });
});

describe('the list of models', () => {
  const model = (id: string) => ({ id, name: id }) as never;

  beforeEach(() => {
    setApiKey(KEY);
    getSettings().set({ liveModels: [model('claude-opus-5-6'), model('claude-haiku-5-5')], liveModelsAt: Date.now() - 4 * DAY });
    getSettings().setDefaults({ models: { lead: 'claude-opus-5-6', research: 'claude-opus-5-6', writer: 'claude-opus-5-6', utility: 'claude-haiku-5-5' } as never });
  });

  it('is fetched again after a few days, and not before', async () => {
    const { refreshModelsIfOld } = await import('@/ai/modelUpdates');
    const { refreshLiveModels } = await import('@/ai/client');
    const fetchModels = vi.mocked(refreshLiveModels).mockReset().mockResolvedValue([model('claude-opus-5-6'), model('claude-haiku-5-5')]);
    getSettings().set({ liveModelsAt: Date.now() - DAY });
    await refreshModelsIfOld();
    expect(fetchModels).not.toHaveBeenCalled();
    getSettings().set({ liveModelsAt: Date.now() - 4 * DAY });
    await refreshModelsIfOld();
    expect(fetchModels).toHaveBeenCalledTimes(1);
    expect(useUI.getState().toasts).toHaveLength(0);
  });

  it('says once which chosen model is gone, and changes nothing by itself', async () => {
    const { refreshModelsIfOld } = await import('@/ai/modelUpdates');
    const { refreshLiveModels } = await import('@/ai/client');
    vi.mocked(refreshLiveModels).mockReset().mockResolvedValue([model('claude-haiku-5-5')]);
    const chosen = getSettings().defaults.models;
    await refreshModelsIfOld();
    expect(useUI.getState().toasts.map((t) => t.title)).toEqual(['Claude Opus 5.6 is no longer available on your key']);
    expect(getSettings().defaults.models).toEqual(chosen);
  });

  it('stays quiet without a key, offline, and when fetching fails', async () => {
    const { refreshModelsIfOld } = await import('@/ai/modelUpdates');
    const { refreshLiveModels } = await import('@/ai/client');
    const fetchModels = vi.mocked(refreshLiveModels).mockReset().mockRejectedValue(new Error('401'));
    await refreshModelsIfOld();
    expect(fetchModels).toHaveBeenCalledTimes(1);
    expect(useUI.getState().toasts).toHaveLength(0);
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await refreshModelsIfOld();
    vi.restoreAllMocks();
    setApiKey('');
    await refreshModelsIfOld();
    expect(fetchModels.mock.calls.length).toBeLessThanOrEqual(1);
  });
});

describe('updating the app', () => {
  beforeEach(() => db.jobs.clear());

  it('reloads at once when nothing is running', async () => {
    const { applyUpdate, connectUpdates, reportUpdateState } = await import('@/pwa/updates');
    const apply = vi.fn(async () => {});
    connectUpdates({ check: async () => {}, apply });
    reportUpdateState({ needRefresh: true });
    expect(await applyUpdate()).toBe('applied');
    expect(apply).toHaveBeenCalledTimes(1);
  });

  it('asks first while research is running', async () => {
    const { applyUpdate, connectUpdates, reportUpdateState } = await import('@/pwa/updates');
    const apply = vi.fn(async () => {});
    connectUpdates({ check: async () => {}, apply });
    reportUpdateState({ needRefresh: true });
    await db.jobs.put({ id: 'j_1', status: 'writing', createdAt: 1, updatedAt: 1 } as unknown as Job);

    const waiting = applyUpdate();
    await vi.waitFor(() => expect(useUI.getState().confirm).toBeTruthy());
    expect(useUI.getState().confirm!.title).toBe('Reload while research is running?');
    useUI.getState().confirm!.resolve(false);
    expect(await waiting).toBe('later');
    expect(apply).not.toHaveBeenCalled();

    const again = applyUpdate();
    await vi.waitFor(() => expect(useUI.getState().confirm).toBeTruthy());
    useUI.getState().confirm!.resolve(true);
    expect(await again).toBe('applied');
    expect(apply).toHaveBeenCalledTimes(1);
  });
});

describe('what each device does with saved data', () => {
  const iphone = { platform: 'ios', browser: 'safari' } as const;
  const iphoneChrome = { platform: 'ios', browser: 'chrome' } as const;
  const mac = { platform: 'desktop', browser: 'safari' } as const;
  const android = { platform: 'android', browser: 'chrome' } as const;
  const windows = { platform: 'desktop', browser: 'edge' } as const;

  it('knows where an installed app starts empty', () => {
    expect([iphone, iphoneChrome, mac].every(installStartsEmpty)).toBe(true);
    expect([android, windows].some(installStartsEmpty)).toBe(false);
  });

  it('knows where an unused library may be deleted', () => {
    expect(mayBeCleared({ ...iphone, installed: false }, false)).toBe(true);
    expect(mayBeCleared({ ...iphone, installed: true }, false)).toBe(false);
    expect(mayBeCleared({ ...mac, installed: false }, true)).toBe(false);
    expect(mayBeCleared({ ...android, installed: false }, false)).toBe(false);
  });

  it('names the browser', () => {
    expect(browserName('safari')).toBe('Safari');
    expect(browserName('other')).toBe('this browser');
    expect(browserName(undefined)).toBe('this browser');
  });

  it('recognises an address shared by several sites', () => {
    expect(isSharedPagesAddress('someone.github.io')).toBe(true);
    expect(isSharedPagesAddress('research.example.com')).toBe(false);
    expect(isSharedPagesAddress('github.io.example.com')).toBe(false);
  });

  it('asks for a backup sooner where the library isn’t protected', async () => {
    const now = Date.now();
    expect(backupDue(now - 8 * DAY, false, now)).toBe(true);
    expect(backupDue(now - 8 * DAY, true, now)).toBe(false);
    expect(backupDue(now - 31 * DAY, true, now)).toBe(true);
    expect(backupDue(0, true, now)).toBe(true);
    await kvSet('data.lastBackupAt', now);
  });
});
