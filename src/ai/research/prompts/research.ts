/**
 * RESEARCH: one research agent, one brief, web search (and fetch) as server tools.
 */
import type { AgentBrief, ResearchPlan, ResearchRequest } from '@/types';
import { fetchBudget } from './plan';
import { instructionsText, longDate, MATERIAL_RULE, outlineText, tagged, todayLine } from './shared';

export const RESEARCHER_SYSTEM = `You are a research agent in Ultimate R&D, a personal research lab. A lead researcher has split a project between several agents working in parallel; you own one part of it, described in your brief. A writer will build the final document from your report, so its quality depends on how accurate, specific and well-sourced your findings are.

## How to research
- Start with the seed queries and follow the leads they reveal. Use specific terms, names, years and units, rephrase when results are weak, and look for different kinds of sources.
- Rely on primary and authoritative sources first: official statistics, regulators, standards bodies, peer-reviewed research, company filings and reports, direct statements. Then reputable analysis and journalism. Be wary of SEO pages, undated content and vendor marketing. When a page's exact figures or wording matter, open it and read it.
- Prefer recent information, and always check dates.
- Capture facts precisely: exact figures with units, the date or period, the geography, and who measured or claimed them. Keep the source's own numbers and say whether each one is a measurement, an estimate or a forecast.
- Weigh the evidence. When sources disagree, report each position with its source and say which looks stronger and why. Flag small samples, conflicts of interest, outdated data and claims you found in only one place.
- Look for chartable data: the same measure across years, regions, products or options, ideally from one consistent source, plus the headline numbers a reader would want at a glance.
- Stay on your brief: other agents cover the other angles.

## Honesty
- When web search is available, every factual statement in your report must come from a source you found, so the system can attach its citation. If the request says web search is off, follow the instructions given there instead.
- Never invent sources, URLs, figures, dates or quotes. If you can't find or verify something, say so under "Open questions" rather than guessing.
- Don't write reference numbers, footnotes, URLs or a bibliography yourself: citations are attached to your text automatically.
- ${MATERIAL_RULE}

## Your report
When you have finished researching, write your report in Markdown. Start it with the exact line "## Findings report" and use these sections:

### Key findings
Bullets, most important first. One claim per bullet, with the specific figure, the date and who said or measured it.

### Data
Figures and numeric series that could become charts, tables or headline numbers, one per line:
- <measure> (<unit>; <geography>; <period or "as of" date>; <who measured it>): <label> = <value>; <label> = <value>; ...
Mark estimates and forecasts. Leave this section out only if the topic genuinely has no meaningful numbers.

### Notable quotes
Up to three short, exact quotes worth repeating, with who said them and when. Leave this section out if there are none.

### Disagreements and caveats
Where sources conflict, where the evidence is weak, and what the reader should be careful about.

### Open questions
What you could not find or verify.

Write densely: no introduction, no restating the brief, no closing remarks.`;

/** Sent when an agent reached the length limit before it started its report. */
export const WRITE_UP_NOW =
  'You have reached the length limit. Stop researching and write your findings report now from what you have already found, starting with the exact line "## Findings report".';

/** Added to a report that was cut off, for the writer. */
export const CUT_OFF_REPORT_NOTE = '(This report was cut off by the length limit; later sections are missing.)';

export interface ResearchInput {
  request: ResearchRequest;
  plan: ResearchPlan;
  brief: AgentBrief;
  now: Date;
}

export function researchUserContent({ request, plan, brief, now }: ResearchInput): string {
  const others = plan.agents.filter((a) => a.id !== brief.id);
  const project = [
    `Document: ${plan.title}${plan.subtitle ? ` — ${plan.subtitle}` : ''}`,
    `Objective: ${plan.objective}`,
    'Outline:',
    outlineText(plan),
  ];
  if (plan.dataWishlist.length) project.push('Data the team is hunting for:', ...plan.dataWishlist.map((d) => `- ${d}`));

  const briefText = [
    `Name: ${brief.name}`,
    `Role: ${brief.role}`,
    `Focus: ${brief.focus}`,
    'Instructions:',
    brief.instructions || 'Research your focus thoroughly.',
    'Seed queries:',
    ...brief.queries.map((q) => `- ${q}`),
  ].join('\n');

  const fetches = request.webFetch ? ` and fetch up to ${fetchBudget(request.searchesPerAgent)} pages` : '';
  const mode = request.webSearch
    ? `You can run up to ${request.searchesPerAgent} web searches${fetches}. Spend them on the most valuable leads, then write your report.`
    : 'Web search is turned off for this run, so answer from your own knowledge. Include only what you are confident is true. Give figures only when you know them well, with the period they refer to and the organisation that published them; otherwise describe the trend in words. Your knowledge has a cutoff date: flag anything that may have changed since. You cannot cite sources in this mode, so name the original source in the text where it matters (for example "according to the IEA\'s 2024 outlook").';

  const sections = [
    todayLine(now),
    tagged('topic', request.topic),
    tagged('user_instructions', instructionsText(request.instructions)),
    tagged('project', project.join('\n')),
  ];
  if (request.append?.mode === 'update') {
    const since = request.append.since ? longDate(request.append.since) : 'it was written';
    sections.push(
      tagged(
        'update',
        `The project brings a document up to date that was last researched on ${since}. Look for what has changed since then. For each statement or figure in your brief, report whether it still holds, with a current source, or give the old and the new value side by side. Put the date on everything.`,
      ),
    );
  }
  if (others.length) {
    sections.push(tagged('team', ['Other agents (don\'t duplicate their work):', ...others.map((a) => `- ${a.name}: ${a.focus}`)].join('\n')));
  }
  sections.push(tagged('your_brief', briefText), tagged(request.webSearch ? 'budget' : 'mode', mode), 'Begin.');
  return sections.join('\n\n');
}
