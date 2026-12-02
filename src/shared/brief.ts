import { z } from 'zod';
import type { OfficeEvent, Session, SessionOutput } from './types';
import { isBackground, isHelper } from './residents';
import { conversationEvents } from './conversation';

/**
 * Session briefs (beta, #462): a light model keeps a structured brief of each recently active
 * session — its goal, where it stands, the questions waiting for the person, next steps,
 * decisions, scope and the files and links it names — beside the conversation. One versioned
 * document per session; the engine answers with a patch (add / update / resolve / remove by id)
 * that is validated and applied here, so an answered question or a finished step closes itself
 * and nothing already seen is sent again. Shared by the collector (which runs the engine) and
 * the screens (which only draw the document). Off by default: no process, timer, call or file.
 */

/** The CLIs a brief can be written with. Each is an adapter in `server/brief/engines.ts`. */
export const BRIEF_ENGINES = ['claude', 'codex'] as const;
export type BriefEngine = (typeof BRIEF_ENGINES)[number];
/** The parts of a brief the panel can show or leave out (Settings › 세션 브리핑). */
export const BRIEF_SECTIONS = [
  'status',
  'openQuestions',
  'nextSteps',
  'decisions',
  'scope',
  'references',
] as const;
export type BriefSection = (typeof BRIEF_SECTIONS)[number];

export interface SessionBriefSettings {
  /** Missing: off. */
  enabled?: boolean;
  /** Missing: Claude Code. */
  engine?: BriefEngine;
  /** `--model` for Claude Code. Missing: `haiku`. */
  claudeModel?: string;
  /** `--model` for Codex. Missing or empty: the CLI's own default. */
  codexModel?: string;
  /** Read and ignored: briefs follow events now (kept so older saved settings still load). */
  minIntervalMinutes?: number;
  concurrency?: number;
  /** The person read the note that conversation text goes to the engine's provider. */
  noticeSeen?: boolean;
  /** The panel starts folded. Missing: open. */
  startCollapsed?: boolean;
  /** Sections the panel leaves out. Missing: every one shown. */
  hidden?: BriefSection[];
}

export const BRIEF_DEFAULT_MODEL: Record<BriefEngine, string> = { claude: 'haiku', codex: '' };
/**
 * Everything one run sends — instructions, the brief and the new messages — in characters
 * (Korean is about a token a character: a few thousand tokens).
 */
export const BRIEF_INPUT_CAP = 6_000;
/** One message is cut to this many characters. */
export const BRIEF_MESSAGE_CAP = 800;
/** The first brief of a session reads its last few requests and their replies. */
export const BRIEF_FIRST_REQUESTS = 5;
/** Only sessions active this recently are briefed on their own. */
export const BRIEF_RECENT_MS = 6 * 3600_000;
/** Events of one session that come close together (a request, then its reply) share one run. */
export const BRIEF_DEBOUNCE_MS = 30_000;
/** Runs at once (a safety cap, not a setting). */
export const BRIEF_CONCURRENCY = 1;
/** A run that takes longer is stopped. */
export const BRIEF_TIMEOUT_MS = 120_000;

/**
 * A change merged into the saved settings: a screen sends only the fields it changed, so an
 * older copy of the rest (another window turned the beta off meanwhile) never comes back.
 */
export function mergeBriefSettings(
  saved: SessionBriefSettings | undefined,
  patch: SessionBriefSettings,
): SessionBriefSettings {
  return { ...saved, ...patch };
}
/** The settings with every default filled in. */
export function briefSettings(value: Partial<SessionBriefSettings> | undefined) {
  const engine: BriefEngine = BRIEF_ENGINES.includes(value?.engine as BriefEngine)
    ? (value!.engine as BriefEngine)
    : 'claude';
  const model = (key: 'claudeModel' | 'codexModel', fallback: string) => {
    const v = value?.[key];
    return typeof v === 'string' ? v.trim() : fallback;
  };
  return {
    enabled: value?.enabled === true,
    engine,
    claudeModel: model('claudeModel', BRIEF_DEFAULT_MODEL.claude) || BRIEF_DEFAULT_MODEL.claude,
    codexModel: model('codexModel', BRIEF_DEFAULT_MODEL.codex),
    noticeSeen: value?.noticeSeen === true,
    startCollapsed: value?.startCollapsed === true,
    hidden: new Set<BriefSection>((value?.hidden ?? []).filter((x) => BRIEF_SECTIONS.includes(x))),
  };
}
export type ResolvedBriefSettings = ReturnType<typeof briefSettings>;
/** The model the chosen engine runs with ('' = the CLI's own default). */
export const briefModel = (s: ResolvedBriefSettings) =>
  s.engine === 'claude' ? s.claudeModel : s.codexModel;

// ── The document ─────────────────────────────────────────────────────────────

export const BRIEF_SCHEMA_VERSION = 2;
/** What one run used. Cost only where the engine reports it (Claude); tokens always. */
export interface BriefUsage {
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
  costUsd: number | null;
}
const text = z.string().max(600);
const itemId = z.string().regex(/^[a-z]\d{1,6}$/);
const usageSchema = z
  .object({
    inputTokens: z.number().min(0),
    outputTokens: z.number().min(0),
    cachedTokens: z.number().min(0),
    costUsd: z.number().min(0).nullable(),
  })
  .strict();
/** One brief, as stored (`<data>/briefs/<provider>/<session>.json`) and as the panel draws it. */
export const sessionBriefSchema = z
  .object({
    schemaVersion: z.literal(BRIEF_SCHEMA_VERSION),
    sessionId: z.string().min(1).max(400),
    goal: text,
    status: text,
    questions: z.array(
      z
        .object({
          id: itemId,
          text,
          status: z.enum(['open', 'answered']),
          since: z.number(),
          sourceEventId: z.string().max(400).optional(),
        })
        .strict(),
    ),
    nextSteps: z.array(z.object({ id: itemId, text, done: z.boolean() }).strict()),
    decisions: z.array(z.object({ id: itemId, text, at: z.number() }).strict()),
    scope: z.array(z.object({ id: itemId, text }).strict()),
    refs: z.array(
      z
        .object({
          id: itemId,
          path: z.string().max(600).optional(),
          url: z.string().max(600).optional(),
          label: z.string().max(200).optional(),
        })
        .strict(),
    ),
    /** The next item number: ids are never reused within a brief. */
    nextId: z.number().int().min(1),
    updatedAt: z.number(),
    /** The newest message the brief has read: the next run starts after it. */
    lastEventId: z.string().max(400),
    lastEventAt: z.number(),
    engine: z.enum(BRIEF_ENGINES),
    model: z.string().max(80),
    usage: usageSchema.nullable(),
  })
  .strict();
export type SessionBrief = z.infer<typeof sessionBriefSchema>;
export type BriefQuestion = SessionBrief['questions'][number];
export type BriefStep = SessionBrief['nextSteps'][number];
export type BriefDecision = SessionBrief['decisions'][number];
export type BriefScopeItem = SessionBrief['scope'][number];
export type BriefRef = SessionBrief['refs'][number];

export function emptyBrief(sessionId: string): SessionBrief {
  return {
    schemaVersion: BRIEF_SCHEMA_VERSION,
    sessionId,
    goal: '',
    status: '',
    questions: [],
    nextSteps: [],
    decisions: [],
    scope: [],
    refs: [],
    nextId: 1,
    updatedAt: 0,
    lastEventId: '',
    lastEventAt: 0,
    engine: 'claude',
    model: '',
    usage: null,
  };
}

/** The first stored shape (before items had ids): a whole brief rewritten each run. */
const legacySchema = z.object({
  sessionId: z.string(),
  content: z.object({
    goal: z.string(),
    scope: z.array(z.string()),
    status: z.string(),
    decisions: z.array(z.string()),
    nextSteps: z.array(z.string()),
    openQuestions: z.array(z.string()),
    files: z.array(z.string()),
    links: z.array(z.string()),
  }),
  updatedAt: z.number(),
  sourceEventId: z.string(),
  sourceAt: z.number(),
  engine: z.enum(BRIEF_ENGINES),
  model: z.string().optional(),
});
/**
 * A stored file as the current document: the current version validated, the first version
 * converted (its items get ids), anything else (unknown or newer versions, broken files) null.
 */
export function migrateBrief(raw: unknown, sessionId: string): SessionBrief | null {
  const version = (raw as { schemaVersion?: unknown } | null)?.schemaVersion;
  if (version === BRIEF_SCHEMA_VERSION) {
    const parsed = sessionBriefSchema.safeParse(raw);
    return parsed.success && parsed.data.sessionId === sessionId ? parsed.data : null;
  }
  if (version !== undefined) return null;
  const legacy = legacySchema.safeParse(raw);
  if (!legacy.success || legacy.data.sessionId !== sessionId) return null;
  const old = legacy.data;
  const { doc } = applyBriefPatch(
    emptyBrief(sessionId),
    {
      goal: old.content.goal,
      status: old.content.status,
      add: {
        questions: old.content.openQuestions,
        nextSteps: old.content.nextSteps,
        decisions: old.content.decisions,
        scope: old.content.scope,
        files: old.content.files,
        links: old.content.links,
      },
      update: [],
      resolve: [],
      remove: [],
    },
    { at: old.updatedAt, sourceEventId: old.sourceEventId },
  );
  return {
    ...doc,
    updatedAt: old.updatedAt,
    lastEventId: old.sourceEventId,
    lastEventAt: old.sourceAt,
    engine: old.engine,
    model: old.model ?? '',
  };
}

// ── The patch an engine answers with ─────────────────────────────────────────

export interface BriefPatch {
  /** A new goal or status line; '' keeps the current one. */
  goal: string;
  status: string;
  add: {
    questions: string[];
    nextSteps: string[];
    decisions: string[];
    scope: string[];
    files: string[];
    links: string[];
  };
  /** New wording of existing items, by id. */
  update: { id: string; text: string }[];
  /** Questions answered, next steps done, by id. */
  resolve: string[];
  /** Items no longer true or relevant, by id. */
  remove: string[];
}
const strings = z.array(z.string());
const patchSchema = z
  .object({
    goal: z.string(),
    status: z.string(),
    add: z
      .object({
        questions: strings,
        nextSteps: strings,
        decisions: strings,
        scope: strings,
        files: strings,
        links: strings,
      })
      .strict(),
    update: z.array(z.object({ id: z.string(), text: z.string() }).strict()),
    resolve: strings,
    remove: strings,
  })
  .strict();
const stringList = { type: 'array', items: { type: 'string' } } as const;
/** The patch as JSON Schema: `--json-schema` (Claude) and `--output-schema` (Codex). Strict. */
export const BRIEF_PATCH_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['goal', 'status', 'add', 'update', 'resolve', 'remove'],
  properties: {
    goal: { type: 'string' },
    status: { type: 'string' },
    add: {
      type: 'object',
      additionalProperties: false,
      required: ['questions', 'nextSteps', 'decisions', 'scope', 'files', 'links'],
      properties: {
        questions: stringList,
        nextSteps: stringList,
        decisions: stringList,
        scope: stringList,
        files: stringList,
        links: stringList,
      },
    },
    update: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'text'],
        properties: { id: { type: 'string' }, text: { type: 'string' } },
      },
    },
    resolve: stringList,
    remove: stringList,
  },
} as const;

/** A validated patch, or null when the answer is not one (wrong types, extra keys). */
export function normalizePatch(raw: unknown): BriefPatch | null {
  const parsed = patchSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}
/** An engine's text answer as a patch: bare JSON, or inside one fenced block. */
export function patchFromText(answer: string): BriefPatch | null {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(answer)?.[1];
  for (const candidate of [answer, fenced]) {
    if (!candidate) continue;
    try {
      const patch = normalizePatch(JSON.parse(candidate.trim()));
      if (patch) return patch;
    } catch {
      /* not JSON */
    }
  }
  return null;
}

const LIMITS = { line: 300, status: 600, ref: 500 } as const;
const clean = (s: string, max: number) => {
  const one = s.replace(/\s+/g, ' ').trim();
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
};
const key = (s: string) => s.toLowerCase();
const total = (d: SessionBrief) =>
  d.questions.length + d.nextSteps.length + d.decisions.length + d.scope.length + d.refs.length;
/**
 * `patch` applied to `doc`: a new document (the old one untouched) and the ids it named that
 * the brief does not have (those operations are skipped, the rest still apply). Lists stay
 * bounded: open questions and unfinished steps are kept before answered and done ones.
 */
export function applyBriefPatch(
  doc: SessionBrief,
  patch: BriefPatch,
  { at, sourceEventId }: { at: number; sourceEventId?: string },
): { doc: SessionBrief; ignored: string[] } {
  const next: SessionBrief = structuredClone(doc);
  const ignored: string[] = [];
  const goal = clean(patch.goal, LIMITS.line);
  const status = clean(patch.status, LIMITS.status);
  if (goal) next.goal = goal;
  if (status) next.status = status;
  for (const u of patch.update) {
    const item = [...next.questions, ...next.nextSteps, ...next.decisions, ...next.scope].find(
      (x) => x.id === u.id,
    );
    const wording = clean(u.text, LIMITS.line);
    if (!item || !wording) ignored.push(u.id);
    else item.text = wording;
  }
  for (const id of patch.resolve) {
    const q = next.questions.find((x) => x.id === id);
    const s = next.nextSteps.find((x) => x.id === id);
    if (q) q.status = 'answered';
    else if (s) s.done = true;
    else ignored.push(id);
  }
  for (const id of patch.remove) {
    const before = total(next);
    next.questions = next.questions.filter((x) => x.id !== id);
    next.nextSteps = next.nextSteps.filter((x) => x.id !== id);
    next.decisions = next.decisions.filter((x) => x.id !== id);
    next.scope = next.scope.filter((x) => x.id !== id);
    next.refs = next.refs.filter((x) => x.id !== id);
    if (total(next) === before) ignored.push(id);
  }
  const fresh = (prefix: string) => `${prefix}${next.nextId++}`;
  /** New wordings only: the same text (any case) as a current item is not added twice. */
  const added = (texts: string[], current: { text: string }[]) => {
    const seen = new Set(current.map((x) => key(x.text)));
    const out: string[] = [];
    for (const t of texts) {
      const c = clean(t, LIMITS.line);
      if (c && !seen.has(key(c))) {
        seen.add(key(c));
        out.push(c);
      }
    }
    return out;
  };
  const openQuestions = next.questions.filter((q) => q.status === 'open');
  for (const t of added(patch.add.questions, openQuestions))
    next.questions.push({
      id: fresh('q'),
      text: t,
      status: 'open',
      since: at,
      ...(sourceEventId ? { sourceEventId } : {}),
    });
  const todo = next.nextSteps.filter((s) => !s.done);
  for (const t of added(patch.add.nextSteps, todo))
    next.nextSteps.push({ id: fresh('n'), text: t, done: false });
  for (const t of added(patch.add.decisions, next.decisions))
    next.decisions.push({ id: fresh('d'), text: t, at });
  for (const t of added(patch.add.scope, next.scope)) next.scope.push({ id: fresh('s'), text: t });
  const refKeys = new Set(next.refs.map((r) => key(r.path ?? r.url ?? '')));
  for (const f of patch.add.files) {
    const path = clean(f, LIMITS.ref);
    if (!path || /^[a-z]+:\/\//i.test(path) || refKeys.has(key(path))) continue;
    refKeys.add(key(path));
    next.refs.push({ id: fresh('f'), path });
  }
  for (const l of patch.add.links) {
    const url = clean(l, LIMITS.ref);
    if (!/^https?:\/\/\S+$/i.test(url) || refKeys.has(key(url))) continue;
    refKeys.add(key(url));
    next.refs.push({ id: fresh('f'), url });
  }
  // Bounded: open questions (10) before answered ones (5); unfinished steps before done ones.
  const open = new Set(next.questions.filter((q) => q.status === 'open').slice(-10));
  const answered = new Set(next.questions.filter((q) => q.status === 'answered').slice(-5));
  next.questions = next.questions.filter((q) => open.has(q) || answered.has(q));
  const pending = next.nextSteps.filter((s) => !s.done).slice(-12);
  const room = Math.max(0, 12 - pending.length);
  // `slice(-0)` would keep every done step: none when there is no room.
  const done = room ? next.nextSteps.filter((s) => s.done).slice(-room) : [];
  const keep = new Set([...pending, ...(done.length ? done : [])]);
  next.nextSteps = next.nextSteps.filter((s) => keep.has(s));
  next.decisions = next.decisions.slice(-12);
  next.scope = next.scope.slice(-8);
  next.refs = next.refs.slice(-20);
  return { doc: next, ignored };
}
/** Whether a brief says anything yet. */
export const briefIsEmpty = (b: SessionBrief) => !b.goal && !b.status && total(b) === 0;

// ── Runs and usage ───────────────────────────────────────────────────────────

export interface BriefUsageRecord extends BriefUsage {
  at: number;
  engine: BriefEngine;
  model: string;
  ok: boolean;
  /** Characters of the prompt this app sent (system + data), to tell it from CLI overhead. */
  promptChars?: number;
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
const emptyTotals = (): BriefUsageTotals => ({
  runs: 0,
  failed: 0,
  inputTokens: 0,
  outputTokens: 0,
  cachedTokens: 0,
  costUsd: null,
  uncosted: 0,
});
function addRun(t: BriefUsageTotals, r: BriefUsageRecord) {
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
    today: emptyTotals(),
    week: emptyTotals(),
    all: emptyTotals(),
    byEngine: { claude: emptyTotals(), codex: emptyTotals() },
  };
  for (const r of records) {
    addRun(summary.all, r);
    if (BRIEF_ENGINES.includes(r.engine)) addRun(summary.byEngine[r.engine], r);
    if (r.at >= now - 7 * 86_400_000) addRun(summary.week, r);
    if (r.at >= midnight.getTime()) addRun(summary.today, r);
  }
  return summary;
}
/** Input tokens per run (0 without runs). */
export const averageInput = (t: BriefUsageTotals) =>
  t.runs ? Math.round(t.inputTokens / t.runs) : 0;

// ── Which messages and sessions ──────────────────────────────────────────────

/**
 * The messages a brief reads: the person's requests and the agent's final answers, each once
 * (a message a source records twice — Codex's event and response forms — is one, as in the
 * conversation view). Progress chatter, unclassified text and tool output are left out, so the
 * messages sent and the events that start a run are the same set.
 */
export const briefMessages = (events: readonly OfficeEvent[]) =>
  conversationEvents(events.filter((e) => isBriefTrigger(e) && e.text.trim()));
/**
 * User-role records that are not the person's words: a Codex `!` shell command with its output
 * (`<user_shell_command>`), a skill file Codex expanded into the turn (`<skill>`), Claude Code's `!` bash and local command output, and the context and
 * instruction blocks a CLI injects. Never sent, never a trigger.
 */
const SOURCE_ENVELOPE =
  /^\s*<(skill|user_shell_command|environment_context|user_instructions|turn_aborted|local-command-stdout|local-command-stderr|command-name|command-message|bash-input|bash-stdout|bash-stderr)\b/;
/**
 * The events a brief follows: the person's message, and the agent's answer with completion
 * evidence (`final`). A turn still at work is never briefed as if it had ended.
 */
export const isBriefTrigger = (e: OfficeEvent) =>
  (e.kind === 'user' && !SOURCE_ENVELOPE.test(e.text)) ||
  (e.kind === 'assistant' && e.phase === 'final');

/** The newest event a brief follows, or null when the session has none. */
export function latestBriefMessage(events: readonly OfficeEvent[]) {
  const all = briefMessages(events);
  return all.length ? all[all.length - 1] : null;
}
/** Whether a session is one a brief is kept for: local, not archived, not a helper or a scheduled run. */
export function briefEligible(s: Session) {
  return (
    !s.remote &&
    !s.archived &&
    s.zone !== 'archive' &&
    // A fork is a conversation of its own; other sessions with a parent are helpers.
    (!s.parentId || s.relation?.kind === 'fork') &&
    !s.attachedTo &&
    !isHelper(s) &&
    !isBackground(s)
  );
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
    // The same file only: the exact path, or the one recorded home-relative (`~/…`) path an
    // absolute mention ends with. A relative mention cannot prove which file it is.
    const exact = recorded.find((o) => o.path === f);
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
