# Research Markdown

The format of every document in Ultimate R&D. It is ordinary GitHub-flavoured Markdown with
a few extensions, so documents stay readable and portable (exports are plain `.md`).

- **Source of truth:** `src/doc/spec.ts` (zod schemas, parser, validator, citation helpers).
- **What the AI is told:** `src/doc/guide.ts` (`RESEARCH_MARKDOWN_GUIDE`, with an example of
  every block).
- **Reference documents:** the compound-interest sample (`src/lib/sample.ts`) and the dev
  block gallery (`src/dev/seed.ts`).

## Extensions

| Feature | Syntax |
| --- | --- |
| Citations | `[3]`, `[2, 5]`, `[4-6]` → `Doc.sources[].n` |
| Callouts | `> [!NOTE]`, `[!TIP]`, `[!INSIGHT]`, `[!IMPORTANT]`, `[!WARNING]`, `[!CAUTION]` |
| Math | `$inline$`, `$$display$$` (KaTeX) |
| Rich blocks | fenced code blocks whose language is a block type; JSON body (Mermaid source for `mermaid`) |

## Blocks

| Block | Purpose |
| --- | --- |
| `chart` | bar, horizontalBar, stackedBar, line, area, stackedArea, pie, donut, funnel, treemap, scatter, radar, gauge, heatmap |
| `stats` | headline figures as tiles |
| `timeline` | dated milestones |
| `scorecard` | options scored against weighted criteria |
| `proscons` | pros and cons for one or more options, with verdicts |
| `datatable` | sortable, filterable table with inline bars |
| `calculator` | what-if calculator with sliders and safe formulas |
| `mermaid` | diagrams (flowchart, sequence, mind map…) |
| `faq` | expandable questions and answers |
| `flashcards` | flip cards for learning |
| `quiz` | multiple-choice questions with explanations |

Invalid blocks never break a document: the renderer shows a small error card with the raw
source, and the research pipeline repairs invalid blocks before saving.
