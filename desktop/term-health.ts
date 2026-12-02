import {
  freshHealthMemory,
  healthNotices,
  type DaemonHealth,
  type DaemonState,
  type DaemonUpdateMode,
  type HandoverStatus,
  type HealthLook,
  type HealthMemory,
  type HealthNotice,
  unresponsive,
  updatesByItself,
} from '../src/shared/term-daemon.js';
import {
  HANDOVER_QUIET_MS,
  planClean,
  type DaemonHandover,
  type WakeResult,
} from './term-handover.js';
import type { StaleReason } from './term-host/identity.js';
import type { DaemonIdentity, ListResult } from './term-host/protocol.js';

/**
 * Watching the built-in terminal's daemon (#458): whether it runs, answers, and is the one this
 * app would start. A look now and then (it never starts a daemon), news said once (an earlier
 * install's daemon, an end while sessions ran, no answer, back again), and with Settings ›
 * 터미널 데몬 업데이트 on `auto` a handover once every session can move without asking.
 */

export interface HealthDeps {
  /** The daemon's list, fresh: null when none runs; throws when one should but does not answer. */
  listing(): Promise<ListResult | null>;
  staleness(daemon: DaemonIdentity): StaleReason[];
  mode(): DaemonUpdateMode;
  /** The built-in terminal may hand over by itself now (its setting is on, nothing is paused). */
  autoAllowed(): boolean;
  handover: DaemonHandover;
  /** News for the person (a notification; the banners read `health`). */
  notify(notice: HealthNotice, health: DaemonHealth): void;
  /** A handover finished (by itself or asked): what came back. */
  updated(result: WakeResult): void;
  now?: () => number;
}

/** Notices of the app's own stop (a handover, a restart) are not news for this long. */
const EXPECTED_STOP_MS = 30_000;

export class TermHealth {
  private memory: HealthMemory = freshHealthMemory();
  private latest: DaemonHealth;
  private expectedUntil = 0;
  private looking: Promise<DaemonHealth> | null = null;
  private readonly now: () => number;

  constructor(private readonly deps: HealthDeps) {
    this.now = deps.now ?? Date.now;
    this.latest = {
      state: 'off',
      reasons: [],
      live: 0,
      handover: { state: 'idle' },
      mode: deps.mode(),
    };
  }

  /** The latest look (no new one). */
  get health(): DaemonHealth {
    return {
      ...this.latest,
      handover: this.handoverState(this.latest.handover),
      mode: this.deps.mode(),
    };
  }

  /** The latest lookups went unanswered (confirmed or not yet): keep looking. */
  get silent() {
    return this.memory.silent > 0;
  }

  /** It has not answered long enough to be called lost (a forced restart may end it). */
  get unresponsive() {
    return unresponsive(this.memory, this.now());
  }

  /** The app stopped the daemon on purpose: a crash or loss said before is settled. */
  settle() {
    this.memory = { ...this.memory, down: false, silent: 0, silentSince: 0 };
    if (this.latest.state === 'disconnected')
      this.latest = { ...this.latest, state: 'off', live: 0 };
  }

  /** The app is about to stop the daemon itself: its end is no news. */
  expectStop(ms = EXPECTED_STOP_MS) {
    this.expectedUntil = this.now() + ms;
  }

  /** The state a daemon's list shows (pure apart from the identity checks). */
  fromListing(
    list: ListResult | null,
  ): Pick<
    DaemonHealth,
    'state' | 'reasons' | 'pid' | 'startedAt' | 'version' | 'live' | 'guarded'
  > {
    if (!list) return { state: 'off', reasons: [], live: 0 };
    const reasons = this.deps.staleness(list.daemon);
    return {
      state: reasons.length ? 'outdated' : 'current',
      reasons,
      guarded: list.daemon.guardedShutdown === true,
      pid: list.daemon.pid,
      startedAt: list.daemon.startedAt,
      ...(list.daemon.version && { version: list.daemon.version }),
      live: list.sessions.filter((s) => !s.exit).length,
    };
  }

  /**
   * A look now: the daemon's state, and what is news since the last one (said through
   * `notify`). Looks at the same time share one.
   */
  look(): Promise<DaemonHealth> {
    this.looking ??= this.lookNow().finally(() => (this.looking = null));
    return this.looking;
  }

  private async lookNow(): Promise<DaemonHealth> {
    let list: ListResult | null | Error;
    try {
      list = await this.deps.listing();
    } catch (error) {
      list = error instanceof Error ? error : new Error(String(error));
    }
    return this.observe(list);
  }

  /**
   * A list seen (or a failure to get one), by a look or by any other lookup of the app: the
   * state, and what is news since the last one (said through `notify`).
   */
  observe(list: ListResult | null | Error): DaemonHealth {
    // Turned away (its token or protocol): it answers, so this is no silence.
    const refusedBy =
      list instanceof Error &&
      (list as { code?: string }).code !== undefined &&
      ['auth', 'version'].includes((list as { code?: string }).code!);
    const seen: Omit<DaemonHealth, 'handover' | 'mode'> = refusedBy
      ? { state: 'refused', reasons: [], live: 0, ...(this.latest.pid && { pid: this.latest.pid }) }
      : list instanceof Error
        ? {
            state: 'disconnected',
            reasons: [],
            live: 0,
            ...(this.latest.pid && { pid: this.latest.pid }),
          }
        : this.fromListing(list);
    const expected = this.now() < this.expectedUntil || this.deps.handover.busy;
    const look: HealthLook = { state: seen.state, pid: seen.pid, live: seen.live, at: this.now() };
    const next = healthNotices(this.memory, look, expected);
    this.memory = next.memory;
    // One unanswered lookup is no news: the state shown stays until it is confirmed (no
    // flicker of the banner and the tray). Ended while sessions ran (and not back yet):
    // disconnected, not merely off.
    const silentOnly = seen.state === 'disconnected' && !next.memory.down;
    const state: DaemonState =
      seen.state === 'off' && next.memory.down
        ? 'disconnected'
        : silentOnly
          ? this.latest.state
          : seen.state;
    this.latest = {
      ...(silentOnly ? this.latest : seen),
      state,
      handover: this.handoverState(this.latest.handover),
      mode: this.deps.mode(),
    };
    for (const notice of next.notices) this.deps.notify(notice, this.health);
    return this.health;
  }

  private handoverState(before: HandoverStatus): HandoverStatus {
    const h = this.deps.handover;
    return {
      ...before,
      state: h.busy ? 'running' : h.pending ? 'waiting' : 'idle',
    };
  }

  /**
   * A look, then what follows from it: a waiting handover goes ahead once nothing waits; with
   * `auto`, an earlier install's daemon is handed over once every session is quiet and can be
   * resumed (nothing is ever ended that would not come back).
   */
  async tick(): Promise<void> {
    const health = await this.look();
    const handover = this.deps.handover;
    if (handover.busy || handover.restoring) return;
    if (handover.pending) {
      const result = await handover.tick().catch(() => null);
      if (result?.state === 'done') await this.finish();
      return;
    }
    if (
      health.state !== 'outdated' ||
      !updatesByItself(health.reasons) ||
      this.deps.mode() !== 'auto' ||
      !this.deps.autoAllowed()
    )
      return;
    const plan = await handover.plan(HANDOVER_QUIET_MS).catch(() => null);
    if (!plan || !planClean(plan)) return;
    this.expectStop();
    // By itself: blocked on the way (a session typed into, a launch), it gives up and wakes
    // what it moved back at once; it never waits on a choice the person did not make.
    const result = await handover.run({ quietMs: HANDOVER_QUIET_MS, auto: true });
    if (result.state === 'done') await this.finish();
  }

  /** After the old daemon stopped: the moved sessions come back in a new one. */
  async finish(): Promise<WakeResult> {
    this.expectStop();
    const result = await this.deps.handover.wakeAll();
    this.deps.updated(result);
    await this.look().catch(() => undefined);
    return result;
  }
}
