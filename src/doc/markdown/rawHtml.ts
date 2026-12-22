/**
 * Raw HTML in Markdown. The app never renders it, but its words must not vanish with the tags: H<sub>2</sub>O
 * and 10<sup>6</sup> keep their meaning, text inside other tags is kept, and what only looks like a tag
 * ("Dear <name>") is text.
 */
import type { Paragraph, PhrasingContent, Root } from 'mdast';
// Type-only: brings `data.hName` into scope.
import type {} from 'remark-rehype';
import { toString } from 'mdast-util-to-string';
import { visit } from 'unist-util-visit';
import { isTag, withoutTags } from './tags';

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'", nbsp: ' ' };

const FLOW = new Set(['root', 'blockquote', 'listItem', 'footnoteDefinition']);

/** A block of HTML → a paragraph with its text, or nothing. */
function flow(html: string): Paragraph[] {
  const lines = withoutTags(html)
    .replace(/&(#?\w+);/g, (all, name: string) => ENTITIES[name.toLowerCase()] ?? all)
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (!lines.length) return [];
  return [{ type: 'paragraph', children: lines.flatMap((value, i): PhrasingContent[] => [...(i ? [{ type: 'break' } as const] : []), { type: 'text', value }]) }];
}

function phrasing(children: PhrasingContent[]): PhrasingContent[] {
  const out: PhrasingContent[] = [];
  const open: { name: string; at: number }[] = [];
  for (const node of children) {
    if (node.type !== 'html') {
      out.push(node);
      continue;
    }
    const tag = node.value.trim();
    const small = /^<(\/?)(su[bp])\s*>$/i.exec(tag);
    if (/^<br\s*\/?>$/i.test(tag)) out.push({ type: 'break' });
    else if (small && !small[1]) open.push({ name: small[2].toLowerCase(), at: out.length });
    else if (small) {
      const i = open.map((o) => o.name).lastIndexOf(small[2].toLowerCase());
      if (i < 0) continue;
      const inside = out.splice(open[i].at);
      // A citation is raised already.
      const plain = !inside.length || /^\s*\[\d/.test(toString(inside));
      out.push(...(plain ? inside : [{ type: 'emphasis', data: { hName: open[i].name }, children: inside } as PhrasingContent]));
      open.length = i;
    } else if (!isTag(tag)) out.push({ type: 'text', value: node.value });
  }
  return out;
}

/** Runs before the plugins that look for citations and callouts in text. */
export function remarkRawHtml() {
  return (tree: Root) => {
    visit(tree, (node) => {
      if (!('children' in node) || !node.children.some((c) => c.type === 'html')) return;
      if (FLOW.has(node.type)) (node as Root).children = (node as Root).children.flatMap((c) => (c.type === 'html' ? flow(c.value) : [c]));
      else node.children = phrasing(node.children as PhrasingContent[]);
    });
  };
}
