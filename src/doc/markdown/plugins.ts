/**
 * The Research Markdown extensions as remark (Markdown AST) and rehype (HTML AST) plugins.
 * Shared by the live renderer (react-markdown) and the HTML export (unified).
 */
import type { Element, ElementContent, Root as HastRoot } from 'hast';
import type { Blockquote, Paragraph, PhrasingContent, Root, Text } from 'mdast';
// Type-only: these bring the mdast augmentations (data.hName…, math nodes) into scope.
import type {} from 'remark-rehype';
import type {} from 'remark-math';
import { toString } from 'mdast-util-to-string';
import { SKIP, visit } from 'unist-util-visit';
import { CALLOUT_TYPES, expandCitationGroup, type CalloutType } from '../spec';
import { slugifyHeading } from '../toc';

/* ───────────────────────── Callouts ───────────────────────── */

const CALLOUT_MARKER = /^\[!([A-Za-z]+)\][ \t]*([^\n]*)(?:\n|$)/;
const CALLOUT_ALIASES: Record<string, CalloutType> = {
  INFO: 'NOTE',
  HINT: 'TIP',
  SUCCESS: 'TIP',
  KEY: 'INSIGHT',
  SUMMARY: 'INSIGHT',
  TLDR: 'INSIGHT',
  ATTENTION: 'WARNING',
  DANGER: 'CAUTION',
  ERROR: 'CAUTION',
};

export function calloutType(marker: string): CalloutType | undefined {
  const upper = marker.toUpperCase();
  return (CALLOUT_TYPES as readonly string[]).includes(upper) ? (upper as CalloutType) : CALLOUT_ALIASES[upper];
}

/**
 * GitHub alerts (`> [!NOTE]`, also [!INSIGHT]) → `<div data-callout="note" role="note">`.
 * Text after the marker on the same line becomes the callout's title.
 */
export function remarkCallouts() {
  return (tree: Root) => {
    visit(tree, 'blockquote', (node: Blockquote) => {
      const first = node.children[0];
      if (first?.type !== 'paragraph') return;
      const lead = first.children[0];
      if (lead?.type !== 'text') return;
      const m = CALLOUT_MARKER.exec(lead.value);
      const type = m && calloutType(m[1]);
      if (!m || !type) return;
      lead.value = lead.value.slice(m[0].length);
      if (!lead.value) first.children.shift();
      if (first.children[0]?.type === 'break') first.children.shift();
      if (!first.children.length) node.children.shift();
      const title = m[2].trim();
      node.data = {
        ...node.data,
        hName: 'div',
        hProperties: { dataCallout: type.toLowerCase(), role: 'note', ...(title ? { dataTitle: title } : {}) },
      };
    });
  };
}

/* ───────────────────────── Citations ───────────────────────── */

/**
 * `[3]`, `[2, 5]`, `[4-6]` in text (not in links, code or maths) → `<sup data-cite="2,5">`,
 * keeping only numbers that exist in the document's sources. Groups with no known number
 * stay as plain text.
 */
export function remarkCitations(options: { valid: ReadonlySet<number> }) {
  const { valid } = options;
  return (tree: Root) => {
    if (!valid.size) return;
    visit(tree, (node, index, parent) => {
      if (node.type === 'link' || node.type === 'linkReference') return SKIP;
      if (node.type !== 'text' || !parent || index === undefined || node.data?.hName) return;
      const parts = splitCitations(node.value, valid);
      if (!parts) return;
      parent.children.splice(index, 1, ...(parts as typeof parent.children));
      return [SKIP, index + parts.length];
    });
  };
}

/**
 * CITATION_RE also refuses `[n]:` (it scans raw Markdown, where that starts a link
 * definition). Text nodes never contain definitions, so here "is [1]:" is a citation.
 */
export const TEXT_CITATION_RE = /\[(\d{1,3}(?:\s*[,–-]\s*\d{1,3})*)\](?![([])/g;

function splitCitations(value: string, valid: ReadonlySet<number>): PhrasingContent[] | null {
  if (!value.includes('[')) return null;
  const out: PhrasingContent[] = [];
  let last = 0;
  for (const m of value.matchAll(TEXT_CITATION_RE)) {
    const nums = [...new Set(expandCitationGroup(m[1]))].filter((n) => valid.has(n));
    if (!nums.length) continue;
    const at = m.index ?? 0;
    // The pill hugs the word before it (no space), so it never wraps onto a line alone.
    const before = value.slice(last, at).replace(/[ \t]+$/, '');
    if (before) out.push({ type: 'text', value: before });
    const cite: Text = { type: 'text', value: m[0], data: { hName: 'sup', hProperties: { dataCite: nums.join(',') } } };
    out.push(cite);
    last = at + m[0].length;
  }
  if (!out.length) return null;
  if (last < value.length) out.push({ type: 'text', value: value.slice(last) });
  return out;
}

/* ───────────────────────── Heading ids ───────────────────────── */

/**
 * Give every heading the id computed for its source line (see analyze.ts), so ids match
 * extractToc. Headings extractToc cannot see (setext, nested in quotes or lists) get a
 * line-based id that never collides with the TOC ids.
 */
export function remarkHeadingIds(options: { ids: ReadonlyMap<number, string>; prefix: string; firstLine: number }) {
  const { ids, prefix, firstLine } = options;
  return (tree: Root) => {
    visit(tree, 'heading', (node) => {
      const line = node.position?.start.line ?? 0;
      const id = ids.get(line) ?? `${prefix}${slugifyHeading(toString(node))}--l${firstLine + line - 1}`;
      node.data = { ...node.data, hProperties: { ...node.data?.hProperties, id } };
    });
  };
}

/* ───────────────────────── Maths ───────────────────────── */

/** A paragraph that is only `$$…$$` is display maths (remark-math reads it as inline). */
export function remarkDisplayMath() {
  return (tree: Root, file: { value: unknown }) => {
    const source = String(file.value ?? '');
    visit(tree, 'paragraph', (node: Paragraph, index, parent) => {
      const only = node.children.length === 1 ? node.children[0] : undefined;
      if (only?.type !== 'inlineMath' || !parent || index === undefined) return;
      const start = only.position?.start.offset;
      if (start === undefined || !source.startsWith('$$', start)) return;
      const code: Element = {
        type: 'element',
        tagName: 'code',
        properties: { className: ['language-math', 'math-display'] },
        children: [{ type: 'text', value: only.value }],
      };
      parent.children[index] = { type: 'math', value: only.value, data: { hName: 'pre', hChildren: [code] } };
    });
  };
}

/* ───────────────────────── Raw HTML line breaks ───────────────────────── */

/** Raw HTML is never rendered, but `<br>` (common in table cells) becomes a real line break. */
export function remarkHtmlBreaks() {
  return (tree: Root) => {
    visit(tree, 'html', (node, index, parent) => {
      if (!parent || index === undefined || !/^<br\s*\/?>$/i.test(node.value.trim())) return;
      parent.children[index] = { type: 'break' } as (typeof parent.children)[number];
    });
  };
}

/* ───────────────────────── Images ───────────────────────── */

/** Remote images are never loaded; mark the ones inside links so the chip is not a nested link. */
export function remarkImagesInLinks() {
  return (tree: Root) => {
    visit(tree, 'link', (link) => {
      visit(link, 'image', (img) => {
        img.data = { ...img.data, hProperties: { ...img.data?.hProperties, dataInLink: true } };
      });
    });
  };
}

/* ───────────────────────── rehype: prose classes, footnotes, numeric columns ───────────────────────── */

export function hastText(node: ElementContent | HastRoot): string {
  if (node.type === 'text') return node.value;
  if ('children' in node) return node.children.map((c) => hastText(c as ElementContent)).join('');
  return '';
}

const NUMERIC_CELL = /^[([]?[−–+-]?\s?(?:[$€£¥₹]|US\$|A\$|C\$)?\s?\d[\d,.\s]*(?:%|‰|[kKmMbBtT]n?|bn|tn|x|×|pp|pts?)?[)\]]?$/;

function cellsOf(row: Element): Element[] {
  return row.children.filter((c): c is Element => c.type === 'element' && (c.tagName === 'td' || c.tagName === 'th'));
}

function rowsOf(section: Element | undefined): Element[] {
  return (section?.children ?? []).filter((c): c is Element => c.type === 'element' && c.tagName === 'tr');
}

/** Right-align (and use tabular figures for) table columns whose body cells are all numbers. */
export function markNumericColumns(table: Element) {
  const part = (tag: string) => table.children.find((c): c is Element => c.type === 'element' && c.tagName === tag);
  const head = rowsOf(part('thead'));
  const body = rowsOf(part('tbody'));
  if (!body.length) return;
  const width = Math.max(...body.map((r) => cellsOf(r).length));
  for (let col = 0; col < width; col++) {
    const values = body.map((r) => hastText(cellsOf(r)[col] ?? { type: 'text', value: '' }).trim()).filter(Boolean);
    if (!values.length || !values.every((v) => NUMERIC_CELL.test(v.replace(/\[\d[^\]]*\]$/, '').trim()))) continue;
    for (const row of [...head, ...body]) {
      const cell = cellsOf(row)[col];
      if (!cell || cell.properties.align) continue;
      cell.properties.className = [...((cell.properties.className as string[] | undefined) ?? []), 'num'];
    }
  }
}

/**
 * Mark every element produced from Markdown with the `md` class (prose styles target
 * `p.md`, `ul.md`… so they never leak into interactive blocks), drop remark-gfm's
 * per-chunk footnote sections (the renderer prints one list for the whole document) and
 * right-align numeric table columns.
 */
export function rehypeProse() {
  return (tree: HastRoot) => {
    visit(tree, 'element', (node: Element, index, parent) => {
      if (node.tagName === 'section' && node.properties.dataFootnotes !== undefined && parent && index !== undefined) {
        parent.children.splice(index, 1);
        return [SKIP, index];
      }
      if (node.tagName === 'table') markNumericColumns(node);
      const cls = node.properties.className;
      node.properties.className = Array.isArray(cls) ? [...cls, 'md'] : ['md'];
    });
  };
}

/** Parse the "line:id" lines produced by analyzeDocument. */
export function parseHeadingKey(key: string): Map<number, string> {
  const map = new Map<number, string>();
  for (const row of key.split('\n')) {
    const sep = row.indexOf(':');
    if (sep > 0) map.set(Number(row.slice(0, sep)), row.slice(sep + 1));
  }
  return map;
}
