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

## Rules

Beyond valid JSON with the required fields, the validator checks:

| Block | Rules |
| --- | --- |
| `chart` | One value per label in every series (`null` where one is missing), one row per `y` label in a heatmap, one value per indicator in a radar chart (at least three). `decimals` is a whole number from 0 to 6. |
| `scorecard` | One score per criterion for every option, and one weight per criterion if there are weights. |
| `datatable` | Cells are text, numbers or `null`. `sortBy` is a column key. |
| `calculator` | `title`, `inputs` and `outputs` are required. Ids are unique, made of letters, digits and `_`, and don't start with a digit. Formulas use the ids, numbers and the functions in `FORMULA_HELP` (`src/doc/spec.ts`); nothing is ever evaluated as code. |
| `quiz` | 2 to 6 options per question. `answer` is the index of the right one, counted from 0. |

The writer is also asked to keep to at most six series and one unit per chart, 2 to 6 stat tiles,
the exact column keys in data tables, and double quotes around Mermaid labels with punctuation
(`A["Inverter (DC to AC)"]`), and not to put citations inside a diagram.
