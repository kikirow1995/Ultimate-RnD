/**
 * Research Markdown → static HTML for exports (unified, no React): the same Markdown
 * extensions as the live renderer, math as MathML, citations as links to the source list,
 * raw HTML dropped, only http(s) and in-page links kept. Rich blocks are swapped for
 * pre-rendered HTML through placeholder slots.
 */
import type { Element, ElementContent, Root as HastRoot } from 'hast';
import type { Code, Root } from 'mdast';
import { unified, type PluggableList } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import remarkRehype from 'remark-rehype';
import rehypeKatex from 'rehype-katex';
import rehypeHighlight from 'rehype-highlight';
import rehypeStringify from 'rehype-stringify';
import { SKIP, visit } from 'unist-util-visit';
import { safeHref } from '@/lib/utils';
import { BLOCK_LANGS, isBlockLang, type BlockLang, type CalloutType } from '../spec';
import { escapeDollars } from './dollars';
import {
  markNumericColumns,
  remarkCallouts,
  remarkCitations,
  remarkDisplayMath,
  remarkHeadingIds,
  remarkImagesInLinks,
} from './plugins';
import { remarkRawHtml } from './rawHtml';

export const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);

/** Renders one rich block (lang + body as written) to an HTML string. */
export type BlockRenderer = (lang: BlockLang, body: string) => Promise<string>;

const el = (tagName: string, properties: Element['properties'], children: ElementContent[] = []): Element => ({
  type: 'element',
  tagName,
  properties,
  children,
});
const txt = (value: string): ElementContent => ({ type: 'text', value });

/* ───────── Callout icons (Lucide paths) ───────── */

const ICONS: Record<string, string[]> = {
  note: ['M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0', 'M12 16v-4', 'M12 8h.01'],
  tip: ['M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5', 'M9 18h6', 'M10 22h4'],
  insight: [
    'M9.94 15.5A2 2 0 0 0 8.5 14.06l-6.14-1.58a.5.5 0 0 1 0-.96L8.5 9.94A2 2 0 0 0 9.94 8.5l1.58-6.14a.5.5 0 0 1 .96 0L14.06 8.5A2 2 0 0 0 15.5 9.94l6.14 1.58a.5.5 0 0 1 0 .96L15.5 14.06a2 2 0 0 0-1.44 1.44l-1.58 6.14a.5.5 0 0 1-.96 0z',
  ],
  important: ['M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z', 'M12 7v2', 'M12 13h.01'],
  warning: ['m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3', 'M12 9v4', 'M12 17h.01'],
  caution: [
    'M12 16h.01',
    'M12 8v4',
    'M15.31 2a2 2 0 0 1 1.42.59l4.68 4.68A2 2 0 0 1 22 8.69v6.62a2 2 0 0 1-.59 1.42l-4.68 4.68a2 2 0 0 1-1.42.59H8.69a2 2 0 0 1-1.42-.59l-4.68-4.68A2 2 0 0 1 2 15.31V8.69a2 2 0 0 1 .59-1.42l4.68-4.68A2 2 0 0 1 8.69 2z',
  ],
};
const CALLOUT_LABELS: Record<Lowercase<CalloutType>, string> = {
  note: 'Note',
  tip: 'Tip',
  insight: 'Key insight',
  important: 'Important',
  warning: 'Warning',
  caution: 'Caution',
};

function icon(name: string): Element {
  return el(
    'svg',
    { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: '2', strokeLinecap: 'round', strokeLinejoin: 'round', ariaHidden: 'true' },
    (ICONS[name] ?? ICONS.note).map((d) => el('path', { d })),
  );
}

/* ───────── Citations ───────── */

/** "1,2,3,5" → links; runs of three or more collapse into one "1–3" link. */
function citationLinks(numbers: number[]): ElementContent[] {
  const sorted = [...new Set(numbers)].sort((a, b) => a - b);
  const out: ElementContent[] = [];
  for (let i = 0; i < sorted.length; ) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j++;
    const run = j - i >= 2;
    const parts = run ? [[sorted[i], sorted[j]]] : sorted.slice(i, j + 1).map((n) => [n, n]);
    for (const [a, b] of parts) {
      const label = a === b ? `Source ${a}` : `Sources ${a} to ${b}`;
      out.push(el('a', { href: `#src-${a}`, ariaLabel: label }, [txt(a === b ? String(a) : `${a}\u2013${b}`)]));
    }
    i = j + 1;
  }
  return out;
}

/* ───────── rehype: static forms of callouts, citations, images, links, tables ───────── */

function rehypeStatic() {
  return (tree: HastRoot) => {
    visit(tree, 'element', (node: Element, index, parent) => {
      const p = node.properties;
      if (node.tagName === 'div' && typeof p.dataCallout === 'string') {
        const type = p.dataCallout as Lowercase<CalloutType>;
        const head = el('p', { className: ['callout-head'] }, [icon(type), txt(CALLOUT_LABELS[type] ?? 'Note')]);
        const title = typeof p.dataTitle === 'string' ? [el('p', { className: ['callout-title'] }, [txt(p.dataTitle)])] : [];
        node.properties = { className: ['callout'], dataCallout: type, role: 'note' };
        node.children = [head, ...title, ...node.children];
        return;
      }
      if (node.tagName === 'sup' && typeof p.dataCite === 'string') {
        const nums = p.dataCite.split(',').map(Number).filter(Number.isFinite);
        node.properties = { className: ['cite'] };
        node.children = citationLinks(nums);
        return SKIP;
      }
      if (node.tagName === 'img' && parent && index !== undefined) {
        const src = safeHref(String(p.src ?? ''));
        const alt = String(p.alt ?? '').trim();
        const label = txt(`Image${alt ? `: ${alt}` : ''}`);
        parent.children[index] =
          src && p.dataInLink === undefined
            ? el('a', { className: ['img-chip'], href: src, target: '_blank', rel: ['noopener', 'noreferrer'] }, [label])
            : el('span', { className: ['img-chip'] }, [label]);
        return SKIP;
      }
      if (node.tagName === 'a') {
        const raw = String(p.href ?? '');
        if (raw.startsWith('#')) return;
        const href = safeHref(raw);
        if (!href) {
          node.tagName = 'span';
          node.properties = {};
          return;
        }
        node.properties = { ...p, href, target: '_blank', rel: ['noopener', 'noreferrer'] };
        return;
      }
      if (node.tagName === 'table' && parent && index !== undefined) {
        markNumericColumns(node);
        // Wrap for horizontal scrolling; the visit still descends into the table's cells.
        parent.children[index] = el('div', { className: ['table-wrap'] }, [node]);
        return;
      }
      if (node.tagName === 'input' && p.type === 'checkbox') {
        node.properties = { ...p, disabled: true };
      }
    });
  };
}

/** Swap rich-block fences for slots: `<div data-slot="n">` → the block's HTML after stringify. */
function remarkBlockSlots(render: BlockRenderer | undefined, slots: string[]) {
  return async (tree: Root) => {
    if (!render) return;
    const found: { node: Code; lang: BlockLang }[] = [];
    visit(tree, 'code', (node: Code) => {
      if (isBlockLang(node.lang)) found.push({ node, lang: node.lang });
    });
    const html = await Promise.all(found.map(({ node, lang }) => render(lang, node.value)));
    found.forEach(({ node }, i) => {
      slots.push(html[i]);
      const slot = node as unknown as { type: string; data: Code['data'] };
      slot.type = 'blockSlot';
      slot.data = { hName: 'div', hProperties: { dataSlot: String(slots.length - 1) }, hChildren: [] };
    });
  };
}

const PLAIN_LANGS = [...BLOCK_LANGS, 'math', 'text', 'txt', 'plain', 'plaintext'];

function pipeline(opts: { valid: ReadonlySet<number>; ids?: ReadonlyMap<number, string>; render?: BlockRenderer; slots: string[] }) {
  const remark: PluggableList = [
    [remarkGfm, { singleTilde: false }],
    remarkRawHtml,
    remarkMath,
    remarkDisplayMath,
    remarkCallouts,
    [remarkCitations, { valid: opts.valid }],
    remarkImagesInLinks,
  ];
  if (opts.ids) remark.push([remarkHeadingIds, { ids: opts.ids, prefix: 'h-', firstLine: 1 }]);
  if (opts.render) remark.push([remarkBlockSlots, opts.render, opts.slots]);
  return unified()
    .use(remarkParse)
    .use(remark)
    .use(remarkRehype, {
      footnoteLabel: 'Notes',
      footnoteLabelTagName: 'h2',
      footnoteLabelProperties: {},
      footnoteBackLabel: (i: number) => `Back to reference ${i + 1}`,
    })
    .use(rehypeKatex, { output: 'mathml', strict: 'ignore', trust: false, errorColor: 'currentColor', maxExpand: 500, maxSize: 20 })
    .use(rehypeHighlight, { detect: false, plainText: PLAIN_LANGS })
    .use(rehypeStatic)
    .use(rehypeStringify);
}

export interface StaticMarkdown {
  /** Inline Markdown (a title, a table cell) → HTML without a wrapping paragraph. */
  inline(md: string): string;
  /** Block Markdown (an answer, a note) → HTML. */
  block(md: string): string;
  /** A whole document body; rich blocks are rendered with `render`. */
  document(content: string, opts: { ids?: ReadonlyMap<number, string>; render?: BlockRenderer }): Promise<string>;
}

export function staticMarkdown(validSources: ReadonlySet<number>): StaticMarkdown {
  const small = pipeline({ valid: validSources, slots: [] });
  const toHtml = (md: string) => String(small.processSync(escapeDollars(md)));
  return {
    inline(md) {
      const text = md.replace(/\s*\n\s*/g, ' ').trim();
      if (!text) return '';
      if (!/[\\`*_[\]<>$~!&|:]/.test(text)) return escapeHtml(text);
      const html = toHtml(text).trim();
      const m = /^<p>([\s\S]*)<\/p>$/.exec(html);
      return m && !m[1].includes('<p>') ? m[1] : html;
    },
    block(md) {
      return md.trim() ? toHtml(md) : '';
    },
    async document(content, { ids, render }) {
      const slots: string[] = [];
      const html = String(await pipeline({ valid: validSources, ids, render, slots }).process(escapeDollars(content)));
      return html.replace(/<div data-slot="(\d+)"><\/div>/g, (_, i: string) => slots[Number(i)] ?? '');
    },
  };
}
