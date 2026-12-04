import { randomUUID } from 'node:crypto';
import { gte, valid } from 'semver';
import { m } from '../../src/shared/i18n/index.js';
import type { LaunchDestinationId, LaunchKind } from '../../src/shared/launch.js';
import type { Provider } from '../../src/shared/types.js';
import { antigravityReadOnly } from '../../src/shared/antigravity.js';

/**
 * How each agent is started, shared by every destination (tmux, Orca, Terminal.app, a copied
 * command): its arguments for a new, resumed or forked conversation, whether a new
 * conversation's id can be chosen up front, its permission-skipping flag and the variable that
 * names its home. Destinations only render these words (an argv for tmux, single-quoted shell
 * words for a tab); agent differences never leave this file.
 *
 * - Claude takes `--session-id <uuid>` for a new conversation, and with `--fork-session` for a
 *   fork too (the new branch's id; Claude's own daemon starts its forks the same way), so the
 *   office knows the conversation a launch started before Claude writes it.
 * - Codex picks its own thread id (`codex resume <id>`, `codex fork <id>`): a launched Codex is
 *   recognised later, once its live screen is verified (tmux `adopt`).
 * - An option an agent takes at one destination only (`at`) is still its own word: the
 *   destination names itself (and the CLI's version, when known) and never branches on agents.
 * - OpenClaw has no terminal CLI to launch: every launch is refused with a reason.
 * - Antigravity's `agy` takes `--conversation <id>` to resume and picks a new conversation's id
 *   itself (recognised later from its process, like Codex). Its first prompt goes in its own
 *   option (`--prompt-interactive`), not after `--`. Its app and IDE conversations are read
 *   only: every launch of one is refused (src/shared/antigravity.ts).
 */

/** What to start, in the agent's terms. */
export interface AgentLaunch {
  kind: LaunchKind;
  provider: Provider;
  /** resume: the conversation; fork: the one branched off. */
  nativeId?: string;
  /** new / fork: the id chosen up front where the agent takes one (`newSessionId`). */
  sessionId?: string;
  /** new / fork: the first prompt, sent once. A resume never sends one. */
  initialMessage?: string;
  /** The person's `tmuxSkipPermissions`. */
  skipPermissions?: boolean;
  /** Where it starts, for the options the agent takes only there (`AgentLauncher.at`). */
  destination?: LaunchDestinationId;
  /** The agent CLI's version where known; an option newer than it, or than nothing, is left out. */
  version?: string;
}

/** An option an agent takes at one destination only. */
export interface PlacedOption {
  words: string[];
  /**
   * The first CLI version that knows it. The agents refuse an option they do not know ("error:
   * unknown option") and never start, so a CLI older than this, or of unknown version, gets none.
   */
  since: string;
}

/** The agent's words after its executable: options, then the first prompt after `--`. */
export interface AgentWords {
  args: string[];
  /**
   * Passed after `--`, so a prompt starting with `-` is never read as an option; or, for an agent
   * with a `messageFlag`, as that option's value in the same word (`--flag=<prompt>`).
   */
  message?: string;
  /** The option the agent takes its first prompt in (`AgentLauncher.messageFlag`). */
  messageFlag?: string;
}

/**
 * The words that carry the first prompt, as every destination appends them: `-- <prompt>`, or
 * `<flag>=<prompt>` as one word for an agent that takes it in an option (a Go flag: the `=` form
 * keeps a prompt starting with `-` from being read as another option).
 */
export const messageArgv = (words: AgentWords): string[] =>
  words.message === undefined
    ? []
    : words.messageFlag
      ? [`${words.messageFlag}=${words.message}`]
      : ['--', words.message];

export interface AgentLauncher {
  /** Why this agent cannot start `kind` (of the conversation `nativeId`); '' when it can. */
  refusal(kind: LaunchKind, nativeId?: string): string;
  /** The executable's name, when it is not the agent's own name (`agy` for Antigravity). */
  bin?: string;
  /** The option the first prompt goes in, when not after `--` (`AgentWords.messageFlag`). */
  messageFlag?: string;
  /** The variable that points the agent at its conversations, when not its default home. */
  home?: 'CLAUDE_CONFIG_DIR' | 'CODEX_HOME';
  skipFlag?: string;
  /** Options taken only at these destinations (every other one starts without them). */
  at?: Partial<Record<LaunchDestinationId, PlacedOption[]>>;
  /** A new conversation's id, chosen before launch (only where the agent takes one). */
  newSessionId?(): string;
  /**
   * Whether this executable path is the agent's CLI itself (a session that runs it directly,
   * as the built-in terminal does): its name, a Windows `.exe`, an installer's versioned file.
   */
  isCli?(file: string): boolean;
  /**
   * What the agent prints when it ends to be started again (it updated itself): its last
   * screen matching one of these means 업데이트 후 다시 시작 필요 (#458).
   */
  restartAsked?: RegExp[];
  words(launch: AgentLaunch, flags: string[]): string[];
}

const baseName = (file: string) => file.split(/[\\/]/).pop() ?? '';

/** Whether `file` is this agent's own CLI (`AgentLauncher.isCli`); never for an unknown agent. */
export const agentRuns = (provider: string, file: string): boolean =>
  !!(AGENT_LAUNCH as Partial<Record<string, AgentLauncher>>)[provider]?.isCli?.(file);

/** Whether `file` is any known agent's own CLI (a wrapper's real binary, for one). */
export const anyAgentCli = (file: string): boolean =>
  Object.keys(AGENT_LAUNCH).some((provider) => agentRuns(provider, file));

/** The agent whose own CLI `file` is (null: none the office knows). */
export const agentOf = (file: string): Provider | null =>
  (Object.keys(AGENT_LAUNCH) as Provider[]).find((p) => agentRuns(p, file)) ?? null;

/**
 * Whether an ended agent asked to be started again (its last screen, `AgentLauncher.restartAsked`):
 * pure, per agent, never for a program the office does not know.
 */
export const agentAskedRestart = (provider: string | null, lines: readonly string[]): boolean => {
  const patterns = provider
    ? (AGENT_LAUNCH as Partial<Record<string, AgentLauncher>>)[provider]?.restartAsked
    : undefined;
  if (!patterns?.length) return false;
  // The last stretch only: an old notice far up the history is not why it ended.
  const tail = lines.slice(-12).join('\n');
  return patterns.some((re) => re.test(tail));
};

/** Whether a running agent was started without permission prompts (its own skip flag). */
export const agentSkips = (provider: string, argv: readonly string[]): boolean => {
  const flag = (AGENT_LAUNCH as Partial<Record<string, AgentLauncher>>)[provider]?.skipFlag;
  // Options only: a first prompt after `--` may hold the very words.
  const end = argv.indexOf('--');
  return !!flag && (end < 0 ? argv : argv.slice(0, end)).includes(flag);
};

/** A conversation id as the agents print them; anything else never reaches an argument. */
export const NATIVE_ID = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,199}$/;

const unsupported = () => m().launch.agentUnsupported;
export const AGENT_LAUNCH: Record<Provider, AgentLauncher> = {
  claude: {
    refusal: () => '',
    home: 'CLAUDE_CONFIG_DIR',
    skipFlag: '--dangerously-skip-permissions',
    // The app's own tmux holds one conversation per pane: agent-team teammates run inside it
    // rather than splitting its window, whatever the person's `teammateMode` says. Orca, Terminal
    // and a copied command keep that setting. The option is hidden from `--help`; Claude Code
    // 2.1.16 is the first to know it (2.1.15 refuses it as unknown and does not start).
    at: {
      tmux: [{ words: ['--teammate-mode', 'in-process'], since: '2.1.16' }],
      // The built-in terminal (#401) holds one conversation per session, like the app's tmux.
      builtin: [{ words: ['--teammate-mode', 'in-process'], since: '2.1.16' }],
    },
    newSessionId: () => randomUUID(),
    // Its updater: "Restart to update", "restart Claude Code to apply the update".
    restartAsked: [/\brestart to (update|apply)\b/i, /\brestart claude( code)? to (use|apply)\b/i],
    // `claude`, `claude.exe`, or the native installer's `…/claude/versions/<version>`.
    isCli: (file) =>
      /^claude(\.exe)?$/i.test(baseName(file)) ||
      /[\\/]claude[\\/]versions[\\/][^\\/]+$/.test(file),
    words: (l, flags) => {
      const id = l.sessionId ? ['--session-id', l.sessionId] : [];
      if (l.kind === 'resume') return [...flags, '--resume', l.nativeId!];
      if (l.kind === 'fork') return [...flags, ...id, '--fork-session', '--resume', l.nativeId!];
      return [...flags, ...id];
    },
  },
  codex: {
    refusal: () => '',
    home: 'CODEX_HOME',
    skipFlag: '--dangerously-bypass-approvals-and-sandbox',
    // Its self-update: "Update ran successfully! Please restart Codex."
    restartAsked: [/\bplease restart codex\b/i, /\brestart codex to (use|apply|finish)\b/i],
    // `codex`, `codex.exe`, or the npm package's platform binary (`codex-aarch64-apple-darwin`).
    isCli: (file) => /^codex(-[a-z0-9_]+(-[a-z0-9_]+)*)?(\.exe)?$/i.test(baseName(file)),
    // Codex takes the flags as options of its subcommand.
    words: (l, flags) =>
      l.kind === 'resume'
        ? ['resume', ...flags, l.nativeId!]
        : l.kind === 'fork'
          ? ['fork', ...flags, l.nativeId!]
          : flags,
  },
  openclaw: {
    refusal: (kind) => (kind === 'fork' ? m().launch.forkUnsupported : unsupported()),
    words: () => {
      throw new Error(unsupported());
    },
  },
  // Sources (MIT): Orca tui-agent-config.ts (`agy`, `--prompt-interactive`),
  // antigravity-permission-args.test.ts (`--dangerously-skip-permissions` is an agy option),
  // Agent Sessions AntigravityResumeCommandBuilder.swift (`--conversation <id>`); agentHUD
  // process.rs (the Homebrew cask runs `Caskroom/antigravity-cli/<version>/antigravity`).
  // Not measured here: agy was not installed when this was written.
  antigravity: {
    refusal: (kind, nativeId) =>
      nativeId !== undefined && kind !== 'new' && antigravityReadOnly(nativeId)
        ? m().launch.antigravityApp
        : kind === 'fork'
          ? m().launch.antigravityFork
          : '',
    bin: 'agy',
    skipFlag: '--dangerously-skip-permissions',
    messageFlag: '--prompt-interactive',
    isCli: (file) =>
      /^agy(\.exe)?$/i.test(baseName(file)) ||
      /[\\/]Caskroom[\\/]antigravity-cli[\\/][^\\/]+[\\/]antigravity$/.test(file),
    words: (l, flags) => (l.kind === 'resume' ? [...flags, '--conversation', l.nativeId!] : flags),
  },
};

/** Whether the office starts this agent in a terminal at all (a new conversation of it). */
export const launchable = (provider: string): provider is Provider =>
  Object.hasOwn(AGENT_LAUNCH, provider) && AGENT_LAUNCH[provider as Provider].refusal('new') === '';

/** The agent's executable name (`AgentLauncher.bin`, else the agent's own name). */
export const agentBin = (provider: Provider): string => agentLauncher(provider).bin ?? provider;

export const agentLauncher = (provider: Provider): AgentLauncher =>
  AGENT_LAUNCH[provider] ?? {
    refusal: unsupported,
    words: () => {
      throw new Error(unsupported());
    },
  };

/** Why the agent cannot start this launch ('' when it can): the agent, then its ids. */
export function agentRefusal(l: Pick<AgentLaunch, 'kind' | 'provider' | 'nativeId'>): string {
  const refusal = agentLauncher(l.provider).refusal(l.kind, l.nativeId);
  if (refusal) return refusal;
  if (l.kind !== 'new' && !NATIVE_ID.test(l.nativeId ?? '')) return m().launch.noConversation;
  return '';
}

/** A first prompt as the agents take it: no control characters but line breaks, 4,000 at most. */
export function validMessage(text: string | undefined): boolean {
  return (
    text === undefined ||
    (typeof text === 'string' &&
      text.length <= 4000 &&
      !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(text))
  );
}

/** The options `agent` takes at `destination` that a CLI of `version` knows (none when unknown). */
function placedWords(agent: AgentLauncher, destination?: LaunchDestinationId, version?: string) {
  const known = valid(version ?? '');
  const options = (destination && agent.at?.[destination]) || [];
  return options.filter((o) => known && gte(known, o.since)).flatMap((o) => o.words);
}

/** The agent's words for this launch. Throws (with the reason) what the agent cannot start. */
export function agentWords(l: AgentLaunch): AgentWords {
  const refusal = agentRefusal(l);
  if (refusal) throw new Error(refusal);
  if (l.sessionId !== undefined && !/^[0-9a-f-]{36}$/i.test(l.sessionId))
    throw new Error(m().tmux.unsupported);
  const agent = agentLauncher(l.provider);
  const flags = [
    ...(l.skipPermissions && agent.skipFlag ? [agent.skipFlag] : []),
    ...placedWords(agent, l.destination, l.version),
  ];
  const message = l.kind === 'resume' || !l.initialMessage?.trim() ? undefined : l.initialMessage;
  if (!validMessage(message)) throw new Error(m().tmux.invalidMessage);
  return {
    args: agent.words(l, flags),
    ...(message !== undefined && { message }),
    ...(message !== undefined && agent.messageFlag && { messageFlag: agent.messageFlag }),
  };
}

/** A new conversation's id chosen up front for this launch, when the agent takes one. */
export const chooseSessionId = (l: Pick<AgentLaunch, 'kind' | 'provider'>): string | undefined =>
  l.kind === 'resume' ? undefined : agentLauncher(l.provider).newSessionId?.();
