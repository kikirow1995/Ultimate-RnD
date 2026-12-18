/**
 * Building blocks for the user turns of the research prompts. System prompts stay
 * byte-stable (so they are prompt-cached); everything volatile — the date, the topic,
 * findings — goes into the user turn through these helpers.
 */
import { DEPTH_PRESETS } from '@/stores/settings';
import type { Depth, ResearchPlan, ResearchTemplate, Source } from '@/types';

/** Wrap content in an XML-style tag so the model can tell inputs apart. */
export function tagged(name: string, body: string, attrs: Record<string, string> = {}): string {
  const attrText = Object.entries(attrs)
    .map(([k, v]) => ` ${k}="${v.replace(/"/g, "'")}"`)
    .join('');
  return `<${name}${attrText}>\n${body.trim()}\n</${name}>`;
}

export function todayLine(now: Date): string {
  const long = now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const pad = (n: number) => String(n).padStart(2, '0');
  const iso = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  return `Today's date: ${long} (${iso}).`;
}

/** What a follow-up ("go deeper") run needs to know about the document it extends. */
export interface ExistingDoc {
  title: string;
  subtitle?: string;
  summary?: string;
  takeaways?: string[];
  /** Section headings, subsections indented. */
  outline: string[];
  /** The full text with citation markers removed, when it is short enough to include. */
  body?: string;
}

export function existingDocText(doc: ExistingDoc, withBody: boolean): string {
  const lines = [`Title: ${doc.title}`];
  if (doc.subtitle) lines.push(`Subtitle: ${doc.subtitle}`);
  if (doc.summary) lines.push(`Summary: ${doc.summary}`);
  if (doc.takeaways?.length) lines.push('Key takeaways:', ...doc.takeaways.map((t) => `- ${t}`));
  lines.push('Current outline:', ...(doc.outline.length ? doc.outline : ['(no sections)']));
  if (withBody && doc.body) lines.push('', 'Full text (citation numbers removed; for context only, do not cite it):', doc.body);
  return lines.join('\n');
}

export function instructionsText(instructions: string | undefined): string {
  const text = instructions?.trim();
  return text || 'None given. Use your judgement about scope, structure and audience.';
}

export function templateText(template: ResearchTemplate): string {
  const lines = [template.guidance];
  if (template.sections.length) lines.push(`Suggested sections: ${template.sections.join(' · ')}`);
  if (template.visuals.length) lines.push(`Visuals this template favours: ${template.visuals.join(', ')}`);
  return lines.join('\n');
}

export function depthText(depth: Depth): string {
  const p = DEPTH_PRESETS[depth] ?? DEPTH_PRESETS.standard;
  return `${p.label}: ${p.blurb} The finished document should be about ${p.words} words of prose (interactive blocks not counted).`;
}

export function outlineText(plan: ResearchPlan): string {
  return plan.outline
    .map((o, i) => {
      const visuals = o.visuals?.length ? ` Visuals: ${o.visuals.join('; ')}.` : '';
      return `${i + 1}. ${o.heading}: ${o.purpose}${visuals}`;
    })
    .join('\n');
}

/** "[3] Title — site — url — published 2 May 2025" */
export function sourceListText(sources: Source[]): string {
  return sources
    .map((s) => {
      const parts = [`[${s.n}] ${s.title}`];
      if (s.site && s.site !== s.title) parts.push(s.site);
      parts.push(s.url);
      if (s.pageAge) parts.push(`published ${s.pageAge}`);
      return parts.join(' — ');
    })
    .join('\n');
}
