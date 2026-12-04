import {
  findHost,
  inspectProcess,
  focusHost,
  focusTarget,
  hostLabel,
  hostName,
  hostWhere,
  TerminalFocusError,
  localOrcaEnv,
  screenTitle,
} from './terminal-host.js';
import type { BuiltinTerminals } from './term-builtin.js';
import type { ScreenRead } from './term-host/protocol.js';
import type { TerminalHost, TerminalLookup } from './terminal-host.js';
export { findHost, inspectProcess, hostName, parseProcessEnv, ptyOwner } from './terminal-host.js';
export type { TerminalHost, ProcessEnv, ProcessView, TerminalLookup } from './terminal-host.js';
import { existsSync, readdirSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import type {
  ComposerDraftView,
  DraftSubmitResult,
  SendResult,
  TerminalTarget,
} from '../src/shared/types.js';
import { intlLocale, m } from '../src/shared/i18n/index.js';
import {
  claudeCodeComposer,
  cutPromptHolds,
  draftView,
  drawn,
  holdsText,
  parseStyledScreen,
  placeholderIds,
  promptHolds,
  promptHoldsImages,
  readImages,
  readPrompt,
  readyToType,
  mergeBackup,
  sameWrapped,
  type ComposerAdapter,
  type ComposerHost,
  type ComposerKey,
  type ComposerState,
  type Screen,
} from './composer/index.js';
import {
  findClaudeJob,
  findClaudeProcess,
  forget,
  isParked,
  JOB_ID,
  namesakeJobs,
  parkedHolders,
  parkedWindows,
  processIdentity,
  titleKey,
  parseClaudeProcess,
  processAlive,
  remember,
  runCommand,
  spaces,
  type ClaudeLiveDeps,
  type ClaudeProcess,
  type RunOptions,
} from '../server/adapters/claude-live.js';
import type { PromptHost, PromptKey } from './prompts/types.js';
import { hostOf, isSwarmSocket, type HostPlace } from './host-app.js';
export { placeholderIds, promptHolds, promptHoldsImages, readPrompt } from './composer/index.js';

// Desktop-only: these helpers can focus and type into a live terminal, so they are
// never reachable through OfficeService.call (shared with the web preview). Reading the
// process records themselves is shared with the collector (server/adapters/claude-live.ts).
export {
  findClaudeProcess,
  parseClaudeProcess,
  remember,
  spaces,
  type ClaudeProcess,
  type RunOptions,
} from '../server/adapters/claude-live.js';

export interface TerminalDeps extends ClaudeLiveDeps {
  /** `${CODEX_HOME:-~/.codex}`: shared daemon state for Codex CLI sessions. */
  codexHome: string;
  bin: (name: 'orca' | 'tmux' | 'codex') => string;
  wait: (ms: number) => Promise<void>;
  /** The built-in terminal (#401): looked up and typed into, never started from here. */
  builtin?: BuiltinTerminals;
  /** Claude's process-record folder, read by the absence check (tests count the reads). */
  records?: {
    list: (dir: string) => Promise<string[]>;
    read: (file: string) => Promise<string>;
  };
}

export interface LiveTerminal {
  /** The session's own process: an interactive window, or a background session. */
  process: ClaudeProcess;
  host: TerminalHost;
  /**
   * A background session only: the window that parked it and shows it now. Its terminal is the
   * host, and it is the process that must own that terminal.
   */
  window?: ClaudeProcess; /**
   * An agent other than Claude (desktop/agy-terminal.ts): its own check that the same process
   * still runs the conversation, used instead of Claude's process records before every key.
   * `process` is then that agent's process in Claude's record shape.
   */
  recheck?: () => Promise<ClaudeProcess | null>;
}

/** The process in front of the terminal: the window showing a background session, or itself. */
const screenPid = (live: Pick<LiveTerminal, 'process' | 'window'>) =>
  (live.window ?? live.process).pid;

const BINARIES = {
  orca: ['/usr/local/bin/orca', '/opt/homebrew/bin/orca'],
  tmux: ['/opt/homebrew/bin/tmux', '/usr/local/bin/tmux', '/usr/bin/tmux'],
  // Native binaries only: the npm launcher is a node script, and Finder-launched apps lack node.
  codex: [
    '/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex',
    '/opt/homebrew/lib/node_modules/@openai/codex/node_modules/@openai/codex-darwin-arm64/vendor/aarch64-apple-darwin/bin/codex',
    '/usr/local/lib/node_modules/@openai/codex/node_modules/@openai/codex-darwin-arm64/vendor/aarch64-apple-darwin/bin/codex',
    '/usr/local/lib/node_modules/@openai/codex/node_modules/@openai/codex-darwin-x64/vendor/x86_64-apple-darwin/bin/codex',
  ],
};

/** The binary the shared daemon itself runs speaks its protocol best; then installed CLIs. */
function codexBinary(codexHome: string) {
  const releases = path.join(codexHome, 'packages', 'app-server-daemon', 'releases');
  try {
    const newest = readdirSync(releases)
      .filter((name) => existsSync(path.join(releases, name, 'bin', 'codex')))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
      .at(-1);
    if (newest) return path.join(releases, newest, 'bin', 'codex');
  } catch {
    /* no managed daemon installed */
  }
  return BINARIES.codex.find(existsSync) ?? 'codex';
}

let shared: TerminalDeps | undefined;
/** One shared instance, so the per-deps caches below persist between calls. */
export const defaultTerminalDeps = (): TerminalDeps =>
  (shared ??= {
    sessionsDir: path.join(
      process.env.CLAUDE_CONFIG_DIR ?? path.join(os.homedir(), '.claude'),
      'sessions',
    ),
    codexHome: process.env.CODEX_HOME ?? path.join(os.homedir(), '.codex'),
    run: runCommand,
    alive: processAlive,
    bin(name) {
      return name === 'codex'
        ? codexBinary(this.codexHome)
        : (BINARIES[name].find(existsSync) ?? name);
    },
    wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  });

/**
 * The built-in terminal the app's lookups use (#401): main sets it once, so the shared deps (and
 * their caches) recognise its sessions, read their screens and type into them.
 */
export function useBuiltinTerminals(builtin: BuiltinTerminals | undefined) {
  defaultTerminalDeps().builtin = builtin;
}

export function locateTerminal(
  sessionId: string,
  options: { fresh?: boolean; deps?: TerminalDeps } = {},
): Promise<LiveTerminal | null> {
  const deps = options.deps ?? defaultTerminalDeps();
  const fresh = !!options.fresh;
  // A short window only merges concurrent lookups; the process record itself is cheap to read.
  return remember(deps, `locate:${sessionId}`, 1500, fresh, async () => {
    const proc = await findClaudeProcess(sessionId, deps, fresh);
    if (!proc) return null;
    // A background session has no terminal of its own: only a window that shows it has one.
    const screen = proc.kind === 'bg' ? await jobWindow(proc, deps, fresh) : proc;
    if (!screen) return null;
    const key = `${screen.pid}:${screen.procStart}`;
    // Environment and pty owner are fixed for the process's life; a failed read is retried.
    const view = remember(deps, `view:${key}`, Infinity, false, () =>
      inspectProcess(screen.pid, deps),
    );
    if (!(await view).owner) forget(deps, `view:${key}`);
    // Host verification rarely changes; cheap polls reuse it, actions always re-check.
    const host = await remember(deps, `host:${key}`, 15_000, fresh, () =>
      findHost(screen.pid, deps, view, fresh),
    );
    if (!host) return null;
    if (screen === proc) return { process: proc, host };
    return (await showsJob(proc, host, deps, fresh))
      ? { process: proc, host, window: screen }
      : null;
  });
}

/**
 * The one window that parked this background job (`parkedJobId`, see claude-live.ts). Claude
 * routes a message for the window's session to that job the same way. Two windows, a job without
 * a name, another live job of the same name, or any process record that could not be read or
 * parsed (it may be either): no window can be proven to show it.
 */
async function jobWindow(
  job: ClaudeProcess,
  deps: TerminalDeps,
  fresh: boolean,
): Promise<ClaudeProcess | null> {
  if (!job.name) return null;
  // Every record must have been read and understood: one unreadable (permissions, I/O) or
  // malformed (mid-write, a newer format) could be a competing window or job of the same name.
  const inventory = await claudeRecordInventory(deps, fresh);
  if (!inventory.complete || inventory.unparsed.length) return null;
  // Fail closed: a window or namesake whose process cannot be verified may be the one in front.
  const windows = await parkedWindows(job, deps, fresh);
  if (windows?.length !== 1) return null;
  const namesakes = await namesakeJobs(job, deps, fresh);
  if (namesakes === null || namesakes.length) return null;
  return windows[0];
}

/**
 * The parked window's terminal shows the job now: its title is the job's name, as Claude draws
 * it (`✳ name`, a spinner while working). The agents view can switch jobs, so the link alone
 * does not prove which one is in front. `fresh` reads the title again, right before typing.
 */
async function showsJob(
  job: ClaudeProcess,
  host: TerminalHost,
  deps: TerminalDeps,
  fresh: boolean,
): Promise<boolean> {
  let title: string | null;
  try {
    // Orca's title came with the host check (as fresh as it); tmux's is read here.
    // The whole title, never the one clipped for display.
    title =
      host.kind === 'orca' && !fresh
        ? (host.fullTitle ?? host.title)
        : await screenTitle(host, deps);
  } catch {
    return false;
  }
  return !!job.name && title !== null && titleNames(title, job.name);
}

/**
 * Claude Code titles its terminal `<glyph> <name>` (✳ at rest, a spinner while working); Orca
 * may put an attention marker in front. Both reduce alike (`titleKey`), the same reduction that
 * tells namesake jobs apart, so a title can only ever match one job that passed that check.
 */
export function titleNames(title: string, name: string): boolean {
  const key = titleKey(name);
  return !!key && titleKey(title) === key;
}

/**
 * The same session, process and screen as when it was located, its status accepted by `open`:
 * the check before each key and before Enter. For a background session the window must still
 * be the only one parking it, no other live job may share its name, and its terminal must still
 * show it (title read afresh).
 */
export async function stillLive(
  live: LiveTerminal,
  deps: TerminalDeps,
  open: (status: string) => boolean = acceptsInput,
): Promise<ClaudeProcess | null> {
  if (live.recheck) {
    const again = await live.recheck();
    if (again?.pid !== live.process.pid || !open(again.status)) return null;
    return (await ownsTerminal(screenPid(live), deps)) ? again : null;
  }
  const now = await findClaudeProcess(live.process.sessionId, deps, true);
  if (now?.pid !== live.process.pid || !open(now.status)) return null;
  if (live.window) {
    // Every rule of the lookup again, namesakes included: a job of the same name started since
    // could be the one the agents view switched to, under the same title.
    if ((await jobWindow(now, deps, true))?.pid !== live.window.pid) return null;
    if (!(await showsJob(now, live.host, deps, true))) return null;
  }
  return (await ownsTerminal(screenPid(live), deps)) ? now : null;
}

/**
 * `locateTerminal` with its null split: `none` only when no live Claude process holds the
 * session. A live one whose terminal could not be verified (another terminal app, an unverified
 * tmux pane) is `unknown`, so no other tab is ever offered in its place.
 */
export async function lookupTerminal(
  sessionId: string,
  options: { fresh?: boolean; deps?: TerminalDeps } = {},
): Promise<TerminalLookup<LiveTerminal>> {
  const deps = options.deps ?? defaultTerminalDeps();
  const terminal = await locateTerminal(sessionId, { ...options, deps });
  if (terminal) return { kind: 'found', terminal };
  return (await claudeAbsent(sessionId, deps, !!options.fresh).catch(() => false))
    ? { kind: 'none' }
    : { kind: 'unknown' };
}

/**
 * Claude's process records as one shared read per burst (1 s, like the other process caches):
 * sessions checked together read the folder once. `complete` only when every record file was
 * read (a missing folder is an empty, complete one); unparsable files are kept as text so a
 * session they mention is never called absent.
 */
export function claudeRecordInventory(deps: TerminalDeps, fresh = false) {
  return remember(deps, `record-inventory:${deps.sessionsDir}`, 1000, fresh, async () => {
    const io = deps.records ?? { list: (dir) => readdir(dir), read: (f) => readFile(f, 'utf8') };
    const records: ClaudeProcess[] = [];
    const unparsed: string[] = [];
    let files: string[];
    try {
      files = (await io.list(deps.sessionsDir)).filter((name) => /^\d+\.json$/.test(name));
    } catch (error) {
      const missing = (error as NodeJS.ErrnoException).code === 'ENOENT';
      return { complete: missing, records, unparsed };
    }
    if (files.length > 1000) return { complete: false, records, unparsed };
    let complete = true;
    await Promise.all(
      files.map(async (name) => {
        const file = path.join(deps.sessionsDir, name);
        let text: string;
        try {
          text = await io.read(file);
        } catch (error) {
          // A record removed meanwhile belonged to a process that ended; any other failure
          // (permissions, I/O) leaves this process unknown.
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') complete = false;
          return;
        }
        const record = parseClaudeProcess(name, text);
        if (record) records.push(record);
        else unparsed.push(text);
      }),
    );
    return { complete, records, unparsed };
  });
}

/**
 * True only after a successful absence check: Claude's records were all read, and every record
 * of the session names a process that is gone (or a reused PID). An unreadable folder or record,
 * an unparsable record that mentions the session, too many records, or a `ps` failure while the
 * PID is alive: not known to be absent.
 */
export async function claudeAbsent(
  sessionId: string,
  deps: TerminalDeps,
  fresh = false,
): Promise<boolean> {
  const inventory = await claudeRecordInventory(deps, fresh);
  if (!inventory.complete || inventory.unparsed.some((text) => text.includes(sessionId)))
    return false;
  for (const record of inventory.records) {
    if (record.sessionId !== sessionId || !deps.alive(record.pid)) continue;
    let started: string;
    try {
      started = await deps.run('/bin/ps', ['-o', 'lstart=', '-p', String(record.pid)], {
        env: { ...process.env, TZ: 'UTC', LC_ALL: 'C' },
      });
    } catch {
      // `ps` fails for a PID that just ended; while it is alive, nothing is known.
      if (deps.alive(record.pid)) return false;
      continue;
    }
    if (!started.trim()) return false;
    // A reused PID is another process.
    if (spaces(started) !== spaces(record.procStart)) continue;
    // A window that parked its conversation holds it only while the job it parked runs: once
    // that job ended its record is left stale (#376).
    if (isParked(record) && (await parkedHold(record, deps, fresh, inventory)) === 'gone') continue;
    return false;
  }
  return true;
}

/**
 * Whether a window that parked its conversation (`parkedJobId`, ← for agents) still holds it:
 * `live` while the job it parked runs (its agents view returns to it), `gone` once every record
 * was read and none is that job's live process (the window's own record is left stale, #376),
 * `unknown` when the park names no well-formed job, or a record could not be read or verified.
 */
export async function parkedHold(
  window: ClaudeProcess,
  deps: TerminalDeps,
  fresh = false,
  /** The records already read for this check, when the caller has them. */
  read?: Awaited<ReturnType<typeof claudeRecordInventory>>,
): Promise<'live' | 'gone' | 'unknown'> {
  const job = window.parkedJobId;
  if (!job || !JOB_ID.test(job)) return 'unknown';
  const inventory = read ?? (await claudeRecordInventory(deps, fresh));
  // A record that could not be read or understood may be that job's.
  if (!inventory.complete || inventory.unparsed.some((text) => text.includes(job)))
    return 'unknown';
  let unsure = false;
  for (const record of inventory.records) {
    if (record.kind !== 'bg' || record.jobId !== job) continue;
    const identity = await processIdentity(record, deps, fresh);
    if (identity === 'live') return 'live';
    if (identity === 'unknown') unsure = true;
  }
  return unsure ? 'unknown' : 'gone';
}

/** The process holding a session, and whether it is a window that parked it. */
export interface ClaudeHolder {
  process: ClaudeProcess;
  parked?: true;
}

/**
 * The live process holding a session whose terminal could not be verified (#376): its own
 * window or background session, else a window that parked it while the job it parked runs
 * (`parkedHold`). `none`: no live record holds it; `unknown`: one could not be verified.
 */
export async function claudeHolder(
  sessionId: string,
  deps: TerminalDeps,
  fresh = false,
): Promise<TerminalLookup<ClaudeHolder>> {
  const own = await findClaudeProcess(sessionId, deps, fresh);
  if (own) return { kind: 'found', terminal: { process: own } };
  const windows = await parkedHolders(sessionId, deps, fresh);
  if (!windows) return { kind: 'unknown' };
  let unsure = false;
  for (const window of windows) {
    const hold = await parkedHold(window, deps, fresh);
    if (hold === 'live') return { kind: 'found', terminal: { process: window, parked: true } };
    if (hold === 'unknown') unsure = true;
  }
  return unsure ? { kind: 'unknown' } : { kind: 'none' };
}

/**
 * Where the holder of a session runs when its terminal could not be verified (#376), and the
 * way there: a window that parked it, at that window's own terminal (verified as any) or app;
 * a background session at the one window that parked it; any other window at the app read
 * from its process (desktop/host-app.ts). A background job with no window to go to (none, or
 * one under ssh or in no known app) keeps its attach command.
 */
export async function claudePlace(
  holder: ClaudeHolder,
  deps: TerminalDeps,
  fresh = false,
): Promise<HostPlace> {
  const proc = holder.process;
  // A parked window holds it only while its job runs (`parkedHold`): that job can be attached.
  if (holder.parked) return orAttach(await windowPlace(proc, deps, fresh), proc.parkedJobId);
  if (proc.kind === 'bg') {
    const windows = await parkedWindows(proc, deps, fresh).catch(() => null);
    const place = windows?.length === 1 ? await windowPlace(windows[0], deps, fresh) : null;
    return orAttach(place, proc.jobId);
  }
  return hostOf(proc, deps);
}

/** A place there is a way to, else the background job's attach command (when it names one). */
function orAttach(place: HostPlace | null, jobId: string | undefined): HostPlace {
  if (place && place.way.kind !== 'none') return place;
  if (!jobId || !JOB_ID.test(jobId))
    return place ?? { where: 'other', host: { app: 'background' }, way: { kind: 'none' } };
  const command = attachCommand(jobId);
  return {
    where: 'other',
    host: { app: 'background', attach: command },
    way: { kind: 'attach', command },
  };
}

/** A window that parked a conversation: its own terminal when verified, else its app. */
async function windowPlace(
  window: ClaudeProcess,
  deps: TerminalDeps,
  fresh: boolean,
): Promise<HostPlace> {
  const key = `${window.pid}:${window.procStart}`;
  const view = remember(deps, `view:${key}`, Infinity, false, () =>
    inspectProcess(window.pid, deps),
  );
  if (!(await view).owner) forget(deps, `view:${key}`);
  const host = await remember(deps, `host:${key}`, 15_000, fresh, () =>
    findHost(window.pid, deps, view, fresh),
  ).catch(() => null);
  if (host)
    return {
      where: host.kind,
      host: {
        app: host.kind === 'tmux' ? (isSwarmSocket(host.socket) ? 'swarm' : 'tmux') : host.kind,
        parked: true,
        canGo: true,
      },
      way: { kind: 'terminal', host },
    };
  const place = await hostOf(window, deps);
  return { ...place, host: { ...place.host, parked: true } };
}

/**
 * Why a live Claude session has no terminal to type into, when its process records can say:
 * a background session no window shows (or none provably), or a window that parked its own
 * conversation in the background and now shows a job. Null otherwise.
 */
export async function claudeNoTerminalReason(
  sessionId: string,
  deps = defaultTerminalDeps(),
): Promise<string | null> {
  const t = m().desktop.terminal;
  const proc = await findClaudeProcess(sessionId, deps, true, { parked: true });
  if (!proc) return null;
  if (proc.kind === 'bg' && proc.jobId) return t.background(attachCommand(proc.jobId));
  if (!isParked(proc) || (await parkedHold(proc, deps, true)) === 'gone') return null;
  const job = proc.parkedJobId ? await findClaudeJob(proc.parkedJobId, deps, true) : null;
  return t.parked(job?.name ?? proc.parkedJobId ?? '');
}

/** `claude attach <job>` for a live background session: what opens it in a terminal. */
export async function claudeAttachCommand(
  sessionId: string,
  deps = defaultTerminalDeps(),
): Promise<string | null> {
  const proc = await findClaudeProcess(sessionId, deps, true);
  return proc?.kind === 'bg' && proc.jobId ? attachCommand(proc.jobId) : null;
}

// Job ids are validated as 8 hex characters: nothing to quote.
const attachCommand = (jobId: string) => `claude attach ${jobId}`;

/** What a send that went through says, by host. */
const sentTo = (host: TerminalHost) => {
  const t = m().desktop.terminal;
  return host.kind === 'orca'
    ? t.orcaSent
    : host.kind === 'tmux'
      ? t.tmuxSent(host.label)
      : t.builtinSent(host.label);
};

/** Drop a cached lookup once its state is known to have changed, e.g. right after sending. */
export const forgetTerminal = (sessionId: string) =>
  forget(defaultTerminalDeps(), `locate:${sessionId}`);

/**
 * Statuses whose screen may show the prompt: at rest (`shell` is at rest while a background
 * shell runs), or mid-turn, where Claude Code queues what is typed. `waiting` (a permission
 * prompt or plan approval) and anything unknown are refused outright. The record is written
 * after the screen changes, so the screen itself is read right before typing and before Enter.
 */
const OPEN = new Set(['idle', 'busy', 'shell']);
export const acceptsInput = (status: string) => OPEN.has(status);

/** What the renderer may know: never the handle or socket, which main re-resolves per action. */
export function terminalTarget(
  live: LiveTerminal,
  composer: ComposerAdapter = claudeCodeComposer,
): TerminalTarget {
  const { images } = composer.capabilities({ styled: STYLED[live.host.kind] });
  return {
    kind: live.host.kind,
    label: hostLabel(live.host),
    status: live.process.status,
    canSend: acceptsInput(live.process.status),
    canFocus: true,
    focus: focusTarget(live.host),
    ...(images && { images }),
  };
}

/** Focus only needs a verified host; Claude input state stays in LiveTerminal. */
export async function focusTerminal(
  live: { host: TerminalHost },
  deps = defaultTerminalDeps(),
): Promise<string> {
  try {
    return await focusHost(live.host, deps);
  } catch (error) {
    if (error instanceof TerminalFocusError) throw new TerminalInputError(error.message);
    throw error;
  }
}

/**
 * The process must own its terminal right now. A suspended Claude (ctrl+z) keeps an idle
 * record while its shell takes the foreground, and typed text would run as a shell command.
 */
export async function ownsTerminal(pid: number, deps: TerminalDeps): Promise<boolean> {
  const out = await deps
    .run('/bin/ps', ['-o', 'stat=,pgid=,tpgid=', '-p', String(pid)])
    .catch(() => '');
  const [stat, pgid, tpgid] = out.trim().split(/\s+/);
  return !!stat && !stat.includes('T') && /^\d+$/.test(pgid ?? '') && pgid === tpgid;
}

export const MAX_SEND_LENGTH = 4000;
/** A refusal the person can act on, shown as is. Other failures are reported generically. */
export class TerminalInputError extends Error {}

/** Read-only recovery after a send error: no key, paste, clipboard write or Enter. */
export async function inspectTerminalDraft(
  live: LiveTerminal,
  composer: ComposerAdapter = claudeCodeComposer,
  deps = defaultTerminalDeps(),
): Promise<Extract<SendResult, { status: 'needs-confirm' }> | null> {
  if (!acceptsInput(live.process.status) || !(await ownsTerminal(screenPid(live), deps)))
    return null;
  // A background session's window may have switched to another job meanwhile.
  if (live.window && !(await stillLive(live, deps))) return null;
  const io = composerHost(live.host, deps);
  const can = composer.capabilities(io);
  if (can.delivery !== 'terminal' || !can.canInspect) return null;
  const state = await composer.inspect(io);
  // Only the reply a failed send typed: nothing to decide, the next send takes it back.
  if (claimOwn(typedMemory(deps), live.process.sessionId, state) !== undefined) return null;
  if (!holdsText(state)) return null;
  return {
    status: 'needs-confirm',
    agent: composer.agent,
    draft: state.text,
    ...(state.kind === 'unknown' && !can.canDetectSuggestion && { maybeSuggestion: true }),
    ...(!can.canClear && { clearable: false }),
    ...(!state.whole && { partial: true }),
  };
}

/** How long one read of a box serves every window asking (polls from several cards). */
const PREVIEW_TTL = 1500;
const previewKey = (sessionId: string) => `draft-preview:${sessionId}`;

/**
 * What the composer holds, for the card's preview: read-only, from the terminal `live` verified
 * (the same rules as sending), while the agent takes input and owns its terminal. No key, no
 * clipboard, and no claim on the app's own leftover reply is touched: a look meant for showing
 * must never change what the next send decides. Concurrent and repeated asks within a moment
 * share one screen read; any send or submit on the session drops it.
 */
export function previewTerminalDraft(
  live: LiveTerminal,
  composer: ComposerAdapter = claudeCodeComposer,
  deps = defaultTerminalDeps(),
): Promise<ComposerDraftView> {
  const key = live.process.sessionId;
  const unknown = (reason: Extract<ComposerDraftView, { kind: 'unknown' }>['reason']) =>
    ({ kind: 'unknown', reason }) as const;
  return remember(
    deps,
    previewKey(key),
    PREVIEW_TTL,
    false,
    async (): Promise<ComposerDraftView> => {
      const io = composerHost(live.host, deps);
      const can = composer.capabilities(io);
      if (can.delivery !== 'terminal' || !can.canInspect) return unknown('unsupported');
      // A send types into this very box: its text is not the person's draft.
      if (sending.has(key)) return unknown('sending');
      if (!acceptsInput(live.process.status) || !(await ownsTerminal(screenPid(live), deps)))
        return unknown('not-ready');
      // A background session's window may have switched to another job meanwhile.
      if (live.window && !(await stillLive(live, deps))) return unknown('not-ready');
      const state = await composer.inspect(io);
      // A send under way, or the message it just submitted not yet taken in: not a draft.
      if (sending.has(key) || settling(deps, key, state)) return unknown('sending');
      return draftView(state, composer.agent, can);
    },
  ).catch(() => unknown('unreadable'));
}

export interface DraftSubmitOptions {
  composer?: ComposerAdapter;
  /** Asked again right before Enter (e.g. the send setting): false stops, nothing pressed. */
  allowed?: () => Promise<boolean>;
  /**
   * `expected` is (or, on a plain screen, may be) the agent's own suggestion: the adapter takes
   * it into the box with its accept key only while it is all the box holds, and presses Enter
   * only once the box holds exactly it. The same queue, checks and setting as [Send as is].
   */
  suggestion?: boolean;
}

/**
 * Submits the composer's text as it is — the card's [Send as is] for what sits in the box.
 * Nothing is typed, deleted or copied: only Enter, and only while the box still holds exactly
 * `expected` (what the preview showed), all of it, on the same Claude, open to input and in front
 * of its terminal, checked as for a send right before the key. Anything else presses nothing:
 * other text comes back as `changed` with a fresh read to show, a dialog or menu as `changed`
 * too (the box is gone), the rest as a refusal. Since Enter goes only to a box that holds the
 * text, a retry after an unclear outcome can never submit it twice.
 */
export function submitTerminalDraft(
  live: LiveTerminal,
  expected: unknown,
  deps = defaultTerminalDeps(),
  options: DraftSubmitOptions = {},
): Promise<DraftSubmitResult> {
  return oneAtATime(live.process.sessionId, deps, (waited) =>
    submitDraftNow(live, expected, deps, waited, options),
  );
}

async function submitDraftNow(
  live: LiveTerminal,
  expected: unknown,
  deps: TerminalDeps,
  waited: boolean,
  options: DraftSubmitOptions,
): Promise<DraftSubmitResult> {
  const t = m().desktop.terminal;
  if (typeof expected !== 'string' || !expected.trim() || expected.length > 20000)
    throw new TerminalInputError(t.empty);
  const current = () => stillLive(live, deps);
  if (waited && !(await current())) throw new TerminalInputError(t.draftStopped);
  if (!acceptsInput(live.process.status)) throw new TerminalInputError(t.notReady);
  if (!(await ownsTerminal(screenPid(live), deps))) throw new TerminalInputError(t.notOwner);
  if (live.window && !(await current())) throw new TerminalInputError(t.draftStopped);
  const { host } = live;
  const where = hostWhere(host);
  const composer = options.composer ?? claudeCodeComposer;
  const io = composerHost(host, deps);
  const can = composer.capabilities(io);
  const submit = options.suggestion
    ? can.canSubmitSuggestion && composer.submitSuggestion?.bind(composer)
    : composer.submitDraft?.bind(composer);
  if (can.delivery !== 'terminal' || !can.canSubmitDraft)
    throw new TerminalInputError(t.unsupportedAgent(composer.agent));
  if (!submit)
    throw new TerminalInputError(
      options.suggestion ? t.suggestionUnsupported : t.unsupportedAgent(composer.agent),
    );
  let status: string | undefined;
  let outcome: Awaited<ReturnType<NonNullable<ComposerAdapter['submitDraft']>>>;
  try {
    outcome = await submit(io, expected, async () => {
      // The record and the foreground last, as before a send's Enter; then the setting.
      const again = await current();
      status = again?.status;
      return !!again && (await (options.allowed?.() ?? true));
    });
  } catch (error) {
    // Enter itself failed: the text is still in the box, as it was.
    if (error instanceof TerminalInputError)
      throw new TerminalInputError(
        options.suggestion ? t.suggestionNotSubmitted(where) : t.draftNotSubmitted(where),
      );
    throw error;
  }
  // The accept key went in, then a check before Enter failed: what it took in stays there.
  if (outcome.status !== 'submitted' && outcome.accepted) {
    if (outcome.status === 'changed')
      return {
        status: 'changed',
        message: t.suggestionHeld(where),
        draft: draftView(outcome.state, composer.agent, can),
      };
    throw new TerminalInputError(t.suggestionHeld(where));
  }
  if (outcome.status === 'changed')
    return {
      status: 'changed',
      message: t.draftMoved,
      draft: draftView(outcome.state, composer.agent, can),
    };
  if (outcome.status === 'refused') {
    // A dialog or menu took the box's place, or a pane too short cut it off: shown as such, like
    // any other change.
    if (outcome.reason === 'closed' || outcome.reason === 'cut')
      return {
        status: 'changed',
        message: outcome.reason === 'cut' ? t.promptCut : t.notReady,
        draft: { kind: 'unknown', reason: outcome.reason },
      };
    throw new TerminalInputError(
      outcome.reason === 'partial'
        ? options.suggestion
          ? t.suggestionNotWhole
          : t.draftNotWhole
        : outcome.reason === 'unreadable'
          ? t.unreadable(hostName(host))
          : outcome.reason === 'lost'
            ? t.draftStopped
            : options.suggestion
              ? t.suggestionUnsupported
              : t.unsupportedAgent(composer.agent),
    );
  }
  // What went, as typed, from the look right before Enter (never the preview's older one).
  const went = draftView(outcome.state, composer.agent, can);
  const logical =
    went.kind === 'draft' && went.logical !== undefined ? { logical: went.logical } : {};
  // Whatever the app once typed there and left is gone with it.
  typedMemory(deps).drop(live.process.sessionId);
  // The box empties as Claude takes it (mid-turn too: queued above the box). Still holding
  // exactly the text after a moment, it was not taken: said so, never pressed again.
  let taken = false;
  for (let tries = 0; !taken && tries < 3; tries++) {
    await deps.wait(150);
    const state = await composer.inspect(io);
    taken = !(holdsText(state) && (state.rows ?? state.text) === expected);
  }
  if (!taken)
    throw new TerminalInputError(
      // Text this screen cannot tell from the suggestion: Enter does not take a suggestion.
      !options.suggestion && outcome.state.kind === 'unknown' && !can.canDetectSuggestion
        ? t.draftNotTakenSuggestion(where)
        : t.draftNotTaken(where),
    );
  const after = await findClaudeProcess(live.process.sessionId, deps, true).catch(() => null);
  const message =
    after?.status === 'waiting'
      ? t.sentThenPrompt(where)
      : status === 'busy'
        ? t.queued(where)
        : sentTo(host);
  return { status: 'sent', message, ...logical };
}

/**
 * The composer holds exactly, and all of, what this app typed there and left unsubmitted. Spaces
 * count (only the box's own wrapping is ignored): an edit as small as one space removed makes it
 * the person's draft again.
 */
/**
 * The box still holds text a send submitted a moment ago (`submittedMemory`): the agent has not
 * taken it in yet. Any text counts, not only an exact match: the agent may draw a long paste as
 * its placeholder, or wrap it. A box seen without text ends the claim, so text typed there after
 * the message went is the person's again at once.
 */
function settling(deps: TerminalDeps, key: string, state: ComposerState): boolean {
  const submitted = submittedMemory(deps);
  if (submitted.held(key) === undefined) return false;
  if (holdsText(state)) return true;
  submitted.drop(key);
  return false;
}

const ownText = (state: ComposerState, typed: string | undefined) =>
  typed !== undefined &&
  holdsText(state) &&
  state.whole &&
  // Composer text reported apart (Orca's `draft`, no width) is the text itself: compared as is.
  (state.width === undefined ? state.text === typed : sameWrapped(state.text, typed, state.width));

/**
 * The remembered reply, while this fresh look at the composer shows exactly it. Anything else
 * (empty, other or edited text, a partial or unreadable view) ends the claim for good: the
 * person submitted, cleared or changed it, and the same words typed later are theirs.
 */
function claimOwn(
  typed: ReturnType<typeof typedMemory>,
  key: string,
  state: ComposerState,
): string | undefined {
  const reply = typed.held(key);
  if (ownText(state, reply)) return reply;
  typed.drop(key);
  return undefined;
}

/**
 * Plain typed text only: escape sequences and other control characters never reach the pty.
 * `allowEmpty`: a message of images alone has no text.
 */
export function cleanInput(text: unknown, options: { allowEmpty?: boolean } = {}): string {
  if (typeof text !== 'string') throw new TerminalInputError(m().desktop.terminal.empty);
  const value = text
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, '')
    .trim();
  if (!value && !options.allowEmpty) throw new TerminalInputError(m().desktop.terminal.empty);
  if (value.length > MAX_SEND_LENGTH)
    throw new TerminalInputError(
      m().desktop.terminal.tooLong(MAX_SEND_LENGTH.toLocaleString(intlLocale())),
    );
  return value;
}

/**
 * How each terminal host is read and typed into (#401): one entry per kind, so the send flow
 * above (asking, clearing, checking the screen before Enter) is the same for all of them.
 * - tmux reports how each character is drawn (`capture-pane -e`); a pane scrolled back (copy
 *   mode) would take Enter itself, so it reads as no prompt at all. Keys go by tmux's names,
 *   text through a paste buffer (stdin: tmux reads a trailing `;` in an argument as a separator).
 * - Orca's screen read is plain text; keys and text go as bytes, Enter as its own submit key.
 * - The built-in terminal reads its daemon's headless screen, faint cells included; keys and
 *   text go to its pty as the bytes a terminal would send, Enter as `\r`.
 */
interface HostIO {
  /** The host reports how characters are drawn (faint), not just the characters. */
  readonly styled: boolean;
  /** The rendered screen, or `null` when it cannot be read. */
  read(): Promise<Screen | null>;
  /** Composer keys (never empty). */
  keys(keys: readonly ComposerKey[]): Promise<unknown>;
  /** Dialog keys, Enter among them (never empty). */
  dialog(keys: readonly PromptKey[]): Promise<unknown>;
  /** Text into the prompt, not submitted. `delivering`: right before it may reach the pane. */
  paste(text: string, delivering: () => void): Promise<unknown>;
  /** The submit key. */
  enter(): Promise<unknown>;
}

/** Whether a host reports how characters are drawn (faint), by kind. */
const STYLED: { [K in TerminalHost['kind']]: boolean } = { tmux: true, orca: false, builtin: true };

type HostIOs = {
  [K in TerminalHost['kind']]: (
    host: Extract<TerminalHost, { kind: K }>,
    deps: TerminalDeps,
  ) => HostIO;
};

const HOST_IO: HostIOs = {
  tmux: (host, deps) => {
    const tmux = (args: string[], options?: RunOptions) =>
      options
        ? deps.run(deps.bin('tmux'), ['-S', host.socket, ...args], options)
        : deps.run(deps.bin('tmux'), ['-S', host.socket, ...args]);
    return {
      styled: STYLED.tmux,
      async read() {
        try {
          const state = await tmux([
            'display-message',
            '-p',
            '-t',
            host.pane,
            '#{pane_in_mode} #{pane_height} #{alternate_on} #{alternate-screen} #{cursor_x} #{cursor_y}',
          ]);
          const [mode, height, alternate, allowed, x, y] = state.trim().split(' ');
          if (mode !== '0') return { text: '' };
          const screen = parseStyledScreen(
            await tmux(['capture-pane', '-p', '-e', '-t', host.pane]),
          );
          // The pane height tells whether the prompt box may be scrolled (see maxBoxRows); only
          // Claude Code's fullscreen renderer (the alternate screen) scrolls it. With the pane's
          // `alternate-screen` option off, tmux draws that renderer on the main screen and
          // `#{alternate_on}` stays 0: the flag tells the renderer only while the option is on.
          return {
            ...screen,
            ...(/^\d+$/.test(height ?? '') && { height: Number(height) }),
            ...(allowed === '1' &&
              (alternate === '0' || alternate === '1') && { alternate: alternate === '1' }),
            // Where the focused input's caret is: a box cut off by a short pane is typed into only
            // with it right there (see `cut` in composer/types.ts).
            ...(/^\d+$/.test(x ?? '') &&
              /^\d+$/.test(y ?? '') && { cursor: { x: Number(x), y: Number(y) } }),
          };
        } catch {
          return null;
        }
      },
      keys: (keys) => tmux(['send-keys', '-t', host.pane, ...keys]),
      dialog: (keys) => tmux(['send-keys', '-t', host.pane, ...keys]),
      async paste(text, delivering) {
        const buffer = `agent-office-${randomUUID()}`;
        // stdin, not argv: tmux treats a trailing `;` in an argument as a command separator.
        await tmux(['load-buffer', '-b', buffer, '-'], { input: text });
        delivering();
        try {
          // Bracketed paste keeps line breaks inside the prompt instead of submitting early.
          await tmux(['paste-buffer', '-p', '-d', '-b', buffer, '-t', host.pane]);
        } catch (error) {
          await tmux(['delete-buffer', '-b', buffer]).catch(() => '');
          throw error;
        }
      },
      enter: () => tmux(['send-keys', '-t', host.pane, 'Enter']),
    };
  },
  orca: (host, deps) => ({
    styled: STYLED.orca,
    async read() {
      try {
        const out = await deps.run(
          deps.bin('orca'),
          ['terminal', 'read', `--terminal=${host.handle}`, '--screen', '--limit=200', '--json'],
          { env: localOrcaEnv() },
        );
        const terminal = JSON.parse(out)?.result?.terminal;
        // Without a rendered screen Orca falls back to past output, which is not what is shown now.
        if (terminal?.source !== 'screen' || !Array.isArray(terminal.tail)) return null;
        const text = terminal.tail.filter((line: unknown) => typeof line === 'string').join('\n');
        // Orca 1.4.216 reports the composer's text apart (`draft`) and leaves only the marker on
        // screen; an older Orca draws it in the screen as tmux does.
        return typeof terminal.draft === 'string' ? { text, composer: terminal.draft } : { text };
      } catch {
        return null;
      }
    },
    keys: (keys) => orcaSend(host, [`--text=${keys.map((key) => KEY_BYTES[key]).join('')}`], deps),
    async dialog(keys) {
      // Enter goes as Orca's own submit key, as for a follow-up.
      const text = keys.filter((key) => key !== 'Enter');
      if (text.length)
        await orcaSend(host, [`--text=${text.map((key) => PROMPT_BYTES[key]).join('')}`], deps);
      if (keys.includes('Enter')) await orcaSend(host, ['--enter'], deps);
    },
    paste(text, delivering) {
      // Orca writes the bytes as they are: bracketed paste keeps tabs and line breaks as text.
      // cleanInput removed every ESC, so the text itself can never close the paste early.
      delivering();
      return orcaSend(host, [`--text=\x1b[200~${text}\x1b[201~`], deps);
    },
    enter: () => orcaSend(host, ['--enter'], deps),
  }),
  builtin: (host, deps) => {
    // Not written: no daemon to reach, or its connection closed before the bytes went out.
    const write = async (data: string) => {
      try {
        if (!deps.builtin) throw new Error('no built-in terminal here');
        await deps.builtin.write(host.session, data);
      } catch {
        throw new Undelivered(m().desktop.terminal.builtinUnreachable);
      }
    };
    return {
      styled: STYLED.builtin,
      async read() {
        try {
          return deps.builtin ? builtinScreen(await deps.builtin.screen(host.session)) : null;
        } catch {
          return null;
        }
      },
      keys: (keys) => write(keys.map((key) => KEY_BYTES[key]).join('')),
      dialog: (keys) => write(keys.map((key) => PROMPT_BYTES[key]).join('')),
      paste(text, delivering) {
        // As for Orca: the program turned bracketed paste on, and cleanInput removed every ESC.
        delivering();
        return write(`\x1b[200~${text}\x1b[201~`);
      },
      enter: () => write('\r'),
    };
  },
};

/** One host's reads and keys (`HOST_IO`). */
const hostIO = (host: TerminalHost, deps: TerminalDeps): HostIO =>
  (HOST_IO[host.kind] as (host: TerminalHost, deps: TerminalDeps) => HostIO)(host, deps);

/**
 * A built-in terminal's screen read (`ScreenRead`) as an adapter reads any screen: its rows, and
 * per character whether it is drawn faint. Every row is reported, blank ones too, as tmux does.
 */
export function builtinScreen(read: ScreenRead): Screen {
  const faint = read.lines.map((line, row) => {
    const flags = new Array<boolean>(line.length).fill(false);
    for (const [start, end] of read.faint[row] ?? [])
      for (let i = Math.max(0, start); i < Math.min(end, line.length); i++) flags[i] = true;
    return flags;
  });
  return {
    text: read.lines.join('\n'),
    faint,
    height: read.rows,
    alternate: read.alternate,
    cursor: read.cursor,
  };
}

/** The rendered screen, or `null` when it cannot be read (see `HOST_IO`). */
const readScreen = (host: TerminalHost, deps: TerminalDeps) => hostIO(host, deps).read();

/** The bytes a key sends: what tmux `send-keys` writes for the same names. */
const KEY_BYTES: Record<ComposerKey, string> = {
  'C-k': '\x0b',
  'C-u': '\x15',
  l: 'l',
  BSpace: '\x7f',
  Right: '\x1b[C',
};

/** The terminal host as a composer adapter sees it: read the screen, press keys, wait. */
export function composerHost(host: TerminalHost, deps: TerminalDeps): ComposerHost {
  const io = hostIO(host, deps);
  return {
    styled: io.styled,
    read: () => io.read(),
    wait: deps.wait,
    async press(keys) {
      if (!keys.length) return;
      await io.keys(keys);
    },
    submit: async () => {
      await io.enter();
    },
  };
}

/** Dialog keys: tmux key names, and the bytes the same keys send for Orca. */
const PROMPT_BYTES: Record<PromptKey, string> = {
  Up: '\x1b[A',
  Down: '\x1b[B',
  Left: '\x1b[D',
  Right: '\x1b[C',
  Enter: '\r',
  Space: ' ',
};

/** The terminal host as a prompt adapter sees it: read the screen, press dialog keys, type. */
export function promptHost(host: TerminalHost, deps: TerminalDeps): PromptHost {
  const io = hostIO(host, deps);
  return {
    kind: host.kind,
    read: () => io.read(),
    wait: deps.wait,
    type: (text) => typeText(host, text, deps),
    async press(keys) {
      if (!keys.length) return;
      await io.dialog(keys);
    },
  };
}

async function orcaSend(host: { handle: string }, input: string[], deps: TerminalDeps) {
  let out: string;
  try {
    // `--flag=value` is the only form Orca reads for a value that starts with `--`.
    out = await deps.run(
      deps.bin('orca'),
      ['terminal', 'send', `--terminal=${host.handle}`, ...input, '--json'],
      { timeout: 20000, env: localOrcaEnv() },
    );
  } catch (error) {
    out = (error as { stdout?: string }).stdout ?? '';
    if (!/"accepted"\s*:\s*false/.test(out)) throw error;
  }
  const send = JSON.parse(out)?.result?.send;
  if (send?.accepted !== true) {
    const reason = typeof send?.refusedReason === 'string' ? ` (${send.refusedReason})` : '';
    const message = m().desktop.terminal.orcaRefused(reason);
    // Only an explicit refusal says the bytes never reached the terminal.
    throw send?.accepted === false ? new Undelivered(message) : new TerminalInputError(message);
  }
}

/**
 * Nothing it was given reached the terminal: Orca answered `accepted: false`, or the built-in
 * terminal could not be reached at all.
 */
class Undelivered extends TerminalInputError {}

/**
 * Puts the text in the prompt without submitting it. Line breaks stay inside the prompt.
 * `delivering` runs right before the text may reach the pane (nothing before it can).
 */
async function typeText(
  host: TerminalHost,
  text: string,
  deps: TerminalDeps,
  delivering: () => void = () => {},
) {
  await hostIO(host, deps).paste(text, delivering);
}

const pressEnter = (host: TerminalHost, deps: TerminalDeps) => hostIO(host, deps).enter();

export interface TerminalSendOptions {
  /** Recheck optional network authority immediately before typing and submitting. */
  beforeSend?: () => void | Promise<void>;
  /**
   * The composer text the person agreed to clear (exactly what `needs-confirm` showed). It is
   * cleared only while the composer still holds that text; otherwise they are asked again.
   */
  replaceDraft?: string;
  /** Explicit confirmation that hidden content may be lost. */
  allowPartialDraft?: boolean;
  /**
   * `replaceDraft` is the box's rows as drawn (`rows`, indents kept), taken into the card to
   * edit: replaced only while the box still draws exactly that. Any other difference — even in
   * spaces, line breaks or indents, which the drawn-shape comparison ignores — is asked about.
   */
  exactDraft?: boolean;
  /** Puts the composer's text on the clipboard before it is cleared. Without it nothing is. */
  backup?: (text: string) => void | Promise<void>;
  /** What the clipboard holds now: an earlier backup counts only while it is still there. */
  clipboardText?: () => string | Promise<string>;
  /** The agent whose composer this is. */
  composer?: ComposerAdapter;
  /**
   * Absolute paths of images to attach (files main saved itself, never paths from a renderer).
   * Pasted first, as one paste, and checked as attached before the text goes in.
   */
  images?: readonly string[];
}

/** An image path is pasted as is: absolute, one line, no control characters. */
const pastablePath = (file: string) =>
  path.isAbsolute(file) && !/[\u0000-\u001f\u007f-\u009f]/.test(file) && !/ \//.test(file);
/** Claude Code reads and resizes a pasted image before showing it: up to ~3 s here. */
const IMAGE_TRIES = 20;
/** Looks (150 ms apart) a send gives the message submitted just before it to leave the box. */
const SETTLE_TRIES = 20;

/**
 * Types the text, then submits it only while Claude's own prompt holds exactly that. Enter is
 * the risk: on a permission prompt it picks the default choice (pasted text alone is ignored
 * there, measured on 2.1.296), and mid-turn such prompts come and go. So the record and then
 * the screen are checked as late as possible; one CLI call (~0.1s) and Claude's next frame are
 * left between the last look and Enter, and a prompt that opens right after is reported.
 *
 * Text already in the composer is never added to: a draft (or, on a plain screen, text that may
 * be a draft) comes back as `needs-confirm`. Sent again with `replaceDraft`, that text goes to
 * the clipboard, the adapter clears the composer and verifies it is empty, and only then is the
 * new text typed and checked as above.
 */
export function sendToTerminal(
  live: LiveTerminal,
  input: unknown,
  deps = defaultTerminalDeps(),
  options: TerminalSendOptions = {},
): Promise<SendResult> {
  return oneAtATime(live.process.sessionId, deps, (waited) =>
    deliver(live, input, deps, waited, options),
  );
}

/**
 * One action on a session's box at a time (a send, submitting its text as it is): two surfaces
 * acting at once would type into each other. `waited`: another one ran first. A preview read
 * while one runs says so instead of showing the text being typed, and the next one reads afresh.
 */
function oneAtATime<T>(
  key: string,
  deps: TerminalDeps,
  act: (waited: boolean) => Promise<T>,
): Promise<T> {
  const before = sending.get(key);
  const turn = (before ?? Promise.resolve()).catch(() => undefined).then(() => act(!!before));
  sending.set(key, turn);
  const done = () => {
    if (sending.get(key) === turn) sending.delete(key);
    forget(deps, previewKey(key));
  };
  turn.then(done, done);
  return turn;
}

const sending = new Map<string, Promise<unknown>>();

/**
 * What clearing put on the clipboard, per session, until a send goes through: a clearing that
 * was interrupted (someone typing, the prompt closing) and is confirmed again only ever adds to
 * it. Short-lived, in memory only, kept with the deps (one shared instance in the app).
 */
const BACKUP_TTL = 10 * 60_000;
type Memory = WeakMap<TerminalDeps, Map<string, { text: string; at: number }>>;
const backupsOf: Memory = new WeakMap();
/**
 * What this app typed into the composer and did not submit (its check failed, the state
 * changed), per session. That text is the person's own reply, not a draft of theirs: found again
 * exactly as typed by the very next look, it is not shown as a draft, and a retry of the same
 * text takes it back without asking or touching the clipboard. Any look that does not find it
 * exactly ends the claim (`claimOwn`).
 */
const typedOf: Memory = new WeakMap();
const backupMemory = (deps: TerminalDeps) => shortMemory(backupsOf, deps);
const typedMemory = (deps: TerminalDeps) => shortMemory(typedOf, deps);
/**
 * How long, after Enter, the box may still draw what a send just submitted: the agent takes it
 * on its next frame or so, but the card reads the box the moment the send returns.
 */
export const SUBMIT_SETTLE = 3000;
/**
 * What a send just submitted (Enter pressed), per session, for `SUBMIT_SETTLE`: until the agent
 * takes it, the box still draws it, and that is the app's own message on its way, never the
 * person's draft. The first look that finds the box without text ends the claim (`settling`);
 * text still there once the moment is over is read like any other.
 */
const submittedOf: Memory = new WeakMap();
const submittedMemory = (deps: TerminalDeps) => shortMemory(submittedOf, deps, SUBMIT_SETTLE);
function shortMemory(store: Memory, deps: TerminalDeps, ttl = BACKUP_TTL) {
  let memory = store.get(deps);
  if (!memory) store.set(deps, (memory = new Map()));
  return {
    held(key: string): string | undefined {
      const held = memory.get(key);
      if (held && Date.now() - held.at < ttl) return held.text;
      memory.delete(key);
      return undefined;
    },
    keep: (key: string, text: string) => memory.set(key, { text, at: Date.now() }),
    drop: (key: string) => memory.delete(key),
  };
}

async function deliver(
  live: LiveTerminal,
  input: unknown,
  deps: TerminalDeps,
  waited: boolean,
  options: TerminalSendOptions,
): Promise<SendResult> {
  const images = options.images ?? [];
  const text = cleanInput(input, { allowEmpty: images.length > 0 });
  const t = m().desktop.terminal;
  /** The same process, still on this session, open to input and in front of its terminal. */
  const current = () => stillLive(live, deps);
  // A leading `!` turns Claude's prompt into shell mode: the text would run as a command.
  if (text.startsWith('!')) throw new TerminalInputError(t.shellPrefix);
  // A send that waited its turn looks again: the one before may have ended or replaced the
  // session (`/clear`).
  if (waited && !(await current())) throw new TerminalInputError(t.stateChanged);
  if (!acceptsInput(live.process.status)) throw new TerminalInputError(t.notReady);
  if (!(await ownsTerminal(screenPid(live), deps))) throw new TerminalInputError(t.notOwner);
  // A background session's window may have switched to another job meanwhile.
  if (live.window && !(await current())) throw new TerminalInputError(t.stateChanged);
  const { host } = live;
  const key = live.process.sessionId;
  const memory = backupMemory(deps);
  const typed = typedMemory(deps);
  const where = hostWhere(host);
  const composer = options.composer ?? claudeCodeComposer;
  /**
   * Placeholder ids on every screen read before the text goes in, up to the read that found the
   * box empty: Claude Code collapses a long paste into `[Pasted text #N +K lines]`, and only an
   * id new since then can be that paste's (`collapsedPaste`). With no screen read, none counts.
   */
  const seen = new Set<number>();
  let looked = false;
  const terminalIo = composerHost(host, deps);
  const io: ComposerHost = {
    ...terminalIo,
    read: async () => {
      const screen = await terminalIo.read();
      if (screen) {
        looked = true;
        for (const id of placeholderIds(screen)) seen.add(id);
      }
      return screen;
    },
  };
  const can = composer.capabilities(io);
  // Typing into a terminal is only for agents whose composer can be read first.
  if (can.delivery !== 'terminal' || !can.canInspect)
    throw new TerminalInputError(t.unsupportedAgent(composer.agent));
  // An agent that takes only some text (Antigravity: one line) refuses the rest before typing.
  if (composer.accepts && !composer.accepts(text))
    throw new TerminalInputError(t.textUnsupported(composer.agent));
  // Images only where the agent attaches a pasted path itself, and only paths it splits right.
  if (images.length && (can.images !== 'attach' || !images.every(pastablePath)))
    throw new TerminalInputError(t.imagesUnsupported);
  let first = await composer.inspect(io);
  // The message the send before this one submitted, not taken in yet: given its moment to go,
  // never asked about as a draft. Still there after it, it is read like any text.
  for (let tries = 0; tries < SETTLE_TRIES && settling(deps, key, first); tries++) {
    await deps.wait(150);
    first = await composer.inspect(io);
  }
  const state = first;
  // The reply an earlier send typed and could not submit, still shown exactly as typed.
  const reply = claimOwn(typed, key, state);
  if (state.kind === 'unreadable') throw new TerminalInputError(t.unreadable(hostName(host)));
  if (state.kind === 'cut') {
    // A pane too short for the whole box: below its one row, the rest of the box, its footer and
    // any list are out of sight. Only a short line that opens nothing there (the adapter's
    // `typesIntoCut`) goes in, with no images, and only at rest: mid-turn a footer out of sight
    // may say Enter does something else. Enter then waits for exactly that line on that row.
    if (images.length || live.process.status !== 'idle' || !composer.typesIntoCut?.(state, text))
      throw new TerminalInputError(t.promptCut);
    return submit(false, true, true);
  }
  if (!holdsText(state)) {
    if (!readyToType(state)) throw new TerminalInputError(t.notReady);
    return submit(false);
  }
  // Taken back without asking or saving only for a retry of the very same text: what goes in
  // is exactly what is deleted, so nothing is lost even if the person typed those words.
  const own = can.canClear && reply !== undefined && reply === text;
  // Never mixed into a draft, or into text a failed send left behind.
  if (!can.canClear || (!options.backup && !own)) throw new TerminalInputError(t.draft);
  // What an earlier, interrupted clearing of this session put on the clipboard — only while the
  // clipboard still holds it (the person may have copied something else since).
  let base = memory.held(key);
  if (base !== undefined && options.clipboardText) {
    const now = await Promise.resolve(options.clipboardText()).catch(() => undefined);
    if (now !== base) {
      memory.drop(key);
      base = undefined;
    }
  }
  let saved = false;
  // A draft the adapter told from a suggestion (a paste placeholder) is never called one.
  const ask = (
    draft: string,
    whole: boolean,
    changed = false,
    maybeSuggestion = !can.canDetectSuggestion,
  ): SendResult => ({
    status: 'needs-confirm',
    draft,
    agent: composer.agent,
    ...(maybeSuggestion && { maybeSuggestion: true }),
    ...(changed && { changed: true }),
    ...((saved || base !== undefined) && { clipboard: true }),
    // A partial preview needs explicit acceptance of hidden-content loss.
    ...(!whole && { partial: true }),
  });
  const confirmed = options.replaceDraft;
  if (!own) {
    const suggestion = state.kind === 'unknown' && !can.canDetectSuggestion;
    if (confirmed === undefined) return ask(state.text, state.whole, false, suggestion);
    if (drawn(confirmed) !== drawn(state.text))
      return ask(state.text, state.whole, true, suggestion);
    // Taken into the card to edit: exactly those rows, or the person is asked.
    if (options.exactDraft && (state.rows ?? state.text) !== confirmed)
      return ask(state.text, state.whole, true, suggestion);
    if (!state.whole && !options.allowPartialDraft)
      return ask(state.text, false, false, suggestion);
  }
  const backup = options.backup;
  try {
    const result = await composer.clear(
      io,
      state,
      async (text) => {
        // The app's own reply is not the person's draft: the clipboard keeps what it holds. Only
        // the reply itself: text seen beside it while clearing (someone typing, on Orca maybe
        // the suggestion) is saved like any draft, without the reply ahead of it — and with no
        // backup to save it to, the clearing stops there.
        let kept = text;
        if (own && reply !== undefined) {
          if (sameWrapped(text, reply, state.width)) return;
          if (!backup) throw new TerminalInputError(t.draft);
          if (text.startsWith(`${state.text}\n`)) kept = text.slice(state.text.length + 1);
        }
        if (!backup) return;
        // Never less than the earlier clearing saved; never more than that and this draft.
        const merged = mergeBackup(base, kept);
        try {
          await backup(merged);
        } catch {
          // A later copy (of text that showed up once the draft was gone) says what happened.
          throw new TerminalInputError(saved ? t.backupFailedLater : t.backupFailed);
        }
        memory.keep(key, merged);
        saved = true;
      },
      // Before every key: the same Claude, open to input and in front of its terminal.
      async () => !!(await current()),
      { allowPartial: options.allowPartialDraft === true },
    );
    if (own && result.status !== 'failed') typed.drop(key);
    // Text that was out of sight was never shown, so it is asked about as a partial draft.
    if (result.status === 'changed')
      return result.hidden ? ask(result.text, false) : ask(result.text, result.whole, true);
    if (result.status === 'failed')
      throw new TerminalInputError(
        result.partial
          ? t.notWhole
          : result.lost
            ? t.clearStopped
            : result.state.kind === 'cut'
              ? t.promptCut
              : result.state.kind === 'unknown'
                ? t.clearFailedSuggestion(composer.agent)
                : t.clearFailed(composer.agent),
      );
    // Typing replaces a suggestion. One only inferred (a plain screen) proves less: then the
    // prompt must hold exactly the text or its own placeholder alone, never the end of it.
    const inferred = result.state.kind === 'suggestion' && !!result.state.inferred;
    return await submit(true, inferred || !state.whole);
  } catch (error) {
    // A partial clearing can back up only readable fragments.
    const backupNotice = state.whole ? t.clipboardKept : t.partialClipboardKept;
    // Once something went to the clipboard, every failure says so (a failed copy says its own).
    if (!saved) throw error;
    const reason =
      error instanceof TerminalInputError ? error.message : t.unconfirmed(hostName(host));
    throw new TerminalInputError(
      reason === t.backupFailed || reason === t.backupFailedLater || reason.includes(backupNotice)
        ? reason
        : `${reason} ${backupNotice}`,
    );
  }

  /**
   * Types the text and presses Enter once the prompt holds it: exactly, or (the prompt being
   * verified empty) as the one placeholder its own paste collapsed into (a new id, its line
   * count, nothing else: `collapsedPaste`) or the end of a long text. `strict` after a clearing
   * that could only infer the box was empty: no end of a text, which may sit next to what the
   * keys could not reach; the placeholder alone in the box still counts. `cut`: typed into a box
   * cut off by a short pane: exactly the text on its one row (`cutPromptHolds`), or on a box
   * shown whole again, and still at rest right before Enter.
   */
  async function submit(cleared: boolean, strict = false, cut = false): Promise<SendResult> {
    await options.beforeSend?.();
    if (images.length) await attachImages();
    else {
      // Remembered once it may reach the pane: whatever happens next, the text may be in the
      // composer. A failure before that (tmux `load-buffer`) typed nothing, so nothing is the
      // app's: the same words typed by the person later are their draft.
      try {
        await typeText(host, text, deps, () => typed.keep(key, text));
      } catch (error) {
        // Orca refused the paste outright (or the built-in terminal was not reached): none of it
        // is in the composer. Any other failure (a timeout, no answer) may have delivered it, so
        // it stays the app's.
        if (error instanceof Undelivered) typed.drop(key);
        throw error;
      }
    }
    // Copied: reads after the paste must not add its own id.
    const before = looked ? new Set(seen) : undefined;
    const holds = async () => {
      // An agent with its own box rules checks its box; Claude Code's rules otherwise.
      if (composer.holds) return composer.holds(await readScreen(host, deps), text);
      const screen = (await readScreen(host, deps)) ?? '';
      if (cut) return cutPromptHolds(screen, text) || promptHolds(screen, text, true);
      return images.length
        ? promptHoldsImages(screen, text, images, strict, before)
        : promptHolds(screen, text, strict, before);
    };
    // The prompt may take a moment to draw the text.
    let shown = false;
    for (let tries = 0; !shown && tries < 3; tries++) {
      await deps.wait(150);
      shown = await holds();
    }
    if (!shown) throw new TerminalInputError(cleared ? t.notVerified : t.stateChanged);
    // The record and the foreground last, right before Enter: a pause (ctrl+z) during the
    // retries leaves Claude's last frame on screen over a shell.
    const again = await current();
    if (!again || (cut && again.status !== 'idle')) throw new TerminalInputError(t.stateChanged);
    // And the screen once more: a dialog may have opened during those checks.
    if (!(await holds())) throw new TerminalInputError(t.stateChanged);
    try {
      await options.beforeSend?.();
      await pressEnter(host, deps);
    } catch (error) {
      // The text is in the prompt: a blind resend would type it twice.
      if (error instanceof TerminalInputError) throw new TerminalInputError(t.notSubmitted(where));
      throw error;
    }
    memory.drop(key);
    typed.drop(key);
    // Until the agent takes it, the box still draws the message: not a draft (`settling`).
    submittedMemory(deps).keep(key, text);
    const sent = (message: string): SendResult => ({
      status: 'sent',
      message,
      // The cleared text is on the clipboard (blank lines are not copied).
      ...(cleared &&
        saved && {
          cleared: true,
          ...(holdsText(state) && !state.whole && { partialBackup: true }),
        }),
    });
    const after = await findClaudeProcess(live.process.sessionId, deps, true).catch(() => null);
    if (after?.status === 'waiting') return sent(t.sentThenPrompt(where));
    if (again.status === 'busy') return sent(t.queued(where));
    return sent(sentTo(host));
  }

  /**
   * The images first: their paths as one paste, which Claude Code turns into `[Image #N]` (it
   * splits a paste at spaces before `/`). Only once the prompt holds exactly those, and nothing
   * else, does the text go in, as its own paste. What a send with images leaves behind is never
   * claimed as the app's own reply: the prompt shows placeholders, not the typed text, so a
   * retry asks about it like any draft. The images' own ids join those seen before the text's
   * paste (see `submit`).
   */
  async function attachImages() {
    typed.drop(key);
    await typeText(host, images.join(' '), deps);
    let attached: ReturnType<typeof readImages> = null;
    for (let tries = 0; attached?.rest !== '' && tries < IMAGE_TRIES; tries++) {
      await deps.wait(150);
      const screen = await io.read();
      const shown = screen ? readPrompt(screen) : null;
      attached = shown === null ? null : readImages(shown, images);
    }
    if (attached?.rest !== '') throw new TerminalInputError(t.imagesNotShown);
    // A path Claude left as text would run into the text: a space between (checked on Enter).
    if (text) await typeText(host, attached.lastPath ? ` ${text}` : text, deps);
  }
}
