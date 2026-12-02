import type { HandoverPlan, HandoverSession, HandoverStatus } from '../src/shared/term-daemon.js';
import { SleepError, sleepBlock, type SleepCandidate, type SleptSession } from './term-sleep.js';

/**
 * Handing the built-in terminal over to a new daemon (#458, docs/development/TERM-HOST.md): a
 * daemon left by an earlier install keeps running (by design it outlives the app), and sessions
 * it starts may not read protected folders. A handover moves what can move and never ends work
 * on its own:
 *
 * - A session whose conversation can be resumed and that is quiet is put to sleep the way an
 *   idle one is (desktop/term-sleep.ts, recorded with `handover`), and resumed in the new daemon
 *   in the same folder; a window or the manager that showed it shows the new one.
 * - One at work, waiting for an answer, with other work under it, or active a moment ago is
 *   waited for: never ended without the person's say-so.
 * - One that cannot be resumed (a shell, a program the office does not know) is listed: only a
 *   handover the person forces ends it.
 * - The old daemon stops only once nothing would be lost, or the person agreed.
 *
 * The plan is pure (`planHandover`); `DaemonHandover` runs it with main's pieces.
 */

/** How long a session must have been without output or input to move by itself. */
export const HANDOVER_QUIET_MS = 60_000;
/** The same when the person asked (업데이트): only a moment, so typing is not cut off. */
export const HANDOVER_ASKED_QUIET_MS = 5_000;

/** Pure: what a handover would do now with each live session. */
export function planHandover(
  candidates: SleepCandidate[],
  options: {
    now: number;
    quietMs: number;
    /** The built-in launch is on: a resumed session can start. Off, nothing can move. */
    canResume: boolean;
    name: (c: SleepCandidate) => string;
  },
): HandoverPlan {
  const plan: HandoverPlan = { move: [], wait: [], lose: [] };
  for (const c of candidates) {
    if (!c.live) continue;
    const entry = (why?: HandoverSession['why']): HandoverSession => ({
      id: c.id,
      name: options.name(c),
      ...(why && { why }),
    });
    // The person asked (manual): a window on it does not hold it; work and waiting do.
    const block = sleepBlock(c, options.now, 0, true);
    if (block === 'unknown') plan.lose.push(entry('unknown'));
    else if (!options.canResume) plan.lose.push(entry('off'));
    else if (block === 'busy') plan.wait.push(entry('busy'));
    else if (options.now - c.lastActivity < options.quietMs) plan.wait.push(entry('active'));
    else plan.move.push(entry());
  }
  return plan;
}

/** Nothing waits and nothing is lost: it may go ahead without asking. */
export const planClean = (plan: HandoverPlan) => !plan.wait.length && !plan.lose.length;

/**
 * Whether a handover the person allowed may go ahead now: nothing waits, and every session it
 * would lose is one the person agreed to lose (a new one that cannot move asks again).
 */
export function planAllowed(plan: HandoverPlan, consented: ReadonlySet<string>): boolean {
  return !plan.wait.length && plan.lose.every((s) => consented.has(s.id));
}

export interface HandoverDeps {
  /** Live sessions as the sleep decision sees them; null when no daemon answers. */
  look(): Promise<SleepCandidate[] | null>;
  canResume(): boolean;
  /** A session's name for the person (empty while screen content is hidden). */
  name(c: SleepCandidate): string;
  /** Where a session shows now: its own window, the manager's selection. */
  view(session: string): NonNullable<SleptSession['handover']>;
  /**
   * Records it (as asleep, with `handover`) and ends it (`TermSleeper.handOver`): unless
   * `force`, only when still quiet for `quietMs` and not at work.
   */
  handOver(
    session: string,
    view: NonNullable<SleptSession['handover']>,
    force: boolean,
    quietMs: number,
  ): Promise<boolean>;
  /**
   * Stops the old daemon (ending whatever still runs there); answers whether it is gone. `allow`:
   * the live sessions it may end (moved, or agreed to): it refuses when any other runs.
   */
  shutdown(allow: string[], daemon?: { pid: number; startedAt: number }): Promise<boolean>;
  /**
   * Resolves once no built-in launch is under way (one started before the handover must finish
   * creating its session before the plan is taken; new ones wait for `settled`).
   */
  quiesce?(): Promise<void>;
  /** The daemon that runs now (null: none), for a wait bound to the one agreed about. */
  daemon?(): Promise<{ pid: number; startedAt: number } | null>;
  /**
   * Waits before waking a moved session back again (`restore`): its agent was only signalled,
   * and until it has exited the duplicate check still finds it running. Default 1, 2, 4 s.
   */
  retryMs?: number[];
  /** Asleep records a handover left, to wake in the new daemon. */
  records(): SleptSession[];
  /** Resumes one in the new daemon; answers the new session's id (null: not seen yet). */
  wake(id: string): Promise<string | null>;
  /** Shows a woken session where the old one (`previous`) showed, in place of it. */
  reattach(
    session: string,
    view: NonNullable<SleptSession['handover']>,
    previous: string,
  ): Promise<void>;
  now(): number;
}

export interface HandoverResult {
  /** `blocked`: something waits or would be lost without consent; nothing was ended. */
  state: 'done' | 'blocked' | 'failed';
  plan: HandoverPlan;
  /** Sessions put to sleep for the move. */
  moved: number;
  /** Ended without coming back (forced). */
  lost: number;
  error?: string;
}

export interface WakeResult {
  woke: number;
  /** Started, maybe, but not seen: never retried (it may run), said as unconfirmed. */
  uncertain?: number;
  /** Still asleep (listed as 잠듦: the person can wake them). */
  failed: number;
  errors: string[];
}

/**
 * One handover at a time: `run` moves what can move and stops the old daemon; `wakeAll` then
 * brings the moved sessions back in the new one (separately, so a launch that asked for the
 * handover can finish first: launches share one queue).
 */
export class DaemonHandover {
  private running = false;
  private settling: Promise<void> = Promise.resolve();
  private waiting: {
    consented: Set<string>;
    quietMs: number;
    /** The daemon the person agreed about: gone or replaced, the wait is over. */
    daemon?: { pid: number; startedAt: number };
  } | null = null;
  private waking = false;
  /** The record being woken now. */
  private current: SleptSession | null = null;
  private lastError = '';

  constructor(private readonly deps: HandoverDeps) {}

  get busy() {
    return this.running;
  }

  /** Sessions a handover moved are being woken back (`restore`): their launches skip checks. */
  get restoring() {
    return this.waking;
  }

  /** It waits for sessions to become free (작업 끝나면 자동으로). */
  get pending() {
    return !!this.waiting;
  }

  /** What it would do now (`quietMs`: how long counts as quiet). */
  async plan(quietMs = HANDOVER_ASKED_QUIET_MS): Promise<HandoverPlan | null> {
    const candidates = await this.deps.look();
    if (!candidates) return null;
    return planHandover(candidates, {
      now: this.deps.now(),
      quietMs,
      canResume: this.deps.canResume(),
      name: (c) => this.deps.name(c),
    });
  }

  async status(): Promise<HandoverStatus> {
    const plan = await this.plan().catch(() => null);
    return {
      state: this.running ? 'running' : this.waiting ? 'waiting' : 'idle',
      ...(plan && { plan }),
      ...(this.lastError && { error: this.lastError }),
    };
  }

  /**
   * Go ahead by itself once nothing waits (the person chose 작업 끝나면 자동으로); `consented`:
   * sessions the person agreed to lose. Sessions must then have been quiet for `quietMs`.
   */
  waitForQuiet(
    consented: Iterable<string> = [],
    quietMs = HANDOVER_QUIET_MS,
    daemon?: { pid: number; startedAt: number },
  ) {
    this.waiting = { consented: new Set(consented), quietMs, ...(daemon && { daemon }) };
  }

  cancel() {
    this.waiting = null;
  }

  /**
   * Hands over now. `consented`: sessions the person agreed to end (named in a dialog). With
   * `force`, the person also agreed to interrupt the work of those listed in `consented` (the
   * ones that can be resumed are resumed). A session in the fresh plan that the person never saw
   * (it started or changed meanwhile) is never ended: the run is `blocked` and nothing ends.
   * Right before the old daemon stops, its live sessions are listed once more: anything there
   * that was neither moved nor agreed to (a launch that slipped in) stops it too.
   */
  async run(
    options: {
      force?: boolean;
      /** Sessions the person agreed to lose (they cannot come back). */
      consented?: ReadonlySet<string>;
      /**
       * With `force`: resumable sessions at work the person agreed to interrupt (resumed after).
       * Never consent to lose them: one that can no longer be resumed blocks the run.
       */
      interrupt?: ReadonlySet<string>;
      /** The daemon the person approved (pid and start): another one now, nothing happens. */
      expect?: { pid: number; startedAt: number };
      quietMs?: number;
      /**
       * A handover nobody asked for (the `auto` setting): it never turns into a wait. Blocked
       * after moving some, any run wakes those back right after it (never inside it: their
       * launches share the queue a caller may hold).
       */
      auto?: boolean;
    } = {},
  ): Promise<HandoverResult> {
    const empty: HandoverPlan = { move: [], wait: [], lose: [] };
    if (this.running || this.waking) return { state: 'blocked', plan: empty, moved: 0, lost: 0 };
    this.running = true;
    let release!: () => void;
    this.settling = new Promise<void>((resolve) => (release = resolve));
    let restore = false;
    const blocked = (plan: HandoverPlan, moved: number, error: string): HandoverResult => {
      this.lastError = error;
      // Moved ones are asleep: back where they were at once (a wait, if chosen, moves them again).
      restore = moved > 0;
      return { state: 'blocked', plan, moved, lost: 0, error };
    };
    try {
      await this.deps.quiesce?.();
      // The daemon this run is about: the one approved, else the one there now. Checked again
      // before anything moves and before it stops; another one then (or none), it gives up.
      const daemonNow = async () =>
        this.deps.daemon ? await this.deps.daemon().catch(() => null) : undefined;
      const same = (
        a?: { pid: number; startedAt: number } | null,
        b?: { pid: number; startedAt: number } | null,
      ) => !!a && !!b && a.pid === b.pid && a.startedAt === b.startedAt;
      const planned = options.expect ?? (await daemonNow()) ?? undefined;
      if (this.deps.daemon && !planned) return { state: 'blocked', plan: empty, moved: 0, lost: 0 };
      const quietMs = options.quietMs ?? HANDOVER_ASKED_QUIET_MS;
      const plan = (await this.plan(quietMs)) ?? empty;
      if (this.deps.daemon && !same(planned, await daemonNow())) return blocked(plan, 0, 'changed');
      const consented = options.consented ?? new Set<string>();
      const agreed = (id: string) => consented.has(id);
      // Forced or not, only what the person saw may end: waiting work only when forced and named
      // to be interrupted; anything lost only when named to be lost.
      const interrupt = options.interrupt ?? new Set<string>();
      const allowed = options.force
        ? plan.wait.every((s) => interrupt.has(s.id)) && plan.lose.every((s) => agreed(s.id))
        : planAllowed(plan, consented);
      if (!allowed) return { state: 'blocked', plan, moved: 0, lost: 0 };
      // Forced: named work that can be resumed is resumed too (interrupted, not lost).
      const moving = [
        ...plan.move.map((s) => ({ s, force: false })),
        ...(options.force ? plan.wait.map((s) => ({ s, force: true })) : []),
      ];
      const ended = new Set<string>();
      let moved = 0;
      let lost = plan.lose.length;
      for (const { s, force } of moving) {
        try {
          if (await this.deps.handOver(s.id, this.deps.view(s.id), force, quietMs)) {
            moved++;
            ended.add(s.id);
          } else throw new SleepError('active');
        } catch (error) {
          // Changed since the plan (it became busy, it printed), or not recorded to come back:
          // never ended without asking (consent to interrupt is no consent to lose it).
          return blocked(plan, moved, (error as Error).message);
        }
      }
      // The last look: every live session left is one the person agreed to end.
      const left = await this.deps.look().catch(() => undefined);
      if (
        left === undefined ||
        (left ?? []).some((c) => c.live && !ended.has(c.id) && !agreed(c.id))
      )
        return blocked(plan, moved, 'changed');
      if (this.deps.daemon && !same(planned, await daemonNow()))
        return blocked(plan, moved, 'changed');
      if (
        !(await this.deps.shutdown(
          [...ended, ...[...consented].filter((id) => !ended.has(id))],
          planned ?? undefined,
        ))
      ) {
        this.lastError = 'shutdown';
        // The old daemon still runs: what moved comes back there.
        restore = moved > 0;
        return { state: 'failed', plan, moved, lost: 0, error: this.lastError };
      }
      this.waiting = null;
      this.lastError = '';
      return { state: 'done', plan, moved, lost };
    } finally {
      this.running = false;
      release();
      if (restore) setTimeout(() => void this.restore().catch(() => undefined), 0);
    }
  }

  /**
   * Wakes the sessions a handover moved where the daemon runs now, without handing over (a
   * handover given up, or cancelled, or one left by an app that quit).
   */
  async restore(): Promise<WakeResult> {
    if (this.running || this.waking) return { woke: 0, failed: 0, errors: [] };
    this.waking = true;
    try {
      const total: WakeResult = { woke: 0, failed: 0, errors: [] };
      // A session just ended is still exiting (up to its kill grace): a refused wake is tried
      // again a few times before it is left asleep.
      for (const delay of [0, ...(this.deps.retryMs ?? [1_000, 2_000, 4_000])]) {
        if (!this.deps.records().length) break;
        if (delay) await new Promise((r) => setTimeout(r, delay));
        const round = await this.wakeAll();
        total.woke += round.woke;
        total.uncertain = (total.uncertain ?? 0) + (round.uncertain ?? 0);
        total.failed = round.failed;
        total.errors = round.errors;
        if (!round.failed) break;
      }
      return total;
    } finally {
      this.waking = false;
    }
  }

  /** Resolves once no handover runs (a launch waits for it: nothing starts mid-handover). */
  settled(): Promise<void> {
    return this.running ? this.settling : Promise.resolve();
  }

  /** The waiting handover, when nothing waits any more (a look now and then); else null. */
  async tick(): Promise<HandoverResult | null> {
    const waiting = this.waiting;
    if (!waiting || this.running || this.waking) return null;
    const { consented, quietMs } = waiting;
    // Agreed about one daemon: another one now (or none) ends the wait, nothing moves.
    if (waiting.daemon && this.deps.daemon) {
      const now = await this.deps.daemon().catch(() => undefined);
      if (now === undefined) return null;
      if (!now || now.pid !== waiting.daemon.pid || now.startedAt !== waiting.daemon.startedAt) {
        if (this.waiting === waiting) this.waiting = null;
        return null;
      }
    }
    const plan = await this.plan(quietMs).catch(() => null);
    // Stopped (기다리지 않기) or replaced while it looked: that wait is over.
    if (this.waiting !== waiting) return null;
    if (!plan || !planAllowed(plan, consented)) return null;
    return this.run({ consented, quietMs });
  }

  /** Wakes every session a handover put to sleep, in the new daemon, where it showed. */
  async wakeAll(): Promise<WakeResult> {
    const result: WakeResult = { woke: 0, failed: 0, errors: [] };
    for (const record of [...this.deps.records()]) {
      this.current = record;
      try {
        const next = await this.deps.wake(record.id);
        if (next === null) {
          result.uncertain = (result.uncertain ?? 0) + 1;
          continue;
        }
        result.woke++;
        if (next && record.handover && (record.handover.window || record.handover.manager))
          await this.deps.reattach(next, record.handover, record.id).catch(() => undefined);
      } catch (error) {
        result.failed++;
        result.errors.push((error as Error).message);
      } finally {
        this.current = null;
      }
    }
    return result;
  }

  /** This launch is a moved session being woken back by `restore` (it skips the launch checks). */
  restores(target: { provider: string; nativeId?: string }) {
    const r = this.current;
    return this.waking && !!r && r.provider === target.provider && r.nativeId === target.nativeId;
  }
}
