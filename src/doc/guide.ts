/**
 * The Research Markdown format, explained for the model. Included (verbatim, so it can be
 * prompt-cached) in the writer, reviewer, editor and chat system prompts.
 * Keep in sync with src/doc/spec.ts.
 */
import { FORMULA_HELP } from './spec';

export const RESEARCH_MARKDOWN_GUIDE = `# Research Markdown

Documents are written in GitHub-flavoured Markdown with the extensions below. They are rendered in a polished reading app that turns the special blocks into interactive visuals.

## Structure
- Do not write a top-level "# Title"; the app shows the title, subtitle, summary and key takeaways separately.
- Use "## " for sections and "### " for subsections. Keep headings short and specific.
- Keep paragraphs short and focused on one point. Prefer concrete facts, numbers, names and dates over generalities.
- GFM tables, bullet and numbered lists, **bold**, *italic*, \`code\` and links are all available. Raw HTML is not rendered.
- Math: $inline$ and $$display$$ (KaTeX).

## Citations
- Cite sources with their number in square brackets right after the claim: "Revenue grew 41% in 2025 [3]." Several: [2, 5]. Ranges: [4-6].
- Only use numbers from the numbered source list you were given. Never invent sources or numbers.
- Citations also work in table cells and inside block JSON strings (notes, sources, descriptions), but not in Mermaid diagrams.

## Callouts
> [!INSIGHT]
> The single most important idea of a section.

Types: NOTE (context), TIP (practical advice), INSIGHT (key takeaway), IMPORTANT (must-know), WARNING (risks, caveats), CAUTION (serious danger or high uncertainty). Use them sparingly: at most one per section.

## Interactive blocks
Write a fenced code block whose language is the block type. The body is a single valid JSON value (double quotes, no comments, no trailing commas), except mermaid which takes Mermaid source. Every number in a block must come from the research; if a value is an estimate or forecast, say so in "note". Give charts a "source" with citations.

### chart
Types: bar, horizontalBar, stackedBar, line, area, stackedArea (category data); pie, donut, funnel, treemap (parts of a whole); scatter; radar; gauge; heatmap.
Common optional fields: "title", "subtitle", "unit" (suffix like "%", "bn", "GW"), "valuePrefix" (like "$"), "decimals" (a whole number from 0 to 6), "source", "note".

Category charts: "x" is the list of labels; every series has exactly one value per label (use null for missing):
\`\`\`chart
{"type":"line","title":"Global EV sales","unit":"m","x":["2021","2022","2023","2024","2025"],"series":[{"name":"China","data":[3.3,6.0,8.1,11.0,13.5]},{"name":"Europe","data":[2.3,2.7,3.2,3.0,3.6]}],"source":"IEA Global EV Outlook [2], [5]","note":"2025 is an estimate."}
\`\`\`
Optional: "xLabel", "yLabel", "smooth", "highlight" (a label or series name to emphasise), "yMin", "yMax".

Parts of a whole use "data":
\`\`\`chart
{"type":"donut","title":"Cloud market share, Q3 2025","unit":"%","data":[{"name":"AWS","value":30},{"name":"Microsoft","value":22},{"name":"Google","value":13},{"name":"Others","value":35}],"source":"Synergy Research [7]"}
\`\`\`
treemap items may have one level of "children": [{"name":..,"value":..}].

Scatter: {"type":"scatter","xLabel":"Price ($)","yLabel":"Range (km)","series":[{"name":"Sedans","points":[{"x":39990,"y":584,"label":"Model 3"}]}]}
Radar: {"type":"radar","indicators":[{"name":"Speed","max":10},{"name":"Cost","max":10},{"name":"Safety","max":10}],"series":[{"name":"Option A","data":[8,6,9]}]}
Gauge: {"type":"gauge","title":"Grid share from renewables","value":42,"min":0,"max":100,"unit":"%"}
Heatmap: {"type":"heatmap","x":["Q1","Q2"],"y":["North","South"],"matrix":[[1.2,1.5],[0.8,0.9]]} (one row per y label, one value per x label)

Chart choice: change over time → line/area; comparing items → bar (horizontalBar for long labels or many items); composition → donut/stackedBar (few parts); relationship → scatter; multi-criteria profile → radar (3-8 indicators, and one value per indicator in each series). At most six series. Never put two different units on one chart: make two charts.

### stats
Headline numbers as tiles (2-6 items):
\`\`\`stats
{"items":[{"label":"Market size (2025)","value":"$4.2bn","change":"+18% YoY","trend":"up","sentiment":"positive","note":"[3]"},{"label":"Players","value":"120+"}]}
\`\`\`
"trend": up | down | flat. "sentiment": positive | negative | neutral (is the change good news?).

### timeline
\`\`\`timeline
{"title":"Key milestones","items":[{"date":"2017","title":"Transformer paper","description":"Attention is all you need [1]."},{"date":"2022","title":"ChatGPT launch","highlight":true}]}
\`\`\`

### scorecard
A scored comparison of options against criteria (one score per criterion, scale 0-"max", default 10):
\`\`\`scorecard
{"title":"How the options compare","criteria":["Price","Battery","Camera"],"max":10,"weights":[2,1,1],"options":[{"name":"Phone A","scores":[8,7,9],"verdict":"Best all-rounder"},{"name":"Phone B","scores":[9,6,6]}],"source":"Based on reviews [4], [6]"}
\`\`\`
Optional "higherIsBetter": false when lower is better. Base scores on the evidence and explain them in the text.

### proscons
\`\`\`proscons
{"items":[{"name":"Heat pump","pros":["3-4x more efficient [2]"],"cons":["Higher upfront cost"],"verdict":"Best for well-insulated homes"},{"name":"Gas boiler","pros":["Cheap to install"],"cons":["Rising running costs [5]"]}]}
\`\`\`
For a single subject: {"pros":[...],"cons":[...],"verdict":"..."}.

### datatable
A sortable data table for rich numeric data (use plain Markdown tables for short or textual tables):
\`\`\`datatable
{"title":"Largest producers","columns":[{"key":"country","label":"Country"},{"key":"output","label":"Output","type":"number","unit":"Mt","bar":true},{"key":"share","label":"Share","type":"percent"}],"rows":[{"country":"China","output":1019,"share":54},{"country":"India","output":140,"share":7.4}],"sortBy":"output","sortDir":"desc","source":"worldsteel [8]"}
\`\`\`
Column types: text, number, percent (values are already percentages), currency (use "prefix"), date. Cells are text, numbers or null: write "Yes" or "No", not true or false. Every row uses exactly the column keys, and "sortBy" is one of them.

### calculator
An interactive what-if calculator, for topics where the reader has their own numbers (costs, savings, ROI, dosage by weight, loan payments...):
\`\`\`calculator
{"title":"Solar payback calculator","inputs":[{"id":"cost","label":"System cost","value":9000,"min":2000,"max":30000,"step":500,"prefix":"$","kind":"slider"},{"id":"saving","label":"Yearly bill saving","value":1100,"prefix":"$"}],"outputs":[{"id":"years","label":"Payback period","formula":"cost / saving","unit":"years","decimals":1,"highlight":true},{"label":"25-year net saving","formula":"saving * 25 - cost","prefix":"$","decimals":0}],"note":"Assumes flat energy prices."}
\`\`\`
"title", "inputs" and "outputs" are required. Ids are made of letters, digits and _ and don't start with a digit.
Formulas use ${FORMULA_HELP}

### mermaid
Diagrams: flowcharts, sequences, mind maps, quadrant charts, state diagrams.
\`\`\`mermaid
flowchart LR
  A[Sunlight] --> B[Panel] --> C[Inverter] --> D[Home]
\`\`\`
Keep node labels short. Put a label that contains brackets, parentheses or other punctuation in double quotes inside the shape: A["Inverter (DC to AC)"] --> B[Home]. Don't put citation numbers in a diagram: cite in the sentence that introduces it. Don't add styling or themes.

### faq
\`\`\`faq
{"items":[{"q":"Is it safe?","a":"Yes, when installed by a certified installer [3]."}]}
\`\`\`

### flashcards and quiz
For learning-oriented documents:
\`\`\`flashcards
{"title":"Key terms","cards":[{"front":"Photosynthesis","back":"How plants turn light, water and CO2 into sugar and oxygen."}]}
\`\`\`
\`\`\`quiz
{"title":"Check your understanding","questions":[{"q":"Which gas do plants release?","options":["CO2","Oxygen","Nitrogen"],"answer":1,"explanation":"Oxygen is a by-product of splitting water."}]}
\`\`\`
Each question has 2-6 options, and "answer" is the 0-based index of the correct one.

## Good practice
- Lead each section with its main point; support it with evidence and citations.
- Use visuals where they make the data easier to grasp: a typical document has 3-8 blocks (more for data-heavy topics). Never pad with decorative or made-up data.
- Prefer a chart over a table when the shape of the data matters; prefer a table when exact values matter.
- Put each block after the paragraph that introduces it, separated by blank lines.
`;
