import { forget, remember } from '../server/adapters/claude-live.js';
import { agentRuns } from './launch/agents.js';
import {
  findHost,
  inspectProcess,
  type TerminalHost,
  type TerminalLookup,
} from './terminal-host.js';
import {
  defaultTerminalDeps,
  ownsTerminal,
  type LiveTerminal,
  type TerminalDeps,
} from './terminals.js';

/**
 * Where an Antigravity `agy` conversation runs (#464): the interactive `agy` process started
 * for it (`agy --conversation <id>`, as the office resumes it), in a terminal this app can
 * read and type into (tmux, Orca, the built-in terminal).
 *
 * agy writes no process record and no terminal title the office could read (none documented by
 * the readers in server/adapters/antigravity.ts), so the process's own arguments are the only
 * evidence of its conversation. That is weaker than Claude's records or Codex's title:
 * - a new conversation started without `--conversation` names none, and is never found here
 *   (it can still be resumed, which names it);
 * - should agy switch conversations inside its TUI, its arguments would still name the first.
 *   Whether it can is unmeasured; see the PR's 사용자 확인 필요.
 * So a conversation is found only when exactly one interactive agy names it, every agy process
 * could be read, and its screen is checked again (the composer) right before anything is typed.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Options after which an agy process is not interactive (agentHUD process.rs, MIT). */
const HEADLESS = new Set(['-p', '--print', '--prompt', '--input-format', '--headless', 'agentapi']);

/** What an agy command line says about its conversation. */
export type AgyArgs =
  | { kind: 'named'; id: string }
  /** Interactive, conversation not named (a new one, `--continue`): could be any. */
  | { kind: 'unnamed' }
  /** Not a terminal conversation (`-p`, `--print`…). */
  | { kind: 'headless' };

/**
 * The conversation an agy command line names. `ps` shows the arguments joined by spaces, so
 * their boundaries are lost: a first prompt (`--prompt-interactive=…`, anything after `--`)
 * may hold words that look like options. A line carrying one is never read past it: it is an
 * interactive agy whose conversation is unknown. Otherwise `--conversation <id>` or
 * `--conversation=<id>`, exactly once, names it.
 */
export function agyConversation(argv: readonly string[]): AgyArgs {
  let found: string | null = null;
  for (let i = 1; i < argv.length; i++) {
    const word = argv[i];
    // A first prompt, attached or not (`-i`, `-i=…`, `--prompt-interactive[=…]`): opaque.
    if (word === '--' || /^(?:-i|--prompt-interactive)(?:=|$)/.test(word))
      return { kind: 'unnamed' };
    // A headless prompt is opaque too; the run is no terminal conversation either way.
    if (HEADLESS.has(word) || HEADLESS.has(word.split('=')[0])) return { kind: 'headless' };
    let id: string | undefined;
    if (word === '--conversation') id = argv[++i];
    else if (word.startsWith('--conversation=')) id = word.slice('--conversation='.length);
    else continue;
    if (!id || !UUID.test(id) || found) return { kind: 'unnamed' };
    found = id.toLowerCase();
  }
  return found ? { kind: 'named', id: found } : { kind: 'unnamed' };
}

/**
 * Interactive agy processes from `ps -axo pid=,tty=,comm=`: on a terminal (`ttys…`), run by
 * agy's own CLI (`agy`, or the Homebrew cask's `antigravity` it execs). The Antigravity app's
 * own processes have no terminal.
 */
export function agyPids(table: string): { pids: number[]; oversized: boolean } {
  const found = new Set<number>();
  for (const line of table.split('\n')) {
    const m = /^\s*(\d+)\s+(ttys?\d+)\s+(.+?)\s*$/.exec(line);
    if (!m || Number(m[1]) <= 1) continue;
    const comm = m[3];
    if (agentRuns('antigravity', comm) || /(?:^|\/)antigravity$/.test(comm))
      found.add(Number(m[1]));
  }
  return found.size <= 64 ? { pids: [...found], oversized: false } : { pids: [], oversized: true };
}

/** A process's arguments as words (`ps -ww -o args=`, split on spaces: a prompt is one option). */
const words = (args: string) => args.trim().split(/\s+/).filter(Boolean);

interface AgyProcess {
  pid: number;
  procStart: string;
  args: AgyArgs;
}

async function readProcess(pid: number, deps: TerminalDeps): Promise<AgyProcess | null> {
  const ps = (format: string) =>
    deps.run('/bin/ps', ['-ww', '-o', format, '-p', String(pid)], {
      env: { ...process.env, TZ: 'UTC', LC_ALL: 'C' },
    });
  const [procStart, args] = await Promise.all([ps('lstart='), ps('args=')]);
  if (!procStart.trim() || !deps.alive(pid)) return null;
  const argv = words(args);
  // The Homebrew cask runs a script that execs the real program with the same arguments.
  if (!argv.length) return null;
  return { pid, procStart: procStart.trim(), args: agyConversation(argv) };
}

/** Every interactive agy process with the conversation it names, read once per burst. */
function inventory(deps: TerminalDeps, fresh: boolean) {
  return remember(deps, 'agy-processes', 2000, fresh, async () => {
    if (fresh) forget(deps, 'process-table');
    let uncertain = false;
    const table = await deps.run('/bin/ps', ['-axo', 'pid=,tty=,comm=']).catch(() => {
      uncertain = true;
      return '';
    });
    const { pids, oversized } = agyPids(table);
    if (oversized) uncertain = true;
    const processes = await Promise.all(
      pids.map((pid) =>
        readProcess(pid, deps).catch(() => {
          uncertain = true;
          return null;
        }),
      ),
    );
    return { processes: processes.filter((p): p is AgyProcess => p !== null), uncertain };
  });
}

/** The one interactive agy naming this conversation (see `lookupAgyTerminal`). */
async function matchAgy(
  nativeId: string,
  deps: TerminalDeps,
  fresh: boolean,
): Promise<TerminalLookup<AgyProcess>> {
  if (!UUID.test(nativeId)) return { kind: 'none' };
  const { processes, uncertain } = await inventory(deps, fresh);
  const id = nativeId.toLowerCase();
  const matches = processes.filter((p) => p.args.kind === 'named' && p.args.id === id);
  if (uncertain || matches.length > 1) return { kind: 'unknown' };
  return matches.length ? { kind: 'found', terminal: matches[0] } : { kind: 'none' };
}

/** The process as a live terminal: its host verified, and its own re-check for every key. */
async function terminalOf(
  p: AgyProcess,
  nativeId: string,
  deps: TerminalDeps,
  fresh: boolean,
): Promise<LiveTerminal | null> {
  if (!(await ownsTerminal(p.pid, deps))) return null;
  const host = await findHost(p.pid, deps, inspectProcess(p.pid, deps), fresh);
  if (!host) return null;
  const record = () => ({
    pid: p.pid,
    sessionId: nativeId,
    procStart: p.procStart,
    // agy reports no state: the screen (its composer) decides, read right before typing.
    status: 'idle',
    updatedAt: Date.now(),
  });
  return {
    process: record(),
    host,
    // Still the same process (same start), still the only one naming the conversation.
    async recheck() {
      const now = await matchAgy(nativeId, deps, true);
      return now.kind === 'found' &&
        now.terminal.pid === p.pid &&
        now.terminal.procStart === p.procStart
        ? record()
        : null;
    },
  };
}

/**
 * The one terminal running this conversation's agy: `none` only when every interactive agy
 * process was read and none names it; several, any unreadable, or a host that cannot be
 * verified is `unknown`.
 */
export async function lookupAgyTerminal(
  nativeId: string,
  options: {
    fresh?: boolean;
    deps?: TerminalDeps;
  } = {},
): Promise<TerminalLookup<LiveTerminal>> {
  const deps = options.deps ?? defaultTerminalDeps();
  const fresh = !!options.fresh;
  const match = await matchAgy(nativeId, deps, fresh);
  if (match.kind !== 'found') return match;
  const terminal = await terminalOf(match.terminal, nativeId, deps, fresh).catch(() => null);
  return terminal ? { kind: 'found', terminal } : { kind: 'unknown' };
}

export async function findAgyTerminal(
  nativeId: string,
  options: { fresh?: boolean; deps?: TerminalDeps } = {},
): Promise<LiveTerminal | null> {
  const lookup = await lookupAgyTerminal(nativeId, options);
  return lookup.kind === 'found' ? lookup.terminal : null;
}

/**
 * Whether the conversation runs at all, for the duplicate-launch check: `found` as soon as any
 * readable agy names it (with its terminal when exactly one does and that terminal is verified;
 * a Terminal.app window or two copies still count), `none` only when every interactive agy was
 * read, none names it, and none could be running it unnamed.
 */
export async function agyRunning(
  nativeId: string,
  options: { fresh?: boolean; deps?: TerminalDeps } = {},
): Promise<TerminalLookup<{ host: TerminalHost | null }>> {
  if (!UUID.test(nativeId)) return { kind: 'none' };
  const deps = options.deps ?? defaultTerminalDeps();
  const fresh = !!options.fresh;
  const { processes, uncertain } = await inventory(deps, fresh);
  const id = nativeId.toLowerCase();
  const matches = processes.filter((p) => p.args.kind === 'named' && p.args.id === id);
  if (matches.length) {
    const terminal =
      matches.length === 1
        ? await terminalOf(matches[0], nativeId, deps, fresh).catch(() => null)
        : null;
    return { kind: 'found', terminal: { host: terminal?.host ?? null } };
  }
  if (uncertain || processes.some((p) => p.args.kind === 'unnamed')) return { kind: 'unknown' };
  return { kind: 'none' };
}

/** Startup arguments cannot see a chat switch inside agy. A desktop user confirms the
 * actual rendered destination and the same frame must still be there before typing. */
export async function confirmAgyScreen(
  read: () => Promise<string>,
  confirm: (screen: string) => Promise<boolean>,
) {
  const first = (await read()).trimEnd();
  return !!first && (await confirm(first.slice(-1800))) && (await read()).trimEnd() === first;
}
