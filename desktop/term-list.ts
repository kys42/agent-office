import path from 'node:path';
import type {
  BuiltinListing,
  BuiltinSessionAction,
  BuiltinSessionAgent,
  BuiltinSessionRow,
  TermPreview,
  TermPreviewMode,
  TermProject,
} from '../src/shared/term-list.js';
import type { Activity, OfficeEvent, Session, ZoneRule } from '../src/shared/types.js';
import { messageExcerpt } from '../src/shared/activity.js';
import { projectKey } from '../src/shared/office.js';
import { applyZone, zoneLabel } from '../src/shared/zones.js';
import {
  parseManagerSession,
  parsePreviewRequest,
  previewLines,
  TERM_MANAGER_MESSAGE_CHARS,
  TERM_MANAGER_PREVIEW_COLS,
} from '../src/shared/term-list.js';
import type { TermTarget } from '../src/shared/term-view.js';
import type { ListResult, ScreenRead, SessionStats } from './term-host/protocol.js';

/**
 * Settings › 내장 터미널: the sessions the app's terminal host daemon keeps running in the
 * background (docs/development/TERM-HOST.md), joined with what only the app knows (which window
 * shows one, which office conversation runs in it, how much memory its process holds), and the
 * actions on one. The page only draws the result; nothing here starts a daemon.
 */
export interface TermListDeps {
  /** This platform has a built-in terminal. */
  supported: boolean;
  /** The daemon's list (`TermBuiltin.listing`); null when none runs. */
  listing(fresh: boolean): Promise<ListResult | null>;
  /** Screen content is hidden (`preferences.privacy`): no folder, program or name leaves. */
  hidden(): boolean;
  /** One of the app's terminal windows shows this session now. */
  windowOpen(session: string): boolean;
  /** The office conversations running in these live sessions (see `officeAgentsIn`). */
  agents(sessions: { id: string; cwd: string }[]): Promise<Map<string, BuiltinSessionAgent[]>>;
  /** Resident memory in bytes by pid, for the ones that could be read (see `psRss`). */
  memory?(pids: number[]): Promise<Map<number, number>>;
  /** The office project holding a folder no conversation was found in (see `folderProject`). */
  project?(cwd: string): TermProject | null;
  /** What the manager shows under a row (`preferences.builtinTerminalPreview`). */
  preview?(): TermPreviewMode | undefined;
  /** The asleep sessions' rows (desktop/term-sleep.ts `asleepRow`), newest first. */
  asleep?(): BuiltinSessionRow[];
  /** Sleeping idle sessions is on. */
  sleeping?(): boolean;
  /** Asleep sessions can be woken now (the built-in terminal setting is on). */
  wakeable?(): boolean;
}

/** An asleep row as the list shows it: nothing but its id while screen content is hidden. */
const maskAsleep = (row: BuiltinSessionRow, hidden: boolean): BuiltinSessionRow =>
  hidden ? { ...row, program: '', cwd: '', agents: [], project: undefined } : row;

/** The rank of a row in the list: running, then asleep, then ended. */
const rank = (r: BuiltinSessionRow) => (r.exit ? 2 : r.asleep ? 1 : 0);

export async function builtinListing(deps: TermListDeps, fresh = true): Promise<BuiltinListing> {
  const hiddenAtStart = deps.hidden();
  const preview = deps.preview?.();
  const empty: BuiltinListing = {
    supported: deps.supported,
    daemon: null,
    sessions: [],
    hidden: hiddenAtStart,
    ...(preview && { preview }),
    ...(deps.sleeping?.() && { sleep: true }),
    ...(deps.wakeable?.() === false && { wakeOff: true }),
  };
  if (!deps.supported) return empty;
  const asleepRows = (() => {
    try {
      return deps.asleep?.() ?? [];
    } catch {
      return [];
    }
  })();
  // An asleep session's record wins over what the daemon still has of it: its agent ending
  // (the grace before the kill) or its exit kept for a few minutes. Its row offers to wake it.
  const asleepIds = new Set(asleepRows.map((r) => r.id));
  let list: ListResult | null;
  try {
    list = await deps.listing(fresh);
  } catch (error) {
    // Hiding turned on while the daemon was asked still hides this answer.
    const hidden = hiddenAtStart || deps.hidden();
    return {
      ...empty,
      hidden,
      sessions: asleepRows.map((r) => maskAsleep(r, hidden)),
      error: (error as Error).message,
    };
  }
  // No daemon runs (every session asleep or none started): the asleep ones are still listed.
  if (!list) {
    const hidden = hiddenAtStart || deps.hidden();
    return { ...empty, hidden, sessions: asleepRows.map((r) => maskAsleep(r, hidden)) };
  }
  const own = list.sessions.filter((s) => !asleepIds.has(s.id));
  const live = own.filter((s) => !s.exit);
  const [agents, memory] = await Promise.all([
    hiddenAtStart
      ? new Map<string, BuiltinSessionAgent[]>()
      : deps.agents(live.map((s) => ({ id: s.id, cwd: s.cwd }))).catch(() => new Map()),
    deps.memory?.(live.map((s) => s.pid)).catch(() => new Map<number, number>()) ??
      new Map<number, number>(),
  ]);
  // Hiding turned on while the lookups ran still hides this answer.
  const hidden = hiddenAtStart || deps.hidden();
  const sessions: BuiltinSessionRow[] = own
    .map((s): BuiltinSessionRow => {
      const rss = s.exit ? undefined : memory.get(s.pid);
      const found = agents.get(s.id) ?? [];
      return {
        id: s.id,
        program: hidden ? '' : path.basename(s.argv[0] ?? ''),
        cwd: hidden ? '' : s.cwd,
        agents: hidden ? [] : found,
        ...(!hidden && { project: rowProject(s.cwd, found, deps) }),
        startedAt: s.createdAt,
        pid: s.pid,
        ...(rss !== undefined && { rss }),
        ...(s.exit && { exit: { code: s.exit.code, signal: s.exit.signal, at: s.exit.at } }),
        windowOpen: deps.windowOpen(s.id),
        attached: s.attached,
        ...(typeof s.bytesIn === 'number' && { output: s.bytesIn }),
      };
    })
    .concat(asleepRows.map((r) => maskAsleep(r, hidden)))
    // Running first, newest first; asleep ones next, most recently asleep first; ended ones
    // last, most recently ended first.
    .sort(
      (a, b) =>
        rank(a) - rank(b) ||
        (a.exit && b.exit
          ? b.exit.at - a.exit.at
          : a.asleep && b.asleep
            ? b.asleep.at - a.asleep.at
            : b.startedAt - a.startedAt),
    );
  return {
    supported: true,
    hidden,
    ...(preview && { preview }),
    ...(deps.sleeping?.() && { sleep: true }),
    ...(deps.wakeable?.() === false && { wakeOff: true }),
    daemon: {
      pid: list.daemon.pid,
      startedAt: list.daemon.startedAt,
      rss: list.total.rss,
      live: live.length,
      sessions: own.length,
    },
    sessions,
  };
}

/** A row's project: its conversation's, else the office's for its folder, else its folder. */
function rowProject(
  cwd: string,
  agents: BuiltinSessionAgent[],
  deps: Pick<TermListDeps, 'project'>,
): TermProject {
  const linked = agents.find((a) => a.project)?.project;
  if (linked) return linked;
  const known = (() => {
    try {
      return deps.project?.(cwd) ?? null;
    } catch {
      return null;
    }
  })();
  return known ?? { key: path.resolve(cwd), name: path.basename(cwd) || cwd };
}

/** A conversation of the office, as `officeAgentsIn` needs it (a snapshot session). */
export interface OfficeConversation {
  id: string;
  provider: string;
  nativeId: string;
  cwd?: string | null;
  remote?: unknown;
  alias?: string | null;
  title: string;
  updatedAt: number;
  project?: string;
  branch?: string | null;
  agentName?: string;
  resident?: { name?: string } | null;
  relation?: { team?: string } | null;
  workspace?: Session['workspace'];
  area?: Session['area'];
  /** The events the snapshot kept (its last few and the one the desk speaks). */
  events?: Pick<OfficeEvent, 'kind' | 'text'>[];
  activity?: Pick<Activity, 'kind' | 'text'>;
}

/**
 * The latest message of a conversation as the office already reads it: the newest agent message
 * the snapshot kept, else its activity when that is one; plain text (`messageExcerpt`), cut to
 * `TERM_MANAGER_MESSAGE_CHARS`. Empty when it has none.
 */
export function conversationSaid(c: OfficeConversation): string {
  for (let i = (c.events?.length ?? 0) - 1; i >= 0; i--) {
    const e = c.events![i];
    if (e.kind !== 'assistant') continue;
    const text = messageExcerpt(e.text ?? '', TERM_MANAGER_MESSAGE_CHARS);
    if (text) return text;
  }
  const a = c.activity;
  return a && (a.kind === 'reply' || a.kind === 'progress' || a.kind === 'message')
    ? messageExcerpt(a.text ?? '', TERM_MANAGER_MESSAGE_CHARS)
    : '';
}

/**
 * What the office calls a conversation, besides its title: its resident name, the person's
 * nickname for it (사무실 별명), a team member's name (its title is that name) or the agent's own
 * name. Empty when it has none.
 */
export const officeNickname = (c: OfficeConversation) =>
  (c.resident?.name || c.alias || (c.relation?.team ? c.title : '') || c.agentName || '')
    .replace(/\s+/g, ' ')
    .trim();

/** A conversation's project as the office groups it: its zone key and the zone's name. */
export function conversationProject(c: OfficeConversation): TermProject {
  // The office's own grouping (custom areas, then the repository, then the folder).
  const session = { ...c, cwd: c.cwd ?? null, project: c.project ?? '' } as unknown as Session;
  const key = projectKey(session);
  const name = zoneLabel(session) || c.workspace?.name || path.basename(c.cwd ?? '') || key;
  return { key, name };
}

/**
 * The office project a folder belongs to when no conversation runs in it: the office's local
 * conversation whose folder, worktree or repository holds it (the deepest) gives the repository,
 * and the office's own area rules (`rules`) are applied to this folder itself. A rule that holds
 * that conversation but not this folder (a narrower path, its worktree, its own session) does not
 * carry over: only the repository does.
 */
export function folderProject(
  cwd: string,
  conversations: OfficeConversation[],
  rules: ZoneRule[] = [],
): TermProject | null {
  const folder = path.resolve(cwd);
  const holds = (root: string | null | undefined) => {
    if (!root) return 0;
    const r = path.resolve(root);
    return folder === r || folder.startsWith(r.endsWith(path.sep) ? r : r + path.sep)
      ? r.length
      : 0;
  };
  let best: { depth: number; at: number; c: OfficeConversation; sameTree: boolean } | null = null;
  for (const c of conversations) {
    if (c.remote) continue;
    const tree = Math.max(holds(c.cwd), holds(c.workspace?.worktree));
    const repo = c.workspace?.evidence === 'git-common-dir' ? holds(c.workspace.root) : 0;
    const depth = Math.max(tree, repo);
    if (!depth) continue;
    if (!best || depth > best.depth || (depth === best.depth && c.updatedAt > best.at))
      best = { depth, at: c.updatedAt, c, sameTree: tree > 0 };
  }
  if (!best) return null;
  const { c, sameTree } = best;
  // This folder as a session of its own: the conversation's repository, its worktree and branch
  // only when the folder is inside that worktree, never its area or its id.
  const own = {
    ...c,
    id: `term-folder:${folder}`,
    cwd: folder,
    area: undefined,
    ...(sameTree
      ? {}
      : {
          branch: null,
          project: c.workspace?.name ?? c.project,
          workspace: c.workspace && { ...c.workspace, worktree: null, git: undefined },
        }),
  } as unknown as Session;
  const area = applyZone(own, rules).area;
  if (area) return { key: area.key, name: area.name };
  // No area of its own: the conversation's project (its folder's, or its repository's).
  return conversationProject(
    sameTree ? { ...c, area: undefined } : (own as unknown as OfficeConversation),
  );
}

/** Where a provider's live conversation runs (its adapter's terminal lookup). */
export type TerminalLocator = (
  nativeId: string,
) => Promise<{ host: { kind: string; session?: string } } | null>;

/**
 * The office's conversations running in each built-in session: the local ones in a session's
 * folder, located the way a jump locates them (each provider's own lookup, `locators`), at most
 * `limit` per folder, newest first. A provider without a lookup is never matched.
 */
export async function officeAgentsIn(
  sessions: { id: string; cwd: string }[],
  conversations: OfficeConversation[],
  locators: Partial<Record<string, TerminalLocator>>,
  limit = 20,
): Promise<Map<string, BuiltinSessionAgent[]>> {
  const found = new Map<string, BuiltinSessionAgent[]>();
  const wanted = new Set(sessions.map((s) => s.id));
  const folders = new Set(sessions.map((s) => path.resolve(s.cwd)));
  const perFolder = new Map<string, number>();
  const candidates = conversations
    .filter((c) => !c.remote && !!c.cwd && folders.has(path.resolve(c.cwd)) && locators[c.provider])
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .filter((c) => {
      const folder = path.resolve(c.cwd!);
      const n = perFolder.get(folder) ?? 0;
      perFolder.set(folder, n + 1);
      return n < limit;
    });
  for (const c of candidates) {
    const terminal = await locators[c.provider]!(c.nativeId).catch(() => null);
    const session = terminal?.host.kind === 'builtin' ? terminal.host.session : undefined;
    if (!session || !wanted.has(session)) continue;
    const list = found.get(session) ?? [];
    const alias = officeNickname(c);
    const said = conversationSaid(c);
    list.push({
      id: c.id,
      name: alias || c.title,
      provider: c.provider,
      ...(alias && { alias }),
      ...(c.title && { title: c.title }),
      project: conversationProject(c),
      updatedAt: c.updatedAt,
      ...(said && { said }),
    });
    found.set(session, list);
  }
  return found;
}

/** `ps -o pid=,rss=` output (rss in KB) as bytes by pid. */
export function parseRss(table: string): Map<number, number> {
  const out = new Map<number, number>();
  for (const line of table.split('\n')) {
    const m = /^\s*(\d+)\s+(\d+)\s*$/.exec(line);
    if (m) out.set(Number(m[1]), Number(m[2]) * 1024);
  }
  return out;
}

/** Resident memory of these pids from one `ps` call (none asked: no call). */
export function psRss(run: (file: string, args: string[]) => Promise<string>) {
  return async (pids: number[]): Promise<Map<number, number>> => {
    const valid = pids.filter((p) => Number.isInteger(p) && p > 0);
    if (!valid.length) return new Map();
    // ps exits 1 when some pid is gone; what it printed for the others still counts.
    const out = await run('/bin/ps', ['-o', 'pid=,rss=', '-p', valid.join(',')]).catch(
      (error: { stdout?: string }) => error?.stdout ?? '',
    );
    return parseRss(out);
  };
}

/** What an action on one session needs from the app. */
export interface TermActionDeps {
  /** Opens (or brings forward) the session's window; refuses with a reason. */
  show(session: string): Promise<unknown>;
  /** Closes the session's window, if one is open (the session keeps running). */
  hide(session: string): boolean;
  /** Asks the person, then ends the session: true once ended, false when they cancelled. */
  kill(session: string): Promise<boolean>;
  /** Puts a running session to sleep now (desktop/term-sleep.ts); refuses with a reason. */
  sleep?(session: string): Promise<boolean>;
  /**
   * Wakes an asleep session (resumes its conversation) and shows it; refuses with a reason.
   * Answers a note for the person when the outcome needs one (it may have started unseen).
   */
  wake?(session: string): Promise<string | undefined | void>;
  /** The session is asleep (its 열기 wakes it, its 종료 forgets it). */
  asleep?(session: string): boolean;
  /** Forgets an asleep session. */
  forget?(session: string): boolean;
  /**
   * An ended session: resumes its conversation in a new session and shows it (이어서 다시 열기);
   * refuses with a reason. Answers a note when the outcome needs one.
   */
  reopen?(session: string): Promise<string | undefined | void>;
  /** An ended session: off the list now (닫기). */
  dismiss?(session: string): boolean;
}

/**
 * A session's own terminal windows (`TermWindows`): what a row's 열기 opens, its 숨기기 closes
 * and its "window open" state reads. All three must mean the same windows, so a row opened from
 * the list shows as open and can be hidden again (the terminal manager is not one of them).
 */
export interface SessionWindows {
  open(session: string): Promise<unknown>;
  close(session: string): boolean;
  has(session: string): boolean;
}

/** The actions of a list row (Settings, the terminal manager) on a session's own window. */
export function rowActions(
  windows: SessionWindows,
  kill: (session: string) => Promise<boolean>,
  sleep?: Pick<TermActionDeps, 'sleep' | 'wake' | 'asleep' | 'forget'>,
  ended?: Pick<TermActionDeps, 'reopen' | 'dismiss'>,
): TermActionDeps {
  return {
    show: (id) => windows.open(id),
    hide: (id) => windows.close(id),
    kill,
    ...sleep,
    ...ended,
  };
}

/** Runs one Settings action; answers whether something changed. */
export async function builtinAction(
  deps: TermActionDeps,
  session: string,
  action: BuiltinSessionAction,
): Promise<boolean | string> {
  const asleep = deps.asleep?.(session) ?? false;
  switch (action) {
    case 'open':
    case 'wake':
      // Opening an asleep session wakes it (its conversation resumed in a new session).
      if (asleep || action === 'wake') {
        if (!deps.wake) throw new Error('bad action');
        // A note to show (the start may have gone unseen), else done.
        return (await deps.wake(session)) || true;
      }
      await deps.show(session);
      return true;
    case 'hide':
      return asleep ? false : deps.hide(session);
    case 'kill':
      // Nothing runs: ending it only forgets it.
      if (asleep) return deps.forget?.(session) ?? false;
      return deps.kill(session);
    case 'sleep':
      if (asleep || !deps.sleep) return false;
      return deps.sleep(session);
    case 'reopen':
      if (asleep || !deps.reopen) return false;
      return (await deps.reopen(session)) || true;
    case 'dismiss':
      return !asleep && !!deps.dismiss?.(session);
  }
}

/** What runs in a built-in session, for a terminal's header: the agent and its folder. */
export const termTitle = (s: Pick<SessionStats, 'argv' | 'cwd'>) =>
  `${path.basename(s.argv[0] ?? '')} · ${path.basename(s.cwd) || s.cwd}`;

/**
 * The terminal manager's requests (터미널 관리 창, docs/development/TERM-HOST.md): choosing the
 * session it shows and reading previews of the others. The window names sessions, so each is
 * checked here against the daemon's own list; nothing here starts a daemon.
 */
export interface TermManagerDeps {
  /** Screen content is hidden (`preferences.privacy`). */
  hidden(): boolean;
  /** The daemon's list (`TermBuiltin.listing`); null when none runs. */
  listing(fresh: boolean): Promise<ListResult | null>;
  /** A live session's visible screen (`TermBuiltin.screen`). */
  screen(session: string): Promise<{
    lines: string[];
    cursor?: Pick<ScreenRead['cursor'], 'y'>;
    title?: string;
  }>;
  /** The refusals said to the person. */
  messages: { hidden: string; gone: string };
}

/**
 * Selects a session for the manager to show: one the daemon lists (running, or ended with its
 * last screen still kept). Refused while screen content is hidden. Answers what its header shows.
 */
export async function managerSelect(deps: TermManagerDeps, raw: unknown): Promise<TermTarget> {
  const session = parseManagerSession(raw);
  if (deps.hidden()) throw new Error(deps.messages.hidden);
  const stats = (await deps.listing(true))?.sessions.find((s) => s.id === session);
  if (!stats) throw new Error(deps.messages.gone);
  // Hidden while it was looked up: its title and folder never leave after that.
  if (deps.hidden()) throw new Error(deps.messages.hidden);
  return { session, title: termTitle(stats), cwd: stats.cwd };
}

/**
 * Previews of a few running sessions: the last rows of each visible screen (`previewLines`) and
 * the title its program set (a row's name when no conversation is linked).
 * Unknown or ended sessions, and screens that could not be read, are left out; while screen
 * content is hidden (before or after the reads) nothing is answered.
 */
export async function managerPreviews(
  deps: TermManagerDeps,
  raw: unknown,
): Promise<Record<string, TermPreview>> {
  const wanted = parsePreviewRequest(raw);
  if (!wanted.length || deps.hidden()) return {};
  const live = new Set(
    (await deps.listing(false))?.sessions.filter((s) => !s.exit).map((s) => s.id) ?? [],
  );
  const out: Record<string, TermPreview> = {};
  await Promise.all(
    wanted
      .filter((id) => live.has(id))
      .map(async (id) => {
        const screen = await deps.screen(id).catch(() => null);
        if (!screen) return;
        // eslint-disable-next-line no-control-regex
        const title = (screen.title ?? '').replace(/[\x00-\x1f\x7f]/g, '').trim();
        out[id] = {
          lines: previewLines(screen),
          ...(title && { title: title.slice(0, TERM_MANAGER_PREVIEW_COLS) }),
        };
      }),
  );
  return deps.hidden() ? {} : out;
}
