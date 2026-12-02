import { z } from 'zod';
import type { OfficeEvent, Session, SessionOutput } from './types';
import { isBackground, isHelper } from './residents';

/**
 * Session briefs (beta, #462): a light model keeps a short brief of each recently active session
 * — its goal, where it stands, what was decided, what comes next and what waits for the person —
 * beside the conversation. Everything here is shared by the collector (which runs the engine)
 * and the screens (which only draw what it stored). Off by default; off means no process, timer,
 * call or file at all.
 */

/** The CLIs a brief can be written with. Each is an adapter in `server/brief/engines.ts`. */
export const BRIEF_ENGINES = ['claude', 'codex'] as const;
export type BriefEngine = (typeof BRIEF_ENGINES)[number];
/** The parts of a brief the panel can show or leave out (Settings › 세션 브리핑). */
export const BRIEF_SECTIONS = [
  'scope',
  'status',
  'decisions',
  'nextSteps',
  'openQuestions',
  'references',
] as const;
export type BriefSection = (typeof BRIEF_SECTIONS)[number];
export const BRIEF_INTERVALS = [1, 3, 5, 10, 30] as const;
export const BRIEF_CONCURRENCY = [1, 2] as const;

export interface SessionBriefSettings {
  enabled: boolean;
  engine: BriefEngine;
  /** `--model` for Claude Code. Missing: `haiku`. */
  claudeModel?: string;
  /** `--model` for Codex. Missing or empty: the CLI's own default. */
  codexModel?: string;
  /** A session is briefed at most this often (minutes). Missing: 3. */
  minIntervalMinutes?: number;
  /** At most this many briefs are written at once. Missing: 1. */
  concurrency?: number;
  /** The person read the note that conversation text goes to the engine's provider. */
  noticeSeen?: boolean;
  /** The panel starts folded. Missing: open. */
  startCollapsed?: boolean;
  /** Sections the panel leaves out. Missing: every one shown. */
  hidden?: BriefSection[];
}

export const BRIEF_DEFAULT_MODEL: Record<BriefEngine, string> = { claude: 'haiku', codex: '' };
export const BRIEF_MODEL_MAX = 80;
/** The newest messages a brief reads (characters), the oldest cut first. */
export const BRIEF_INPUT_CAP = 24_000;
/** One message is cut to this many characters before it is counted. */
export const BRIEF_MESSAGE_CAP = 4_000;
/** Only sessions active this recently are briefed on their own. */
export const BRIEF_RECENT_MS = 6 * 3600_000;
/** A session that settled waits this long before it is briefed (more may follow). */
export const BRIEF_DEBOUNCE_MS = 20_000;
/** A run that takes longer is stopped. */
export const BRIEF_TIMEOUT_MS = 120_000;

/** The settings with every default filled in. */
export function briefSettings(value: Partial<SessionBriefSettings> | undefined) {
  const engine: BriefEngine = BRIEF_ENGINES.includes(value?.engine as BriefEngine)
    ? (value!.engine as BriefEngine)
    : 'claude';
  const model = (key: 'claudeModel' | 'codexModel', fallback: string) => {
    const v = value?.[key];
    return typeof v === 'string' ? v.trim() : fallback;
  };
  const interval = Number(value?.minIntervalMinutes);
  const concurrency = Number(value?.concurrency);
  return {
    enabled: value?.enabled === true,
    engine,
    claudeModel: model('claudeModel', BRIEF_DEFAULT_MODEL.claude) || BRIEF_DEFAULT_MODEL.claude,
    codexModel: model('codexModel', BRIEF_DEFAULT_MODEL.codex),
    minIntervalMs:
      (Number.isFinite(interval) && interval >= 1 ? Math.min(interval, 60) : 3) * 60_000,
    concurrency: Number.isFinite(concurrency) && concurrency >= 1 ? Math.min(concurrency, 2) : 1,
    noticeSeen: value?.noticeSeen === true,
    startCollapsed: value?.startCollapsed === true,
    hidden: new Set<BriefSection>((value?.hidden ?? []).filter((x) => BRIEF_SECTIONS.includes(x))),
  };
}
export type ResolvedBriefSettings = ReturnType<typeof briefSettings>;
/** The model the chosen engine runs with ('' = the CLI's own default). */
export const briefModel = (s: ResolvedBriefSettings) =>
  s.engine === 'claude' ? s.claudeModel : s.codexModel;

/** What an engine must answer: one object, every key present (strict structured output). */
export interface BriefContent {
  goal: string;
  scope: string[];
  status: string;
  decisions: string[];
  nextSteps: string[];
  openQuestions: string[];
  files: string[];
  links: string[];
}
const LIMITS = { line: 300, status: 600, items: 10, refs: 20, ref: 500 } as const;
const list = z.array(z.string());
/** The answer's shape (types only); lengths are cut to fit afterwards by `normalizeBrief`. */
export const briefContentSchema = z
  .object({
    goal: z.string(),
    scope: list,
    status: z.string(),
    decisions: list,
    nextSteps: list,
    openQuestions: list,
    files: list,
    links: list,
  })
  .strict();
/** The same shape as JSON Schema, for `--json-schema` (Claude) and `--output-schema` (Codex). */
export const BRIEF_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'goal',
    'scope',
    'status',
    'decisions',
    'nextSteps',
    'openQuestions',
    'files',
    'links',
  ],
  properties: {
    goal: { type: 'string', description: 'One line: what the session is trying to achieve.' },
    scope: { type: 'array', items: { type: 'string' }, description: 'Scope and constraints.' },
    status: { type: 'string', description: 'Where the work stands now, in one or two lines.' },
    decisions: { type: 'array', items: { type: 'string' } },
    nextSteps: { type: 'array', items: { type: 'string' } },
    openQuestions: {
      type: 'array',
      items: { type: 'string' },
      description: 'Questions or approvals waiting for the user. Empty when none.',
    },
    files: { type: 'array', items: { type: 'string' }, description: 'File paths mentioned.' },
    links: { type: 'array', items: { type: 'string' }, description: 'PR, issue and web URLs.' },
  },
} as const;

const clean = (s: string, max: number) => {
  const one = s.replace(/\s+/g, ' ').trim();
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
};
const items = (xs: string[], max: number, each: number) =>
  [...new Set(xs.map((x) => clean(x, each)).filter(Boolean))].slice(0, max);
/**
 * A validated brief, or null when the answer is not one: wrong types, extra keys, or nothing
 * to say. Overlong text is cut instead of refused (a light model overshoots), and links keep
 * web addresses only.
 */
export function normalizeBrief(raw: unknown): BriefContent | null {
  const parsed = briefContentSchema.safeParse(raw);
  if (!parsed.success) return null;
  const b = parsed.data;
  const out: BriefContent = {
    goal: clean(b.goal, LIMITS.line),
    scope: items(b.scope, LIMITS.items, LIMITS.line),
    status: clean(b.status, LIMITS.status),
    decisions: items(b.decisions, LIMITS.items, LIMITS.line),
    nextSteps: items(b.nextSteps, LIMITS.items, LIMITS.line),
    openQuestions: items(b.openQuestions, LIMITS.items, LIMITS.line),
    files: items(b.files, LIMITS.refs, LIMITS.ref).filter((f) => !/^[a-z]+:\/\//i.test(f)),
    links: items(b.links, LIMITS.refs, LIMITS.ref).filter((l) => /^https?:\/\/\S+$/i.test(l)),
  };
  return out.goal || out.status ? out : null;
}
/** An engine's text answer as JSON: bare, or inside one fenced block. */
export function briefFromText(text: string): BriefContent | null {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text)?.[1];
  for (const candidate of [text, fenced]) {
    if (!candidate) continue;
    try {
      const brief = normalizeBrief(JSON.parse(candidate.trim()));
      if (brief) return brief;
    } catch {
      /* not JSON */
    }
  }
  return null;
}

/** What one run used. Cost only where the engine reports it (Claude); tokens always. */
export interface BriefUsage {
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
  costUsd: number | null;
}
export interface BriefUsageRecord extends BriefUsage {
  at: number;
  engine: BriefEngine;
  model: string;
  ok: boolean;
}
/** A stored brief: what the engine said, when, and the newest message it had read. */
export interface SessionBrief {
  sessionId: string;
  content: BriefContent;
  updatedAt: number;
  /** The newest conversation message the brief covers, and its time. */
  sourceEventId: string;
  sourceAt: number;
  engine: BriefEngine;
  model: string;
}
/** What the panel reads for one session. */
export interface BriefView {
  brief: SessionBrief | null;
  running: boolean;
  /** The last run failed (and nothing newer succeeded). */
  error: { at: number; message: string } | null;
}

/** One bucket of the usage summary. */
export interface BriefUsageTotals {
  runs: number;
  failed: number;
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
  /** Summed over the runs that reported a cost; null when none did. */
  costUsd: number | null;
  /** Runs without a reported cost (their tokens still count). */
  uncosted: number;
}
export interface BriefUsageSummary {
  today: BriefUsageTotals;
  week: BriefUsageTotals;
  all: BriefUsageTotals;
  byEngine: Record<BriefEngine, BriefUsageTotals>;
}
const empty = (): BriefUsageTotals => ({
  runs: 0,
  failed: 0,
  inputTokens: 0,
  outputTokens: 0,
  cachedTokens: 0,
  costUsd: null,
  uncosted: 0,
});
function add(t: BriefUsageTotals, r: BriefUsageRecord) {
  t.runs++;
  if (!r.ok) t.failed++;
  t.inputTokens += r.inputTokens;
  t.outputTokens += r.outputTokens;
  t.cachedTokens += r.cachedTokens;
  if (r.costUsd === null) t.uncosted++;
  else t.costUsd = (t.costUsd ?? 0) + r.costUsd;
}
/** Today (local midnight), the last 7 days, all time, and each engine's all-time share. */
export function aggregateBriefUsage(
  records: readonly BriefUsageRecord[],
  now: number,
): BriefUsageSummary {
  const midnight = new Date(now);
  midnight.setHours(0, 0, 0, 0);
  const summary: BriefUsageSummary = {
    today: empty(),
    week: empty(),
    all: empty(),
    byEngine: { claude: empty(), codex: empty() },
  };
  for (const r of records) {
    add(summary.all, r);
    if (BRIEF_ENGINES.includes(r.engine)) add(summary.byEngine[r.engine], r);
    if (r.at >= now - 7 * 86_400_000) add(summary.week, r);
    if (r.at >= midnight.getTime()) add(summary.today, r);
  }
  return summary;
}

/** The conversation messages a brief reads: requests and public replies, never tool output. */
export const briefMessages = (events: readonly OfficeEvent[]) =>
  events.filter((e) => (e.kind === 'user' || e.kind === 'assistant') && e.text.trim());
/** The newest message a brief would cover, or null when the session has none. */
export function latestBriefMessage(events: readonly OfficeEvent[]) {
  const all = briefMessages(events);
  return all.length ? all[all.length - 1] : null;
}

const base = (p: string) => p.split(/[\\/]/).filter(Boolean).at(-1) ?? p;
const ext = (p: string) => /\.([a-z0-9]+)$/i.exec(p)?.[1]?.toLowerCase() ?? '';
/**
 * The brief's files as output chips: one the conversation recorded as an output (#350) is that
 * chip, with its actions; any other is a chip with its name only (its path on hover).
 */
export function briefFileChips(files: string[], outputs: SessionOutput[], sessionId: string) {
  const recorded = outputs.filter((o) => o.kind === 'file');
  return files.map((f): SessionOutput => {
    // The same file only: the exact path, or the one recorded path a home-relative (`~/…`) or
    // relative mention can mean. Ambiguous mentions stay name-only chips (never the wrong file).
    const exact = recorded.find((o) => o.path === f);
    // A relative mention cannot prove which file it is: it stays name-only.
    const relative = !f.startsWith('/') && !f.startsWith('~');
    const tails = relative
      ? []
      : recorded.filter((o) => o.path.startsWith('~/') && f.endsWith(o.path.slice(1)));
    const match = exact ?? (tails.length === 1 ? tails[0] : undefined);
    if (match) return match;
    const name = base(f);
    return {
      id: `brief:${f}`,
      sessionId,
      kind: 'file',
      via: 'mention',
      name,
      dir: f.slice(0, Math.max(0, f.length - name.length)),
      path: f,
      ext: ext(f),
      createdAt: 0,
      source: { provider: 'claude', project: '', title: '', alias: '' },
    } as SessionOutput;
  });
}

/** Whether a session is one a brief is kept for: local, not archived, not a helper or a scheduled run. */
export function briefEligible(s: Session) {
  return (
    !s.remote &&
    !s.archived &&
    // A fork is a conversation of its own; other sessions with a parent are helpers.
    (!s.parentId || s.relation?.kind === 'fork') &&
    !s.attachedTo &&
    !isHelper(s) &&
    !isBackground(s)
  );
}
