import { forget, remember } from '../server/adapters/claude-live.js';
import { agentRuns } from './launch/agents.js';
import { findHost, inspectProcess, type TerminalLookup } from './terminal-host.js';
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

/**
 * The conversation an agy command line names, or null: `--conversation <id>` or
 * `--conversation=<id>` among its options, once, before any first prompt or `--`. A prompt is
 * never read as options (`--prompt-interactive=…` is one word; anything after `--` is left).
 * Headless runs (`-p`, `--print`…) are no terminal conversation.
 */
export function agyConversation(argv: readonly string[]): string | null {
  let found: string | null = null;
  for (let i = 1; i < argv.length; i++) {
    const word = argv[i];
    if (word === '--') break;
    if (HEADLESS.has(word) || HEADLESS.has(word.split('=')[0])) return null;
    let id: string | undefined;
    if (word === '--conversation') id = argv[++i];
    else if (word.startsWith('--conversation=')) id = word.slice('--conversation='.length);
    else continue;
    if (!id || !UUID.test(id) || found) return null;
    found = id.toLowerCase();
  }
  return found;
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
  conversation: string | null;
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
  return { pid, procStart: procStart.trim(), conversation: agyConversation(argv) };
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
  const matches = processes.filter((p) => p.conversation === nativeId.toLowerCase());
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
  options: { fresh?: boolean; deps?: TerminalDeps } = {},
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
