/**
 * Inside Claude: keeps a private copy of the library in the person's Claude account, so it is
 * there on every device they open the app on. The database on this device stays the one the app
 * reads and writes; this only carries changes back and forth.
 *
 * In the account, under data/users/<id>/lib:
 * - index/<key>: one small entry per record, { k, r, at, n } with key "docs.abc", revision,
 *   time and number of pieces. Small records are kept in the entry itself (`d`). A deleted
 *   record leaves { del: true }, because "not in the list" never counts as deleted.
 * - parts/<key>.<revision>.<i>: the record, compressed, in pieces that fit a stored document.
 *
 * On the device, the `cloud` table holds the revision and a stamp for each record as it was when
 * both sides last agreed. A record whose stamp differs now was changed here; one that is gone was
 * deleted here. No screen has to report its changes, and nothing is missed if the app closes.
 */
import { deflateSync, inflateSync, strFromU8, strToU8 } from 'fflate';
import Dexie, { type Table } from 'dexie';
import { db, type CloudRow } from '@/db/db';
import { repairIntegrity, applySettings } from '@/features/data/backup';
import { BACKUP_FORMAT, BACKUP_VERSION, isTerminalJob, mergeDoc, parseBackup, pickBackupSettings, sanitizeSettings } from '@/features/data/backupFormat';
import { hashHue, sleep, uid } from '@/lib/utils';
import { getSettings, useSettings } from '@/stores/settings';
import type { ChatThread, Doc, DocVersion, Folder, Job } from '@/types';
import { claudeFor, codeOf, type CloudDb } from './claude';
import { useSync } from './syncState';

const set = useSync.setState;

/* ───────────────────────────── Records ───────────────────────────── */

const TABLES = ['folders', 'docs', 'versions', 'chats', 'jobs'] as const;
type TableName = (typeof TABLES)[number];
type Row = Folder | Doc | DocVersion | ChatThread | Job;
const SETTINGS_KEY = 'settings.main';

const tableOf = (name: TableName) => db[name] as unknown as Table<Row, string>;

/** Ids are letters and digits; one from an old backup may hold others, which a path can't. */
const keyOf = (table: TableName, id: string): string => `${table}.${id.replace(/[^A-Za-z0-9_-]/g, (c) => `~${c.charCodeAt(0).toString(16).padStart(4, '0')}`)}`;

function parseKey(key: string): { table: TableName; id: string } | null {
  const dot = key.indexOf('.');
  const table = TABLES.find((t) => t === key.slice(0, dot));
  return table ? { table, id: key.slice(dot + 1).replace(/~([0-9a-f]{4})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16))) } : null;
}

/* Where reading stopped isn't worth sending the document for: it travels with the next real change. */
const docStamp = (d: Pick<Doc, 'updatedAt' | 'changedAt' | 'status' | 'title'>) => `${d.updatedAt}|${d.changedAt ?? 0}|${d.status}|${hashHue(d.title)}`;
const jobStamp = (j: Pick<Job, 'updatedAt' | 'status' | 'seen'>) => `${j.updatedAt}|${j.status}|${j.seen ? 1 : 0}`;
const folderStamp = (f: Folder) => JSON.stringify(f, Object.keys(f).sort());

function stampOf(table: TableName, row: Row): string {
  switch (table) {
    case 'folders':
      return folderStamp(row as Folder);
    case 'docs':
      return docStamp(row as Doc);
    case 'versions':
      return '1';
    case 'chats':
      return String((row as ChatThread).updatedAt);
    case 'jobs':
      return jobStamp(row as Job);
  }
}

/** Still being written here: it goes to the account when it is finished. */
const settled = (d: Pick<Doc, 'status'>) => d.status === 'ready' || d.status === 'error';

/** Every record here that belongs in the account, with its stamp. Reads no long texts. */
async function localStamps(): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const [folders, docs, versions, jobs] = await Promise.all([db.folders.toArray(), db.docList.toArray(), db.versions.toCollection().primaryKeys(), db.jobList.toArray()]);
  for (const f of folders) out.set(keyOf('folders', f.id), folderStamp(f));
  for (const d of docs) if (settled(d)) out.set(keyOf('docs', d.id), docStamp(d));
  for (const id of versions) out.set(keyOf('versions', id), '1');
  for (const j of jobs) if (isTerminalJob(j)) out.set(keyOf('jobs', j.id), jobStamp(j));
  await db.chats.orderBy('updatedAt').eachKey((at, cursor) => void out.set(keyOf('chats', String(cursor.primaryKey)), String(at)));
  return out;
}

/** Records that exist here but don't count as settled: their absence above is no deletion. */
async function unsettledKeys(): Promise<Set<string>> {
  const [docs, jobs] = await Promise.all([db.docList.toArray(), db.jobList.toArray()]);
  return new Set([...docs.filter((d) => !settled(d)).map((d) => keyOf('docs', d.id)), ...jobs.filter((j) => !isTerminalJob(j)).map((j) => keyOf('jobs', j.id))]);
}

const settingsText = () => JSON.stringify(pickBackupSettings(getSettings()));

/* ───────────────────────────── The account's side ───────────────────────────── */

interface Entry {
  k: string;
  r: string;
  at: number;
  n: number;
  d?: string;
  del?: boolean;
}

/** One stored document holds 256 KiB; the rest of the entry needs a little of that. */
const PART_CHARS = 200_000;
/** Up to this size a record is kept in its index entry. */
const INLINE_CHARS = 3_000;
/** A record this large (over 10 MB compressed) stays on this device. */
const MAX_PARTS = 70;

function toEntry(raw: Record<string, unknown> | undefined): Entry | null {
  if (!raw || typeof raw.k !== 'string' || typeof raw.r !== 'string') return null;
  return {
    k: raw.k,
    r: raw.r,
    at: typeof raw.at === 'number' ? raw.at : 0,
    n: typeof raw.n === 'number' ? raw.n : 0,
    ...(typeof raw.d === 'string' ? { d: raw.d } : {}),
    ...(raw.del === true ? { del: true } : {}),
  };
}

export function pack(text: string): string {
  const bytes = deflateSync(strToU8(text), { level: 6 });
  let out = '';
  for (let i = 0; i < bytes.length; i += 0x6000) out += btoa(String.fromCharCode(...bytes.subarray(i, i + 0x6000)));
  return out;
}

export function unpack(packed: string): string {
  const raw = atob(packed);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return strFromU8(inflateSync(bytes));
}

/** The account's copy, or part of it, is out of reach for now. */
class Unreachable extends Error {}

/** One more try after a short pause when the storage says it is busy. */
async function patiently<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    if (codeOf(err) !== 'unavailable') throw err;
    await sleep(400 + Math.random() * 1200);
    return run();
  }
}

class Account {
  constructor(
    private readonly cloud: CloudDb,
    private readonly root: string,
  ) {}

  private entryDoc = (key: string) => this.cloud.doc(`${this.root}/index/${key}`);
  private partDoc = (key: string, rev: string, i: number) => this.cloud.doc(`${this.root}/parts/${key}.${rev}.${i}`);

  /** Every entry. `complete` is false when only what this device remembered could be read. */
  async list(): Promise<{ entries: Entry[]; complete: boolean }> {
    const entries: Entry[] = [];
    let complete = true;
    for (let after = ''; ; ) {
      const query = this.cloud.collection(`${this.root}/index`).orderBy('k').limit(1000);
      const page = await patiently(() => (after ? query.where('k', '>', after) : query).get());
      if (page.metadata.fromCache) complete = false;
      const found = page.docs.map((d) => toEntry(d.data())).filter((e): e is Entry => !!e);
      entries.push(...found);
      const last = found[found.length - 1]?.k;
      if (page.docs.length < 1000 || !last || last <= after) return { entries, complete };
      after = last;
    }
  }

  async entry(key: string): Promise<Entry | null> {
    const doc = await patiently(() => this.entryDoc(key).get());
    if (doc.metadata.fromCache) throw new Unreachable();
    return doc.exists ? toEntry(doc.data()) : null;
  }

  /** What an entry stands for, or null when it was replaced while being read. */
  async read(e: Entry): Promise<unknown> {
    let packed = e.d ?? '';
    if (!e.d) {
      const parts = await Promise.all(Array.from({ length: e.n }, (_, i) => patiently(() => this.partDoc(e.k, e.r, i).get())));
      for (const p of parts) {
        const d = p.exists ? p.data()?.d : undefined;
        if (typeof d !== 'string') return null;
        packed += d;
      }
    }
    try {
      return JSON.parse(unpack(packed));
    } catch {
      return null;
    }
  }

  /** Save a record under a new revision. The pieces go first, so an entry never points at nothing. */
  async write(key: string, text: string, old: Pick<Entry, 'r' | 'n'> | null): Promise<{ rev: string; parts: number } | null> {
    const packed = pack(text);
    const rev = uid();
    const inline = packed.length <= INLINE_CHARS;
    const n = inline ? 0 : Math.ceil(packed.length / PART_CHARS);
    if (n > MAX_PARTS) return null;
    for (let i = 0; i < n; i++) await patiently(() => this.partDoc(key, rev, i).set({ d: packed.slice(i * PART_CHARS, (i + 1) * PART_CHARS) }));
    await patiently(() => this.entryDoc(key).set({ k: key, r: rev, at: Date.now(), n, ...(inline ? { d: packed } : {}) }));
    if (old) await this.dropParts(key, old);
    return { rev, parts: n };
  }

  async bury(key: string, old: Pick<Entry, 'r' | 'n'> | null): Promise<string> {
    const rev = uid();
    await patiently(() => this.entryDoc(key).set({ k: key, r: rev, at: Date.now(), n: 0, del: true }));
    if (old) await this.dropParts(key, old);
    return rev;
  }

  /** Space, not correctness: a piece left behind harms nothing. */
  private async dropParts(key: string, old: Pick<Entry, 'r' | 'n'>): Promise<void> {
    for (let i = 0; i < old.n; i++) await this.partDoc(key, old.r, i).delete().catch(() => {});
  }
}

/* ───────────────────────────── From the account to here ───────────────────────────── */

/** A record from the account, checked like one from a backup. */
function checked(table: TableName, raw: unknown): Row | null {
  try {
    const data = parseBackup({ format: BACKUP_FORMAT, version: BACKUP_VERSION, [table]: [raw] });
    return (data[table][0] as Row | undefined) ?? null;
  } catch {
    return null;
  }
}

/** Keep the text that lost when a document was edited on two devices. */
function lostText(d: Doc): DocVersion {
  return { id: uid('v_'), docId: d.id, createdAt: Date.now(), title: d.title, content: d.content, sources: d.sources, reason: 'Edited on another device at the same time' } as DocVersion;
}

/** Take over one record. True when it changed something here. */
async function takeOver(e: Entry, raw: unknown): Promise<boolean> {
  const at = parseKey(e.k);
  if (!at) return false;
  const table = tableOf(at.table);
  const row = e.del ? null : checked(at.table, raw);
  if (!e.del && (!row || row.id !== at.id)) return false;

  return db.transaction('rw', [db.folders, db.docs, db.versions, db.chats, db.jobs, db.cloud], async () => {
    const [mine, known] = await Promise.all([table.get(at.id), db.cloud.get(e.k)]);
    // Changed here since both sides last agreed. A record they never agreed on counts too.
    const changedHere = !!mine && known?.stamp !== stampOf(at.table, mine);
    const agree = async (stamp: string | null) => void (await db.cloud.put({ key: e.k, rev: e.r, stamp, parts: e.n }));

    if (!row) {
      // Deleted elsewhere. What was changed here in the meantime stays, and goes back to the account.
      await agree(null);
      if (!mine || changedHere) return false;
      await table.delete(at.id);
      return true;
    }
    if (!mine) {
      // Deleted here in the meantime: that is sent next, unless this is news.
      if (known && known.stamp !== null && known.rev) {
        await agree(known.stamp);
        return false;
      }
      await table.put(row);
      await agree(stampOf(at.table, (await table.get(at.id)) ?? row));
      return true;
    }
    if (at.table === 'jobs' && !isTerminalJob(mine as Job)) return false;

    let next: Row = row;
    let ours = false;
    if (at.table === 'docs') {
      const [here, there] = [mine as Doc, row as Doc];
      if (changedHere) {
        const merged = mergeDoc(here, there);
        next = merged?.doc ?? here;
        ours = true;
        const both = known?.rev && here.content !== there.content;
        if (both) await db.versions.put(lostText((next as Doc).content === here.content ? there : here));
      } else {
        const read = (here.lastOpenedAt ?? 0) > (there.lastOpenedAt ?? 0) ? here : there;
        next = { ...there, lastOpenedAt: read.lastOpenedAt, readProgress: read.readProgress };
      }
    } else if (changedHere) {
      const time = (r: Row) => ('updatedAt' in r ? r.updatedAt : 0);
      if (time(mine) > time(row)) {
        next = mine;
        ours = true;
      }
    }
    if (next !== mine) await table.put(next);
    // What still differs from the account's own stamp is sent back.
    await agree(stampOf(at.table, ours ? row : ((await table.get(at.id)) ?? row)));
    return next !== mine;
  });
}

async function takeOverSettings(e: Entry, raw: unknown): Promise<void> {
  const known = await db.cloud.get(SETTINGS_KEY);
  const now = settingsText();
  const changedHere = !!known?.stamp && known.stamp !== now;
  if (!e.del && !changedHere && raw && typeof raw === 'object') applySettings(sanitizeSettings(raw as Record<string, unknown>));
  await db.cloud.put({ key: SETTINGS_KEY, rev: e.r, stamp: e.del || !changedHere ? settingsText() : known.stamp, parts: e.n });
}

const ORDER = new Map<string, number>([['settings', 0], ...TABLES.map((t, i) => [t, i + 1] as [string, number])]);
const rank = (e: Entry) => ORDER.get(e.k.slice(0, e.k.indexOf('.'))) ?? 99;

/** Fetch what is new in the account. True when all of it is here now. */
async function pull(account: Account): Promise<boolean> {
  const { entries, complete } = await account.list();
  const known = new Map((await db.cloud.toArray()).map((r) => [r.key, r.rev]));
  const news = entries.filter((e) => known.get(e.k) !== e.r).sort((a, b) => rank(a) - rank(b));
  let changed = false;
  let missed = false;
  await inParallel(news, 4, async (e) => {
    const raw = e.del ? null : await account.read(e);
    if (raw === null && !e.del) {
      missed = true;
      return;
    }
    if (e.k === SETTINGS_KEY) await takeOverSettings(e, raw);
    else if (await takeOver(e, raw)) changed = true;
  });
  // A library in the account: this person has been through the welcome.
  if (entries.some((e) => !e.del) && !getSettings().onboarded) useSettings.getState().set({ onboarded: true });
  // (Only with everything here: a folder that hasn't arrived yet isn't missing.)
  if (changed && complete && !missed) await repairIntegrity();
  return complete && !missed;
}

/* ───────────────────────────── From here to the account ───────────────────────────── */

interface Change {
  key: string;
  row: CloudRow | undefined;
  /** Null: deleted here. */
  stamp: string | null;
}

async function changesHere(): Promise<Change[]> {
  const [local, unsettled, rows] = await Promise.all([localStamps(), unsettledKeys(), db.cloud.toArray()]);
  const known = new Map(rows.map((r) => [r.key, r]));
  const out: Change[] = [];
  const settings = settingsText();
  // Nothing worth keeping until they have been through the welcome.
  if (getSettings().onboarded && known.get(SETTINGS_KEY)?.stamp !== settings) out.push({ key: SETTINGS_KEY, row: known.get(SETTINGS_KEY), stamp: settings });
  for (const [key, stamp] of local) if (known.get(key)?.stamp !== stamp) out.push({ key, row: known.get(key), stamp });
  for (const r of rows) if (r.stamp !== null && r.key !== SETTINGS_KEY && !local.has(r.key) && !unsettled.has(r.key)) out.push({ key: r.key, row: r, stamp: null });
  return out;
}

/** Records too large for the account, for as long as the app is open. */
const tooLarge = new Set<string>();

async function send(account: Account, change: Change): Promise<void> {
  const { key, row } = change;
  let there = await account.entry(key);
  if (there && there.r !== (row?.rev ?? '')) {
    // Another device was first: take that in, then look again at what is left to send.
    const raw = there.del ? null : await account.read(there);
    if (raw === null && !there.del) return;
    if (key === SETTINGS_KEY) await takeOverSettings(there, raw);
    else await takeOver(there, raw);
  }
  if (key === SETTINGS_KEY) {
    const text = settingsText();
    if ((await db.cloud.get(key))?.stamp === text) return;
    const done = await account.write(key, text, there);
    if (done) await db.cloud.put({ key, rev: done.rev, stamp: text, parts: done.parts });
    return;
  }
  const at = parseKey(key);
  if (!at) return;
  const record = await tableOf(at.table).get(at.id);
  const known = await db.cloud.get(key);
  if (!record) {
    if (known && known.stamp === null) return;
    there ??= null;
    const rev = there ? await account.bury(key, there) : '';
    await db.cloud.put({ key, rev, stamp: null, parts: 0 });
    return;
  }
  const stamp = stampOf(at.table, record);
  if (known?.stamp === stamp) return;
  const done = await account.write(key, JSON.stringify(record), there);
  if (done) await db.cloud.put({ key, rev: done.rev, stamp, parts: done.parts });
  else tooLarge.add(key);
}

async function inParallel<T>(items: T[], n: number, run: (item: T) => Promise<void>): Promise<void> {
  const queue = items[Symbol.iterator]();
  const workers = Array.from({ length: Math.min(n, items.length) }, async () => {
    for (const item of queue) await run(item);
  });
  await Promise.all(workers);
}

async function push(account: Account): Promise<void> {
  const changes = (await changesHere()).filter((c) => !tooLarge.has(c.key));
  // Folders before what is in them, as on the way in.
  changes.sort((a, b) => (ORDER.get(a.key.split('.')[0]) ?? 99) - (ORDER.get(b.key.split('.')[0]) ?? 99));
  let left = changes.length;
  set({ pending: left });
  await inParallel(changes, 3, async (c) => {
    await send(account, c);
    set({ pending: --left });
  });
}

/* ───────────────────────────── When ───────────────────────────── */

const SETTLE_MS = 2_500;
const LONGEST_WAIT_MS = 15_000;
const PULL_GAP_MS = 60_000;
const RETRY_MS = 60_000;
/** How long an empty library waits for the account's copy before the app opens without it. */
const OPEN_WAIT_MS = 10_000;

let account: Account | null = null;
let pulledAt = 0;
let running: Promise<void> | null = null;
let again = false;
let timer: ReturnType<typeof setTimeout> | undefined;
let waitingSince = 0;

/** One window at a time: two would send every change twice. */
const alone = <T>(run: () => Promise<T>): Promise<T> => (navigator.locks ? (navigator.locks.request('urnd-sync', run) as Promise<T>) : run());

/** Bring both sides in step. Resolves when done, whatever came of it (see useSync). */
export function syncNow(opts: { pull?: boolean } = {}): Promise<void> {
  clearTimeout(timer);
  waitingSince = 0;
  if (opts.pull) pulledAt = 0;
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    do {
      again = false;
      await pass();
    } while (again);
  })().finally(() => {
    running = null;
  });
  return running;
}

async function pass(): Promise<void> {
  const to = account;
  if (!to) return;
  set({ phase: 'syncing' });
  try {
    await alone(async () => {
      if (Date.now() - pulledAt > PULL_GAP_MS) {
        const complete = await pull(to);
        if (!complete) throw new Unreachable();
        pulledAt = Date.now();
        set({ opened: true });
      }
      await push(to);
    });
    set({ phase: 'saved', savedAt: Date.now(), pending: 0 });
  } catch (err) {
    const code = codeOf(err);
    if (code === 'revoked' || code === 'not_granted' || code.startsWith('capability_')) {
      account = null;
      set({ phase: 'off', opened: true });
      return;
    }
    if (code === 'unknown' && !(err instanceof Unreachable)) console.error('[sync] failed', err);
    set({ phase: code === 'resource_exhausted' || code === 'quota_exceeded' ? 'full' : 'waiting' });
    again = false;
    timer = setTimeout(() => void syncNow(), RETRY_MS);
  }
}

/** Something changed: sync once it has been quiet for a moment, but don't put it off for ever. */
function soon(): void {
  if (!account) return;
  waitingSince ||= Date.now();
  clearTimeout(timer);
  timer = setTimeout(() => void syncNow(), Math.max(0, Math.min(SETTLE_MS, waitingSince + LONGEST_WAIT_MS - Date.now())));
}

const WATCHED = new RegExp(`/(${TABLES.join('|')})/`);

function watch(): void {
  Dexie.on('storagemutated', (parts) => {
    if (Object.keys(parts).some((k) => WATCHED.test(k))) soon();
  });
  let before = settingsText();
  useSettings.subscribe(() => {
    const now = settingsText();
    if (now === before) return;
    before = now;
    soon();
  });
  document.addEventListener('visibilitychange', () => {
    // Leaving: send what is waiting while there is time. Coming back: another device may have changed something.
    if (document.visibilityState === 'visible' || waitingSince) void syncNow();
  });
  window.addEventListener('online', () => void syncNow({ pull: true }));
}

async function connect(): Promise<Account | null> {
  const [cloud, user] = await Promise.all([claudeFor('db'), claudeFor('user')]);
  const id = cloud && user ? await user.id().catch(() => null) : null;
  return cloud && id ? new Account(cloud, `data/users/${id}/lib`) : null;
}

/** Start syncing. Call once the database is open. */
export async function startSync(): Promise<void> {
  // A library that is here already can be used at once.
  if (getSettings().onboarded || (await db.docList.count())) set({ opened: true });
  else setTimeout(() => set({ opened: true }), OPEN_WAIT_MS);
  account = await connect();
  if (!account) {
    set({ phase: 'off', opened: true });
    return;
  }
  watch();
  await syncNow();
}

/**
 * Delete the account's copy, ahead of "Erase everything". Each record is marked as deleted, so
 * the person's other devices remove it too. Throws when the account can't be reached.
 */
export async function eraseAccount(): Promise<void> {
  clearTimeout(timer);
  await running?.catch(() => {});
  const from = account;
  if (!from) return;
  // Nothing may be sent again while, and after, it goes.
  account = null;
  try {
    const { entries, complete } = await from.list();
    if (!complete) throw new Unreachable();
    await inParallel(
      entries.filter((e) => !e.del),
      4,
      async (e) => void (await from.bury(e.k, e)),
    );
  } catch (err) {
    account = from;
    throw err;
  }
}

/** For tests. */
export function resetSync(): void {
  clearTimeout(timer);
  account = null;
  pulledAt = 0;
  running = null;
  again = false;
  waitingSince = 0;
  tooLarge.clear();
  set({ phase: 'connecting', pending: 0, savedAt: 0, opened: false });
}
