# Ultimate R&D

**A research lab in your pocket.** Ask Claude to research any topic. A team of AI agents
searches and reads the web for you, then writes an interactive document with charts,
timelines, calculators, diagrams, data tables, quizzes and numbered sources. Each document is
filed in a folder, and you can nest folders as deep as you like. Add the app to your Home
Screen and use it every day.

- **You choose the team.** Connect your Claude account with an API key. Then pick the model
  for each role (lead planner, research agents, writer, utility), the effort level (Low to
  Max) and how many research agents work on each task (1 to 12).
- **You choose the shape.** Say exactly what you want in the document, pick a template
  (deep dive, market analysis, comparison, buying guide, literature review and more), or let
  the AI decide.
- **The AI keeps your library tidy.** You can file each document yourself, or let the AI pick
  the folder. If you have a pile of loose documents, the AI organiser proposes folders, moves,
  clearer titles and tags. You review the plan, apply the parts you want, and can undo it with
  one tap.

Everything stays on your device. There is no server and no account with us. The app talks
straight to Claude with your own key.

---

## Contents

- [Get started](#get-started)
- [Research](#research)
- [Documents](#documents)
- [Library](#library)
- [Privacy and security](#privacy-and-security)
- [Run it on your own Claude plan](#run-it-on-your-own-claude-plan)
- [Costs](#costs)
- [Development](#development)
- [Deploying your own copy](#deploying-your-own-copy)

---

## Get started

### 1. Open the app

Open **https://kikirow1995.github.io/Ultimate-RnD/** once GitHub Pages is switched on for this
repository (see [Deploying your own copy](#deploying-your-own-copy)).

To run it on your own computer instead, use `npm ci`, then `npm run build` and
`npm run preview`, and open the address it prints. Always use the same address: your library
belongs to it.

### 2. Add it to your Home Screen

The app is an installable web app (a PWA). Once installed, it opens full screen like a native
app, works offline for reading, and can notify you when research finishes.

| Device | How to install |
| --- | --- |
| **iPhone or iPad** | Open the link in **Safari**. Tap **Share**, then **Add to Home Screen**, then **Add**. |
| **Android** | Open the link in **Chrome**. Tap **⋮**, then **Install app** (or **Add to Home screen**). |
| **Mac, Windows, Linux** | In Chrome or Edge, click the install icon in the address bar. In Safari on a Mac, use **File → Add to Dock**. |

The app also shows these steps for your device under **Settings → Install app**.

**On an iPhone or iPad, and with Safari on a Mac, install it before you set anything up.** There
the installed app keeps its own library and API key, separate from the browser's, so what you did
in Safari doesn't appear in it. If you already have documents in Safari, use **Settings → Data →
Back up now** there, then choose **Restore a backup** on the app's welcome screen. Safari may also
delete what a site stored once you haven't visited it for a week. Installed apps don't have that
limit.

### 3. Connect Claude

> **Prefer to use your Claude plan (Pro, Max, …) instead of an API key?** See
> [Run it on your own Claude plan](#run-it-on-your-own-claude-plan). The steps below are for the
> website and the installed app.

The app uses a **Claude Console API key**. The Console is Anthropic's site for developers. It is
separate from a claude.ai chat subscription, and you pay for API usage there as you go.

1. Sign in or create an account at **[platform.claude.com](https://platform.claude.com)**.
2. Under **Billing**, add credit or a payment method.
   - Some claude.ai plans (Max, Ultra and Team) include monthly API credits. You claim them in
     claude.ai under **Settings → Billing** by linking your plan to a Console organisation. A plan
     can be linked to only one organisation.
   - Free, Pro and Enterprise plans don't include API credits.
3. Open **[API keys](https://platform.claude.com/keys/api-keys)**, choose **Create key** and
   copy it. The Console shows a key only once.
4. In the app, paste the key on the welcome screen or in **Settings → Claude account**. Then
   choose whether to remember it on this device or keep it only for this session.

**Tip:** set a monthly spend limit for the key's workspace in the Console. You can also set a
spending alert in the app under **Settings → Usage & spending**.

**If your organisation has zero data retention,** choose Claude Opus 5.5 in **Settings → Research defaults**.
The default, Claude Opus 5.6, needs Anthropic's standard 30-day data retention, as do the Fable
models.

---

## Research

Type a topic on Home or under **New research** and press **Start**. Your saved defaults apply,
or choose **Customise** to change them for this run.

**How a run works**

1. **Plan.** The lead model breaks the topic into research questions and briefs each agent.
2. **Research.** The agents work in parallel. They search the web, read the best pages and
   report their findings with sources.
3. **Write.** The writer turns the findings into an interactive document with numbered
   citations.
4. **Check.** Charts and other blocks are validated and repaired. An optional fact-check pass
   reviews the claims.
5. **File.** The document gets a title, a summary and tags, and is saved in a folder.

**What you can choose**

| Choice | Options |
| --- | --- |
| Models | One tap sets the whole team: Best quality, Recommended, Faster or Budget. Or pick a model for each role: lead planner, research agents, writer, utility. The default is Claude Opus 5.6 for every role. Fable, Opus, Sonnet and Haiku models are available, and your key's model list is read from the API. |
| Effort | Low, Medium, High, Extra high or Max. This is clamped to what each model supports. |
| Agents | 1–12 research agents, with 1–20 web searches each. |
| Depth | Quick brief, Standard or Deep dive. These are presets for agents, searches, length and fact-checking. |
| Template | Let the AI decide, Deep dive, Market analysis, Comparison, Buying guide, Literature review, Trend report, Learn it fast, Company profile, or Plan & strategy. |
| Instructions | Free text, such as "focus on the UK", "include a cost calculator" or "compare the top 5 options in a table". There are also quick-add chips. |
| Destination | Let the AI file it, choose a folder, or create a new folder. |
| Web | Web search and web fetch, each on or off. |

**Save a set-up to use again.** Choose **Save as template…** and give it a name, such as
"Weekly market scan". It keeps everything you chose except the topic: instructions, team, depth
and folder. Your templates appear under **New research** and as chips on Home, so the next run
needs only a topic. To repeat how a document was made, choose **New research like this** in its
menu.

**While it runs**

- **Mission control** shows every agent working live: its searches, the sources it read, its
  reasoning summaries (if you turn them on), the draft as it is written, the time taken and the
  cost so far.
- You can leave the page. If the app is closed or your phone suspends it, the run resumes the
  next time you open the app, and finished agents' work is kept.
- The screen stays awake during a run (you can turn this off). You can also be notified when it
  finishes.

**Refusal fallbacks are on by default.** Sometimes Claude declines a request under its safety
rules. When that happens, Anthropic's API retries the request on its recommended fallback
model, so the run can carry on. This is a server-side feature, and it applies only to models
that support it. You can turn it off in **Settings → Research defaults**.

---

## Documents

Documents are written in Research Markdown: normal Markdown plus live blocks.

- **Charts.** 14 types:
  - bar, horizontal bar, stacked bar, line, area and stacked area;
  - pie, donut, funnel and treemap;
  - scatter, radar, gauge and heatmap.

  Each chart can be shown as a table and downloaded as SVG or PNG.
- **Other blocks.**
  - Stat tiles, timelines, Mermaid diagrams (full screen, with zoom), scorecards, and pros and cons.
  - FAQs, live calculators, flashcards, quizzes, and sortable and filterable data tables.
  - Callouts and maths.
- **Citations.** Every `[n]` opens its source on hover or tap and links to the source list.

**What you can do with a document**

- **Ask.** Chat with the document, optionally with web search. Save useful answers to your
  notes, or add one to the document as a new section with its sources.
- **Go deeper.** A follow-up research run adds new sections to the same document and merges
  the sources.
- **Bring up to date.** A research team checks the document against current sources and
  rewrites what has changed.
  - A section at the top says what is different since last time.
  - Sources keep their numbers, and the version before is kept.
  - If you edit the document while it runs, your text is left alone and the new version is
    saved next to it.
  - Research that is four months old or more says so under its title and offers an update.
- **Edit with AI.** Use a preset (make it shorter, simpler language, add a summary table, fix
  typos) or your own instruction, for the whole document or one section. You can preview the
  result before applying it.
- **Edit Markdown yourself.** The editor has an Insert menu for every block type and a live
  preview.
- **Versions.** A version is saved before every AI change, follow-up and update, and you can
  restore any of them.
- **Notes, tags, favourites,** and your reading position is remembered.
- **Reading settings.** Choose the text size, the font, and light or dark mode.
- **Export, print and share.**
  - Export as Markdown, a standalone HTML page (static charts, no scripts) or JSON.
  - Print a clean copy, or share with the system share sheet.

**Keyboard shortcuts**

| Where | Keys |
| --- | --- |
| Anywhere | **⌘/Ctrl K** or **/**: search and commands. **N**: new research. |
| New research | **⌘/Ctrl Enter**: start. |
| Document (desktop) | **A**: Ask. **T**: contents. **F**: favourite. **E**: edit with AI. **M**: edit Markdown. **D**: go deeper. **Esc**: close the panel. |
| Markdown editor | **⌘/Ctrl S**: save. **⌘/Ctrl B / I / K**: bold, italic, link. |

---

## Library

- **Folders and documents.**
  - Folders inside folders, as deep as you like, with colours and icons.
  - Grid or list view, sorting, breadcrumbs and a folder tree in the sidebar.
- **Organise.**
  - Move documents and folders with drag and drop on desktop, or with the move dialog.
  - Select several items at once to move, tag, favourite or delete them together.
- **Bin.** Deleted items can be restored to where they were.
- **AI organiser.** Ask it to tidy your whole library or one folder.
  - It proposes a folder structure, moves, clearer titles and tags.
  - You review the plan, untick anything you don't want, and apply it.
  - **Undo** puts everything back exactly as it was.
- **Search** across titles, content, tags and folders. Search also runs commands.
- **Import** Word (.docx), Excel (.xlsx), CSV, PDF, Markdown, text and HTML files. Spreadsheets
  become data tables you can sort and filter. Claude can:
  - turn PDFs into editable documents;
  - title, tag and summarise what you import;
  - suggest where it belongs, for you to review before anything moves.
- **Backup and restore.**
  - **Back up now** saves a .zip with your whole library, plus every document as Markdown in
    its folder path.
  - You can restore a backup by merging it into your library or by replacing your library.
    Your saved templates come along either way.

---

## Privacy and security

- **Everything is stored in your browser** (IndexedDB) on this device. That includes
  documents, folders, notes, versions and usage history.
- **Requests go straight from your device to `api.anthropic.com`** with your key. There is no
  backend, no analytics and no tracking. Research agents use Anthropic's server-side web search
  and web fetch tools.
- **Your API key is kept only in this browser's storage.**
  - If you choose **Remember on this device**, it is kept in local storage.
  - Otherwise it is kept in session storage, which browsers clear when you close the app. (A
    browser set to reopen its last tabs can bring it back with them.)
  - The key is never written to the database, backups, exports or logs.
- **Anyone who can use this browser profile can use your key,** and so can any browser extension
  you allow on this page. Remove the key in **Settings → Claude account** on shared devices. You
  can also revoke a key at any time in the Console.
- **Everything on one web address shares its storage.** `<user>.github.io` is a single address
  for all the GitHub Pages sites of an account, so each of them can read what this app stores,
  the key included. See [Deploying your own copy](#deploying-your-own-copy).
- **Exported HTML pages are static.** They contain no scripts and use a strict Content
  Security Policy.

---

## Run it on your own Claude plan

Anthropic doesn't let other websites sign in with a Claude plan, so the app on its own web address
needs an API key. Pages that run *inside* Claude are different: they may ask Claude on the plan of
whoever is looking at them. So there is a second build of the same app, made to be published as a
private artifact on claude.ai:

```bash
npm run build:claude   # → dist-claude/
```

Publish the contents of `dist-claude/` as an artifact (Claude Code can do this) and give it the
capabilities `sample` with web search, `db`, `user`, `downloads` and `ui`. One upload
takes 256 files; the build stays under that.

What is different there:

| | Website or installed app | Inside Claude |
| --- | --- | --- |
| Paid with | Your API key | Your plan's usage limits |
| Agents at once | Up to 12 | 2 (bigger teams take turns) |
| Effort | Low to max | Low to high |
| Web research | Search, and opening whole pages | Search |
| Library | On this device | On this device, and privately in your Claude account, so it follows you between devices |
| Import PDFs, print, Share, notifications, work offline | Yes | No |

The two versions have separate libraries. Move documents between them with **Settings → Data →
Back up now** and **Restore**.

## Costs

Research uses your Claude API credit.

- **Before a run,** the composer shows an estimate.
- **During a run,** mission control shows the live cost.
- **Afterwards,** **Settings → Usage & spending** breaks spending down over time, by model and
  by activity. You can also set a monthly alert there.

Web search is billed by Anthropic at $10 per 1,000 searches, on top of tokens. What a run
costs depends on:

- the models you choose, the effort level and the number of agents;
- the number of searches;
- the length of the document.

**To spend less:**

- Use Sonnet or Haiku for the research agents and the utility role.
- Use fewer agents and searches.
- Choose **Quick brief**.

---

## Development

You need Node.js 20 or later (22 recommended).

```bash
npm ci            # install
npm run dev       # dev server at http://localhost:5173
npm test          # unit tests (Vitest, happy-dom, fake-indexeddb)
npm run build     # type-check and production build into dist/
npm run preview   # serve dist/ at http://localhost:4173
```

The development server is for working on the app: it has test helpers and no offline support. Both
servers answer only this computer. To try the app on a phone in the same network, one you trust,
add `-- --host`.

**End-to-end tests** use Playwright with the Claude API mocked, so they need no key and cost
nothing. Playwright and Chromium must be installed.

```bash
npm run build && npm run e2e:smoke   # quick smoke test against the production build
npm run e2e                          # every suite: research, documents, library, shell, PWA
npm run e2e -- qa-l                  # only suites whose file name contains "qa-l"
```

**Stack**

- React 19, TypeScript, Vite and Tailwind CSS v4.
- Dexie (IndexedDB), zustand and wouter (hash routing).
- The official `@anthropic-ai/sdk`.
- ECharts, Mermaid, KaTeX and MiniSearch.
- vite-plugin-pwa (Workbox).

**Where things live**

| Path | What |
| --- | --- |
| `src/ai/` | Claude client, transport, retries and limiter, the research pipeline, chat, edit, organise, import conversion. |
| `src/doc/` | The Research Markdown renderer, charts and interactive blocks, export. |
| `src/features/` | Screens: home, research, document, library, search, settings, onboarding, data. |
| `src/db/` | IndexedDB schema, repository functions and live queries. |
| `src/pwa/` | Install guides, service worker messages, notifications, share target. |
| `docs/CONTRACTS.md` | Architecture, module contracts and conventions. |
| `docs/RESEARCH_MARKDOWN.md` | The document format and every block type. |

---

## Deploying your own copy

The app is a static site, so any HTTPS host works. Serve the `dist/` folder. All paths are
relative, so it also works from a sub-folder.

**GitHub Pages.** This repository includes `.github/workflows/deploy.yml`, which runs the
tests, builds the app and publishes it on every push to `main`.

1. In the repository on GitHub, go to **Settings → Pages**. Set **Source** to **GitHub Actions**.
2. Push to `main`, or run the workflow by hand: **Actions → Deploy to GitHub Pages → Run
   workflow**.
3. The app appears at `https://<user>.github.io/<repository>/`.

If a run stops because its branch "is not allowed to deploy to github-pages", make that branch the
repository's default, or allow it under **Settings → Environments → github-pages**.

The page must be served over HTTPS. This is needed to install the app and for offline use.

**Give it an address of its own if you can.** Browsers keep one storage per web address, and
`<user>.github.io` is one address for every Pages site of the account. Another site of the same
account could therefore read this app's library and API key. That is fine if this is your only
Pages site or you trust the others. Otherwise use a custom domain (**Settings → Pages → Custom
domain**), a separate account, or another host.

**Keep the address.** A library belongs to the address it was made on. If you move the app, back
up first and restore the backup at the new address.
