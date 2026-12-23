# Ultimate R&D — architecture and module contracts

Read this whole file before writing code. It is the agreement that lets several people
(agents) build the app at the same time without breaking each other's work.

## What we are building

A local-first **Progressive Web App** that people add to their phone's Home Screen and use
every day as a personal research lab:

1. **Connect Claude** with an API key from the Claude Console, then choose the **model**
   (per role), the **effort level** and **how many research agents** work on each task.
2. **Ask for research** on any topic. A lead model plans the work, N agents research the web
   in parallel (web search + web fetch), a writer turns the findings into an **interactive
   document** (charts, stat tiles, timelines, scorecards, calculators, diagrams, data tables,
   flashcards, quizzes…) with numbered citations, and the document is **filed in a folder**
   (chosen by the AI or by the user). The user can say what they want in the document or
   leave it to the AI.
3. A **library** of unlimited nested folders and documents. The AI can **organise** messy
   libraries (propose a structure → review → apply → undo). Documents can be imported.
4. It must be **beautiful**, fast, and pleasant enough to use daily: phone-first, installable,
   offline-capable for reading, with thoughtful touches (search everywhere, chat with a
   document, "go deeper", notes, favourites, exports, usage and cost tracking).

Everything is stored on the device (IndexedDB). The browser talks to `api.anthropic.com`
directly with the user's key (CORS is supported with `dangerouslyAllowBrowser: true`).
There is no backend.

## Stack

React 19 · TypeScript (strict) · Vite 8 · Tailwind CSS v4 · Dexie 4 (IndexedDB) ·
zustand 5 · wouter 3 (hash routing) · `@anthropic-ai/sdk` 1.23 · ECharts 6 · Mermaid 13 ·
react-markdown 10 + remark-gfm + remark-math + rehype-katex + rehype-highlight (plus unified,
remark-parse, remark-rehype, rehype-stringify, unist-util-visit, mdast-util-to-string for
custom pipelines such as HTML export) · MiniSearch ·
motion 15 (`motion/react`) · lucide-react icons · zod 4 · fflate · vite-plugin-pwa (Workbox).

All dependencies are installed. **Do not run `npm install`** (agents share one
`node_modules`; concurrent installs corrupt it). If you truly need a package, say so in your
final report and implement a fallback without it.

## Directory map and ownership

| Path | Owner | What |
| --- | --- | --- |
| `src/types.ts` | foundation | Domain types (Folder, Doc, Job, …). |
| `src/db/db.ts`, `repo.ts`, `hooks.ts` | foundation | Dexie schema, mutations, live-query hooks. |
| `src/stores/*` | foundation | settings (persisted), apiKey, runtime (live job state), ui (toasts, dialogs, palette, composer prefill). |
| `src/lib/*` | foundation | utils, hooks, models (catalog, pricing, usage maths), modelsLive, templates, sample doc. |
| `src/components/ui/*`, `Brand.tsx` | foundation | Design-system components (see below). |
| `src/app/*` | foundation | Shell (sidebar, tab bar), routes, paths, error boundary. |
| `src/styles/index.css` | foundation | Tokens, themes, utilities. |
| `src/doc/spec.ts`, `guide.ts`, `toc.ts`, `blocks/types.ts`, `blocks/registry.tsx` | foundation | Research Markdown contract. |
| `src/pwa/system.ts` | foundation | Wake lock, notifications, app badge, haptics. |
| `src/ai/client.ts`, `call.ts`, `usage.ts`, `jobs.ts` + new `src/ai/research/**`, `src/ai/limiter.ts`, `tests/mocks/**` | **A1 AI engine** | Claude client, streaming calls, research pipeline, job runner. |
| `src/ai/organize.ts`, `chat.ts`, `edit.ts`, `enrich.ts`, `convert.ts`, `src/db/organize.ts` + new `src/ai/features/**` | **A2 AI features** | Organiser, chat with a doc, AI edit, enrichment, PDF conversion. |
| `src/doc/DocRenderer.tsx`, `InlineMarkdown.tsx`, `export.ts`, `charts/**`, `blocks/BlockFrame.tsx`, `blocks/ChartBlock.tsx`, `blocks/DatatableBlock.tsx` + new `src/doc/markdown/**`, `src/doc/prose.css` | **B1 renderer** | Markdown pipeline, citations, callouts, charts, tables, export. |
| `src/doc/blocks/{Stats,Timeline,Mermaid,Scorecard,ProsCons,Faq,Calculator,Flashcards,Quiz}Block.tsx`, `blocks/mermaidValidate.ts`, `src/doc/formula.ts` | **B2 interactive blocks** | All other rich blocks. |
| `src/features/library/**` | **C library** | Library, folders, trash, tags, favourites, move/organise/import sheets, doc cards. |
| `src/features/research/**` | **D research UX** | Composer, model/effort pickers, mission control, activity, job cards. |
| `src/features/home/**`, `src/features/search/**` | **E1 home & search** | Home dashboard, ⌘K palette, search page, search index. |
| `src/features/settings/**`, `src/features/onboarding/**` | **E2 settings & onboarding** | Settings (account, defaults, appearance, usage charts), first-run flow. |
| `src/features/doc/**` | **F document page** | Reader, TOC, sources, notes, chat panel, AI edit, versions, export, share. |
| `src/pwa/**` (except `system.ts`), `src/features/data/**`, `public/**`, `scripts/generate-icons.mjs`, PWA part of `vite.config.ts`, `<head>` of `index.html` | **G PWA & data** | SW updates, install flow, offline, backup/restore, file import. |

**Rules**

- Only create or edit files you own. You may add new files inside your own directories.
- Every file that currently says `// STUB — to be replaced by …` must keep its **export names
  and signatures** (others already import them). You may add exports and optional props.
- If you need a change in a file you do not own: make the smallest **additive** change with
  the Edit tool (never rewrite a shared file with Write), keep everything else working, and
  list it under `sharedFileChanges` in your report. Examples that are fine: adding an optional
  field to a type, a CSS utility, a helper to `utils.ts`. Changing existing behaviour is not.
- Several agents work in the same checkout at the same time. Other modules may be
  half-finished while you work: code against the contracts, not against current stub output.
- Keep files focused (aim for < 500 lines; split into components).
- No `any` unless unavoidable (then comment why). No `eslint-disable` for real problems.
- User-facing text: short, plain English, sentence case, friendly, no jargon. Errors say what
  happened and what to do next.

### Conventions learned during the build (read these)

- **British English** in all user-facing text, to match the user: organise, favourites,
  colour, customise, summarise, analyse. Code identifiers stay as they are (`FavoritesPage`,
  `paths.favorites`, `organize.ts`).
- **`cn()` is `clsx` without tailwind-merge.** A `className` passed to a UI component does
  not override the component's own conflicting utility (e.g. `hidden` vs Button's
  `inline-flex`, `h-5` vs Badge's `h-6`): the winner is decided by stylesheet order, not
  class order. Use a wrapper element (`<span className="hidden sm:contents">`), a prop, or
  Tailwind's trailing `!` modifier.
- **Reuse finished modules instead of re-implementing them:**
  - `src/features/library/ops.ts`: `moveItems`, `trashItems({confirm})`, `setFavorite`,
    `renameDoc`, `duplicate`, `exportDocAs(docId, 'md'|'html'|'json')`, `canShare`,
    `shareDoc`, `newResearchIn`, `goDeeper`, `addSample`, `undoOrganisation`, `renameTag`,
    `removeTag`. Each shows its own toast (with Undo where it makes sense) and
    never throws.
  - `src/features/library/sheets.ts`: also `openExport(docId)`; `openOrganizer` accepts
    optional `docIds`, `folderIds`, `selectionLabel`. `<LibraryHost/>` is mounted app-wide.
  - `src/features/library/actions.tsx`: `docMenuItems(doc, ctx)` / `folderMenuItems` with
    exported `DocMenuContext` (`onOpen`, `hideOpen`, `onTrashed`) and `FolderMenuContext`.
  - `DocCard` is memoised; optional `menuItems`, `hoverSelect`, `dragPayload`, `enterDelay`.
  - `src/features/research/actions.ts`: `launchResearch(request)` → `{ ok, jobId }` or
    `{ ok: false, reason: 'no-key' | 'error' }` (call it straight from the click handler: it
    asks for notification permission first), `resumeJobs`, `retryJob`, `cancelJob`,
    `deleteJobs`, `markJobSeen`.
  - `JobCard` has an optional `actions?: ReactNode`; `pickers.tsx` also exports `ModelGlyph`.
- The route wrapper and `animate-fade-*` utilities use `animation-fill-mode: backwards`, so
  `glass` / `backdrop-blur` bars inside pages blur correctly once the entrance ends. Don't
  add `both`/`forwards` fills to ancestors of fixed or blurred elements.

### Words and conventions in the interface (glossary)

Apply these to every user-facing string. Code identifiers, route paths (`#/trash`), stored
values and model-facing prompts stay as they are.

| Use | Not | Notes |
| --- | --- | --- |
| **Bin** (a place, always capitalised: "Move to Bin", "The Bin is empty", "Empty Bin", "Restore from Bin") | Trash, trash | British usage. The page title is "Bin". |
| **document(s)** | doc(s) | Counts too: "3 documents · 2 folders", "1 document". |
| **Library (top level)** | Unfiled, "the top level of your Library", Root | As a destination or location (pickers, move targets, breadcrumbs, "Filed in"). |
| **Not in a folder** | Unfiled | As a filter or tile for documents that have no folder. |
| **›** between folder names | / | "Work › Market research". When rendered as elements, mark the separator `aria-hidden`. |
| **System** (theme option) | Auto | Theme options everywhere read "Light · Dark · System", in that order. |
| **Extra high** (effort) | X-high | If a tile is too narrow for the visible text, its accessible name must still start with the visible text (WCAG 2.5.3). |
| **for example** | e.g. | In sentences: "For example: …". |
| **Back** with a `ChevronLeft` icon | ← `ArrowLeft` | Icon-only round button in compact top bars (document, mission control, the collapsed page bar); "‹ Back" text in the large page header and in-step wizard footers. × only closes sheets, dialogs and the composer. |
| **Sparkles** icon | Plus, FlaskConical | For every "start new research" entry point. Plus stays for "new folder" / "new note". |
| ’ (U+2019) for apostrophes, ‘ ’ and “ ” for quotation marks | ' and " | In UI strings, toasts, errors and sample text. Not in prompts, CSS, code or JSON. Tests should match either form, e.g. `/couldn[’']t/`. |
| en-GB | en, en-US | `lang="en-GB"`; format dates and numbers with `'en-GB'` (never the browser default locale) so "17 December 2026", "1,234". |

Focus: never hard-code `outline-accent` / `ring-accent` for focus. Use the global
`:focus-visible` style (`--focus-ring`, ≥ 3:1 in both themes) or
`outline-[var(--focus-ring)]` / `ring-[var(--focus-ring)]`; don't clip it with
`overflow-hidden` on the focused element (use `outline-offset` inside, or a ring on an
inner element). Edges of controls that are only an outline (off switches, sliders) use
`--control-edge`, which stays ≥ 3:1. In contrast themes (`forced-colors`) backgrounds vanish,
so a state shown by colour alone also needs a rule in `index.css`.

Groups of options (`role="radiogroup"`) are one Tab stop with arrow keys: use `Segmented`, or
`radioGroupKeys` and `radioTabIndex` from `@/lib/radioKeys`. `ProgressBar` needs a `label`.
Bars fixed to the bottom of the screen carry `data-bottom-bar`, so keyboard focus scrolls clear
of them and, on large screens, messages appear above them (`data-side-panel` does the same for
the panel beside a document). F8 moves focus to the newest message.

Anything that opens over the page and listens for keys on the window (`Sheet`, `Menu`,
`AnchoredPopover`) calls `useLayer(open)` from `@/components/ui/layers` and acts only while it is
on top, so Escape closes one layer at a time. Messages are drawn above all of them.

On an iPhone's Home Screen the app runs behind the status bar, whose text is always white:
`index.css` puts a dark band behind it on the light theme.

`tests/unit/copy.test.ts` checks these wording rules over the whole source.

## Starting, updating and keeping data

- `src/app/startup.ts` opens the database first. When that fails, `useUI.openProblem` replaces the
  app with `StorageNotice`: it must never look as if work were being saved when it isn't.
- The research engine (`@/ai/jobs`, with the AI SDK) loads only when research was cut off or is
  about to start. Import it lazily outside `src/ai/`.
- Reload into a new version only through `applyUpdate()` (`src/pwa/updates.ts`): it asks first while
  research is running.
- Messages to the app's other windows go over `DATA_CHANNEL` (`src/pwa/messages.ts`), never with
  the key in them.
- What Apple devices do differently with saved data lives in `src/pwa/platform.ts`
  (`installStartsEmpty`, `mayBeCleared`); when to suggest a backup, in `src/features/data/safety.ts`.
- `vite.config.ts` keeps libraries and icons in chunks of their own, so an update downloads little.

## The version inside Claude (`src/hosted`)

`npm run build:claude` (Vite mode `claude`) builds the app to run as an artifact on claude.ai, on
the viewer's own plan. `HOSTED` in `src/lib/hosted.ts` is true only there. Around a dynamic
`import()`, write `import.meta.env.MODE === 'claude'` out, or the ordinary build keeps the file.

- **Asking Claude:** `ai/transport/plan.ts` sits behind the same `callClaude`. Text only, no system
  prompt, about two requests at once, and nothing is ever sent again by itself. Use
  `isConnected()` / `useConnected()` and `CONNECT_COPY` (`stores/connection.ts`), never
  `getApiKey()`, to decide whether AI features work.
- **Addresses:** only plain names reach the outer address, so paths are spelled `#p--doc--abc`
  (`app/location.ts`). Go through `go()` or `navigateTo()`, and read with `currentPath()`.
- **Library:** IndexedDB as usual (in memory where the frame has none), copied to the person's
  private storage by `hosted/sync.ts`. A new table that should follow people needs a line there.
  Absence in the account never means deleted; the API key and usage never go there.
- **Not available in the frame:** service worker, printing, `<a download>` (use `downloadBlob`),
  Web Share, notifications, opening other sites with `fetch`.
- **Test:** `tests/e2e/claude.e2e.mjs`, in a sandboxed frame with a stand-in for `window.claude`.

## Checking your work

```bash
# Type-check (TS 7 native compiler, ~1s). Filter to your own paths:
npx tsc -p tsconfig.app.json --noEmit 2>&1 | grep -E '^src/features/library' ; echo done
# Unit tests (vitest + happy-dom + fake-indexeddb):
npx vitest run tests/unit/<your-file>.test.ts
# Your own dev server (use YOUR port and cache dir; never 5173/5180):
VITE_CACHE_DIR=/tmp/vite-cache-<id> nohup npx vite --port <port> --strictPort > /tmp/vite-<id>.log 2>&1 &
# Screenshots (seeds demo data on first use; prints console errors):
node scripts/shot.mjs --base http://localhost:<port> --path /library --device phone --seed --out /tmp/urnd-shots/<id>/library-phone.png
node scripts/shot.mjs ... --device desktop --theme light --full
# then LOOK at the PNG with the Read tool. Kill your server when done:
pkill -f "vite --port <port>"
```

Do not run `vite build` or write to `dist/` (shared). Do not run `npx playwright install`.
Demo data: `window.__urnd.seed()` (src/dev/seed.ts) creates nested folders, ~10 docs
(including the **Block gallery** doc with every block type and the **compound interest**
sample), research jobs in every state (`job_running`, `job_writing`, `job_done`,
`job_interrupted`, `job_error`) and 60 days of usage records.

Check both **phone (390×844)** and **desktop (1440×900)**, **dark and light** themes.

## Design system

The look: calm, premium, dark-first "research lab" — deep neutral surfaces, one vivid accent
gradient (user-selectable), a serif display face for titles and reading, generous spacing,
soft depth, subtle motion. Think Apple Notes × Linear × Arc. Light theme must look just as good.

**Tokens** (Tailwind classes): `bg-bg`, `bg-bg-elev`, `bg-surface`, `bg-surface-2`,
`bg-surface-3`, `border-line`, `border-line-strong`, `text-fg`, `text-fg-muted`,
`text-fg-subtle`, `text-fg-faint`, `bg-accent`, `text-accent-ink` (accent-coloured text on
surfaces), `text-on-accent` (text on accent backgrounds), `bg-accent-soft`, `success`,
`warning`, `danger`, `info` (+ `-soft` variants), `bg-overlay`. Chart colours are CSS vars
`--chart-1..8`, `--chart-surface`, `--chart-ink`, `--chart-grid`, `--chart-axis`. Folder colours
`--folder-<color>` (see `FOLDER_COLORS`).

**Utilities**: `card` (surface + hairline border + radius + shadow), `glass` (blurred
translucent bar), `bg-accent-gradient`, `text-gradient`, `skeleton`,
`tabular` (tabular numbers), `pt-safe`/`pb-safe`/`pl-safe`/`pr-safe` (safe areas), `pb-tabbar`
(clears the phone tab bar), `hairline-b`/`hairline-t`, `scrollbar-none`, `no-select`,
`touch-callout-none`. Animations: `animate-fade-up` (stagger with `style={{animationDelay}}`),
`animate-fade-in`, `animate-shimmer`, `animate-breathe`, `animate-spin-slow`,
`animate-pulse-ring`, `animate-float`, `animate-blink`. Shadows: `shadow-card`, `shadow-pop`,
`shadow-glow`. Fonts: `font-display` (Newsreader, titles and reading), `font-sans` (Inter),
`font-mono`. Reduced motion is handled globally (`[data-reduce-motion]` + media query); with
`motion/react` use `useReducedMotion()`.

**Components** (`@/components/ui`): `Button` (variants primary/secondary/ghost/danger/glass/
outline/soft, sizes xs–lg, `icon`/`iconRight` take a Lucide **component**, `loading`,
`fullWidth`), `IconButton` (`icon` component + required `label`), `Badge`, `Chip`, `Kbd`,
`EmptyState` (`icon` component), `SectionTitle`, `ProgressRing`, `ProgressBar`, `Skeleton`,
`Spinner`, `Sheet` (bottom sheet on phones with drag-to-dismiss, dialog on desktop; `size`,
`footer`, `tall`), `Menu` / `MenuPopover` (popover on desktop, action sheet on phones; items
`{label, icon, onSelect, danger, hint, checked}` | `{type:'separator'}` | `{type:'label'}`),
`Field`, `Input`, `Textarea` (autoGrow), `Select`, `Switch`, `Segmented`, `Stepper`,
`Slider`, `Page` (`width` reading/default/wide), `PageHeader` (large serif title that
collapses into a glass bar on scroll; `back`, `actions`, `eyebrow`, `subtitle`),
`Toaster`/`ConfirmHost`/`PromptHost` (already mounted). From `@/stores/ui`: `toast({title,
description, tone, action})`, `await confirmDialog({...})`, `await promptDialog({...})`.
From `@/components/Brand`: `Logo`, `Wordmark`, `DocCover` (generative cover art from a hue),
`FolderGlyph` (coloured folder icon with emoji), `AgentOrb` (glowing agent avatar with
status ring), `initials`, `FOLDER_COLORS`, `folderColorVar`.

**Layout**: phone-first. Touch targets ≥ 44px. Use `Sheet` for secondary flows on phones,
`MenuPopover` with `useLongPress` (`@/lib/hooks`) for context menus (long-press on touch,
right-click on desktop). The desktop sidebar is 272px (`--sidebar-w`); fixed elements must
offset with `lg:left-[var(--sidebar-w)]`. Pages use `<Page>` + `<PageHeader>`. Respect safe
areas. Routes `/welcome`, `/new` and `/doc/:id` hide the phone tab bar (they provide their own
bottom actions); everywhere else content must clear it (`pb-tabbar` is built into `Page`).

**Icons**: lucide-react, 16–20px in UI, strokeWidth ~1.9–2.2.

**Data viz**: follow the dataviz skill at
`/tmp/claude-0/bundled-skills/2.1.352/590ab526bb10352c8fad372bf39cf1ac/dataviz` (read
`SKILL.md` and `references/*.md`). Our validated categorical palette (fixed order) is
`--chart-1..8`: dark `#338ced #e76624 #00a888 #d28e05 #e24d8b #0aac23 #9887ef #eb6263`,
light `#257de0 #f47230 #00b894 #f2a600 #ee7fac #008a17 #6a4ce2 #ec4647` (light slots 4-8 have
<3:1 contrast → always pair with visible labels or a table view). One y-axis only, legends
for ≥2 series, thin marks, hover tooltips, a table view, text in text inks (never series
colours), status colours reserved for status.

## Routing

Hash routing (wouter `useHashLocation`). Build links with `paths` from `@/app/paths`
(`paths.doc(id)`, `paths.library(folderId)`, `paths.job(id)`, `paths.settings('usage')`, …),
navigate with wouter's `useLocation()` in components or `go(path)` anywhere. **No query
strings** in routes. To open the composer pre-filled: `useUI.getState().setComposerPrefill({
topic, instructions, templateId, depth, destination, appendToDocId })` then
`go(paths.newResearch)`.

Routes: `/` home · `/welcome` onboarding · `/library` and `/library/:folderId` · `/doc/:docId`
· `/new` composer · `/job/:jobId` mission control · `/activity` · `/search` · `/settings` and
`/settings/:section` (`account|research|appearance|usage|data|install|about`) · `/trash` ·
`/favorites` · `/tags/:tag`. Global hosts mounted once: `LibraryHost`, `CommandPalette`,
`PwaHost`. Hotkeys: ⌘/Ctrl-K palette, `/` search, `n` new research.

## Data model and persistence (foundation)

Types in `src/types.ts`. Dexie tables (`src/db/db.ts`): `folders`, `docs`, `versions`, `jobs`,
`chats`, `usage`, `snapshots`, `kv`. Folders and docs use `ROOT_ID` (`'root'`) for "top
level". Soft delete: `deletedAt` + `deletedBatch` (trash, restorable as a batch).

Mutations (`src/db/repo.ts`): `createFolder`, `updateFolder`, `moveFolder` (cycle-safe),
`canMoveFolder`, `ensureFolderPath(names, opts)`, `trashFolder` → batch, `restoreBatch`,
`deleteFolderForever`, `createDoc`, `updateDoc(id, patch, {touch})`, `markDocOpened`,
`toggleFavorite`, `togglePinned`, `moveDocs`, `trashDocs` → batch, `restoreDocs`,
`deleteDocsForever`, `emptyTrash`, `duplicateDoc`, `snapshotVersion(docId, reason)` (keeps
25), `restoreVersion`, `mergeSources(existing, incoming, taken)` → `{merged, renumber}`,
`folderPath`, `folderPathLabel`, `descendantFolderIds`.

Live hooks (`src/db/hooks.ts`, return `undefined` while loading): `useFolders`, `useFolder`,
`useFolderPath`, `useChildFolders`, `useDocsInFolder`, `useDoc`, `useAllDocs`,
`useRecentDocs`, `useFavoriteDocs`, `usePinnedDocs`, `useDocsByTag`, `useTags`, `useTrash`,
`useFolderTree` / `buildFolderTree`, `useFolderDocCount`, `useJobs`, `useActiveJobs`
(includes interrupted), `useJob`, `useUnseenFinishedJobs`, `ACTIVE_JOB_STATUSES`.

Settings (`useSettings`, persisted to localStorage `urnd-settings`): theme, accent,
reduceMotion, readingSize, readingFont, `defaults: ResearchDefaults` (models per role,
effort, depth, agents, webSearch, webFetch, searchesPerAgent, factCheck, templateId,
autoFile), maxParallel, monthlyBudgetUsd, serverFallbacks, showThinking, keepAwake,
autoResume, notifyOnComplete, libraryView, librarySort, rememberKey, liveModels,
liveModelsAt, `templates: SavedTemplate[]`. `DEPTH_PRESETS` maps depth → agents/searches/factCheck/words.

API key (`src/stores/apiKey.ts`): `getApiKey()`, `setApiKey(key, remember)`, `clearApiKey()`,
`useApiKey()`, `maskKey()`, `looksLikeApiKey()`. Stored only in localStorage (remember) or
sessionStorage. **Never** put it in IndexedDB, exports, backups, logs or error messages.

Models (`src/lib/models.ts`): `MODEL_CATALOG`, `DEFAULT_MODEL` (`claude-opus-5-6`),
`DEFAULT_ROLE_MODELS`, `ROLE_INFO`, `EFFORT_INFO`, `EFFORT_ORDER`, `getModelInfo`,
`effortFor(model, wanted)`, `capEffort(effort, max)`, `usageFromApi`, `addUsage`, `emptyUsage`,
`estimateResearchCost`. Live-aware helpers in `src/lib/modelsLive.ts`: `liveModelInfo(id)`,
`useModelInfo(id)`, `useModelChoices()`.

Templates (`src/lib/templates.ts`): `TEMPLATES` (auto, deep-dive, market, compare, buying,
literature, trend, explainer, due-diligence, plan) and `getTemplate(id)`.

Saved templates (`src/lib/savedTemplates.ts`): `saveTemplate(setup)` (the same name replaces),
`renameTemplate`, `deleteTemplate(id)` → undo, `addTemplates(list)`. A `SavedTemplate` is a
research request without its topic. It lives in the settings: "Reset settings" keeps it, a
restored backup brings it along, and a merge adds only the ones this device doesn't have. The
composer works with them through `templateFromState`, `prefillFromTemplate`, `matchesTemplate`
and `prefillFromDoc` in `src/features/research/lib/request.ts`. One-tap teams are `TEAM_PRESETS`
in `src/lib/teamPresets.ts`, shared by the welcome screens and the composer.

Runtime store (`src/stores/runtime.ts`): ephemeral streaming state per job — `detail`,
`agents[agentId] {activity, thinking, text, lastResults}`, `draft`, `leadThinking`,
`attached`. Select narrowly: `useRuntime((s) => s.jobs[id]?.draft ?? '')`.

## Research Markdown (documents)

The document format is specified in `src/doc/spec.ts` (zod schemas, parsing, validation,
citation helpers) and explained to the model in `src/doc/guide.ts` (`RESEARCH_MARKDOWN_GUIDE`).
Human summary in `docs/RESEARCH_MARKDOWN.md`. Blocks: `chart`, `stats`, `timeline`,
`mermaid`, `scorecard`, `proscons`, `faq`, `calculator`, `flashcards`, `quiz`, `datatable`.
Callouts: `> [!NOTE|TIP|INSIGHT|IMPORTANT|WARNING|CAUTION]`. Citations `[n]` map to
`Doc.sources[].n` (render a chip only when the number exists in `sources`; otherwise leave
the text). Heading ids come from `headingIdFactory(prefix)` in `src/doc/toc.ts`, applied to
every heading's plain text in document order, so `extractToc` and the renderer agree.

## Module APIs (contracts)

Signatures below are already present as stubs. Keep them; extend if needed.

### A1 · AI engine (`src/ai`)
- `client.ts`: `getClient()`, `createClient(key)`, `NoApiKeyError`, `describeError(err) →
  FriendlyError {kind, title, message, retryable, status?}`, `isAbortError`,
  `testApiKey(key, signal?)`, `refreshLiveModels()`.
- `call.ts`: `callClaude(opts: CallOptions) → CallResult` (streaming, thinking summaries,
  effort, server-side refusal fallbacks, web search/fetch, pause_turn, usage recording,
  retries, global concurrency limit), `callStructured({ ...opts, schema: zod }) → {data,
  result}`. Types `Turn`, `FoundSource`, `WebTools`, `CallHandlers`, `CallOptions`,
  `CallResult`.
- `usage.ts`: `recordUsage`, `useUsageRecords(sinceTs)`, `useMonthSpend()`, `monthToDateSpend()`.
- `jobs.ts`: `startResearch(req) → jobId`, `startDeepen(docId, req) → jobId`, `cancelJob`,
  `resumeJob`, `retryJob → newJobId`, `deleteJob`, `isJobRunning`, `initJobRunner()`.
  Job progress is visible through `useJob(id)` (persisted milestones) + the runtime store
  (live text).
- **Source numbers never change.** A document's text, takeaways, notes and chats refer to them,
  so follow-ups and updates merge through `mergeSources`: known pages keep their number, new
  ones are numbered after the highest. Within a run a page gets a citation number (below 1000,
  as `[n]` takes three digits) only when it is first cited; pages that were just found are
  numbered from 1000 up.
- **"Bring up to date"** is a `deepen` job with `request.append.mode === 'update'`
  (`isUpdate(job)`, `src/lib/updating.ts`). The writer returns the whole document, and
  `phases/update.ts` puts it in place of the old text. It is saved as a separate document if
  the original was edited or deleted meanwhile. `rewriteBlocker(doc)` names the documents that
  can't be rewritten (too long, or with a reference list of their own): those get an ordinary
  follow-up on what has changed. `meta.refreshedAt` is when a document was last brought up to
  date; versions keep it too, so restoring one restores its age.

### A2 · AI features
- `organize.ts`: `proposeOrganization(scope, {signal, onProgress}) → {plan, warnings}`.
- `src/db/organize.ts`: `normalizeOrganizePlan`, `previewOrganizePlan → {root: PreviewNode,
  stats}`, `applyOrganizePlan(plan, label) → snapshotId`, `undoOrganize(snapshotId)`,
  `useOrganizeSnapshots()`.
- `chat.ts`: `useDocChat(docId)`, `clearDocChat`, `askDocument({docId, question, webSearch,
  signal, onText, onThinking, onSearchQuery}) → ChatMessage`, `suggestQuestions(docId)`.
- `edit.ts`: `EDIT_PRESETS`, `editDocument({doc, instruction, sectionId?, signal, onText}) →
  {content, summary}` (does not save).
- `enrich.ts`: `enrichDocs(docIds, {signal, onProgress, overwrite})`.
- `convert.ts`: `convertFileWithClaude({name, mediaType:'application/pdf', base64}, {signal,
  onText}) → {title, subtitle?, emoji?, summary?, tags, content}`.

### B1 · Renderer (`src/doc`)
- `DocRenderer({content, sources, streaming, onCitationClick, idPrefix, compact, className})`.
- `InlineMarkdown({text, sources, onCitationClick, inline, className})`.
- `blocks/BlockFrame` (shared card for blocks), `blocks/ChartBlock`, `blocks/DatatableBlock`.
- `charts/option.ts`: `ChartTheme`, `readChartTheme()`, `buildChartOption(spec, theme)`,
  `renderChartSvg(spec, theme, w, h)`.
- `export.ts`: `exportMarkdown(doc)`, `exportHtml(doc, {theme})`, `exportJson(doc)`,
  `exportFileBase(doc)`.

### B2 · Interactive blocks
- One component per block in `src/doc/blocks/*Block.tsx` taking `BlockProps<lang>`.
- `formula.ts`: `compileFormula(src, knownIds)`, `evaluateFormula(src, vars)`, `FormulaError`.
- `blocks/mermaidValidate.ts`: `validateMermaidBlocks(markdown) → BlockIssue[]`.

### C · Library (`src/features/library`)
- Pages: `LibraryPage({folderId?})`, `TrashPage`, `TagPage({tag})`, `FavoritesPage`.
- `DocCard({doc, variant: 'grid'|'list'|'compact', folderLabel, selectable, selected,
  onSelectedChange, className})` — used by Home, Search, Favorites, Tag pages.
- `SidebarFolderTree({collapsed})`, `LibraryHost`.
- `sheets.ts`: `openMoveSheet({docIds, folderIds})`, `openFolderEditor({folderId | parentId})
  → Promise<id|null>`, `openOrganizer({folderId})`, `openImporter({folderId, files})`,
  `createNote(folderId) → docId`.
- `actions.tsx`: `docMenuItems(doc, {navigate, onOpen})`, `folderMenuItems(folder, {navigate})`.

### D · Research UX (`src/features/research`)
- Pages: `NewResearchPage`, `MissionControlPage({jobId})`, `ActivityPage`.
- `JobCard({job, variant: 'card'|'row'|'mini'})`, `SidebarJobs({collapsed})`,
  `QuickResearchBox({autoFocus})`, `InterruptedJobsBanner()`.
- `pickers.tsx`: `ModelSelect({value, onChange, label, help})`, `EffortPicker({value,
  onChange, modelId})` — also used by Settings.

### E1 · Home & search
- `HomePage`, `CommandPalette`, `SearchPage`, `searchIndex.ts`: `useSearchResults(query,
  {limit, kinds}) → SearchHit[]`.

### E2 · Settings & onboarding
- `SettingsPage({section})`, `WelcomePage`.

### F · Document page
- `DocPage({docId})`.
- Changes to a stored text go through `lib/saveEdit.ts`: `applyEdit` (AI edits) and `addAnswer`
  (an answer from Ask as the last section, `logic/addAnswer.ts`). Both keep a version first and
  return what `undoWithToast` needs.

### G · PWA & data
- `PwaHost`, `install.ts`: `useInstallState()`, `promptInstall()`, `openInstallSheet()`.
- `src/features/data/backup.ts`: `exportBackup()`, `importBackup(file, mode)`,
  `storageEstimate()`; `importFiles.ts`: `IMPORT_ACCEPT`, `importFiles(files, {folderId,
  useAI, onProgress, signal})`; `DataSection` (rendered by Settings → Data).

## Claude API facts (for A1/A2; verified for this SDK and API version)

Read the skill docs at
`/tmp/claude-0/bundled-skills/2.1.352/590ab526bb10352c8fad372bf39cf1ac/claude-api/`
(`SKILL.md`, `typescript/claude-api/README.md`, `typescript/claude-api/streaming.md`,
`typescript/claude-api/tool-use.md`, `shared/tool-use-concepts.md`, `shared/models.md`,
`shared/prompt-caching.md`) and the SDK typings in `node_modules/@anthropic-ai/sdk` before
coding. Key facts:

- Browser client: `new Anthropic({ apiKey, dangerouslyAllowBrowser: true })`. SDK 1.23 sends
  API version 2026-10-21.
- Default model `claude-opus-5-6`. Never silently downgrade; the user picks models. Opus 5.6
  and the Fable 5 models need the account's standard 30-day data retention: an organisation
  with zero data retention gets a 400, which `describeError` explains (Opus 5.5 works there).
  `ModelInfo.note` says so in the model pickers.
- Thinking: `thinking: { type: 'adaptive', display: 'summarized' }` to stream readable
  reasoning summaries (`display: 'omitted'` otherwise). Opus and Sonnet 5.6 and Opus 5.5
  cannot disable thinking, and 5.6 sends each summary only when its thinking block ends, so
  show progress in another way. `budget_tokens` → 400 on current models. Haiku 4.5 (legacy) has no adaptive thinking and
  no effort: send neither.
- Effort: `output_config: { effort }` (`low|medium|high|xhigh|max`). Opus 5.6/5.5, Sonnet 5.6
  and Haiku 5.5 default to `medium`, so always set it explicitly; clamp with `effortFor()`.
- No `temperature`/`top_p`/`top_k` (400 on this API version). No assistant prefill.
- Forced `tool_choice` (`any`/`tool`) → 400 on Opus and Sonnet 5.5/5.6 and Fable 5.1/5.2: use
  structured outputs (`output_config: { format: { type: 'json_schema', schema } }` or
  `client.messages.parse` with `zodOutputFormat` from `@anthropic-ai/sdk/helpers/zod`) for
  JSON. Schemas: `additionalProperties: false` on every object, no recursion, no numeric
  min/max or string length constraints. On 5.6, `stop_reason: 'schema_enforcement_failed'`
  means the reply is unusable: throw it away and send the original request again.
- **Replaying a conversation is append-only** on current models: once a turn with thinking
  blocks is sent back, changing `system`, `tools` or any earlier message is a 400. Changing
  `max_tokens`, effort or caching is fine.
- Structured outputs are **incompatible with citations**, so never combine `output_config.format`
  with web search. Research agents return free text; planning/finalising/organising use
  structured output without tools.
- Web tools (server-side): `{ type: 'web_search_20260318', name: 'web_search', max_uses }`
  and `{ type: 'web_fetch_20260318', name: 'web_fetch', max_uses }` on Claude 4.6+ (older
  models: `web_search_20250305` / `web_fetch_20250910`; see `ModelInfo.webSearchTool`).
  `allowed_domains` / `blocked_domains` are optional. web_fetch only fetches URLs that already
  appeared in the conversation. Tool errors come back with HTTP 200 as an error object inside
  `web_search_tool_result.content` (object instead of array). Results carry `url`, `title`,
  `page_age`. Text blocks carry `citations` (`web_search_result_location` with `url`,
  `title`, `cited_text`). Opened pages are cited by document title only
  (`citations: { enabled: true }` on the fetch tool); `CitationReader`
  (`src/ai/transport/blocks.ts`) works out which page is meant.
- `stop_reason: 'pause_turn'`: append the assistant content unchanged and send again
  (`maxContinuations`, default 5; still paused after that throws `UnfinishedTurnError`). Pass the last `container.id` back as `container` if present.
- Cut-off replies: `isCutOff(stopReason)` covers `max_tokens` and
  `model_context_window_exceeded`. To carry on after `max_tokens`, send `resumable(content)`
  back as the assistant turn and ask for the rest.
- Refusals: check `stop_reason === 'refusal'` before reading content. **Server-side
  fallbacks are on by default** (setting `serverFallbacks`): use `client.beta.messages` with
  `betas: ['server-side-fallback-2026-07-01']` and `fallbacks: 'default'` for models whose
  `ModelInfo.serverFallback` is true (Fable 5.x, Opus 5 and later, Sonnet 5.5 and later; not Haiku, not
  4.x). Response may contain `{type:'fallback', from:{model}, to:{model}}` content blocks;
  `usage.iterations` may contain `fallback_message` entries.
- In API version 2026-10-21 never put text blocks with non-empty `citations` into a **user**
  message (pass findings to later calls as plain text). Assistant turns are replayed with
  their content blocks unchanged (thinking blocks included).
- Streaming: `client.messages.stream(params, { signal })` (or `client.beta.messages.stream`);
  events `content_block_start/delta/stop`, `message_delta`; `.finalMessage()`. Use
  max_tokens as a ceiling, not a cost: only what is written is billed. Current Opus, Sonnet and
  Fable models have a 1M context and 128K max output.
- Prompt caching: top-level `cache_control: { type: 'ephemeral' }` on the request (auto
  caching), keep system prompts byte-stable.
- Usage: `input_tokens`, `output_tokens`, `cache_read_input_tokens`,
  `cache_creation_input_tokens`, `server_tool_use.web_search_requests`. Web search costs
  $10 / 1,000. `usageFromApi()` computes cost.
- Models API: `client.models.list()` → `data[]` with `id`, `display_name`,
  `max_input_tokens`, `max_tokens`, `capabilities` (effort levels, thinking types,
  structured outputs…). `mergeLiveModel` reads it.
- Errors: `Anthropic.APIError` subclasses with `status` (401 auth, 403 permission, 404,
  413 too large, 429 rate limit with `retry-after`, 500, 529 overloaded), `APIConnectionError`,
  `APIUserAbortError`. Billing problems surface as 400/403 with a credit-balance message.
- Keys are created at https://platform.claude.com/keys/api-keys (Claude Console, separate
  from a claude.ai subscription; API usage is billed to the Console organisation).
