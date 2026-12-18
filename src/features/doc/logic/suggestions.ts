/** Local suggestions for "Ask" and "Go deeper", derived from a document's outline. */
import type { TocItem } from '@/doc/toc';
import { truncate } from '@/lib/utils';

/** Headings that describe the document's furniture rather than a topic worth digging into. */
const GENERIC =
  /\b(overview|introduction|intro|summary|conclusions?|takeaways?|sources|references|faqs?|questions|quiz|check|learned|next steps|bottom line|tl;?dr|at a glance|appendix|glossary|methodology|in one minute|history|background)\b/i;

/** Section headings worth asking about, in document order. */
export function topicalHeadings(toc: readonly TocItem[], max = 4): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of toc) {
    if (item.level > 2) continue;
    const text = item.text.trim();
    const key = text.toLowerCase();
    if (!text || text.length > 70 || GENERIC.test(text) || seen.has(key)) continue;
    seen.add(key);
    out.push(text);
    if (out.length >= max) break;
  }
  return out;
}

/** Starter questions for "Ask" when Claude's own suggestions are not available. */
export function fallbackQuestions(toc: readonly TocItem[]): string[] {
  const [first] = topicalHeadings(toc, 1);
  return [
    'What are the three most important points?',
    first ? `Explain “${first}” in simple terms` : 'Explain this in simple terms',
    'What are the biggest risks or open questions?',
    'What should I read or research next?',
  ];
}

/** Follow-up research ideas for "Go deeper": sections first, then takeaways, then broad angles. */
export function deeperSuggestions(toc: readonly TocItem[], takeaways: readonly string[] = [], max = 5): string[] {
  const out = topicalHeadings(toc, 3).map((h) => `More detail on “${h}”`);
  for (const t of takeaways) {
    if (out.length >= 3) break;
    const clean = t.replace(/\s*\[\d[\d,\s–-]*\]/g, '').trim();
    if (clean) out.push(`Find newer evidence on: ${truncate(clean, 70)}`);
  }
  out.push('What has changed in the last 12 months?', 'How do the main alternatives compare?', 'What are the risks and open questions?');
  return [...new Set(out)].slice(0, max);
}
