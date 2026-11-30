import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { BuiltinSessionRow, TermProject } from '../src/shared/term-list.js';
import type { Provider } from '../src/shared/types.js';
import { agentRefusal } from './launch/agents.js';
import type { ListResult, SessionStats } from './term-host/protocol.js';

/**
 * Sleeping idle built-in sessions (Settings › 터미널 › 쉬는 세션 재우기, TERM-HOST.md): a
 * session left quiet for a while has its agent ended to give back its memory (Claude Code holds
 * a few hundred MB), and stays listed as asleep (잠듦). Opening it again resumes the very
 * conversation in a new session through the built-in launch destination, in the same folder.
 *
 * - The decision is pure (`sleepBlock`, `sessionsToSleep`): rows, conversation states, the
 *   person's choice and the clock in, the sessions to put to sleep out.
 * - Only what can come back sleeps: one office conversation found running in the session, the
 *   session's program is that agent, and its adapter can resume it (`agentRefusal`). Shells and
 *   programs the office does not know never sleep.
 * - Asleep sessions are kept in a small file of the app's data folder, so they stay listed after
 *   the app (or the terminal host) restarts. The term-host protocol is untouched.
 */

/** An office conversation found running in a session, with what decides whether it may sleep. */
export interface SleepConversation {
  /** The office session id. */
  id: string;
  provider: string;
  nativeId: string;
  /** The office's status for it (`Mood`). */
  status: string;
  /** Its runtime phase when observed (`ExecutionPhase`). */
  phase?: string;
  /** Epoch ms of its latest activity. */
  updatedAt: number;
  /** What the list shows for it (kept while asleep). */
  name: string;
  alias?: string;
  title?: string;
  project?: TermProject;
}

/** A built-in session as the decision sees it. */
export interface SleepCandidate {
  id: string;
  /** Still running (not ended). */
  live: boolean;
  /** Its program's name (`claude`, `codex`, `zsh`, …). */
  program: string;
  /** Views attached in the daemon now (a shown window, the manager's view). */
  attached: number;
  /** One of the app's windows shows it, or the terminal manager has it selected. */
  shown: boolean;
  /** Epoch ms of its latest output or input seen (`ActivityTracker`). */
  lastActivity: number;
  /** The office conversations found running in it. */
  conversations: SleepConversation[];
}

export interface SleepPrefs {
  enabled: boolean;
  minutes: number;
}

/** Why a session may not sleep now. */
export type SleepBlock = 'ended' | 'unknown' | 'busy' | 'shown' | 'active';

/** Statuses and phases of a conversation at work or waiting for the person. */
const BUSY_STATUS = new Set(['work', 'think', 'call']);
const BUSY_PHASE = new Set(['working', 'thinking', 'needs-input']);

/** The one conversation a session can be resumed as, or null (none, several, not resumable). */
export function resumableConversation(
  c: Pick<SleepCandidate, 'program' | 'conversations'>,
): SleepConversation | null {
  if (c.conversations.length !== 1) return null;
  const conversation = c.conversations[0];
  // The session runs the agent itself (the built-in launch runs it directly): a shell that
  // happens to hold an agent would lose whatever else it runs.
  if (c.program !== conversation.provider) return null;
  const refusal = agentRefusal({
    kind: 'resume',
    provider: conversation.provider as Provider,
    nativeId: conversation.nativeId,
  });
  return refusal ? null : conversation;
}

/**
 * Why this session may not sleep now (null: it may). `manual` (지금 재우기): the person asked,
 * so a window on it and recent activity do not hold it back; a conversation at work or waiting,
 * or one that cannot be resumed, still does.
 */
export function sleepBlock(
  c: SleepCandidate,
  now: number,
  windowMs: number,
  manual = false,
): SleepBlock | null {
  if (!c.live) return 'ended';
  const conversation = resumableConversation(c);
  if (!conversation) return 'unknown';
  if (
    BUSY_STATUS.has(conversation.status) ||
    (conversation.phase && BUSY_PHASE.has(conversation.phase))
  )
    return 'busy';
  if (manual) return null;
  if (c.shown || c.attached > 0) return 'shown';
  if (now - c.lastActivity < windowMs || now - conversation.updatedAt < windowMs) return 'active';
  return null;
}

/** The sessions to put to sleep now: none while the setting is off. */
export function sessionsToSleep(
  candidates: SleepCandidate[],
  prefs: SleepPrefs,
  now: number,
): string[] {
  if (!prefs.enabled || !(prefs.minutes > 0)) return [];
  const windowMs = prefs.minutes * 60_000;
  return candidates.filter((c) => sleepBlock(c, now, windowMs) === null).map((c) => c.id);
}

/**
 * When each live session last printed or took input: its byte counters (output read, output
 * forwarded, keys written) compared list to list. A session first seen counts as active then,
 * so nothing sleeps sooner than a whole window after the app started watching it.
 */
export class ActivityTracker {
  private seen = new Map<string, { mark: string; at: number }>();

  observe(
    sessions: Pick<SessionStats, 'id' | 'bytesIn' | 'bytesOut' | 'bytesWritten' | 'exit'>[],
    now: number,
  ) {
    const live = new Set<string>();
    for (const s of sessions) {
      if (s.exit) continue;
      live.add(s.id);
      const mark = `${s.bytesIn}:${s.bytesOut}:${s.bytesWritten}`;
      const before = this.seen.get(s.id);
      if (!before || before.mark !== mark) this.seen.set(s.id, { mark, at: now });
    }
    for (const id of this.seen.keys()) if (!live.has(id)) this.seen.delete(id);
  }

  /** Epoch ms of its latest activity seen (undefined: never seen). */
  last(id: string): number | undefined {
    return this.seen.get(id)?.at;
  }
}

/** An asleep session: what brings its conversation back, and what its row shows meanwhile. */
export interface SleptSession {
  /** The session id it had (its row keeps it). */
  id: string;
  provider: string;
  nativeId: string;
  cwd: string;
  program: string;
  startedAt: number;
  /** When it was put to sleep. */
  at: number;
  /** The office conversation (its card, its duplicate check). */
  officeId: string;
  name: string;
  alias?: string;
  title?: string;
  project?: TermProject;
}

/** At most this many asleep sessions are kept (the oldest go first). */
export const SLEPT_MAX = 100;

const validRecord = (r: unknown): r is SleptSession => {
  const x = r as SleptSession;
  return (
    !!x &&
    typeof x.id === 'string' &&
    typeof x.provider === 'string' &&
    typeof x.nativeId === 'string' &&
    typeof x.cwd === 'string' &&
    typeof x.program === 'string' &&
    typeof x.officeId === 'string' &&
    typeof x.name === 'string' &&
    Number.isFinite(x.startedAt) &&
    Number.isFinite(x.at)
  );
};

/** Where asleep sessions are kept; a missing or broken file is an empty list. */
export interface SleepFile {
  read(): string | null;
  write(text: string): void;
}

export function sleepFile(dataDir: string): SleepFile {
  const file = path.join(dataDir, 'term-sleep.json');
  return {
    read: () => {
      try {
        return readFileSync(file, 'utf8');
      } catch {
        return null;
      }
    },
    write: (text) => {
      mkdirSync(dataDir, { recursive: true });
      const tmp = `${file}.${process.pid}.tmp`;
      writeFileSync(tmp, text, { mode: 0o600 });
      renameSync(tmp, file);
    },
  };
}

export class SleepStore {
  private records: SleptSession[] | null = null;
  constructor(private readonly file: SleepFile) {}

  list(): SleptSession[] {
    if (!this.records) {
      try {
        const parsed = JSON.parse(this.file.read() ?? '[]') as unknown;
        this.records = Array.isArray(parsed) ? parsed.filter(validRecord) : [];
      } catch {
        this.records = [];
      }
    }
    return this.records;
  }

  get(id: string) {
    return this.list().find((r) => r.id === id);
  }

  add(record: SleptSession) {
    const next = [...this.list().filter((r) => r.id !== record.id), record]
      .sort((a, b) => a.at - b.at)
      .slice(-SLEPT_MAX);
    this.save(next);
  }

  remove(id: string): boolean {
    const list = this.list();
    if (!list.some((r) => r.id === id)) return false;
    this.save(list.filter((r) => r.id !== id));
    return true;
  }

  private save(next: SleptSession[]) {
    this.records = next;
    try {
      this.file.write(JSON.stringify(next));
    } catch {
      /* kept in memory: the list still shows it until the app quits */
    }
  }
}

/** An asleep session's row in the list (no process, no window). */
export function asleepRow(r: SleptSession, said = ''): BuiltinSessionRow {
  return {
    id: r.id,
    program: r.program,
    cwd: r.cwd,
    agents: [
      {
        id: r.officeId,
        name: r.name,
        provider: r.provider,
        ...(r.alias && { alias: r.alias }),
        ...(r.title && { title: r.title }),
        ...(r.project && { project: r.project }),
        // Its conversation's last message, as the office still reads it (the manager's preview).
        ...(said && { said }),
      },
    ],
    ...(r.project && { project: r.project }),
    startedAt: r.startedAt,
    pid: 0,
    windowOpen: false,
    attached: 0,
    asleep: { at: r.at },
  };
}

/** Why the person's 지금 재우기 or 깨우기 was refused (in their language, by main). */
export class SleepError extends Error {
  constructor(
    readonly code: SleepBlock | 'gone' | 'waking',
    message?: string,
  ) {
    super(message ?? code);
  }
}

export interface TermSleeperDeps {
  prefs(): SleepPrefs;
  /** The daemon's list, fresh (null: none runs). Never starts a daemon. */
  listing(): Promise<ListResult | null>;
  /** The office conversations running in these sessions. */
  conversationsIn(
    sessions: { id: string; cwd: string }[],
  ): Promise<Map<string, SleepConversation[]>>;
  /** A window of the app shows it, or the terminal manager has it selected. */
  shown(session: string): boolean;
  /** Ends the session (the usual end, without asking). */
  kill(session: string): Promise<boolean>;
  /**
   * Resumes an asleep session's conversation in a new built-in session; answers its id (null:
   * it may have started but was not seen yet). Throws with the reason when it was refused.
   */
  resume(record: SleptSession): Promise<string | null>;
  store: SleepStore;
  now?: () => number;
}

/**
 * The sleeping itself: a tick now and then (only while the setting is on) puts the idle ones to
 * sleep; the person's 지금 재우기 and 깨우기 come through `sleep` and `wake`.
 */
export class TermSleeper {
  readonly tracker = new ActivityTracker();
  private waking = new Set<string>();
  private putting = new Set<string>();
  private running = false;
  private readonly now: () => number;

  constructor(private readonly deps: TermSleeperDeps) {
    this.now = deps.now ?? Date.now;
  }

  /** The asleep sessions, newest first. */
  asleep(): SleptSession[] {
    return [...this.deps.store.list()].sort((a, b) => b.at - a.at);
  }

  has(id: string) {
    return !!this.deps.store.get(id);
  }

  /** Lists the daemon's sessions as the decision sees them (activity recorded on the way). */
  private async candidates(): Promise<{ stats: SessionStats; candidate: SleepCandidate }[]> {
    const list = await this.deps.listing();
    if (!list) return [];
    const now = this.now();
    this.tracker.observe(list.sessions, now);
    // Already asleep (its agent still ending): never put to sleep twice.
    const live = list.sessions.filter((s) => !s.exit && !this.deps.store.get(s.id));
    if (!live.length) return [];
    const found = await this.deps.conversationsIn(live.map((s) => ({ id: s.id, cwd: s.cwd })));
    return live.map((stats) => ({
      stats,
      candidate: {
        id: stats.id,
        live: true,
        program: path.basename(stats.argv[0] ?? ''),
        attached: stats.attached,
        shown: this.deps.shown(stats.id),
        lastActivity: this.tracker.last(stats.id) ?? now,
        conversations: found.get(stats.id) ?? [],
      },
    }));
  }

  /** Puts the idle sessions to sleep (none while the setting is off); answers which. */
  async tick(): Promise<string[]> {
    const prefs = this.deps.prefs();
    if (!prefs.enabled || this.running) return [];
    this.running = true;
    try {
      const all = await this.candidates();
      const ids = new Set(
        sessionsToSleep(
          all.map((c) => c.candidate),
          prefs,
          this.now(),
        ),
      );
      const slept: string[] = [];
      for (const { stats, candidate } of all) {
        if (!ids.has(stats.id)) continue;
        // Turned off, or the person opened it, while the others were put to sleep.
        if (!this.deps.prefs().enabled || this.deps.shown(stats.id)) continue;
        if (await this.put(stats, candidate).catch(() => false)) slept.push(stats.id);
      }
      return slept;
    } finally {
      this.running = false;
    }
  }

  /** 지금 재우기: this session, now (a conversation at work or not resumable is refused). */
  async sleep(session: string): Promise<boolean> {
    const found = (await this.candidates()).find((c) => c.stats.id === session);
    if (!found) throw new SleepError('gone');
    const block = sleepBlock(found.candidate, this.now(), 0, true);
    if (block) throw new SleepError(block);
    return this.put(found.stats, found.candidate);
  }

  /** Records it, then ends its agent; a failed end forgets the record again. */
  private async put(stats: SessionStats, candidate: SleepCandidate): Promise<boolean> {
    const conversation = resumableConversation(candidate);
    // Being put to sleep already (the tick and a 지금 재우기, or two windows), or asleep: the
    // other one's record is never rolled back by this one.
    if (!conversation || this.putting.has(stats.id) || this.deps.store.get(stats.id)) return false;
    this.putting.add(stats.id);
    try {
      return await this.record(stats, candidate, conversation);
    } finally {
      this.putting.delete(stats.id);
    }
  }

  private async record(
    stats: SessionStats,
    candidate: SleepCandidate,
    conversation: SleepConversation,
  ): Promise<boolean> {
    this.deps.store.add({
      id: stats.id,
      provider: conversation.provider,
      nativeId: conversation.nativeId,
      cwd: stats.cwd,
      program: candidate.program,
      startedAt: stats.createdAt,
      at: this.now(),
      officeId: conversation.id,
      name: conversation.name,
      ...(conversation.alias && { alias: conversation.alias }),
      ...(conversation.title && { title: conversation.title }),
      ...(conversation.project && { project: conversation.project }),
    });
    let killed = false;
    try {
      killed = await this.deps.kill(stats.id);
    } finally {
      if (!killed) this.deps.store.remove(stats.id);
    }
    return killed;
  }

  /**
   * 깨우기: resumes it in a new session and forgets it once that started (or may have: waking it
   * again would start it twice); answers the new session's id when seen.
   */
  async wake(id: string): Promise<string | null> {
    const record = this.deps.store.get(id);
    if (!record) throw new SleepError('gone');
    if (this.waking.has(id)) throw new SleepError('waking');
    this.waking.add(id);
    try {
      const session = await this.deps.resume(record);
      this.deps.store.remove(id);
      return session;
    } finally {
      this.waking.delete(id);
    }
  }

  /** Forgets an asleep session (its row's 종료: there is no process left to end). */
  forget(id: string) {
    return this.deps.store.remove(id);
  }

  /**
   * Forgets asleep sessions whose conversation runs again in another live built-in session
   * (resumed by other means): their row would only offer to start it twice. Its own session,
   * still ending, never counts.
   */
  prune(running: Iterable<{ session: string; conversation: string }>) {
    const list = [...running];
    for (const r of this.deps.store.list())
      if (list.some((x) => x.conversation === r.officeId && x.session !== r.id))
        this.deps.store.remove(r.id);
  }
}
