/** A session as the scheduler sees it, from the office's existing signals. */
export interface BriefCandidate {
  id: string;
  /**
   * The newest message a brief would read — the person's request or the agent's answer — or
   * null when there is none. A new one is the event a brief follows.
   */
  latestId: string | null;
  updatedAt: number;
}
export interface SchedulerOptions {
  /** Events of one session this close together share one run (a request, then its reply). */
  debounceMs: number;
  /** At most this many briefs are written at once (a safety cap). */
  concurrency: number;
  /** Only sessions active this recently are briefed on their own. */
  recentMs: number;
}
export interface SchedulerDeps {
  now: () => number;
  setTimer: (run: () => void, ms: number) => unknown;
  clearTimer: (timer: unknown) => void;
  /**
   * Writes one session's brief. Resolves (never rejects) when it is done or skipped; `busy` when
   * another collector holds the session, so the same message is tried again later.
   */
  run: (id: string, manual: boolean) => Promise<void | 'busy'>;
  /** The newest message the brief has read (or was last tried with), so nothing runs twice. */
  covered: (id: string) => string | null;
  /** Something changed that the screens show (queued, running, finished). */
  changed?: () => void;
}

/**
 * When briefs are written: on events, not on a clock. A session whose newest request or answer
 * is one its brief has not read gets a run `debounceMs` later (a newer event in the meantime
 * starts the wait again, so a request and its quick reply share one run), `concurrency` at a
 * time. Each message is run for once on its own, whatever the outcome; "지금 갱신" asks again.
 * Holds no timer while nothing waits.
 */
export class BriefScheduler {
  private timers = new Map<string, { timer: unknown; latestId: string }>();
  private queue: { id: string; manual: boolean }[] = [];
  private active = new Set<string>();
  /** The newest message each session was automatically queued for, success or not. */
  private attempted = new Map<string, string>();
  private stopped = false;
  constructor(
    private deps: SchedulerDeps,
    private options: SchedulerOptions,
  ) {}
  configure(options: Partial<SchedulerOptions>) {
    this.options = { ...this.options, ...options };
    this.pump();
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
        !!c.latestId &&
        c.latestId !== this.deps.covered(c.id) &&
        c.latestId !== this.attempted.get(c.id) &&
        now - c.updatedAt <= this.options.recentMs;
      if (!due) {
        this.cancel(c.id);
        continue;
      }
      const waiting = this.timers.get(c.id);
      if (waiting?.latestId === c.latestId || this.queue.some((q) => q.id === c.id)) continue;
      // A newer event while waiting starts the wait again: one run for the burst.
      this.cancel(c.id);
      const latestId = c.latestId!;
      this.timers.set(c.id, {
        latestId,
        timer: this.deps.setTimer(() => {
          this.timers.delete(c.id);
          this.attempted.set(c.id, latestId);
          this.enqueue(c.id, false);
        }, this.options.debounceMs),
      });
    }
    // A session that left the office (archived, hidden, excluded) waits no more.
    for (const id of [...this.timers.keys()]) if (!seen.has(id)) this.cancel(id);
  }
  /** "지금 갱신": now, past the debounce, still within the concurrency cap. */
  request(id: string) {
    if (this.stopped) return;
    this.cancel(id);
    if (this.active.has(id)) return;
    // Already waiting its turn: it moves to the front as a manual one.
    this.queue = this.queue.filter((q) => q.id !== id);
    this.enqueue(id, true);
  }
  private cancel(id: string) {
    const waiting = this.timers.get(id);
    if (!waiting) return;
    this.deps.clearTimer(waiting.timer);
    this.timers.delete(id);
  }
  private enqueue(id: string, manual: boolean) {
    if (this.stopped) return;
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
        .then((result) => {
          // Not consumed: another collector had the session; the next office tries again.
          if (result === 'busy') this.attempted.delete(id);
        })
        .catch(() => {})
        .finally(() => {
          this.active.delete(id);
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
