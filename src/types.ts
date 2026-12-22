/**
 * Core domain model for Ultimate R&D.
 *
 * Everything the app persists lives in IndexedDB (see src/db/db.ts) using these shapes.
 * Folder and document "parents" use the sentinel ROOT_ID instead of null so they can be
 * indexed (IndexedDB cannot index null).
 */

export const ROOT_ID = 'root';
export type ID = string;

/* ───────────────────────────── Library ───────────────────────────── */

export type FolderColor =
  | 'slate'
  | 'red'
  | 'orange'
  | 'amber'
  | 'lime'
  | 'green'
  | 'teal'
  | 'cyan'
  | 'blue'
  | 'indigo'
  | 'violet'
  | 'pink';

export interface Folder {
  id: ID;
  /** Parent folder id, or ROOT_ID for top-level folders. Nesting depth is unlimited. */
  parentId: ID;
  name: string;
  emoji?: string;
  color?: FolderColor;
  description?: string;
  createdAt: number;
  updatedAt: number;
  /** Set when the folder is in the trash. Children are trashed with it. */
  deletedAt?: number | null;
  /** Which trash operation removed it (lets "restore" bring back a whole subtree). */
  deletedBatch?: string | null;
  createdBy?: 'user' | 'ai';
}

/** A web source collected during research. `n` is the citation number used in the text as [n]. */
export interface Source {
  n: number;
  url: string;
  title: string;
  site?: string;
  snippet?: string;
  pageAge?: string;
  /** Agent ids that surfaced this source. */
  agentIds?: string[];
  /** True when the final document cites it. */
  cited?: boolean;
}

export type DocKind = 'research' | 'note' | 'imported';
export type DocStatus = 'ready' | 'generating' | 'error';

export interface DocMeta {
  topic?: string;
  instructions?: string;
  templateId?: string;
  depth?: Depth;
  models?: RoleModels;
  effort?: Effort;
  agents?: number;
  webSearch?: boolean;
  usage?: UsageTotals;
  durationMs?: number;
  jobId?: ID;
  generatedAt?: number;
  /** When it was last brought up to date. */
  refreshedAt?: number;
  /** Ids of jobs that later added to this doc ("Go deeper") or brought it up to date. */
  followUpJobIds?: ID[];
}

export interface Doc {
  id: ID;
  /** Containing folder id, or ROOT_ID. */
  folderId: ID;
  title: string;
  subtitle?: string;
  emoji?: string;
  /** 0-359, drives the generated cover art. */
  hue?: number;
  summary?: string;
  takeaways?: string[];
  tags: string[];
  /** Body in "Research Markdown" (GFM + rich fenced blocks, see docs/RESEARCH_MARKDOWN.md). */
  content: string;
  sources: Source[];
  status: DocStatus;
  kind: DocKind;
  favorite?: boolean;
  pinned?: boolean;
  /** The user's private notes (markdown). */
  notes?: string;
  meta?: DocMeta;
  wordCount?: number;
  readingMinutes?: number;
  /** 0..1 how far the user has scrolled. */
  readProgress?: number;
  createdAt: number;
  /** When its text last changed. */
  updatedAt: number;
  /** When its folder, tags, notes, stars or place in the Bin last changed (kept by db/bookkeeping). */
  changedAt?: number;
  lastOpenedAt?: number;
  deletedAt?: number | null;
  deletedBatch?: string | null;
}

/** A document as lists show it, without its long text (see db/bookkeeping.ts). */
export type DocSummary = Omit<Doc, 'content' | 'sources' | 'notes' | 'takeaways' | 'meta'> & { sourceCount?: number };

export interface DocVersion {
  id: ID;
  docId: ID;
  createdAt: number;
  title: string;
  content: string;
  sources: Source[];
  /** Why this snapshot exists: "Before AI edit: make it shorter", "Before follow-up research"... */
  reason: string;
  /** The document's `meta.refreshedAt` at the time, so that restoring this text restores its age. */
  refreshedAt?: number;
}

/* ───────────────────────────── AI settings ───────────────────────────── */

export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';
export type Depth = 'quick' | 'standard' | 'deep';

/** Which Claude model plays which role in a research run. */
export interface RoleModels {
  /** Plans the research and briefs the agents. */
  lead: string;
  /** Runs the parallel web-research agents. */
  research: string;
  /** Writes the final document (and runs the fact-check pass). */
  writer: string;
  /** Small jobs: titles, tags, filing, organising the library, chat. */
  utility: string;
}

export type Destination =
  | { mode: 'auto' }
  | { mode: 'folder'; folderId: ID }
  | { mode: 'new-folder'; parentId: ID; name: string };

export interface ResearchRequest {
  topic: string;
  /** Free-form: what the user wants in the document (sections, angle, audience, format). */
  instructions?: string;
  templateId: string;
  depth: Depth;
  /** Number of parallel research agents (1-12). */
  agents: number;
  models: RoleModels;
  effort: Effort;
  webSearch: boolean;
  webFetch: boolean;
  /** max_uses for web_search per agent. */
  searchesPerAgent: number;
  /** Run an extra reviewer pass that checks claims against the findings. */
  factCheck: boolean;
  destination: Destination;
  /**
   * Work on an existing document instead of creating one: add new sections ("Go deeper"), or with
   * `mode: 'update'` rewrite it with what has changed `since` it was last researched ("Bring up to date").
   */
  append?: { docId: ID; mode?: 'update'; since?: number };
}

/** Who does the work and how: everything about a request except what it is about. */
export type ResearchTeam = Pick<
  ResearchRequest,
  'agents' | 'models' | 'effort' | 'webSearch' | 'webFetch' | 'searchesPerAgent' | 'factCheck'
>;

/** A set-up the user saved from the composer under a name: everything about a request except its topic. */
export interface SavedTemplate {
  id: ID;
  name: string;
  /** The built-in template that shapes the document. */
  templateId: string;
  instructions: string;
  depth: Depth;
  team: ResearchTeam;
  destination: Destination;
}

/* ───────────────────────────── Jobs ───────────────────────────── */

export type JobStatus =
  | 'queued'
  | 'planning'
  | 'researching'
  | 'writing'
  | 'reviewing'
  | 'finalizing'
  | 'done'
  | 'error'
  | 'cancelled'
  /** The tab/app was closed or suspended mid-run. Can be resumed. */
  | 'interrupted';

export type JobPhase = 'plan' | 'research' | 'write' | 'review' | 'finalize';

export interface AgentBrief {
  id: string;
  /** Short persona name, e.g. "Market Analyst". */
  name: string;
  /** One-line role description. */
  role: string;
  /** The sub-question this agent owns. */
  focus: string;
  /** Detailed instructions: what to find, which data to collect for charts. */
  instructions: string;
  /** Seed search queries. */
  queries: string[];
}

export interface OutlineItem {
  heading: string;
  purpose: string;
  /** Suggested visual blocks for the section, e.g. "chart: line of revenue 2019-2025". */
  visuals?: string[];
}

export interface ResearchPlan {
  title: string;
  subtitle: string;
  emoji: string;
  objective: string;
  agents: AgentBrief[];
  outline: OutlineItem[];
  /** Quantitative data the team should hunt for (feeds charts). */
  dataWishlist: string[];
}

export type AgentStatus = 'waiting' | 'running' | 'done' | 'error' | 'declined' | 'cancelled';

export interface SearchEvent {
  query: string;
  at: number;
  results?: number;
}

export interface AgentState {
  id: string;
  status: AgentStatus;
  startedAt?: number;
  finishedAt?: number;
  searches: SearchEvent[];
  /** URLs this agent read or cited (keys into Job.sources). */
  sourceUrls: string[];
  /** The agent's final report (markdown, with [n] citations mapped to Job.sources). */
  findings?: string;
  error?: string;
  usage?: UsageTotals;
  /** Pages fetched with web_fetch. */
  fetches?: number;
}

export interface JobLogEntry {
  at: number;
  level: 'info' | 'warn' | 'error' | 'success';
  message: string;
  agentId?: string;
}

export interface Job {
  id: ID;
  kind: 'research' | 'deepen';
  status: JobStatus;
  phase?: JobPhase;
  request: ResearchRequest;
  /** Display title: the topic until the plan names it. */
  title: string;
  emoji?: string;
  plan?: ResearchPlan;
  agents: AgentState[];
  /** Every page the run found, once, in the order found. One that is cited has an `n` below 1000, and keeps it. */
  sources: Source[];
  /** The writer's output so far (persisted at milestones; the live stream is in the runtime store). */
  draft?: string;
  /** Document created (or appended to) by this job. */
  docId?: ID;
  /** What a "go deeper" run added to its document. For an update: its new sources, and how long it is now. */
  added?: { sections: number; words: number; sources: number };
  /** What an update rewrites: a fingerprint of the text it was given, and which of `sources` that text cites. */
  base?: { text: string; cites: number[] };
  error?: string;
  log: JobLogEntry[];
  usage: UsageTotals;
  createdAt: number;
  updatedAt: number;
  startedAt?: number;
  finishedAt?: number;
  /** The user has opened the finished result. */
  seen?: boolean;
  /** How many times the runner resumed this job after an interruption. */
  resumeCount?: number;
}

/** A run as lists show it, without plan, findings, sources and log. A whole Job will do in its place. */
export type JobSummary = Omit<Job, 'agents' | 'sources' | 'log' | 'draft' | 'plan'> & {
  /** Of the searches, only how many. */
  agents: (Pick<AgentState, 'id' | 'status'> & { searches: { length: number } })[];
  sourceCount?: number;
  /** Length of the draft so far. */
  draftChars?: number;
  /** Finished and not opened yet (indexed, so present or absent rather than true or false). */
  unseen?: 1;
};

/* ───────────────────────────── Usage & cost ───────────────────────────── */

export interface UsageTotals {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  webSearches: number;
  webFetches: number;
  requests: number;
  costUsd: number;
}

export type UsageKind =
  | 'plan'
  | 'research'
  | 'write'
  | 'review'
  | 'finalize'
  | 'chat'
  | 'organize'
  | 'edit'
  | 'test'
  | 'other';

export interface UsageRecord {
  id?: number;
  at: number;
  model: string;
  kind: UsageKind;
  jobId?: ID;
  docId?: ID;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  webSearches: number;
  webFetches: number;
  costUsd: number;
}

/* ───────────────────────────── Chat with a document ───────────────────────────── */

export interface ChatMessage {
  id: ID;
  role: 'user' | 'assistant';
  /** Plain text / markdown of the message. */
  text: string;
  /** Raw API content blocks of an assistant turn, kept unchanged so later turns can replay them. */
  blocks?: unknown[];
  sources?: { url: string; title: string }[];
  model?: string;
  usage?: UsageTotals;
  error?: string;
  createdAt: number;
}

export interface ChatThread {
  id: ID;
  docId: ID;
  messages: ChatMessage[];
  createdAt: number;
  updatedAt: number;
}

/* ───────────────────────────── AI organiser ───────────────────────────── */

/**
 * A proposed restructuring of (part of) the library. "Refs" point either at an existing
 * folder id, ROOT_ID, or a `new:<key>` reference to a folder in `newFolders`.
 */
export interface OrganizePlan {
  summary: string;
  newFolders: { ref: string; name: string; emoji?: string; color?: FolderColor; parentRef: string }[];
  folderMoves: { folderId: ID; parentRef: string; reason?: string }[];
  folderRenames: { folderId: ID; name: string; emoji?: string }[];
  docMoves: { docId: ID; folderRef: string; reason?: string }[];
  /** Existing folders that end up empty and can be removed. */
  deleteEmptyFolderIds: ID[];
}

/** Captured before applying an OrganizePlan so it can be undone. */
export interface OrganizeSnapshot {
  id: ID;
  createdAt: number;
  label: string;
  folders: Folder[];
  docPlacements: { id: ID; folderId: ID }[];
}

/* ───────────────────────────── Templates ───────────────────────────── */

export interface ResearchTemplate {
  id: string;
  name: string;
  emoji: string;
  /** One line shown on the template card. */
  tagline: string;
  /** Guidance merged into the planner + writer prompts. */
  guidance: string;
  /** Suggested section outline. */
  sections: string[];
  /** Visual blocks this template favours. */
  visuals: string[];
  /** Placeholder topic for the composer. */
  example: string;
}
