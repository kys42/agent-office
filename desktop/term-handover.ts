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
  /** Records it (as asleep, with `handover`) and ends it (`TermSleeper.handOver`). */
  handOver(
    session: string,
    view: NonNullable<SleptSession['handover']>,
    force: boolean,
  ): Promise<boolean>;
  /** Stops the old daemon (ending whatever still runs there); answers whether it is gone. */
  shutdown(): Promise<boolean>;
  /** Asleep records a handover left, to wake in the new daemon. */
  records(): SleptSession[];
  /** Resumes one in the new daemon; answers the new session's id (null: not seen yet). */
  wake(id: string): Promise<string | null>;
  /** Shows a woken session where the old one showed. */
  reattach(session: string, view: NonNullable<SleptSession['handover']>): Promise<void>;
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
  private waiting: { consented: Set<string> } | null = null;
  private lastError = '';

  constructor(private readonly deps: HandoverDeps) {}

  get busy() {
    return this.running;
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

  /** Go ahead by itself once nothing waits; `consented`: sessions the person agreed to lose. */
  waitForQuiet(consented: Iterable<string> = []) {
    this.waiting = { consented: new Set(consented) };
  }

  cancel() {
    this.waiting = null;
  }

  /**
   * Hands over now. `force`: the person agreed to end whatever cannot move (and to interrupt
   * the work of those that can be resumed: they are resumed too). Without it, a plan that waits
   * or loses (beyond `consented`) is `blocked` and nothing is ended.
   */
  async run(
    options: { force?: boolean; consented?: ReadonlySet<string>; quietMs?: number } = {},
  ): Promise<HandoverResult> {
    const empty: HandoverPlan = { move: [], wait: [], lose: [] };
    if (this.running) return { state: 'blocked', plan: empty, moved: 0, lost: 0 };
    this.running = true;
    try {
      const plan = (await this.plan(options.quietMs)) ?? empty;
      const consented = options.consented ?? new Set<string>();
      if (!options.force && !planAllowed(plan, consented))
        return { state: 'blocked', plan, moved: 0, lost: 0 };
      // Forced: work that can be resumed is resumed too (interrupted, not lost).
      const moving = [
        ...plan.move,
        ...(options.force ? plan.wait.filter((s) => s.why !== 'off') : []),
      ];
      let moved = 0;
      let lost = plan.lose.length;
      for (const s of moving) {
        try {
          if (await this.deps.handOver(s.id, this.deps.view(s.id), !!options.force)) moved++;
          else if (!options.force) throw new SleepError('active');
          else lost++;
        } catch (error) {
          // Changed since the plan (it became busy, it printed): never ended without asking.
          if (!options.force) {
            this.lastError = (error as Error).message;
            this.waiting ??= { consented: new Set(consented) };
            return { state: 'blocked', plan, moved, lost: 0, error: this.lastError };
          }
          lost++;
        }
      }
      if (!(await this.deps.shutdown())) {
        this.lastError = 'shutdown';
        return { state: 'failed', plan, moved, lost: 0, error: this.lastError };
      }
      this.waiting = null;
      this.lastError = '';
      return { state: 'done', plan, moved, lost };
    } finally {
      this.running = false;
    }
  }

  /** The waiting handover, when nothing waits any more (a look now and then); else null. */
  async tick(): Promise<HandoverResult | null> {
    if (!this.waiting || this.running) return null;
    const plan = await this.plan().catch(() => null);
    if (!plan || !planAllowed(plan, this.waiting.consented)) return null;
    return this.run({ consented: this.waiting.consented });
  }

  /** Wakes every session a handover put to sleep, in the new daemon, where it showed. */
  async wakeAll(): Promise<WakeResult> {
    const result: WakeResult = { woke: 0, failed: 0, errors: [] };
    for (const record of [...this.deps.records()]) {
      try {
        const next = await this.deps.wake(record.id);
        result.woke++;
        if (next && record.handover && (record.handover.window || record.handover.manager))
          await this.deps.reattach(next, record.handover).catch(() => undefined);
      } catch (error) {
        result.failed++;
        result.errors.push((error as Error).message);
      }
    }
    return result;
  }
}
