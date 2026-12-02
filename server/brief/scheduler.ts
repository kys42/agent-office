/** A session as the scheduler sees it, from the office's existing state signals. */
export interface BriefCandidate {
  id: string;
  /** Not working right now: the turn ended, it waits for the person, or it went quiet. */
  settled: boolean;
  /** The newest conversation message's id, null when there is none. */
  latestId: string | null;
  updatedAt: number;
}
export interface SchedulerOptions {
  /** A settled session waits this long before its brief (more may follow). */
  debounceMs: number;
  /** One session's briefs are at least this far apart (manual refreshes excepted). */
  minIntervalMs: number;
  /** At most this many briefs are written at once. */
  concurrency: number;
  /** Only sessions active this recently are briefed on their own. */
  recentMs: number;
}
export interface SchedulerDeps {
  now: () => number;
  setTimer: (run: () => void, ms: number) => unknown;
  clearTimer: (timer: unknown) => void;
  /** Writes one session's brief. Resolves (never rejects) when it is done or skipped. */
  run: (id: string, manual: boolean) => Promise<void>;
  /** The message the stored brief covers, so a session with nothing new is skipped. */
  covered: (id: string) => string | null;
  /** Something changed that the screens show (queued, running, finished). */
  changed?: () => void;
}

/**
 * When briefs are written. Sessions are watched only through `observe` (each published office);
 * a session that settled with something new is briefed after `debounceMs`, no sooner than
 * `minIntervalMs` after its last brief, `concurrency` at a time. A session that starts working
 * again before its turn cancels it. Holds no timer while nothing waits.
 */
export class BriefScheduler {
  private timers = new Map<string, unknown>();
  private queue: { id: string; manual: boolean }[] = [];
  private active = new Set<string>();
  private lastRun = new Map<string, number>();
  /**
   * The newest message each session was automatically briefed for, success or not: a failed run
   * (timeout, budget, invalid answer) is not retried on its own for the same messages — only new
   * messages or "지금 갱신" try again, so one bad transcript never bills every interval.
   */
  private attempted = new Map<string, string>();
  private stopped = false;
  constructor(
    private deps: SchedulerDeps,
    private options: SchedulerOptions,
  ) {}
  configure(options: Partial<SchedulerOptions>) {
    this.options = { ...this.options, ...options };
    // Waiting timers were set for the old interval: drop them, the next office sets them again.
    for (const id of [...this.timers.keys()]) this.cancel(id);
    this.pump();
  }
  isRunning(id: string) {
    return this.active.has(id);
  }
  isPending(id: string) {
    return this.active.has(id) || this.queue.some((q) => q.id === id);
  }
  /** How many timers wait (tests: none while nothing is due). */
  get waiting() {
    return this.timers.size;
  }
  observe(candidates: readonly BriefCandidate[]) {
    if (this.stopped) return;
    const now = this.deps.now();
    const seen = new Set<string>();
    for (const c of candidates) {
      seen.add(c.id);
      const due =
        c.settled &&
        !!c.latestId &&
        c.latestId !== this.deps.covered(c.id) &&
        c.latestId !== this.attempted.get(c.id) &&
        now - c.updatedAt <= this.options.recentMs;
      if (!due) {
        this.cancel(c.id);
        continue;
      }
      if (this.timers.has(c.id) || this.isPending(c.id)) continue;
      const last = this.lastRun.get(c.id);
      const wait = Math.max(
        this.options.debounceMs,
        last === undefined ? 0 : last + this.options.minIntervalMs - now,
      );
      this.timers.set(
        c.id,
        this.deps.setTimer(() => {
          this.timers.delete(c.id);
          this.attempted.set(c.id, c.latestId!);
          this.enqueue(c.id, false);
        }, wait),
      );
    }
    // A session that left the office (archived, hidden, excluded) waits no more.
    for (const id of [...this.timers.keys()]) if (!seen.has(id)) this.cancel(id);
  }
  /** "지금 갱신": now, past the debounce and the interval, still within the concurrency cap. */
  request(id: string) {
    if (this.stopped) return;
    this.cancel(id);
    if (this.active.has(id)) return;
    // Already waiting its turn: it moves to the front as a manual one.
    this.queue = this.queue.filter((q) => q.id !== id);
    this.enqueue(id, true);
  }
  private cancel(id: string) {
    const timer = this.timers.get(id);
    if (timer === undefined) return;
    this.deps.clearTimer(timer);
    this.timers.delete(id);
  }
  private enqueue(id: string, manual: boolean) {
    if (this.stopped) return;
    // A manual request goes ahead of automatic ones.
    if (manual) this.queue.unshift({ id, manual });
    else this.queue.push({ id, manual });
    this.deps.changed?.();
    this.pump();
  }
  private pump() {
    while (!this.stopped && this.active.size < this.options.concurrency && this.queue.length) {
      const { id, manual } = this.queue.shift()!;
      this.active.add(id);
      void this.deps
        .run(id, manual)
        .catch(() => {})
        .finally(() => {
          this.active.delete(id);
          this.lastRun.set(id, this.deps.now());
          this.deps.changed?.();
          this.pump();
        });
    }
  }
  /** Turned off or quitting: nothing waits and nothing new starts. */
  stop() {
    this.stopped = true;
    for (const id of [...this.timers.keys()]) this.cancel(id);
    this.queue = [];
  }
}
