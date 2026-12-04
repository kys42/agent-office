import { open, stat, realpath } from 'node:fs/promises';
import path from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import type { TerminalTarget } from '../src/shared/types.js';
import { m } from '../src/shared/i18n/index.js';
import { withImagePaths } from '../src/shared/attachments.js';
import { focusTarget, type TerminalHost } from './terminal-host.js';
import {
  cleanInput,
  defaultTerminalDeps,
  TerminalInputError,
  type TerminalDeps,
} from './terminals.js';

/**
 * Codex CLI sessions are served by an app-server: the shared background daemon, or the TUI's
 * own embedded server (e.g. when started with `-c` overrides). `codex queue` puts a message in
 * Codex's shared queue; whichever server has the thread loaded takes it — now, or after the
 * current turn — and every attached screen shows it. No terminal typing is involved.
 *
 * Only threads some live Codex process holds open are targets: the serving process keeps
 * `thread-writer-locks/<id>.lock` open. A lock file alone proves nothing — it outlives its
 * session — and a message for a thread nobody serves just waits until the session is reopened,
 * which would look like nothing happened. Newer Mac Desktop apps also run a queue consumer
 * while a user thread is loaded.
 */
export interface CodexThread {
  threadId: string;
}

const THREAD = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface CodexOrigin {
  originator?: string;
  subagent: boolean;
}

/** What the start of a rollout says about its origin. */
export interface CodexOriginScan {
  origin: CodexOrigin | null;
  /**
   * The answer can no longer change. A rollout only grows, so once the header is found, or the
   * first lines (or 8 MiB) went by without it, it never will; a file that ends sooner may still.
   */
  final: boolean;
}

/** The rollout's `session_meta`: who started the session. Null when the file cannot be read. */
export async function scanCodexOrigin(
  file: string,
  expectedId?: string,
): Promise<CodexOriginScan | null> {
  const handle = await open(file, 'r').catch(() => null);
  if (!handle) return null;
  try {
    const decoder = new StringDecoder('utf8');
    const chunk = Buffer.alloc(1 << 16);
    let text = '';
    let lines = 0;
    // The meta line carries base instructions and can be large; stop after a few lines or 8 MiB.
    for (let offset = 0; offset < 8 << 20;) {
      const { bytesRead } = await handle.read(chunk, 0, chunk.length, offset);
      if (!bytesRead) return { origin: null, final: false };
      offset += bytesRead;
      text += decoder.write(chunk.subarray(0, bytesRead));
      for (let nl = text.indexOf('\n'); nl !== -1; nl = text.indexOf('\n')) {
        const line = text.slice(0, nl).trim();
        text = text.slice(nl + 1);
        if (!line) continue;
        if (++lines > 5) return { origin: null, final: true };
        let d;
        try {
          d = JSON.parse(line);
        } catch {
          return { origin: null, final: true }; // a complete line never changes
        }
        if (d?.type !== 'session_meta') continue;
        const p = d.payload ?? {};
        if (expectedId && p.id !== expectedId) return { origin: null, final: true };
        const source = p.source;
        return {
          origin: {
            originator: typeof p.originator === 'string' ? p.originator : undefined,
            subagent:
              source === 'subagent' ||
              (typeof source === 'object' && source !== null && 'subagent' in source),
          },
          final: true,
        };
      }
    }
    return { origin: null, final: true };
  } catch {
    return null;
  } finally {
    await handle.close();
  }
}

/** The rollout's `session_meta`: who started the session. Fixed for its life. */
export async function readCodexOrigin(file: string): Promise<CodexOrigin | null> {
  return (await scanCodexOrigin(file))?.origin ?? null;
}

/**
 * Origins by rollout path, for the terminal lookups every window repeats. Lookups at the same
 * time share one read; a final answer is kept, one that may still change (the header is not
 * written yet) only while the file's size and mtime stay the same, and a file that could not be
 * read (missing, too many open files) is asked again next time.
 */
export function codexOriginCache(scan = scanCodexOrigin, limit = 500) {
  const entries = new Map<
    string,
    { stamp?: string; scanned?: CodexOriginScan; pending?: Promise<CodexOrigin | null> }
  >();
  return (file: string): Promise<CodexOrigin | null> => {
    let entry = entries.get(file);
    if (entry?.scanned?.final) return Promise.resolve(entry.scanned.origin);
    if (entry?.pending) return entry.pending;
    if (!entry) {
      entry = {};
      entries.set(file, entry);
      if (entries.size > limit) entries.delete(entries.keys().next().value!);
    }
    const e = entry;
    e.pending = (async () => {
      const info = await stat(file).catch(() => null);
      if (!info) return null;
      const stamp = `${info.size}:${info.mtimeMs}`;
      if (e.scanned && e.stamp === stamp) return e.scanned.origin;
      const scanned = await scan(file);
      e.stamp = scanned ? stamp : undefined;
      e.scanned = scanned ?? undefined;
      return scanned?.origin ?? null;
    })().finally(() => {
      e.pending = undefined;
    });
    return e.pending;
  };
}

const cachedOrigin = codexOriginCache();
let loaded: { at: number; home: string; value: Promise<Set<string>> } | undefined;

/** Threads whose lock a live Codex process holds open: one `lsof` over the lock folder (~0.1s). */
export async function codexLoadedThreads(
  deps: TerminalDeps,
  options: { strict?: boolean } = {},
): Promise<Set<string>> {
  const locks = path.join(deps.codexHome, 'thread-writer-locks');
  const directory = options.strict ? await realpath(locks).catch(() => locks) : locks;
  const out = await deps
    // On macOS +d returns 1 even with matches if some directory entries are not open.
    // Strict scans select Codex processes instead and filter their complete open-file list.
    .run('/usr/sbin/lsof', options.strict ? ['-Fcn', '-c', '/^codex$/'] : ['-Fcn', '+d', directory])
    .catch((error: { stdout?: string }) => {
      // Queue ownership needs positive evidence; abbreviated-ID uniqueness needs a complete
      // inventory. A timeout's partial stdout can omit another matching thread.
      if (options.strict) throw error;
      return error.stdout ?? ''; // exit 1 when nothing is open
    });
  const threads = new Set<string>();
  let command = '';
  for (const line of out.split('\n')) {
    if (line.startsWith('p')) command = '';
    else if (line.startsWith('c')) command = line.slice(1);
    else if (
      line.startsWith('n') &&
      command === 'codex' &&
      (!options.strict || line.startsWith(`n${directory}${path.sep}`))
    ) {
      const m = /\/([0-9a-f-]{36})\.lock$/i.exec(line);
      if (m && THREAD.test(m[1])) threads.add(m[1].toLowerCase());
    }
  }
  return threads;
}

export async function findCodexThread(
  nativeId: string,
  sourcePath: string | undefined,
  options: { fresh?: boolean; deps?: TerminalDeps } = {},
): Promise<CodexThread | null> {
  if (!THREAD.test(nativeId) || !sourcePath) return null;
  const known = await (options.deps ? readCodexOrigin(sourcePath) : cachedOrigin(sourcePath));
  if (known?.originator !== 'codex-tui' || known.subagent) return null;
  return (await isCodexThreadLoaded(nativeId, options)) ? { threadId: nativeId } : null;
}

export async function isCodexThreadLoaded(
  nativeId: string,
  options: { fresh?: boolean; deps?: TerminalDeps },
): Promise<boolean> {
  const deps = options.deps ?? defaultTerminalDeps();
  if (
    !loaded ||
    options.fresh ||
    options.deps ||
    loaded.home !== deps.codexHome ||
    Date.now() - loaded.at > 3000
  )
    loaded = { at: Date.now(), home: deps.codexHome, value: codexLoadedThreads(deps) };
  return (await loaded.value).has(nativeId.toLowerCase());
}

export function codexTarget(host?: TerminalHost | null, canSend = true): TerminalTarget {
  return {
    kind: 'codex',
    label: '',
    status: canSend ? 'queue' : 'unavailable',
    canSend,
    canFocus: !!host,
    ...(host ? { focus: focusTarget(host) } : {}),
    queues: true,
  };
}

/**
 * `images`: absolute paths main saved. `codex queue` takes text only (it refuses `--image`), so
 * they go as paths after the message, one per line, for Codex to open itself.
 */
export async function queueToCodex(
  thread: CodexThread,
  input: unknown,
  deps = defaultTerminalDeps(),
  images: readonly string[] = [],
): Promise<string> {
  const text = withImagePaths(cleanInput(input, { allowEmpty: images.length > 0 }), images);
  // `--flag=value` keeps a message that starts with `-` from being read as an option.
  const binary = deps.queueBinary ? await deps.queueBinary() : deps.bin('codex');
  if (!binary) throw new TerminalInputError(m().desktop.terminal.codexMissing);
  const out = await deps.run(
    binary,
    ['queue', `--thread=${thread.threadId}`, `--message=${text}`],
    { timeout: 20_000 },
  );
  // Thread ids are matched case-insensitively everywhere; the daemon may echo another case.
  if (!out.toLowerCase().includes(`for thread ${thread.threadId.toLowerCase()}`))
    // The command succeeded, so the message is likely queued; never invite a blind resend.
    throw new TerminalInputError(m().desktop.terminal.codexNoReply);
  return m().desktop.terminal.codexQueued;
}
