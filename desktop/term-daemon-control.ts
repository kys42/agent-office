import path from 'node:path';
import { m } from '../src/shared/i18n/index.js';
import {
  daemonUpdateMode,
  type DaemonAction,
  type DaemonHealth,
  type DaemonUpdateMode,
  type HandoverPlan,
  type HandoverSession,
  type HealthNotice,
  updatesByItself,
} from '../src/shared/term-daemon.js';
import {
  classifyLaunchFailure,
  failureHint,
  hiddenFailure,
  protectedFolder,
  quickExit,
  type LaunchFailure,
} from '../src/shared/term-failure.js';
import type { LaunchTarget } from './launch/core.js';
import type { TermBuiltin } from './term-builtin.js';
import { TermHealth } from './term-health.js';
import {
  DaemonHandover,
  HANDOVER_ASKED_QUIET_MS,
  HANDOVER_QUIET_MS,
  planClean,
  type HandoverDeps,
  type WakeResult,
} from './term-handover.js';
import type { ListResult } from './term-host/protocol.js';

/**
 * The built-in terminal's daemon as main runs it (#458): its health watched, handed over to a
 * new daemon when it is of an earlier install (by itself, or asked through main's dialogs), a
 * launch into a protected folder checked first, and a session that ended right after it started
 * explained. Everything that touches Electron (dialogs, notifications, windows) comes in through
 * `ControlDeps`, so the decisions stay testable; the pages only draw what this answers.
 */

/** A native dialog: the index of the button pressed. */
export type Ask = (options: {
  type: 'warning' | 'question' | 'info';
  title: string;
  message: string;
  detail?: string;
  buttons: string[];
  defaultId: number;
  cancelId: number;
}) => Promise<number>;

export interface ControlDeps {
  builtin: Pick<TermBuiltin, 'listing' | 'staleness' | 'lastScreen' | 'shutdown'>;
  handover: Omit<HandoverDeps, 'shutdown' | 'now'>;
  prefs(): {
    builtinTerminal?: boolean;
    builtinTerminalDaemonUpdate?: DaemonUpdateMode;
    privacy?: boolean;
    paused?: boolean;
  } | null;
  /** A notification (no screen content). */
  notify(notice: { key: string; title: string; body: string; click?: () => void }): void;
  /** Settings › 터미널. */
  openSettings(): void;
  /** Shows a session, ended ones too (the terminal manager): a failure's notification. */
  show(session: string): Promise<unknown>;
  /** Opens a URL of the system (the Files and Folders pane). */
  openSystem(url: string): Promise<void>;
  /** The tray says it (null: nothing to say). */
  tray(item: { label: string; click: () => void } | null): void;
  /**
   * Ends a daemon that does not stop when asked (it no longer answers): found by its socket in
   * the process table, signalled, and waited for. Answers whether it is gone.
   */
  terminate(): Promise<boolean>;
  home: string;
  platform: string;
  /**
   * The app is a packaged build. Only one hands over by itself: a development build beside the
   * installed app (sharing its data folder) never takes its daemon without asking.
   */
  packaged: boolean;
  now?: () => number;
}

/**
 * Pure: the terminal host processes serving `socket` in a `ps -axo pid=,command=` table: the pid
 * it reported last when that row is a terminal host, else every terminal host whose command
 * names this socket (`--socket <path>`). Never anything that is not a terminal host.
 */
export function daemonPids(table: string, socket: string, known?: number): number[] {
  const rows: { pid: number; command: string }[] = [];
  for (const line of table.split('\n')) {
    const match = /^\s*(\d+)\s+(.*)$/.exec(line);
    if (match) rows.push({ pid: Number(match[1]), command: match[2] });
  }
  // A terminal host by its process title (`agent-office-term-host`, with its socket since #458).
  const titled = (command: string) => /^agent-office-term-host(\s|$)/.test(command);
  // Run from source or before the title is set: its entry script as the first argument after
  // the runtime's options. Only together with this socket (an editor showing the file is not).
  const scripted = (command: string) =>
    /\s(--[\w-]+(=\S+)?\s+|--import\s+\S+\s+)*\S*(\/term-host\.cjs|\/term-host\/daemon\.ts)(\s|$)/.test(
      command,
    );
  // Its title (or, from source, its arguments) names its socket: `… --socket <path>`.
  const ours = (command: string) => `${command} `.includes(` --socket ${socket} `);
  const named = (command: string) => / --socket /.test(command);
  const host = (command: string) => titled(command) || (scripted(command) && ours(command));
  if (known) {
    // The pid it reported, only while that process is still a terminal host of this socket
    // (a title without one is an earlier daemon's). Gone or anything else: nothing — never a
    // stranger found by the socket instead, which may be a new daemon.
    const row = rows.find((r) => r.pid === known);
    return row && host(row.command) && (!named(row.command) || ours(row.command)) ? [known] : [];
  }
  const found = rows.filter((r) => host(r.command) && ours(r.command)).map((r) => r.pid);
  // Not one sure match: nothing is signalled (the person is told to end it themselves).
  return found.length === 1 ? found : [];
}

/** The System Settings pane where folder access is granted (macOS). */
export const FILES_AND_FOLDERS =
  'x-apple.systempreferences:com.apple.preference.security?Privacy_FilesAndFolders';

/** How often the daemon is looked at (only while there is something to watch, see `tick`). */
export const HEALTH_TICK_MS = 60_000;
/** After a launch, when it is checked for having ended at once. */
export const LAUNCH_CHECKS_MS = [3_000, 10_000];

export class DaemonControl {
  readonly handover: DaemonHandover;
  readonly health: TermHealth;
  private readonly failures = new Map<string, LaunchFailure>();
  /** Sessions the person ended (종료): their quick end is no failure. */
  private readonly requested = new Set<string>();
  private readonly now: () => number;
  private looked = false;
  /** Built-in launches between their preflight and their session's creation. */
  private launching = 0;
  private launched: (() => void)[] = [];
  /** The person stopped a handover: none starts by itself until they ask or the app restarts. */
  private cooled = false;

  constructor(private readonly deps: ControlDeps) {
    this.now = deps.now ?? Date.now;
    this.handover = new DaemonHandover({
      ...deps.handover,
      shutdown: (allow) => this.stop(false, allow),
      quiesce: () => this.quiet(),
      daemon: async () => {
        const list = await deps.builtin.listing(true, false);
        return list ? { pid: list.daemon.pid, startedAt: list.daemon.startedAt } : null;
      },
      now: this.now,
    });
    this.health = new TermHealth({
      // Its own looks are not observed again (`observe` takes the others).
      listing: () => deps.builtin.listing(true, false),
      staleness: (d) => deps.builtin.staleness(d),
      mode: () => this.mode(),
      autoAllowed: () => this.autoAllowed(),
      handover: this.handover,
      notify: (notice, health) => this.notice(notice, health),
      updated: (result) => this.updated(result),
      now: this.now,
    });
  }

  private mode(): DaemonUpdateMode {
    return daemonUpdateMode(this.deps.prefs()?.builtinTerminalDaemonUpdate);
  }

  /** A handover may start by itself: setting on, not paused, a packaged app, not just cancelled. */
  private autoAllowed() {
    const p = this.deps.prefs();
    return (
      p?.builtinTerminal === true &&
      !p?.paused &&
      this.deps.packaged &&
      !this.cooled &&
      // A daemon that ignores a conditional shutdown is never handed over without the person.
      this.health.health.guarded === true
    );
  }

  /** Resolves once no built-in launch is between its preflight and its session's creation. */
  private quiet(): Promise<void> {
    return this.quietNow();
  }

  /** The daemon of the latest look (the one a wait is agreed about). */
  private daemonNow() {
    const h = this.health.health;
    return h.pid !== undefined && h.startedAt !== undefined
      ? { pid: h.pid, startedAt: h.startedAt }
      : undefined;
  }

  private quietNow(): Promise<void> {
    if (!this.launching) return Promise.resolve();
    return new Promise((resolve) => this.launched.push(resolve));
  }

  /**
   * Stops the old daemon by asking it. Ending its process (`kill`) only for a daemon confirmed
   * not answering for a while, on the person's restart: never for one that may be busy.
   */
  private async stop(kill: boolean, allow?: string[]): Promise<boolean> {
    this.health.expectStop();
    const pid = this.health.health.pid;
    // Only the daemon planned for, and only with the sessions planned for (it refuses else).
    let gone = await this.deps.builtin
      .shutdown(undefined, allow && pid !== undefined ? { pid, allow } : undefined)
      .catch(() => false);
    if (!gone && kill && this.health.unresponsive) gone = await this.deps.terminate();
    // Stopped on purpose: no longer "disconnected" (a crash said before is settled).
    if (gone) this.health.settle();
    return gone;
  }

  /**
   * Ends a daemon confirmed not answering (the person's restart), by its process only: no
   * shutdown request, which a daemon that recovered meanwhile would take with all its sessions.
   */
  private async terminateStuck(): Promise<boolean> {
    this.health.expectStop();
    const gone = await this.deps.terminate();
    if (gone) this.health.settle();
    return gone;
  }

  /**
   * The periodic look. A look connects to the daemon, and a daemon exits only after a while
   * with no client: so an idle one (no live session, nothing to do) is left alone to exit, and
   * the app's own lookups keep the state fresh meanwhile (`observe`).
   */
  async tick(): Promise<void> {
    const h = this.health.health;
    const watch =
      !this.looked ||
      // Unanswered lookups wait for confirmation (or recovery): never left unwatched.
      this.health.silent ||
      h.live > 0 ||
      h.state === 'disconnected' ||
      this.handover.pending ||
      (h.state === 'outdated' &&
        this.mode() === 'auto' &&
        updatesByItself(h.reasons) &&
        this.autoAllowed());
    if (!watch) return;
    this.looked = true;
    await this.health.tick();
    this.syncTray();
  }

  /**
   * At start: a moved session left asleep by a handover the app did not finish (it quit) is
   * woken once the daemon is not an earlier install's.
   */
  async resumeLeftovers(): Promise<void> {
    if (!this.deps.handover.records().length || this.handover.busy) return;
    const h = await this.health.look();
    if (h.state === 'disconnected') return;
    // Not an earlier install's daemon (any more): a handover's own end.
    if (h.state !== 'outdated') {
      await this.health.finish();
      return;
    }
    // Still the old one: back there rather than left asleep (the next handover moves them).
    await this.handover.restore();
  }

  /** The state as the pages draw it (Settings, the manager's banner). */
  status(): DaemonHealth {
    return this.health.health;
  }

  /** The state with what a handover would do now (the update dialog, Settings' details). */
  async details(): Promise<DaemonHealth> {
    const h = await this.health.look();
    this.syncTray();
    return { ...h, handover: await this.handover.status() };
  }

  /** What the person asked of the daemon. Answers a note to show, or ''. */
  async act(action: DaemonAction, ask: Ask): Promise<string> {
    switch (action) {
      case 'privacy-settings':
        if (this.deps.platform === 'darwin') await this.deps.openSystem(FILES_AND_FOLDERS);
        return '';
      case 'cancel': {
        this.handover.cancel();
        // Not by itself again until the person asks (or the app starts again).
        this.cooled = true;
        // Some moved already: they come back where they were.
        if (this.deps.handover.records().length) void this.handover.restore();
        return '';
      }
      case 'update':
      case 'restart': {
        const result = await this.update(ask, { restart: action === 'restart' });
        return result.note;
      }
    }
  }

  /**
   * Hands over to a new daemon, asking when not everything can move. `deferWake`: the moved
   * sessions are woken after the caller is done (a launch asked: launches share one queue).
   */
  async update(
    ask: Ask,
    options: { restart?: boolean; deferWake?: boolean; auto?: boolean } = {},
  ): Promise<{ done: boolean; note: string }> {
    const t = m().termDaemon;
    if (this.handover.busy || this.handover.restoring) return { done: false, note: t.running };
    // The person asks again: the cool-down of a cancel is over.
    if (!options.auto) this.cooled = false;
    const quietMs = options.auto ? HANDOVER_QUIET_MS : HANDOVER_ASKED_QUIET_MS;
    const health = await this.health.look();
    const plan = await this.handover.plan(quietMs).catch(() => null);
    if (!plan) {
      // No daemon answers: nothing to move. A stuck one is ended (after asking) on a restart.
      if (!options.restart || health.state === 'off') return { done: false, note: '' };
      if (!this.health.unresponsive) {
        // It ended (a crash said before) and none runs now: nothing to stop, only to settle.
        const none = await this.deps.builtin.listing(true, false).then(
          (list) => list === null,
          () => false,
        );
        if (none) {
          this.health.settle();
          this.syncTray();
          return { done: true, note: t.offNow };
        }
        // Not answering, but not for long yet: never ended for one slow answer.
        return { done: false, note: t.notYet };
      }
      const answer = await ask({
        type: 'warning',
        title: t.forceTitle,
        message: t.bannerLost,
        detail: t.forceDetail,
        buttons: [t.confirmCancel, t.restart],
        defaultId: 0,
        cancelId: 0,
      });
      if (answer !== 1) return { done: false, note: '' };
      // The dialog may have stayed open: a daemon answering now (recovered or replaced) is
      // never force-ended; it is updated the usual way instead.
      const now = await this.health.look();
      if (now.state === 'current' || now.state === 'outdated' || !this.health.unresponsive)
        return { done: false, note: t.answersAgain };
      const gone = await this.terminateStuck();
      await this.health.look().catch(() => undefined);
      this.syncTray();
      return { done: gone, note: gone ? t.updated(0) : t.updateFailed };
    }
    if (!options.restart && health.state === 'current') return { done: false, note: t.nothing };
    let force = false;
    let consented = new Set<string>();
    let interrupt = new Set<string>();
    // A daemon from before conditional shutdowns ends whatever runs when asked to stop: never
    // without the person, who sees what moves first (the last look before it stops still
    // gives up if anything changed).
    if (!health.guarded && !options.auto && planClean(plan)) {
      const answer = await ask({
        type: 'question',
        title: t.confirmTitle,
        message: t.unguardedMessage,
        detail: plan.move.length ? t.confirmMove(plan.move.length) : t.unguardedNothing,
        buttons: [t.confirmCancel, t.update],
        defaultId: 1,
        cancelId: 0,
      });
      if (answer !== 1) return { done: false, note: '' };
    }
    if (options.auto && !health.guarded) return { done: false, note: '' };
    if (!planClean(plan)) {
      const choice = await this.confirm(plan, ask);
      if (choice === 'cancel') return { done: false, note: '' };
      if (choice === 'when-quiet') {
        this.handover.waitForQuiet(
          plan.lose.map((s) => s.id),
          HANDOVER_QUIET_MS,
          this.daemonNow(),
        );
        this.syncTray();
        return { done: false, note: t.waiting(plan.wait.length) };
      }
      if (choice === 'lose') consented = new Set(plan.lose.map((s) => s.id));
      else {
        // Forced: exactly the sessions the dialogs named, nothing that appears meanwhile: the
        // ones at work to interrupt (and resume), the others to lose.
        force = true;
        consented = new Set(plan.lose.map((s) => s.id));
        interrupt = new Set(plan.wait.map((s) => s.id));
      }
    }
    const result = await this.handover.run({
      force,
      consented,
      interrupt,
      quietMs,
      auto: options.auto,
    });
    if (result.state === 'blocked') {
      // Sessions changed meanwhile (one started or began working): forced, it is asked again;
      // otherwise it goes ahead once that is done.
      // By itself: given up (what moved is woken back), never a wait nobody chose.
      if (force || options.auto) return { done: false, note: t.changed };
      this.handover.waitForQuiet(consented, HANDOVER_QUIET_MS, this.daemonNow());
      this.syncTray();
      return { done: false, note: t.waiting(Math.max(1, result.plan.wait.length)) };
    }
    if (result.state === 'failed') return { done: false, note: t.updateFailed };
    if (options.deferWake) {
      setTimeout(() => void this.health.finish().catch(() => undefined), 0);
      return { done: true, note: '' };
    }
    const woke = await this.health.finish();
    return { done: true, note: this.wakeNote(woke) };
  }

  /** The dialogs when not everything can move: when quiet, forced (asked twice), or not. */
  private async confirm(
    plan: HandoverPlan,
    ask: Ask,
  ): Promise<'cancel' | 'when-quiet' | 'lose' | 'force'> {
    const t = m().termDaemon;
    const names = (list: HandoverSession[]) =>
      list.map((s, i) => `• ${s.name || `${t.unnamed} ${i + 1}`} (${t.why[s.why ?? 'unknown']})`);
    const detail = [
      ...(plan.move.length ? [t.confirmMove(plan.move.length), ''] : []),
      ...(plan.wait.length ? [t.confirmWait, ...names(plan.wait), ''] : []),
      ...(plan.lose.length ? [t.confirmLose, ...names(plan.lose)] : []),
    ]
      .join('\n')
      .trim();
    if (!plan.wait.length) {
      // Only sessions that cannot come back: ending them is the one question.
      const answer = await ask({
        type: 'warning',
        title: t.confirmTitle,
        message: t.confirmMessage,
        detail,
        buttons: [t.confirmCancel, t.loseOnlyButton],
        defaultId: 0,
        cancelId: 0,
      });
      return answer === 1 ? 'lose' : 'cancel';
    }
    const answer = await ask({
      type: 'question',
      title: t.confirmTitle,
      message: t.confirmMessage,
      detail,
      buttons: [t.confirmCancel, t.confirmWhenQuiet, t.confirmForce],
      defaultId: 1,
      cancelId: 0,
    });
    if (answer === 1) return 'when-quiet';
    if (answer !== 2) return 'cancel';
    // Forced: everything that ends now, listed, asked once more.
    const ending = [...plan.wait, ...plan.lose];
    const sure = await ask({
      type: 'warning',
      title: t.forceTitle,
      message: t.forceMessage,
      detail: [...names(ending), '', t.forceDetail].join('\n'),
      buttons: [t.confirmCancel, t.forceButton],
      defaultId: 0,
      cancelId: 0,
    });
    return sure === 1 ? 'force' : 'cancel';
  }

  private wakeNote(woke: WakeResult) {
    const t = m().termDaemon;
    return [t.updated(woke.woke), woke.failed ? t.wakeFailed(woke.failed) : '']
      .filter(Boolean)
      .join(' ');
  }

  private updated(result: WakeResult) {
    const t = m().termDaemon;
    this.deps.notify({
      key: `updated:${this.now()}`,
      title: t.title,
      body: this.wakeNote(result),
    });
    this.syncTray();
  }

  private notice(notice: HealthNotice, health: DaemonHealth) {
    const t = m().termDaemon;
    const open = () => this.deps.openSettings();
    const said = {
      outdated: {
        title: t.notifyOutdated,
        // Promised only when it will: auto, allowed here, and a reason it acts on by itself.
        body:
          this.mode() === 'auto' && this.autoAllowed() && updatesByItself(health.reasons)
            ? t.notifyOutdatedAuto
            : t.notifyOutdatedBody,
      },
      crashed: { title: t.notifyCrashed, body: t.notifyCrashedBody },
      lost: { title: t.notifyLost, body: t.notifyLostBody },
      recovered: { title: t.notifyRecovered, body: t.notifyRecoveredBody },
    }[notice];
    this.deps.notify({
      // One key per kind (per daemon when outdated): the same news is not said again soon.
      key: notice === 'outdated' ? `outdated:${health.pid ?? 0}` : notice,
      ...said,
      click: open,
    });
    this.syncTray();
  }

  /** The tray's item while the daemon needs the person (an earlier version, no answer). */
  private syncTray() {
    const t = m().termDaemon;
    const h = this.health.health;
    if (h.state === 'outdated')
      this.deps.tray({ label: t.notifyOutdated, click: () => this.deps.openSettings() });
    else if (h.state === 'disconnected')
      this.deps.tray({ label: t.bannerLost, click: () => this.deps.openSettings() });
    else this.deps.tray(null);
  }

  /** Lookups elsewhere saw the daemon's list (or no answer): no extra connection for the watch. */
  observe(list: ListResult | null | Error) {
    this.health.observe(list);
    this.syncTray();
  }

  /**
   * Right before a built-in session is created: a protected folder (Documents, Desktop, …) with
   * an earlier install's daemon cannot be read, so the daemon is handed over first (by itself
   * when the setting allows and nothing would be asked; otherwise the person chooses). Throws
   * to leave the launch. Answers a release the launch calls once its session is created (or
   * failed): a handover waits for launches under way, as launches wait for a handover.
   */
  async preflight(
    target: LaunchTarget,
    ask: Ask | null,
  ): Promise<{ release: () => void; waited: boolean }> {
    // Nothing starts while a handover runs: it would start in the daemon about to stop.
    let waited = this.handover.busy;
    await this.handover.settled();
    // Sessions a handover moved, woken back where they were: no check, no handover again.
    if (!this.handover.restoring && (await this.check(target, ask))) waited = true;
    if (this.handover.busy) waited = true;
    await this.handover.settled();
    this.launching++;
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      this.launching--;
      if (!this.launching) for (const resolve of this.launched.splice(0)) resolve();
    };
    return { release, waited };
  }

  /** The protected-folder check; answers whether it waited (a handover, a dialog). */
  private async check(target: LaunchTarget, ask: Ask | null): Promise<boolean> {
    if (this.deps.platform !== 'darwin') return false;
    const folder = protectedFolder(target.cwd, this.deps.home);
    if (!folder) return false;
    const health = await this.health.look().catch(() => null);
    if (health?.state !== 'outdated') return false;
    const t = m().termDaemon;
    if (this.mode() === 'auto' && updatesByItself(health.reasons) && this.autoAllowed()) {
      // By itself only when every session has been quiet as long as an automatic one needs.
      const plan = await this.handover.plan(HANDOVER_QUIET_MS).catch(() => null);
      if (plan && planClean(plan)) {
        const result = await this.update(ask ?? (async () => 0), {
          deferWake: true,
          auto: true,
        });
        if (result.done) return true;
      }
    }
    // A remote office's launch never asks anything on this computer: it goes ahead.
    if (!ask || target.background) return false;
    const answer = await ask({
      type: 'warning',
      title: t.preflightTitle,
      message: t.preflightMessage(t.failure.folder[folder]),
      detail: t.preflightDetail,
      buttons: [t.confirmCancel, t.preflightAnyway, t.preflightUpdate],
      defaultId: 2,
      cancelId: 0,
    });
    if (answer === 1) return true;
    if (answer !== 2) throw new Error(t.preflightCancelled);
    const result = await this.update(ask, { deferWake: true });
    if (!result.done) throw new Error(result.note || t.preflightCancelled);
    return true;
  }

  /**
   * Why a session that ended right after it started ended (null: it did not, or its last screen
   * is not kept any more). Kept once found: the card and the launch say the same.
   */
  async diagnose(session: string): Promise<LaunchFailure | null> {
    if (this.requested.has(session)) return null;
    const known = this.failures.get(session);
    if (known) return known;
    const last = await this.deps.builtin.lastScreen(session).catch(() => null);
    const exit = last?.stats.exit;
    if (!last || !exit || !quickExit({ startedAt: last.stats.createdAt, exit })) return null;
    const list = await this.deps.builtin.listing(false).catch(() => null);
    const failure = classifyLaunchFailure({
      session,
      lines: last.lines,
      code: exit.code,
      signal: exit.signal,
      seconds: Math.max(0, exit.at - last.stats.createdAt) / 1000,
      cwd: last.stats.cwd,
      program: path.basename(last.stats.argv[0] ?? ''),
      home: this.deps.home,
      daemonOutdated: !!list && this.deps.builtin.staleness(list.daemon).length > 0,
      mac: this.deps.platform === 'darwin',
    });
    this.failures.set(session, failure);
    for (const id of this.failures.keys()) {
      if (this.failures.size <= 50) break;
      this.failures.delete(id);
    }
    return failure;
  }

  /** The card for a page: nothing of the screen while its content is hidden. */
  async failure(session: string): Promise<LaunchFailure | null> {
    const failure = await this.diagnose(session);
    if (!failure) return null;
    return this.deps.prefs()?.privacy ? hiddenFailure(failure) : failure;
  }

  /** The person ended this session (종료): a quick end of it is never a launch failure. */
  endedOnRequest(session: string) {
    this.requested.add(session);
    for (const id of this.requested) {
      if (this.requested.size <= 100) break;
      this.requested.delete(id);
    }
  }

  /** Whether the person ended it. */
  endedByRequest(session: string) {
    return this.requested.has(session);
  }

  /** A failure already found for this session (a list row's badge), without reading anything. */
  known(session: string): LaunchFailure | undefined {
    return this.failures.get(session);
  }

  /** The launch's own error for a quick exit. */
  async launchMessage(session: string): Promise<string | null> {
    const failure = await this.diagnose(session);
    if (!failure) return null;
    const t = m().termDaemon.failure;
    return t.launch(t.kind[failure.kind], t.hint[failureHint(failure)]);
  }

  /**
   * After a launch shows its session: a look a little later, and a notification if it ended at
   * once (the window or the manager then shows why).
   */
  watchLaunch(session: string) {
    for (const ms of LAUNCH_CHECKS_MS) {
      const timer = setTimeout(() => void this.checkLaunch(session), ms);
      timer.unref?.();
    }
  }

  private async checkLaunch(session: string) {
    const list = await this.deps.builtin.listing(true).catch(() => null);
    const s = list?.sessions.find((x) => x.id === session);
    if (!s?.exit || !quickExit({ startedAt: s.createdAt, exit: s.exit })) return;
    const failure = await this.diagnose(session);
    if (!failure) return;
    const t = m().termDaemon.failure;
    this.deps.notify({
      key: `failed:${session}`,
      title: t.notify(t.kind[failure.kind]),
      body: t.notifyBody,
      click: () => void this.deps.show(session).catch(() => undefined),
    });
  }
}
