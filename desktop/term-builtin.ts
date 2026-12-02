import { existsSync } from 'node:fs';
import {
  TermHostClient,
  TermHostError,
  bundledDaemon,
  connectTermHost,
  type ConnectOptions,
  type DaemonCommand,
} from './term-host/client.js';
import { termHostPaths } from './term-host/endpoint.js';
import {
  fileIdentity,
  realPath,
  scriptBuild,
  staleReasons,
  type ExpectedDaemon,
  type StaleReason,
} from './term-host/identity.js';
import type {
  DaemonIdentity,
  ListResult,
  ScreenRead,
  SessionSpec,
  SessionStats,
} from './term-host/protocol.js';
import { restoreText } from './term-host/screen-text.js';

/**
 * The built-in terminal as the rest of the main process sees it (#401): the terminal host
 * daemon (desktop/term-host/, docs/development/TERM-HOST.md) behind a few calls.
 *
 * - Only a launch starts the daemon. Every lookup (who runs where, a screen read, a key) only
 *   connects to one that already runs: with no socket there is nothing to find, said at once
 *   without touching the disk beyond one `stat`, and remembered for a second like a failure.
 * - One control connection serves the lookups; it closes after a short idle time so the daemon
 *   can still exit once its sessions end (it waits for no session and no client).
 * - Every request a lookup makes has a time limit: a daemon that stopped answering makes a
 *   lookup unknown, never stuck.
 */

/** The live sessions of the daemon that runs, and its pid (the parent of every session). */
export interface BuiltinInventory {
  daemonPid: number;
  sessions: SessionStats[];
}

export interface BuiltinTerminals {
  /** Live sessions; null when no daemon runs. Throws when one runs but could not be asked. */
  sessions(fresh?: boolean): Promise<BuiltinInventory | null>;
  /** The visible screen of a live session (`ScreenRead`). */
  screen(sessionId: string): Promise<ScreenRead>;
  /** Keyboard input, in order with every other request (never starts a daemon). */
  write(sessionId: string, data: string): Promise<void>;
  /** Starts a session, starting the daemon first when none runs. */
  create(spec: SessionSpec): Promise<SessionStats>;
  /** Ends a session and everything in its process group (never starts a daemon). */
  kill?(sessionId: string): Promise<boolean>;
  /**
   * Brings a session's screen to the front (a terminal window), answering what was done. Left
   * out where the app cannot show one: going there is then refused with a reason.
   */
  show?(sessionId: string): Promise<string>;
}

export interface TermBuiltinOptions {
  /** The app's data directory (`app.getPath('userData')`). */
  dataDir: string;
  platform?: string;
  /** How a launch starts the daemon (the packaged one when left out). */
  daemon?: DaemonCommand;
  /** The app's version, given to a daemon this app starts (and compared with a running one). */
  version?: string;
  /** Tests: the connection and the clock. */
  connect?: (options: ConnectOptions) => Promise<TermHostClient>;
  socketExists?: (socket: string) => boolean;
  now?: () => number;
  /** Lookups share one answer this long (and a failure as long). */
  cacheMs?: number;
  /** A lookup's request gives up after this long. */
  requestMs?: number;
  /** The control connection closes after this long unused. */
  idleMs?: number;
}

/** Where the built-in terminal exists at all (Windows comes with #401's 2b). */
export const builtinSupported = (platform: string = process.platform) =>
  platform === 'darwin' || platform === 'linux';

export class TermBuiltin implements BuiltinTerminals {
  /** Set by main once it can open a terminal window (see `BuiltinTerminals.show`). */
  show?: (sessionId: string) => Promise<string>;
  /** Told every fresh list (null: no daemon) or failure to get one (#458, the health watch). */
  observer?: (list: ListResult | null | Error) => void;
  private client: Promise<TermHostClient> | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private cached: { at: number; value: Promise<ListResult | null> } | null = null;
  private readonly socket: string;
  private readonly now: () => number;
  private expectedDaemon: { key: string; value: ExpectedDaemon } | null = null;

  constructor(private readonly options: TermBuiltinOptions) {
    this.socket = termHostPaths(options.dataDir).socket;
    this.now = options.now ?? Date.now;
  }

  /** The daemon's socket (its process names it: `--socket <path>`). */
  get socketPath() {
    return this.socket;
  }

  get supported() {
    return builtinSupported(this.options.platform ?? process.platform);
  }

  async sessions(fresh = false): Promise<BuiltinInventory | null> {
    const list = await this.listing(fresh);
    return list && { daemonPid: list.daemon.pid, sessions: list.sessions.filter((s) => !s.exit) };
  }

  /**
   * The daemon's whole list (ended sessions it still keeps, its totals and memory); null when no
   * daemon runs. Shares the lookups' one-second answer; never starts a daemon.
   */
  listing(fresh = false, observed = true): Promise<ListResult | null> {
    if (!this.supported) return Promise.resolve(null);
    const cacheMs = this.options.cacheMs ?? 1000;
    const hit = this.cached;
    if (!fresh && hit && this.now() - hit.at < cacheMs) return hit.value;
    const value = this.listLive();
    // Whoever watches the daemon's health learns from every fresh answer (no look of its own).
    if (observed && this.observer) {
      const observer = this.observer;
      value.then(
        (list) => observer(list),
        (error) => observer(error instanceof Error ? error : new Error(String(error))),
      );
    }
    this.cached = { at: this.now(), value };
    // A failure is remembered as long as an answer (lookups come often), then asked again.
    value.catch(() => undefined);
    return value;
  }

  private async listLive(): Promise<ListResult | null> {
    let client: TermHostClient;
    try {
      client = await this.connection(false);
    } catch (error) {
      if (error instanceof TermHostError && error.absent) return null;
      throw error;
    }
    return this.timed(client, client.list());
  }

  async screen(sessionId: string): Promise<ScreenRead> {
    const client = await this.connection(false);
    return this.timed(client, client.screen(sessionId));
  }

  async write(sessionId: string, data: string): Promise<void> {
    const client = await this.connection(false);
    client.write(sessionId, data);
  }

  async create(spec: SessionSpec): Promise<SessionStats> {
    if (!this.supported) throw new TermHostError('unavailable', 'not supported here');
    const client = await this.connection(true);
    try {
      return await client.create(spec);
    } finally {
      this.cached = null;
    }
  }

  async kill(sessionId: string): Promise<boolean> {
    const client = await this.connection(false);
    try {
      return (await this.timed(client, client.kill(sessionId))).killed;
    } finally {
      this.cached = null;
    }
  }

  /** The daemon this app starts (its executable, script and version). */
  private get daemonCommand(): DaemonCommand {
    return this.options.daemon ?? bundledDaemon(undefined, this.options.version);
  }

  /**
   * The daemon this app would start now, as a running one is compared with it. Its script's hash
   * is read again only when the file changed (a rebuild in development, an app replaced in place).
   */
  expected(): ExpectedDaemon {
    const command = this.daemonCommand;
    // Inside an asar archive a member's stat is made up anew each time: the archive's own file
    // says whether it changed (a loose development file says it itself).
    const archive = command.script ? /^(.*?\.asar)[\\/]/.exec(command.script)?.[1] : undefined;
    const file = archive
      ? fileIdentity(archive)
      : command.script
        ? fileIdentity(command.script)
        : null;
    const key = file ? `${file.ino}:${file.size}:${file.mtimeMs}` : '';
    if (!this.expectedDaemon || this.expectedDaemon.key !== key) {
      const build = scriptBuild(command.script);
      this.expectedDaemon = {
        key,
        value: {
          execPath: realPath(command.execPath),
          ...(build && { build }),
          ...(this.options.version && { version: this.options.version }),
        },
      };
    }
    return this.expectedDaemon.value;
  }

  /**
   * Why the daemon that told us `reported` is not the one this app would start (empty: it is):
   * an earlier install's daemon may start sessions that cannot read protected folders (#458).
   */
  staleness(reported: DaemonIdentity): StaleReason[] {
    return staleReasons(
      reported,
      this.expected(),
      reported.execPath ? fileIdentity(reported.execPath) : null,
      realPath,
    );
  }

  /**
   * The text of an ended session's last screen, as the daemon keeps it for a few minutes (null:
   * not kept, or still running). Never starts a daemon. For the launch-failure card.
   */
  async lastScreen(sessionId: string): Promise<{ lines: string[]; stats: SessionStats } | null> {
    const list = await this.listing(true);
    const ended = list?.sessions.find((s) => s.id === sessionId && s.exit);
    if (!ended) return null;
    const client = await this.connection(false);
    // An ended session answers its last screen and attaches nothing (host.ts).
    const result = await this.timed(client, client.attach(sessionId, { scrollback: 200 }));
    if (!result.exit) {
      // Not ended after all: let go of it at once.
      void client.detach(sessionId).catch(() => undefined);
      return null;
    }
    return { lines: await restoreText(result), stats: result.session };
  }

  /**
   * Stops the daemon that runs (it ends every session still there) and waits until it is gone,
   * up to `ms`. Never starts one; answers whether it is gone.
   */
  async shutdown(ms = 10_000, only?: { pid: number; allow: readonly string[] }): Promise<boolean> {
    let client: TermHostClient;
    try {
      client = await this.connection(false);
    } catch (error) {
      if (error instanceof TermHostError && error.absent) return true;
      throw error;
    }
    // The daemon asked to stop: a new one serving the socket afterwards is not it.
    let pid = only?.pid;
    if (pid === undefined)
      pid = (await this.timed(client, client.list()).catch(() => null))?.daemon.pid;
    try {
      // The answer may not come: the daemon closes connections as it exits.
      await this.timed(client, client.shutdown(only && { pid: only.pid, allow: [...only.allow] }));
    } catch (error) {
      // Refused (another daemon, or a session nobody planned for): it keeps running.
      if (error instanceof TermHostError && error.code === 'refused') return false;
    }
    this.close();
    this.cached = null;
    const end = this.now() + ms;
    for (;;) {
      // Not told to the health watch: this end is the app's own.
      const gone = await this.listing(true, false).then(
        (list) => list === null || (pid !== undefined && list.daemon.pid !== pid),
        () => false,
      );
      if (gone) return true;
      if (this.now() >= end) return false;
      await new Promise((r) => setTimeout(r, 200));
    }
  }

  /** One live session's facts (its folder and program), when it runs. */
  async session(sessionId: string, fresh = true) {
    return (await this.sessions(fresh))?.sessions.find((s) => s.id === sessionId) ?? null;
  }

  /**
   * A connection of its own, for a view (desktop/term-views.ts): only to a daemon that runs,
   * since a view needs a session there.
   */
  connectView(): Promise<TermHostClient> {
    if (!this.supported || !(this.options.socketExists ?? existsSync)(this.socket))
      return Promise.reject(new TermHostError('unavailable', 'no terminal host is running', true));
    return (this.options.connect ?? connectTermHost)({
      dataDir: this.options.dataDir,
      timeoutMs: this.options.requestMs ?? 2_000,
      clientName: 'agent-office-view',
    });
  }

  /** Lets go of the control connection (the app quits: sessions keep running in the daemon). */
  close() {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = null;
    const client = this.client;
    this.client = null;
    void client?.then((c) => c.close()).catch(() => undefined);
  }

  /**
   * The control connection: the open one, else a new one. `start`: a launch, which may start
   * the daemon; anything else only connects, and with no socket at all fails at once.
   */
  private async connection(start: boolean): Promise<TermHostClient> {
    this.touch();
    const open = this.client;
    if (open) {
      const client = await open.catch(() => null);
      if (client && !client.closed) return client;
      if (this.client === open) this.client = null;
    }
    if (!start && !(this.options.socketExists ?? existsSync)(this.socket))
      throw new TermHostError('unavailable', 'no terminal host is running', true);
    const connect = this.options.connect ?? connectTermHost;
    const next = connect({
      dataDir: this.options.dataDir,
      ...(start && { daemon: this.daemonCommand }),
      timeoutMs: start ? 10_000 : (this.options.requestMs ?? 2_000),
      clientName: 'agent-office',
    });
    this.client = next;
    next.then(
      (client) => client.onClose(() => this.client === next && (this.client = null)),
      () => this.client === next && (this.client = null),
    );
    return next;
  }

  /** Closes the control connection once unused for a while, so the daemon may exit. */
  private touch() {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => this.close(), this.options.idleMs ?? 30_000);
    this.idleTimer.unref?.();
  }

  /** A request with a time limit; past it the connection is dropped (the next one reconnects). */
  private timed<T>(client: TermHostClient, request: Promise<T>): Promise<T> {
    const ms = this.options.requestMs ?? 2_000;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        client.destroy();
        reject(new TermHostError('unavailable', 'terminal host did not answer'));
      }, ms);
      request.then(
        (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        (error) => {
          clearTimeout(timer);
          reject(error);
        },
      );
    });
  }
}
