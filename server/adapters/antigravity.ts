import { DatabaseSync } from 'node:sqlite';
import { readdir, readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { OfficeEvent, OutputCandidate, Session } from '../../src/shared/types.js';
import {
  ANTIGRAVITY_ROOTS,
  antigravityNativeId,
  type AntigravitySurface,
} from '../../src/shared/antigravity.js';
import { summarizeActivity } from '../../src/shared/activity.js';
import { runtimeObservation } from '../../src/shared/runtime.js';
import { CANONICAL, canonical } from '../../src/shared/canonical.js';
import { readRecords } from './files.js';
import { cleanTitle, deriveState, hash, parseRecords, redact } from './normalize.js';

/**
 * Google Antigravity (#464): the `agy` CLI in full, its app and IDE read only.
 *
 * Formats, as documented by readers that ship them (all MIT unless noted; nothing copied, the
 * rules are re-implemented here from their descriptions):
 * - `conversation_summaries.db` (table `conversation_summaries`): one row per conversation with
 *   `conversation_id, title, preview, workspace_uris, last_modified_time, parent_conversation_id,
 *   agent_name, nesting_depth, status, not_fully_idle, killed`. Older builds lack columns, so
 *   they are probed (`PRAGMA table_info`). Draculabo/AntigravityManager `session-index.ts`
 *   (status rules), cc-switch `agy.rs`, agentsview `antigravity_summaries.go`,
 *   franken_agent_detection `antigravity.rs` (workspace URI parsing).
 * - `brain/<id>/.system_generated/logs/transcript.jsonl`: one step per line, `{step_index,
 *   source, type, status, created_at, content, thinking, tool_calls, truncated_fields}`. Tool
 *   results are later steps without ids, paired with the calls in order. Agent Sessions guide
 *   "antigravity-cli-local-history", omnilogue `antigravity_transcript.rs`, agentsview
 *   `antigravity_brain_transcript.go`.
 * - `brain/<id>/*.md` + `*.md.metadata.json` (`summary`, `artifactType`, `updatedAt`): the
 *   task, plan and walkthrough artifacts, the only plain text an older app keeps. agentsview
 *   `antigravity_cli.go`.
 * - `conversations/<id>.pb`: the older app's conversation, encrypted. Listed by name only.
 *
 * Only paths that match `READABLE` are ever opened. Everything else under `~/.gemini` (OAuth
 * credentials, account files, `state.vscdb`, browser profiles and recordings, `implicit/`,
 * the per-conversation protobuf `.db`) is never opened: at most a directory is listed.
 *
 * Token usage is not read: it lives in protobuf whose field numbers change between agy minor
 * versions (tokscale), so the office shows none rather than a guess.
 */

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const CONVERSATION = new RegExp(`^${UUID}$`, 'i');
/** Paths under a surface folder that may be opened, relative and `/`-separated. */
const READABLE = [
  /^conversation_summaries\.db$/,
  new RegExp(`^brain/${UUID}/\\.system_generated/logs/transcript\\.jsonl$`, 'i'),
  new RegExp(`^brain/${UUID}/[A-Za-z0-9][A-Za-z0-9_. -]{0,120}\\.md\\.metadata\\.json$`, 'i'),
];
/** Whether `relative` (under a surface folder) is one of the files this adapter reads. */
export const antigravityReadable = (relative: string) =>
  !relative.split('/').includes('..') && READABLE.some((re) => re.test(relative));

/** The one way a file is located for reading: refused unless it is on the allow-list. */
function readable(base: string, relative: string): string {
  if (!antigravityReadable(relative)) throw new Error(`not readable: ${relative}`);
  return path.join(base, ...relative.split('/'));
}

const METADATA_MAX_BYTES = 256 * 1024;
/** Conversation list rows read per pass at most (a sanity cap, far above any office). */
const SUMMARY_ROWS_MAX = 10_000;
/** Artifacts listed per conversation, newest first. */
const ARTIFACTS_MAX = 12;

/** A `conversation_summaries` row, every column optional but the id. */
export interface SummaryRow {
  id: string;
  title?: string;
  preview?: string;
  cwd: string | null;
  modifiedAt: number | null;
  parentId?: string;
  agentName?: string;
  nesting?: number;
  status?: string;
  notFullyIdle?: boolean;
  killed?: boolean;
}

/**
 * `last_modified_time` is TEXT whose format readers disagree on: RFC 3339 (cc-switch first, the
 * omnilogue fixture) or `YYYY-MM-DD HH:MM:SS[.f]` (Draculabo, cc-switch's fallback, read as UTC).
 * Digits only are an epoch in s, ms or ns. Anything else is no time.
 */
export function summaryTime(value: unknown): number | null {
  const epoch = (n: number) =>
    !Number.isFinite(n) || n <= 0 ? null : n < 1e11 ? n * 1000 : n < 1e14 ? n : n / 1e6;
  if (typeof value === 'number') return epoch(value);
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (/^\d+$/.test(text)) return epoch(Number(text));
  const naive = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(text);
  const at = Date.parse(naive ? `${text.replace(' ', 'T')}Z` : text);
  return Number.isFinite(at) ? at : null;
}

/**
 * The working folder from `workspace_uris`: a JSON array of `file://` URIs (a bare one is taken
 * too). The first local, absolute path wins; remote hosts, other schemes and junk are skipped.
 */
export function workspacePath(value: unknown): string | null {
  let list: unknown[] = [];
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      list = Array.isArray(parsed) ? parsed : [parsed];
    } catch {
      list = [value];
    }
  }
  for (const item of list.slice(0, 64)) {
    if (typeof item !== 'string' || !item.startsWith('file:')) continue;
    try {
      const url = new URL(item);
      if (url.hostname && url.hostname !== 'localhost') continue;
      const folder = fileURLToPath(url);
      if (path.isAbsolute(folder) && !/[\x00-\x1f\x7f]/.test(folder)) return folder;
    } catch {
      /* not a usable file URI */
    }
  }
  return null;
}

const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v : undefined);

/** The conversation list of one surface, newest first (null: no list there). */
export function readSummaries(file: string, limit: number): SummaryRow[] | null {
  let db: DatabaseSync | undefined;
  try {
    db = new DatabaseSync(file, { readOnly: true });
    db.exec('PRAGMA busy_timeout=1500; PRAGMA query_only=ON');
    const table = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='conversation_summaries'",
      )
      .get();
    if (!table) return null;
    const columns = new Set(
      (db.prepare('PRAGMA table_info(conversation_summaries)').all() as { name: string }[]).map(
        (r) => r.name,
      ),
    );
    if (!columns.has('conversation_id')) return null;
    const wanted = [
      'title',
      'preview',
      'workspace_uris',
      'last_modified_time',
      'parent_conversation_id',
      'agent_name',
      'nesting_depth',
      'status',
      'not_fully_idle',
      'killed',
    ].filter((c) => columns.has(c));
    const order = columns.has('last_modified_time') ? ' ORDER BY last_modified_time DESC' : '';
    const rows = db
      .prepare(
        `SELECT conversation_id${wanted.map((c) => ',' + c).join('')} FROM conversation_summaries${order} LIMIT ?`,
      )
      .all(limit) as Record<string, unknown>[];
    return rows.flatMap((r) => {
      const id = r.conversation_id;
      if (typeof id !== 'string' || !CONVERSATION.test(id)) return [];
      const parent = r.parent_conversation_id;
      return [
        {
          id: id.toLowerCase(),
          title: text(r.title),
          preview: text(r.preview),
          cwd: workspacePath(r.workspace_uris),
          modifiedAt: summaryTime(r.last_modified_time),
          parentId:
            typeof parent === 'string' && CONVERSATION.test(parent)
              ? parent.toLowerCase()
              : undefined,
          agentName: text(r.agent_name),
          nesting: typeof r.nesting_depth === 'number' ? r.nesting_depth : undefined,
          status: text(r.status),
          notFullyIdle: r.not_fully_idle === undefined ? undefined : Number(r.not_fully_idle) === 1,
          killed: r.killed === undefined ? undefined : Number(r.killed) === 1,
        },
      ];
    });
  } finally {
    db?.close();
  }
}

type Obj = Record<string, any>;
/** Steps that carry no conversation of their own (context replays, checkpoints, system notes). */
const QUIET_STEPS = new Set([
  'CONVERSATION_HISTORY',
  'CHECKPOINT',
  'SYSTEM_MESSAGE',
  'EPHEMERAL_MESSAGE',
  'REQUEST',
]);

/** What the person typed: the `<USER_REQUEST>` block when the step wraps it, else the text. */
export function userRequest(content: unknown): string {
  if (typeof content !== 'string') return '';
  const wrapped = /<USER_REQUEST>([\s\S]*?)<\/USER_REQUEST>/.exec(content);
  return (wrapped ? wrapped[1] : content).trim();
}

/** The model the first request picked (`Model Selection` in `<USER_SETTINGS_CHANGE>`). */
const modelChange = (content: unknown) => {
  if (typeof content !== 'string') return undefined;
  // Only inside the settings block: the request itself may talk about model selection.
  const block = /<USER_SETTINGS_CHANGE>([\s\S]*?)<\/USER_SETTINGS_CHANGE>/.exec(content)?.[1];
  const model = block && /Model Selection`?\s+from\s+.+?\s+to\s+([^\n<`]{1,80})/.exec(block)?.[1];
  return model ? redact(model.trim(), 80) : undefined;
};

const callName = (call: Obj) => String(call?.name ?? call?.tool_name ?? 'tool');
const callArgs = (call: Obj) => {
  const args = call?.args ?? call?.arguments;
  if (typeof args !== 'string') return args;
  try {
    return JSON.parse(args);
  } catch {
    return args;
  }
};

/**
 * agy transcript steps as the shared parser's message records (the shape OpenClaw writes):
 * a request, the planner's reply with its tool calls, and each tool result paired with the
 * oldest call still open. Repeated steps (a line written twice) keep the last copy; steps with
 * no index are torn lines and dropped. `thinking` is private and never read.
 */
export function antigravitySteps(raw: Obj[]): {
  records: Obj[];
  model?: string;
  running: boolean;
  dropped: boolean;
} {
  let dropped = false;
  const byIndex = new Map<number, Obj>();
  for (const r of raw) {
    if (!r || typeof r !== 'object' || !Number.isInteger(r.step_index)) {
      dropped = true;
      continue;
    }
    byIndex.set(r.step_index, r);
  }
  const steps = [...byIndex.values()].sort((a, b) => a.step_index - b.step_index);
  const records: Obj[] = [];
  const open: string[] = [];
  let model: string | undefined;
  for (const step of steps) {
    const base = { id: `step:${step.step_index}`, timestamp: step.created_at };
    const type = String(step.type ?? '');
    if (type === 'USER_INPUT' || step.source === 'USER_EXPLICIT') {
      model = modelChange(step.content) ?? model;
      const request = userRequest(step.content);
      if (request)
        records.push({ ...base, type: 'message', message: { role: 'user', content: request } });
      open.length = 0;
      continue;
    }
    if (QUIET_STEPS.has(type)) continue;
    if (type === 'PLANNER_RESPONSE') {
      const calls = Array.isArray(step.tool_calls) ? step.tool_calls.slice(0, 50) : [];
      const content: Obj[] = [];
      if (typeof step.content === 'string' && step.content.trim())
        content.push({ type: 'text', text: step.content });
      calls.forEach((call: Obj, i: number) => {
        const name = callName(call);
        open.push(name);
        content.push({
          type: 'toolCall',
          id: `step:${step.step_index}:call${i}`,
          name,
          arguments: callArgs(call),
        });
      });
      if (!content.length) continue;
      records.push({
        ...base,
        type: 'message',
        message: {
          role: 'assistant',
          content,
          ...(step.model && { model: String(step.model) }),
          // A reply without calls ends the turn; one with calls goes on with their results.
          stopReason: calls.length ? 'toolUse' : step.status === 'DONE' ? 'stop' : undefined,
        },
      });
      continue;
    }
    // Any other step of the model is a tool's result (`GENERIC`, or older `RUN_COMMAND`…).
    const result = typeof step.content === 'string' ? step.content : '';
    records.push({
      ...base,
      type: 'message',
      message: {
        role: 'toolResult',
        toolName: open.shift() ?? type.toLowerCase(),
        // Redacted whole, then cut: a cut first could split a secret's block past the redactor.
        content: redact(result, 1800),
      },
    });
  }
  const last = steps.at(-1);
  return { records, model, running: last?.status === 'RUNNING', dropped };
}

/** A brain artifact as listed (`*.md`) with its sidecar's stamp: names and times only. */
interface Artifact {
  name: string;
  file: string;
  mtime: number;
  size: number;
  /** `<name>.metadata.json`'s stamp, when there is one. */
  meta?: string;
}

/** One conversation found on disk, before it is read. */
interface Found {
  surface: AntigravitySurface;
  base: string;
  /** `base` with links resolved: every file read must resolve inside it (`opened`). */
  root: string;
  id: string;
  row?: SummaryRow;
  summaries?: string;
  transcript?: { path: string; mtime: number; size: number };
  /** The older app's encrypted `conversations/<id>.pb` (never opened). */
  encrypted?: { path: string; mtime: number; size: number };
  /** A newer `conversations/<id>.db` (protobuf, never opened): where it is, for reveal. */
  database?: string;
  brain?: { path: string; mtime: number };
  artifacts: Artifact[];
  /** Part of it could not be read: its last good session is kept instead (never a thinner one). */
  failed?: boolean;
  at: number;
}

/**
 * An allow-listed file as it may be opened: its real path (links resolved) must still be inside
 * the surface folder and still match the allow-list, so a link never leads to another file
 * (an account file, a credential). Null when it is not there.
 */
async function opened(root: string, base: string, relative: string): Promise<string | null> {
  const file = readable(base, relative);
  let real: string;
  try {
    real = await realpath(file);
  } catch (e) {
    if (['ENOENT', 'ENOTDIR'].includes((e as NodeJS.ErrnoException).code ?? '')) return null;
    throw e;
  }
  // Exactly the file asked for: no link may lead elsewhere, not even to another conversation's
  // allow-listed file (its messages would show under this one).
  if (path.relative(root, real).split(path.sep).join('/') !== relative)
    throw new Error(`not the file asked for: ${relative}`);
  return real;
}

/** A folder's entries: a missing one is empty; any other failure is counted (`fail`). */
async function listing(dir: string, fail: () => void) {
  try {
    return await readdir(dir, { withFileTypes: true });
  } catch (e) {
    if (!['ENOENT', 'ENOTDIR'].includes((e as NodeJS.ErrnoException).code ?? '')) fail();
    return [];
  }
}

const ARTIFACT = /^[A-Za-z0-9][A-Za-z0-9_. -]{0,120}\.md$/;
const stampOf = (info: { mtimeMs: number; size: number } | null) =>
  info ? `${info.mtimeMs}:${info.size}` : undefined;

/** The conversations of one surface: its list, its brain folders and its conversation files. */
async function survey(surface: AntigravitySurface, base: string, limit: number) {
  let errors = 0;
  const fail = () => void errors++;
  let surfaceFailed = false;
  const failSurface = () => {
    errors++;
    surfaceFailed = true;
  };
  const root = await realpath(base);
  const found = new Map<string, Found>();
  const note = (id: string, at: number) => {
    const key = id.toLowerCase();
    const item = found.get(key) ?? { surface, base, root, id: key, artifacts: [], at: 0 };
    item.at = Math.max(item.at, at);
    found.set(key, item);
    return item;
  };
  let rows: SummaryRow[] | null = null;
  let summaries: string | null = null;
  try {
    summaries = await opened(root, base, 'conversation_summaries.db');
    // Every row (up to a sanity cap), not just `limit`: a conversation ranked in by its fresh
    // transcript keeps its title, folder and parent.
    if (summaries) rows = readSummaries(summaries, Math.max(limit, SUMMARY_ROWS_MAX));
  } catch {
    failSurface();
  }
  for (const row of rows ?? []) {
    // A clock ahead of this one must not keep a row live, or ranked first, until then.
    if (row.modifiedAt) row.modifiedAt = Math.min(row.modifiedAt, Date.now());
    const item = note(row.id, row.modifiedAt ?? 0);
    item.row = row;
    item.summaries = summaries ?? undefined;
  }
  // The brain folder itself must be where it is said to be (no link out of the surface): its
  // Markdown files become outputs the reader can open.
  const brainReal = await realpath(path.join(base, 'brain')).catch(() => null);
  if (brainReal && brainReal !== path.join(root, 'brain')) failSurface();
  for (const entry of brainReal === path.join(root, 'brain')
    ? await listing(path.join(base, 'brain'), failSurface)
    : []) {
    if (!entry.isDirectory() || !CONVERSATION.test(entry.name)) continue;
    const dir = path.join(base, 'brain', entry.name);
    const folder = await stat(dir).catch(() => null);
    if (!folder) continue;
    const item = note(entry.name, folder.mtimeMs);
    item.brain = { path: dir, mtime: folder.mtimeMs };
    try {
      const logs = await opened(
        root,
        base,
        `brain/${entry.name}/.system_generated/logs/transcript.jsonl`,
      );
      const t = logs ? await stat(logs) : null;
      if (logs && t?.isFile()) {
        item.transcript = { path: logs, mtime: t.mtimeMs, size: t.size };
        item.at = Math.max(item.at, t.mtimeMs);
      }
    } catch {
      fail();
      item.failed = true;
    }
    // Artifacts by name, size and time (their sidecars' too, so an edit in place is seen and
    // ranks the conversation as recent).
    for (const file of await listing(dir, () => {
      fail();
      item.failed = true;
    })) {
      if (!file.isFile() || !ARTIFACT.test(file.name)) continue;
      const info = await stat(path.join(dir, file.name)).catch(() => null);
      if (!info) continue;
      const meta = await stat(path.join(dir, `${file.name}.metadata.json`)).catch(() => null);
      item.at = Math.max(item.at, info.mtimeMs, meta?.mtimeMs ?? 0);
      item.artifacts.push({
        name: file.name,
        file: path.join(dir, file.name),
        mtime: info.mtimeMs,
        size: info.size,
        meta: stampOf(meta),
      });
    }
  }
  // Names, sizes and times only: an older app's `.pb` is encrypted, a newer `.db` is protobuf.
  for (const entry of await listing(path.join(base, 'conversations'), failSurface)) {
    const match = new RegExp(`^(${UUID})\\.(pb|db)$`, 'i').exec(entry.name);
    if (!match || !entry.isFile()) continue;
    const file = path.join(base, 'conversations', entry.name);
    const info = await stat(file).catch(() => null);
    if (!info) continue;
    const item = note(match[1], info.mtimeMs);
    if (match[2].toLowerCase() === 'pb')
      item.encrypted = { path: file, mtime: info.mtimeMs, size: info.size };
    else item.database = file;
  }
  const all = [...found.values()];
  // A source of the whole surface that failed (the list, the brain or conversations folder):
  // every conversation of it would come out thinner than before, so none is published this pass
  // and the collector keeps the last good records.
  if (surfaceFailed) for (const item of all) item.failed = true;
  return { found: all, errors };
}

/** The task, plan and walkthrough files of a conversation with their sidecars' summaries. */
async function artifacts(found: Found) {
  const out: { name: string; file: string; at: number; summary?: string }[] = [];
  for (const a of found.artifacts) {
    let summary: string | undefined;
    let at = a.mtime;
    try {
      const meta = a.meta
        ? await opened(found.root, found.base, `brain/${found.id}/${a.name}.metadata.json`)
        : null;
      if (meta && (await stat(meta)).size <= METADATA_MAX_BYTES) {
        const parsed = JSON.parse(await readFile(meta, 'utf8'));
        const said = text(parsed?.summary);
        summary = said === undefined ? undefined : redact(said, 1200);
        const updated = Date.parse(String(parsed?.updatedAt ?? ''));
        if (Number.isFinite(updated)) at = updated;
      }
    } catch {
      /* no sidecar, one that does not parse, or one that leads elsewhere: the file alone */
    }
    out.push({ name: a.name, file: a.file, at, summary });
  }
  return out.sort((a, b) => b.at - a.at).slice(0, ARTIFACTS_MAX);
}

/** The status the conversation list reports, where it says more than the record (Draculabo). */
function listedStatus(row: SummaryRow | undefined) {
  if (!row) return null;
  if (row.killed) return 'killed' as const;
  if (row.notFullyIdle || /RUNNING|BUSY/i.test(row.status ?? '')) return 'running' as const;
  if (/IDLE/i.test(row.status ?? '') && row.notFullyIdle === false) return 'idle' as const;
  return null;
}

async function readOne(found: Found, now: number): Promise<Session> {
  const t = canonical().server;
  const nativeId = antigravityNativeId(found.surface, found.id);
  const row = found.row;
  const listedTitle = cleanTitle(
    // Redacted whole, then shortened: a cut first could leave part of a secret to show.
    row?.title ?? (row?.preview ? redact(userRequest(row.preview), 80) : undefined),
  );
  let steps: ReturnType<typeof antigravitySteps> | null = null;
  let partial = false;
  if (found.transcript) {
    const read = await readRecords(found.transcript);
    steps = antigravitySteps(read.records);
    partial = read.partial || steps.dropped;
  }
  // Where it really is, to reveal: its record, its brain folder, its encrypted file, its list.
  const sourcePath =
    found.transcript?.path ??
    found.brain?.path ??
    found.encrypted?.path ??
    found.database ??
    found.summaries ??
    found.base;
  const s = parseRecords(steps?.records ?? [], {
    provider: 'antigravity',
    sourcePath,
    nativeId,
    mtime: Math.max(found.at, row?.modifiedAt ?? 0) || now,
    now,
    partial,
    title: listedTitle || undefined,
    cwd: row?.cwd ?? undefined,
    model: steps?.model,
    sourceKind: steps ? 'jsonl' : 'sqlite',
  });
  s.identity = { evidence: 'database', transportId: found.id };
  s.sourceVersion = steps
    ? `antigravity-${found.surface}/transcript.jsonl`
    : found.encrypted
      ? `antigravity-${found.surface}/encrypted-pb`
      : `antigravity-${found.surface}/summaries`;
  if (row?.parentId) {
    s.parentId = antigravityNativeId(found.surface, row.parentId);
    s.relation = {
      kind: row.agentName || (row.nesting ?? 0) > 0 ? 'subagent' : 'child',
      parentNativeId: s.parentId,
      source: 'conversation_summaries.parent_conversation_id',
      ...(row.agentName && { role: row.agentName }),
    };
  }
  // Files the conversation wrote in its brain folder: outputs, and for a conversation with no
  // readable record (an app's), what it says about itself.
  const files = await artifacts(found);
  const outputs: OutputCandidate[] = files.map((a) => ({
    key: a.file,
    kind: 'file',
    at: a.at,
    via: 'write',
  }));
  if (outputs.length) s.outputs = [...(s.outputs ?? []), ...outputs];
  if (!steps && files.length) {
    const events: OfficeEvent[] = files
      .slice()
      .reverse()
      .map((a) => ({
        id: `artifact:${a.name}`,
        at: a.at,
        kind: 'assistant',
        phase: 'final',
        text: redact(a.summary ? `${a.name} — ${a.summary}` : a.name),
        sourceRef: `${a.file}#artifact`,
      }));
    s.events = events;
    s.updatedAt = Math.max(s.updatedAt, ...events.map((e) => e.at));
    s.startedAt = Math.min(s.startedAt, ...events.map((e) => e.at));
  }
  // What the conversation list says, over what the record implies: running only while fresh
  // (a crashed agy leaves its row behind), stopped and idle as they are.
  // The list's own time counts as activity too (a row turned RUNNING before any new step was
  // written); never ahead of now, its format being unverified.
  if (row?.modifiedAt) s.updatedAt = Math.max(s.updatedAt, Math.min(row.modifiedAt, now));
  const listed = listedStatus(row);
  let observed = s.observedStatus ?? s.status;
  let reason = s.statusReason;
  // A stopped or idle list row wins over a last step still marked RUNNING (agy killed mid-tool);
  // the step's own status counts only when the list says nothing.
  if (listed === 'killed') {
    observed = 'idle';
    reason = t.reason.antigravityKilled;
  } else if (listed === 'idle') {
    if (['work', 'think'].includes(observed)) {
      observed = 'idle';
      reason = t.reason.antigravityIdle;
    }
  } else if ((listed === 'running' || steps?.running) && now - s.updatedAt < 120_000) {
    observed = 'work';
    reason = t.reason.antigravityRunning;
  }
  if (found.surface !== 'cli' && !steps)
    reason =
      found.encrypted && !files.length
        ? t.reason.antigravityEncrypted
        : t.reason.antigravityReadOnly;
  const state = deriveState(observed, s.updatedAt, now, false, undefined, undefined, CANONICAL);
  s.observedStatus = observed;
  s.status = state.status;
  s.statusReason = state.reason ?? reason;
  s.statusEvidence = state.reason ? 'derived' : listed ? 'observed' : s.statusEvidence;
  s.runtime = runtimeObservation(observed, s.updatedAt, reason);
  s.activity = summarizeActivity(s.events, observed, s.updatedAt, CANONICAL);
  s.action = s.activity.text;
  s.title = redact(s.title, 160);
  return s;
}

/**
 * Every Antigravity conversation under `home` (`~/.gemini`), newest first, at most `limit`.
 * Throws ENOENT when no surface folder exists (the connector shows the agent as not installed);
 * a surface that exists but cannot be read counts as an error, the others still read.
 */
export async function readAntigravity(
  home: string,
  limit: number,
  cache: Map<string, Session>,
  now = Date.now(),
): Promise<{ sessions: Session[]; errors: number }> {
  const surfaces: [AntigravitySurface, string][] = [];
  let unseen = 0;
  for (const surface of Object.keys(ANTIGRAVITY_ROOTS) as AntigravitySurface[]) {
    const base = path.join(home, ANTIGRAVITY_ROOTS[surface]);
    try {
      if ((await stat(base)).isDirectory()) surfaces.push([surface, base]);
    } catch (e) {
      // Absent is absent; any other failure is a pass that could not see that surface.
      if (!['ENOENT', 'ENOTDIR'].includes((e as NodeJS.ErrnoException).code ?? '')) unseen++;
    }
  }
  if (!surfaces.length) {
    if (unseen) throw new Error('Antigravity folders could not be read');
    throw Object.assign(new Error('no Antigravity folder'), { code: 'ENOENT' });
  }
  let errors = unseen;
  const all: Found[] = [];
  for (const [surface, base] of surfaces) {
    try {
      const r = await survey(surface, base, limit);
      errors += r.errors;
      all.push(...r.found);
    } catch {
      errors++;
    }
  }
  all.sort((a, b) => b.at - a.at);
  const sessions: Session[] = [];
  const seen = new Set<string>();
  for (const found of all.slice(0, limit)) {
    const key = `${found.surface}:${found.id}`;
    seen.add(key);
    // Left out of this pass, so the collector keeps its last good record (errors were counted).
    if (found.failed) continue;
    // A read is reused while nothing it was built from moved. Ageing (work going quiet, rest)
    // is derived on read from the times, as for every agent.
    const revision = hash(
      `office-v14:antigravity:${JSON.stringify([found.row, found.transcript, found.encrypted, found.brain, found.artifacts, found.at])}`,
    );
    const prior = cache.get(key);
    if (prior?.revision === revision) {
      sessions.push(prior);
      continue;
    }
    try {
      const s = await readOne(found, now);
      s.revision = revision;
      cache.set(key, s);
      sessions.push(s);
    } catch {
      errors++;
    }
  }
  for (const key of [...cache.keys()]) if (!seen.has(key)) cache.delete(key);
  return { sessions: sessions.sort((a, b) => b.updatedAt - a.updatedAt), errors };
}
