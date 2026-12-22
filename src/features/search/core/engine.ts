/**
 * The search engine: one MiniSearch index over documents, folders and tags, updated
 * incrementally from library snapshots (no IndexedDB here, so it is easy to test).
 */
import MiniSearch, { type Query, type SearchOptions, type SearchResult } from 'minisearch';
import { PATH_SEPARATOR } from '@/lib/utils';
import { ROOT_ID, type Doc, type DocKind, type Folder, type FolderColor, type ID } from '@/types';
import { SEPARATOR, foldPhrase, normalizeTerm, parseQuery, type QueryTerm } from './terms';
import { excerpt, makeSnippet, matchRanges, matchedSet, type TextRange } from './snippet';
import { markdownToPlainText } from './text';

export type SearchKind = 'doc' | 'folder' | 'tag';
export const SEARCH_KINDS: readonly SearchKind[] = ['doc', 'folder', 'tag'];

export interface SearchHit {
  kind: SearchKind;
  /** Document id, folder id, or the tag itself. */
  id: ID;
  title: string;
  /** Text around the match, for result previews. */
  snippet?: string;
  emoji?: string;
  /** Folder path label: where a document or folder lives (undefined at the top level). */
  path?: string;
  score: number;
  /** Highlight ranges in `title`, `snippet` and `path`. */
  titleRanges?: TextRange[];
  snippetRanges?: TextRange[];
  pathRanges?: TextRange[];
  /** Documents: cover hue, kind and flags. */
  hue?: number;
  docKind?: DocKind;
  favorite?: boolean;
  updatedAt?: number;
  /** Folders: colour. */
  color?: FolderColor;
  /** Folders: documents inside (subfolders included). Tags: documents with the tag. */
  count?: number;
}

export type MatchMode = 'and' | 'or' | 'none';

export interface EngineSearchOptions {
  kinds?: readonly SearchKind[];
  /** Total hits returned (default 50). */
  limit?: number;
  /** Cap per kind, applied before the total limit. */
  perKind?: Partial<Record<SearchKind, number>>;
  now?: number;
}

export interface EngineResult {
  hits: SearchHit[];
  /** 'and': every word matched; 'or': no result had every word, so any word counts. */
  mode: MatchMode;
  terms: QueryTerm[];
}

interface Entry {
  key: string;
  title: string;
  subtitle: string;
  summary: string;
  tags: string;
  body: string;
  path: string;
}

interface DocMeta {
  kind: 'doc';
  id: ID;
  sig: string;
  contentSig: string;
  title: string;
  subtitle?: string;
  summary?: string;
  body: string;
  path: string;
  emoji?: string;
  hue?: number;
  docKind: DocKind;
  favorite: boolean;
  pinned: boolean;
  updatedAt: number;
  lastOpenedAt?: number;
}

interface FolderMeta {
  kind: 'folder';
  id: ID;
  sig: string;
  title: string;
  description?: string;
  path: string;
  emoji?: string;
  color?: FolderColor;
  count: number;
}

interface TagMeta {
  kind: 'tag';
  id: string;
  sig: string;
  title: string;
  count: number;
}

type Meta = DocMeta | FolderMeta | TagMeta;

const PREFIX: Record<SearchKind, string> = { doc: 'd', folder: 'f', tag: 't' };
const keyOf = (kind: SearchKind, id: string) => `${PREFIX[kind]}:${id}`;

const BOOST = { title: 4, tags: 3, subtitle: 2, summary: 2, body: 1, path: 1.25 };
const DAY = 86_400_000;
/** Yield to the browser after this much work while (re)building a large index. */
const SLICE_MS = 12;

function createIndex(): MiniSearch<Entry> {
  return new MiniSearch<Entry>({
    idField: 'key',
    fields: ['title', 'subtitle', 'summary', 'tags', 'body', 'path'],
    storeFields: [],
    tokenize: (text) => text.split(SEPARATOR),
    processTerm: (term) => (term ? normalizeTerm(term) : null),
  });
}

/** Cheap fingerprint of long content: length, edit time and both ends. */
function contentSignature(doc: Doc): string {
  const c = doc.content ?? '';
  return `${c.length}:${doc.updatedAt}:${c.slice(0, 160)}:${c.slice(-160)}`;
}

function folderPaths(folders: Folder[]): (id: ID) => string {
  const byId = new Map(folders.map((f) => [f.id, f]));
  const cache = new Map<ID, string>();
  const resolve = (id: ID, seen: Set<ID>): string => {
    if (id === ROOT_ID) return '';
    const hit = cache.get(id);
    if (hit !== undefined) return hit;
    const f = byId.get(id);
    if (!f || seen.has(id)) return '';
    seen.add(id);
    const parent = resolve(f.parentId, seen);
    const label = parent ? `${parent}${PATH_SEPARATOR}${f.name}` : f.name;
    cache.set(id, label);
    return label;
  };
  return (id) => resolve(id, new Set());
}

/** Documents per folder, counting everything below it. */
function folderTotals(folders: Folder[], docs: Doc[]): Map<ID, number> {
  const byId = new Map(folders.map((f) => [f.id, f]));
  const totals = new Map<ID, number>();
  for (const d of docs) {
    const seen = new Set<ID>();
    let cur = byId.get(d.folderId);
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id);
      totals.set(cur.id, (totals.get(cur.id) ?? 0) + 1);
      cur = cur.parentId === ROOT_ID ? undefined : byId.get(cur.parentId);
    }
  }
  return totals;
}

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

export class SearchEngine {
  private index = createIndex();
  private meta = new Map<string, Meta>();

  /** Number of indexed documents, folders and tags. */
  get size(): number {
    return this.meta.size;
  }

  /**
   * Bring the index in line with the library. Unchanged items are skipped, so calling this
   * on every database change is cheap. Resolves with true when results could differ.
   */
  async sync(allDocs: Doc[], allFolders: Folder[]): Promise<boolean> {
    let started = performance.now();
    const breathe = async () => {
      if (performance.now() - started < SLICE_MS) return;
      await tick();
      started = performance.now();
    };
    const docs = allDocs.filter((d) => !d.deletedAt);
    const folders = allFolders.filter((f) => !f.deletedAt);
    const pathOf = folderPaths(folders);
    const totals = folderTotals(folders, docs);
    const wanted = new Set<string>();
    let changed = false;

    const put = (meta: Meta, entry: Omit<Entry, 'key'>) => {
      const key = keyOf(meta.kind, meta.id);
      const existed = this.meta.has(key);
      this.meta.set(key, meta);
      if (existed) this.index.replace({ key, ...entry });
      else this.index.add({ key, ...entry });
      changed = true;
    };

    for (const d of docs) {
      const key = keyOf('doc', d.id);
      wanted.add(key);
      const path = pathOf(d.folderId);
      const contentSig = contentSignature(d);
      const tags = d.tags ?? [];
      const sig = [d.title, d.subtitle ?? '', d.summary ?? '', tags.join('\u0001'), path, contentSig].join('\u0002');
      const prev = this.meta.get(key);
      const display = {
        emoji: d.emoji,
        hue: d.hue,
        docKind: d.kind,
        favorite: !!d.favorite,
        pinned: !!d.pinned,
        updatedAt: d.updatedAt,
        lastOpenedAt: d.lastOpenedAt,
      };
      if (prev?.kind === 'doc' && prev.sig === sig) {
        const looks = (m: Pick<DocMeta, 'favorite' | 'pinned' | 'emoji' | 'hue' | 'docKind' | 'lastOpenedAt'>) =>
          [m.favorite, m.pinned, m.emoji, m.hue, m.docKind, m.lastOpenedAt].join('|');
        if (looks(prev) !== looks(display)) changed = true;
        Object.assign(prev, display);
        continue;
      }
      const body = prev?.kind === 'doc' && prev.contentSig === contentSig ? prev.body : markdownToPlainText(d.content ?? '');
      put(
        { kind: 'doc', id: d.id, sig, contentSig, title: d.title, subtitle: d.subtitle, summary: d.summary, body, path, ...display },
        { title: d.title, subtitle: d.subtitle ?? '', summary: d.summary ?? '', tags: tags.join(' '), body, path },
      );
      await breathe();
    }

    for (const f of folders) {
      const key = keyOf('folder', f.id);
      wanted.add(key);
      const path = pathOf(f.parentId);
      const count = totals.get(f.id) ?? 0;
      const sig = [f.name, f.description ?? '', path].join('\u0002');
      const prev = this.meta.get(key);
      if (prev?.kind === 'folder' && prev.sig === sig) {
        if (prev.count !== count || prev.emoji !== f.emoji || prev.color !== f.color) changed = true;
        Object.assign(prev, { count, emoji: f.emoji, color: f.color });
        continue;
      }
      put(
        { kind: 'folder', id: f.id, sig, title: f.name, description: f.description, path, emoji: f.emoji, color: f.color, count },
        { title: f.name, subtitle: '', summary: f.description ?? '', tags: '', body: '', path },
      );
    }

    const tagCounts = new Map<string, number>();
    for (const d of docs) for (const t of d.tags ?? []) if (t) tagCounts.set(t, (tagCounts.get(t) ?? 0) + 1);
    for (const [tag, count] of tagCounts) {
      const key = keyOf('tag', tag);
      wanted.add(key);
      const prev = this.meta.get(key);
      if (prev?.kind === 'tag') {
        if (prev.count !== count) changed = true;
        prev.count = count;
        continue;
      }
      put({ kind: 'tag', id: tag, sig: tag, title: tag, count }, { title: tag, subtitle: '', summary: '', tags: '', body: '', path: '' });
    }

    for (const key of [...this.meta.keys()]) {
      if (wanted.has(key)) continue;
      this.index.discard(key);
      this.meta.delete(key);
      changed = true;
    }
    return changed;
  }

  search(query: string, opts: EngineSearchOptions = {}): EngineResult {
    const terms = parseQuery(query);
    if (!terms.length || !this.meta.size) return { hits: [], mode: 'none', terms };
    const now = opts.now ?? Date.now();
    const allowed = new Set((opts.kinds?.length ? opts.kinds : SEARCH_KINDS).map((k) => PREFIX[k]));
    const short = query.trim().length < 3;
    const options: SearchOptions = {
      // One or two typed letters only look at names, so the first results are sensible.
      fields: short ? ['title', 'tags'] : undefined,
      boost: BOOST,
      maxFuzzy: 2,
      weights: { fuzzy: 0.45, prefix: 0.6 },
      tokenize: (text) => [text],
      processTerm: (term) => term,
      filter: (r) => allowed.has(String(r.id).charAt(0)),
      boostDocument: (id) => this.boostFor(String(id), now),
    };
    const combine = (combineWith: 'AND' | 'OR'): Query => ({
      combineWith,
      queries: terms.map((t) => ({ queries: [t.term], prefix: t.prefix, fuzzy: t.fuzzy })),
    });
    let mode: MatchMode = 'and';
    let raw = this.index.search(combine('AND'), options);
    if (!raw.length && terms.length > 1) {
      raw = this.index.search(combine('OR'), options);
      mode = 'or';
    }
    if (!raw.length) return { hits: [], mode: 'none', terms };

    const phrase = foldPhrase(query);
    const ranked = raw
      .map((r) => ({ r, score: r.score * this.titleBonus(String(r.id), phrase) }))
      .sort((a, b) => b.score - a.score);

    const limit = opts.limit ?? 50;
    const taken: Record<SearchKind, number> = { doc: 0, folder: 0, tag: 0 };
    const hits: SearchHit[] = [];
    for (const { r, score } of ranked) {
      if (hits.length >= limit) break;
      const meta = this.meta.get(String(r.id));
      if (!meta) continue;
      const cap = opts.perKind?.[meta.kind];
      if (cap !== undefined && taken[meta.kind] >= cap) continue;
      taken[meta.kind]++;
      hits.push(this.toHit(meta, r, score, terms, short));
    }
    return { hits, mode, terms };
  }

  private boostFor(key: string, now: number): number {
    const m = this.meta.get(key);
    if (!m) return 1;
    if (m.kind === 'tag') return 1 + Math.min(0.3, Math.log2(m.count + 1) * 0.06);
    if (m.kind === 'folder') return 1;
    let boost = 1;
    if (m.favorite) boost *= 1.12;
    if (m.pinned) boost *= 1.08;
    const age = Math.max(0, now - Math.max(m.lastOpenedAt ?? 0, m.updatedAt)) / DAY;
    return boost * (1 + 0.15 * Math.exp(-age / 14));
  }

  /** Names that equal or start with what was typed float to the top. */
  private titleBonus(key: string, phrase: string): number {
    const m = this.meta.get(key);
    if (!m || !phrase) return 1;
    const title = foldPhrase(m.title);
    if (title === phrase) return 2;
    if (title.startsWith(phrase)) return 1.5;
    if (title.includes(` ${phrase}`)) return 1.2;
    return 1;
  }

  /** `namesOnly`: the query only searched names, so text elsewhere isn't highlighted. */
  private toHit(meta: Meta, r: SearchResult, score: number, terms: QueryTerm[], namesOnly: boolean): SearchHit {
    const matched = matchedSet(r.terms);
    const title = { title: meta.title, titleRanges: matchRanges(meta.title, terms, matched) };
    if (meta.kind === 'tag') return { kind: 'tag', id: meta.id, score, count: meta.count, ...title };
    const path = meta.path || undefined;
    const pathRanges = path && !namesOnly ? matchRanges(path, terms, matched) : undefined;
    if (meta.kind === 'folder') {
      const snip = meta.description && !namesOnly ? makeSnippet(meta.description, terms, matched) : null;
      return {
        kind: 'folder',
        id: meta.id,
        score,
        ...title,
        path,
        pathRanges,
        emoji: meta.emoji,
        color: meta.color,
        count: meta.count,
        snippet: snip?.text,
        snippetRanges: snip?.ranges,
      };
    }
    let snippet: string | undefined;
    let snippetRanges: TextRange[] | undefined;
    for (const text of namesOnly ? [] : [meta.subtitle, meta.summary, meta.body]) {
      const snip = text ? makeSnippet(text, terms, matched) : null;
      if (snip) {
        snippet = snip.text;
        snippetRanges = snip.ranges;
        break;
      }
    }
    if (!snippet) {
      const fallback = meta.summary || meta.subtitle || meta.body;
      snippet = fallback ? excerpt(fallback) : undefined;
    }
    return {
      kind: 'doc',
      id: meta.id,
      score,
      ...title,
      path,
      pathRanges,
      snippet,
      snippetRanges,
      emoji: meta.emoji,
      hue: meta.hue,
      docKind: meta.docKind,
      favorite: meta.favorite,
      updatedAt: meta.updatedAt,
    };
  }
}
