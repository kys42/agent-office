import path from 'node:path';
import { m } from '../../src/shared/i18n/index.js';
import type { RunOptions } from '../../server/adapters/claude-live.js';
import {
  OrcaLaunch,
  shellCommand,
  shellQuote,
  type OrcaLaunchSession,
  type OrcaPlan,
} from '../orca-launch.js';
import { randomBytes } from 'node:crypto';
import { shellEnv } from '../mini-shell.js';
import { builtinSupported, type BuiltinTerminals } from '../term-builtin.js';
import { TermHostError } from '../term-host/client.js';
import { TERM_HOST_PROTOCOL, type SessionSpec } from '../term-host/protocol.js';
import { openInTerminalApp, shellQuote as posixQuote, TERM_SESSION_ENV } from '../terminal-host.js';
import { TmuxResume, type SavedSession, type TmuxInspection } from '../tmux-resume.js';
import { agentLauncher, agentWords } from './agents.js';
import type { LaunchDestination, LaunchTarget } from './core.js';
import type { StartContext } from './pipeline.js';

/**
 * The launch destinations (#318). Each turns a `LaunchTarget` into its own terms and leaves the
 * order of things (confirmation, duplicates, queue, pending) to the pipeline:
 * - `tmux`: the app's dedicated tmux server (desktop/tmux-resume.ts); a new conversation or a
 *   fork takes a named slot, reused while it runs.
 * - `orca`: a new Orca tab (desktop/orca-launch.ts); `uncertain` when Orca did not confirm it.
 * - `terminalApp`: a new macOS Terminal window running the command (nothing to adopt: its
 *   process is found like any terminal's).
 * - `copy`: the command on the clipboard; nothing starts, so nothing is confirmed or pending.
 * - `builtin` (#401): a session of the app's own terminal host, its program started directly
 *   (argv, no shell); offered only while its experimental setting is on.
 */

/** tmux's own terms: the session a summon, fork or resume runs in. */
export function tmuxSession(t: LaunchTarget): SavedSession {
  const provider = t.provider as SavedSession['provider'];
  const base = { provider, cwd: t.cwd, skipPermissions: t.skipPermissions };
  if (t.kind === 'resume') return { ...base, nativeId: t.nativeId ?? '' };
  return {
    ...base,
    nativeId: t.kind === 'fork' ? (t.nativeId ?? '') : 'new',
    ...(t.kind === 'fork' ? { fork: true } : { fresh: true }),
    agentName: t.name,
    initialMessage: t.initialMessage?.trim() ? t.initialMessage : undefined,
    sessionId: t.sessionId,
  };
}

/** Orca's terms: the tab's command, folder and title (the colleague's name or the title). */
export function orcaSession(t: LaunchTarget): OrcaLaunchSession {
  return {
    provider: t.provider,
    nativeId: t.kind === 'new' ? 'new' : (t.nativeId ?? ''),
    cwd: t.cwd,
    title: t.title ?? '',
    alias: t.name ?? '',
    skipPermissions: t.skipPermissions,
    ...(t.kind === 'new' && { fresh: true }),
    ...(t.kind === 'fork' && { fork: true }),
    ...(t.kind !== 'resume' && {
      sessionId: t.sessionId,
      initialMessage: t.initialMessage?.trim() ? t.initialMessage : undefined,
    }),
    background: t.background,
    executable: t.executable,
  };
}

export function tmuxDestination(tmux: TmuxResume): LaunchDestination {
  return {
    id: 'tmux',
    launches: true,
    place: 'tmux',
    supports: (platform) => platform === 'darwin' || platform === 'linux',
    // Its session opens in Terminal through AppleScript (`TmuxResume.open`).
    opens: (platform) => platform === 'darwin',
    async probe(t) {
      const probe = await tmux.probe(tmuxSession(t));
      return probe.running ? { ...probe, message: m().launch.tmuxRunning } : probe;
    },
    async start(t, context) {
      const started = await tmux.launch(tmuxSession(t), context as StartContext<TmuxInspection>);
      return started.state === 'launched'
        ? { ...started, message: m().launch.tmuxLaunched, command: started.detail?.command }
        : started;
    },
  };
}

export function orcaDestination(orca: OrcaLaunch): LaunchDestination {
  return {
    id: 'orca',
    launches: true,
    place: 'orca',
    reserves: true,
    // Orca is a macOS app; `open` switches to a resume's own tab.
    supports: (platform) => platform === 'darwin',
    opens: (platform) => platform === 'darwin',
    probe: (t, fresh) => orca.probe(orcaSession(t), fresh),
    async start(t, context) {
      const started = await orca.create(orcaSession(t), context as StartContext<OrcaPlan>);
      // A new conversation is a new agent in its tab, not "this conversation".
      return started.state === 'launched' && t.kind !== 'resume'
        ? { ...started, message: m().tmux.summonOrcaLaunched }
        : started;
    },
  };
}

/** What Terminal.app and a copied command need: the agent CLI and the folder. */
export interface ShellDestinationDeps {
  platform: string;
  run: (file: string, args: string[], options?: RunOptions) => Promise<string>;
  directory: (cwd: string) => Promise<boolean>;
  /** The agent CLI's absolute path (throws when not found: the shell's PATH then decides). */
  binary?: (name: string) => Promise<string>;
  /** Agent Office's environment: the agent home it reads conversations from. */
  env?: NodeJS.ProcessEnv;
  /** Puts the text on the clipboard. */
  copy?: (text: string) => void;
}

/**
 * The command a person's shell runs for this launch: into the folder, then the agent, with the
 * same words as an Orca tab (`shellCommand`). `executable`: the resolved CLI, else its name.
 */
export function folderCommand(t: LaunchTarget, env: NodeJS.ProcessEnv, executable?: string) {
  return `cd ${shellQuote(t.cwd)} && ${shellCommand({ ...orcaSession(t), executable }, env)}`;
}

async function plan(t: LaunchTarget, deps: ShellDestinationDeps, resolve: boolean) {
  let executable = t.executable;
  if (!executable && resolve && deps.binary)
    executable = await deps.binary(t.provider).catch(() => undefined);
  const command = folderCommand(
    t,
    deps.env ?? process.env,
    executable && path.isAbsolute(executable) ? executable : undefined,
  );
  if (!(await deps.directory(t.cwd))) throw new Error(m().tmux.folderMissing);
  return command;
}

/**
 * What a failed `osascript … do script` call says about the command. Only a failure that
 * happened before Terminal could take it is a refusal: osascript could not start (`spawn`
 * error), macOS did not let us control Terminal (-1743, -1744: Automation not allowed), or no
 * Terminal app answered (-10814 not found, -600 not running). Anything else, our time limit
 * above all, may come after Terminal already opened the window and typed the command: killing
 * osascript does not undo that, so it is `uncertain`, never a refusal to retry.
 */
export function terminalAppFailure(error: unknown): 'denied' | 'failed' | 'uncertain' {
  const e = error as { code?: unknown; killed?: unknown; signal?: unknown; message?: unknown };
  if (e?.killed === true || !!e?.signal || e?.code === 'ETIMEDOUT') return 'uncertain';
  if (typeof e?.code === 'string' && /^(ENOENT|EACCES|EPERM)$/.test(e.code)) return 'failed';
  const text = typeof e?.message === 'string' ? e.message : '';
  if (/\((-1743|-1744)\)/.test(text)) return 'denied';
  if (/\((-10814|-600)\)/.test(text)) return 'failed';
  return 'uncertain';
}

export function terminalAppDestination(deps: ShellDestinationDeps): LaunchDestination {
  return {
    id: 'terminalApp',
    launches: true,
    place: 'other',
    reserves: true,
    supports: (platform) => platform === 'darwin',
    async probe(t) {
      if (deps.platform !== 'darwin')
        return { available: false, reason: m().launch.terminalAppUnsupported };
      try {
        const command = await plan(t, deps, true);
        return { available: true, command, detail: command };
      } catch (error) {
        return { available: false, reason: (error as Error).message };
      }
    },
    async start(_t, context) {
      const command = context.probe.detail as string;
      context.authorized?.();
      try {
        await openInTerminalApp(deps.run, command);
      } catch (error) {
        const failure = terminalAppFailure(error);
        if (failure === 'denied') throw new Error(m().launch.terminalAppDenied);
        if (failure === 'failed') throw new Error(m().launch.terminalAppFailed);
        // Terminal may already be running it: held like an unconfirmed Orca tab, never retried.
        context.hold();
        return { state: 'uncertain', message: m().launch.terminalAppUncertain, command };
      }
      return { state: 'launched', message: m().launch.terminalAppLaunched, command };
    },
  };
}

export function copyDestination(deps: ShellDestinationDeps): LaunchDestination {
  return {
    id: 'copy',
    launches: false,
    // A POSIX shell command.
    supports: (platform) => platform !== 'win32',
    async probe(t) {
      // A POSIX shell command: Windows shells read its quoting otherwise.
      if (deps.platform === 'win32')
        return { available: false, reason: m().launch.copyUnsupported };
      try {
        // The person's own shell: the agent by name, as they would type it.
        const command = await plan(t, deps, false);
        return { available: true, command, detail: command };
      } catch (error) {
        return { available: false, reason: (error as Error).message };
      }
    },
    async start(_t, context) {
      const command = context.probe.detail as string;
      deps.copy?.(command);
      return { state: 'copied', message: m().launch.copied, command };
    },
  };
}

/** What the built-in terminal needs (#401). */
export interface BuiltinDestinationDeps {
  platform: string;
  /** The person's experimental setting (`preferences.builtinTerminal`). */
  enabled: () => boolean;
  terminals: Pick<BuiltinTerminals, 'create' | 'sessions'>;
  /** The agent CLI's absolute path (throws with the reason when not found). */
  binary: (name: string) => Promise<string>;
  /** The CLI's version, for the options it takes only here (`AgentLauncher.at`). */
  version?: (binary: string) => Promise<string | undefined>;
  directory: (cwd: string) => Promise<boolean>;
  /** Agent Office's environment: the agent home it reads conversations from. */
  env?: NodeJS.ProcessEnv;
  /** A new session's id (random when left out). */
  newId?: () => string;
  wait?: (ms: number) => Promise<void>;
  /**
   * A session just started for someone at this computer: its window opens (a first run may
   * stop at a prompt, such as trusting the folder, that only the screen shows).
   */
  opened?: (sessionId: string, target: LaunchTarget) => void;
  /**
   * Right before the session is created (#458): may hand the daemon over first (an earlier
   * install's daemon cannot read protected folders), or throw to cancel with the reason.
   * Answers a release, called once the session is created or failed (a handover waits for it),
   * and whether it waited (a dialog, a handover): the last launch checks then run again.
   */
  preflight?: (target: LaunchTarget) => Promise<{ release: () => void; waited: boolean } | void>;
  /**
   * Why a session that ended right after it started ended, in the person's words (its last
   * screen, classified; null when it cannot be told).
   */
  diagnose?: (sessionId: string) => Promise<string | null>;
  /** A session was created for this launch (its id), right after the daemon answered. */
  created?: (sessionId: string, target: LaunchTarget) => void;
}

/** What a built-in terminal launch starts: its session, and the command shown to confirm it. */
export interface BuiltinPlan {
  spec: SessionSpec & { id: string; env: Record<string, string> };
  command: string;
}

/** The terminal size a session starts at, as tmux's (a window attaching resizes it). */
const BUILTIN_SIZE = { cols: 200, rows: 50 };
/** History a session keeps: the conversation itself is read from the agent's own record. */
const BUILTIN_SCROLLBACK = 200;
/** How long after starting a session that ended counts as never started. */
const START_CHECK_MS = 600;

const newBuiltinId = () => `ao-${randomBytes(6).toString('hex')}`;

/**
 * The environment of a built-in terminal session: Agent Office's own, as for a terminal (no
 * inherited tmux or Orca terminal, a UTF-8 locale, xterm colours), the agent's folder first on
 * PATH as for tmux, the agent's home exactly as Agent Office reads it (an Orca tab's rule: set to
 * its value, or unset), and the session's own marker for the terminal lookup.
 */
export function builtinEnv(
  base: NodeJS.ProcessEnv,
  binary: string,
  provider: LaunchTarget['provider'],
  id: string,
): Record<string, string> {
  const env = shellEnv(base);
  env.PATH = [
    path.dirname(binary),
    '/opt/homebrew/bin',
    '/usr/local/bin',
    base.PATH ?? '/usr/bin:/bin',
  ].join(path.delimiter);
  delete env.ORCA_TERMINAL_HANDLE;
  delete env.ORCA_TAB_ID;
  const home = agentLauncher(provider).home;
  if (home) {
    const value = base[home];
    if (!value) delete env[home];
    else if (!path.isAbsolute(value)) throw new Error(m().tmux.unsupported);
  }
  env[TERM_SESSION_ENV] = id;
  env.AGENT_OFFICE_TERM_HOST = String(TERM_HOST_PROTOCOL);
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(env)) if (typeof value === 'string') out[key] = value;
  return out;
}

/**
 * The launch in the built-in terminal's terms: the agent and its words from the shared adapter
 * (with the options it takes only here), the first prompt after `--`, run directly in the folder.
 */
export function builtinPlan(
  t: LaunchTarget,
  binary: string,
  version: string | undefined,
  env: NodeJS.ProcessEnv,
  id: string,
): BuiltinPlan {
  const words = agentWords({ ...t, destination: 'builtin', version });
  const argv = [
    binary,
    ...words.args,
    ...(words.message !== undefined ? ['--', words.message] : []),
  ];
  return {
    spec: {
      id,
      argv,
      cwd: t.cwd,
      env: builtinEnv(env, binary, t.provider, id),
      ...BUILTIN_SIZE,
      scrollback: BUILTIN_SCROLLBACK,
    },
    command: argv.map(posixQuote).join(' '),
  };
}

export function builtinDestination(deps: BuiltinDestinationDeps): LaunchDestination {
  const offered = () => builtinSupported(deps.platform) && deps.enabled();
  return {
    id: 'builtin',
    launches: true,
    place: 'builtin',
    // Like a Terminal window: the session runs once it starts, the agent is seen a moment later.
    reserves: true,
    supports: builtinSupported,
    offered,
    async probe(t) {
      if (!builtinSupported(deps.platform))
        return { available: false, reason: m().launch.builtinUnsupported };
      if (!deps.enabled()) return { available: false, reason: m().launch.builtinOff };
      try {
        const binary =
          t.executable && path.isAbsolute(t.executable)
            ? t.executable
            : await deps.binary(t.provider);
        if (!(await deps.directory(t.cwd))) throw new Error(m().tmux.folderMissing);
        const version = await deps.version?.(binary).catch(() => undefined);
        const plan = builtinPlan(
          t,
          binary,
          version,
          deps.env ?? process.env,
          (deps.newId ?? newBuiltinId)(),
        );
        return { available: true, command: plan.command, detail: plan };
      } catch (error) {
        return { available: false, reason: (error as Error).message };
      }
    },
    async start(t, context) {
      const plan = context.probe.detail as BuiltinPlan;
      context.authorized?.();
      const pre = await deps.preflight?.(t);
      const release = pre ? pre.release : undefined;
      if (pre?.waited && context.recheck) {
        try {
          await context.recheck();
        } catch (error) {
          release?.();
          throw error;
        }
      }
      let id: string;
      try {
        id = (await deps.terminals.create(plan.spec)).id;
        // Which conversation runs in it, known right away (an ended session can resume it).
        deps.created?.(id, t);
      } catch (error) {
        release?.();
        // The request went out but the connection closed before the answer: it may have started.
        if (error instanceof TermHostError && error.code === 'closed') {
          context.hold();
          return {
            state: 'uncertain',
            message: m().launch.builtinUncertain,
            command: plan.command,
          };
        }
        throw new Error(m().launch.builtinFailed((error as Error).message));
      }
      release?.();
      // Gone right after starting: stopped at a prompt never finished (login, folder trust) or
      // failed. A look that fails proves nothing either way.
      await (deps.wait ?? ((ms) => new Promise((r) => setTimeout(r, ms))))(START_CHECK_MS);
      const now = await deps.terminals.sessions(true).catch(() => undefined);
      if (now !== undefined && !now?.sessions.some((s) => s.id === id)) {
        // What it printed says why (a folder it could not read, a program not found).
        const why = await deps.diagnose?.(id).catch(() => null);
        throw new Error(why || m().launch.builtinExited);
      }
      // A remote office's launch never brings anything to the front of this computer.
      if (!t.background) deps.opened?.(id, t);
      return {
        state: 'launched',
        message: m().launch.builtinLaunched,
        command: plan.command,
        session: id,
      };
    },
  };
}
