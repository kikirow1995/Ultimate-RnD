/**
 * Bookkeeping done beneath every write (see db.ts), so no code path can forget it:
 *
 * - Lists show documents and runs without their long text, so each has a slim copy in
 *   `docList` / `jobList`, written in the same transaction. Reading 2,000 slim rows takes a
 *   few milliseconds; reading 2,000 whole documents takes a second on a phone.
 * - A document's `changedAt` is the time its filing, tags, notes, stars or place in the Bin
 *   last changed. Those leave `updatedAt` (its text) alone, and merging a backup has to know
 *   which copy is newer in each respect.
 */
import type { DBCore, DBCoreMutateRequest, DBCorePutRequest, Middleware } from 'dexie';
import type { Doc, DocSummary, Job, JobSummary } from '@/types';

/** What people change about a document besides its text. */
export const FILING_FIELDS = ['folderId', 'favorite', 'pinned', 'tags', 'notes', 'deletedAt', 'deletedBatch'] as const satisfies readonly (keyof Doc)[];

export function docSummary(d: Doc): DocSummary {
  const { content: _c, sources, notes: _n, takeaways: _t, meta: _m, ...rest } = d;
  void [_c, _n, _t, _m];
  return { ...rest, sourceCount: sources?.length ?? 0 };
}

export function jobSummary(j: Job): JobSummary {
  const { agents, sources, log: _l, draft, plan: _p, ...rest } = j;
  void [_l, _p];
  return {
    ...rest,
    agents: (agents ?? []).map((a) => ({ id: a.id, status: a.status, searches: { length: a.searches?.length ?? 0 } })),
    sourceCount: sources?.length ?? 0,
    ...(draft ? { draftChars: draft.length } : {}),
    ...(j.status === 'done' && !j.seen ? { unseen: 1 as const } : {}),
  };
}

const LISTS: Record<string, { list: string; summary: (row: never) => unknown }> = {
  docs: { list: 'docList', summary: docSummary },
  jobs: { list: 'jobList', summary: jobSummary },
};

/** Stamp `changedAt` on writes that change more than a document's text or reading position. */
function stamped(req: DBCoreMutateRequest): DBCoreMutateRequest {
  if (req.type !== 'add' && req.type !== 'put') return req;
  const now = Date.now();
  const spec = req.type === 'put' && (req.changeSpec as DBCorePutRequest['changeSpec'] | false);
  if (spec) {
    if ('changedAt' in spec || !FILING_FIELDS.some((f) => f in spec)) return req;
    return { ...req, changeSpec: { ...spec, changedAt: now }, values: req.values.map((v: Doc) => ({ ...v, changedAt: now })) } as DBCorePutRequest;
  }
  // Whole records: new ones, and copies from a backup, which bring their own time.
  return { ...req, values: req.values.map((v: Doc) => (v.changedAt ? v : { ...v, changedAt: Math.max(v.updatedAt ?? now, v.deletedAt ?? 0) })) };
}

export const bookkeeping: Middleware<DBCore> = {
  stack: 'dbcore',
  name: 'bookkeeping',
  create: (down) => ({
    transaction(stores, mode, options) {
      const lists = mode === 'readwrite' ? stores.map((s) => LISTS[s]?.list).filter((s): s is string => !!s && !stores.includes(s)) : [];
      return down.transaction(lists.length ? [...stores, ...lists] : stores, mode, options);
    },
    table(name) {
      const table = down.table(name);
      const kept = LISTS[name];
      if (!kept) return table;
      return {
        ...table,
        mutate(original) {
          const req = name === 'docs' ? stamped(original) : original;
          return table.mutate(req).then((res) => {
            const { trans } = req;
            const next: DBCoreMutateRequest =
              req.type === 'delete'
                ? { type: 'delete', trans, keys: req.keys }
                : req.type === 'deleteRange'
                  ? { type: 'deleteRange', trans, range: req.range }
                  : { type: 'put', trans, values: req.values.filter((_, i) => !res.failures[i]).map((v) => kept.summary(v as never)) };
            if (next.type === 'put' ? !next.values.length : next.type === 'delete' && !next.keys.length) return res;
            // (Looked up only now: while an older library is being upgraded there is no list yet.)
            return down.table(kept.list).mutate(next).then(() => res);
          });
        },
      };
    },
  }),
};
