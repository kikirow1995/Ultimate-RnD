import type { ResearchTemplate } from '@/types';

/**
 * Research templates. Each one shapes the plan and the document. "Let the AI decide"
 * (auto) gives the lead agent full freedom.
 */
export const TEMPLATES: ResearchTemplate[] = [
  {
    id: 'auto',
    name: 'Let the AI decide',
    emoji: '✨',
    tagline: 'The lead agent picks the best structure for your topic.',
    guidance:
      'Choose the structure, sections and visuals that best serve this specific topic and the reader. Prefer a clear narrative with evidence.',
    sections: [],
    visuals: [],
    example: 'How will solid-state batteries change electric cars?',
  },
  {
    id: 'deep-dive',
    name: 'Deep dive',
    emoji: '🔬',
    tagline: 'Understand a topic thoroughly, from basics to frontier.',
    guidance:
      'Explain the topic end to end: what it is, why it matters, how it works, the current state of play, key players, open debates and what comes next. Build intuition first, then depth.',
    sections: ['Executive summary', 'Background', 'How it works', 'Current landscape', 'Key debates', 'Outlook'],
    visuals: ['stats', 'timeline', 'chart', 'mermaid diagram of how it works'],
    example: 'The science and economics of green hydrogen',
  },
  {
    id: 'market',
    name: 'Market analysis',
    emoji: '📈',
    tagline: 'Size, growth, segments, players and trends.',
    guidance:
      'Quantify the market: size and growth with dates and sources, segments, geography, leading companies and market share, pricing, drivers and headwinds, and a forecast with stated assumptions. Use real figures and show them in charts.',
    sections: ['Executive summary', 'Market size & growth', 'Segments', 'Competitive landscape', 'Drivers & headwinds', 'Forecast', 'Opportunities'],
    visuals: ['stats', 'line or area chart of market size over time', 'pie/donut of share', 'bar chart', 'scorecard'],
    example: 'The global market for home heat pumps',
  },
  {
    id: 'compare',
    name: 'Comparison',
    emoji: '⚖️',
    tagline: 'Compare options side by side and get a verdict.',
    guidance:
      'Identify the realistic options, define decision criteria that matter to the reader, score each option per criterion with evidence, and end with a clear recommendation by use case. Be fair and specific.',
    sections: ['Verdict', 'The contenders', 'Criteria', 'Head-to-head', 'Best for each use case', 'Pros & cons'],
    visuals: ['scorecard', 'radar chart', 'comparison table', 'proscons'],
    example: 'Notion vs Obsidian vs Logseq for a personal knowledge base',
  },
  {
    id: 'buying',
    name: 'Buying guide',
    emoji: '🛒',
    tagline: 'What to buy, what to avoid, and why.',
    guidance:
      'Explain what matters when choosing, typical price bands, the top picks for different needs and budgets, common pitfalls, and a final shortlist. Use current models and prices with sources.',
    sections: ['Top picks', 'What matters', 'Price bands', 'Detailed reviews', 'Pitfalls to avoid', 'Shortlist'],
    visuals: ['scorecard', 'bar chart of prices', 'table', 'proscons'],
    example: 'Best mid-range road bike for commuting and weekend rides',
  },
  {
    id: 'literature',
    name: 'Literature review',
    emoji: '📚',
    tagline: 'What the research says, with evidence quality.',
    guidance:
      'Summarise the body of research: key studies with year, method and sample size, main findings, where evidence agrees or conflicts, quality of evidence, gaps and implications. Prefer primary and peer-reviewed sources.',
    sections: ['Summary of evidence', 'Key studies', 'Findings by theme', 'Conflicts & limitations', 'Gaps', 'Implications'],
    visuals: ['table of studies', 'timeline', 'chart of effect sizes where available'],
    example: 'Does intermittent fasting improve long-term health outcomes?',
  },
  {
    id: 'trend',
    name: 'Trend report',
    emoji: '🚀',
    tagline: 'What is changing, how fast, and what it means.',
    guidance:
      'Identify the major trends, quantify momentum with data over time, show leading indicators, profile who is driving each trend, and translate it into implications and actions for the reader.',
    sections: ['Headline trends', 'Signals & data', 'Who is driving it', 'Scenarios', 'Implications', 'What to watch'],
    visuals: ['stats', 'line charts over time', 'timeline', 'mermaid quadrant chart'],
    example: 'AI agents in enterprise software in 2026',
  },
  {
    id: 'explainer',
    name: 'Learn it fast',
    emoji: '🧠',
    tagline: 'A beginner-friendly explainer with a study plan.',
    guidance:
      'Teach the topic to a smart newcomer: core ideas in plain language, analogies, a diagram of how the pieces fit, common misconceptions, a glossary, and a step-by-step learning path. Recommend only resources that appear in the source list, cited by number.',
    sections: ['In one minute', 'Core ideas', 'How it fits together', 'Misconceptions', 'Glossary', 'Learning path'],
    visuals: ['mermaid diagram', 'numbered list of steps', 'stats', 'flashcards or a short quiz'],
    example: 'How do large language models actually work?',
  },
  {
    id: 'due-diligence',
    name: 'Company profile',
    emoji: '🏢',
    tagline: 'Business model, financials, competition, risks.',
    guidance:
      'Profile the organisation: what it does, business model and revenue streams, financial performance over time, leadership, products, competitors, strategy, risks and recent news. Cite filings and reputable reporting.',
    sections: ['Snapshot', 'Business model', 'Financials', 'Products', 'Competition', 'Strategy', 'Risks', 'Recent news'],
    visuals: ['stats', 'line or bar chart of revenue', 'pie of revenue mix', 'timeline', 'scorecard'],
    example: 'Profile of Rivian: business model, finances and outlook',
  },
  {
    id: 'plan',
    name: 'Plan & strategy',
    emoji: '🗺️',
    tagline: 'Turn research into an actionable plan.',
    guidance:
      'Research the goal, constraints and proven approaches, then produce an actionable plan: options considered, recommended approach, phased steps with timeline, budget where relevant, risks with mitigations, and how to measure success.',
    sections: ['Recommendation', 'Context', 'Options considered', 'The plan', 'Timeline', 'Budget', 'Risks', 'Measuring success'],
    visuals: ['timeline', 'mermaid gantt or flowchart', 'table', 'stats'],
    example: 'Plan to launch a small specialty coffee roastery',
  },
];

export const TEMPLATE_IDS: string[] = TEMPLATES.map((t) => t.id);

export const getTemplate = (id: string | undefined): ResearchTemplate =>
  TEMPLATES.find((t) => t.id === id) ?? TEMPLATES[0];
