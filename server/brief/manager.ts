import { briefUsageSummary } from './usage-index.js';
import os from 'node:os';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import type { OfficeNotice, Preferences, Session } from '../../src/shared/types.js';
import { isVeiled } from '../../src/shared/veil.js';
import {
  BRIEF_CONCURRENCY,
  BRIEF_DEBOUNCE_MS,
  BRIEF_PATCH_JSON_SCHEMA,
  BRIEF_RECENT_MS,
  BRIEF_TIMEOUT_MS,
  applyBriefPatch,
  briefEligible,
  briefIsEmpty,
  emptyBrief,
  briefModel,
  briefSettings,
  latestBriefMessage,
  type BriefEngine,
  type BriefUsageSummary,
  type BriefView,
  type ResolvedBriefSettings,
} from '../../src/shared/brief.js';
import { getLocale } from '../../src/shared/i18n/index.js';
import { BRIEF_ENGINE_ADAPTERS, type BriefEngineAdapter } from './engines.js';
import { buildBriefInput } from './input.js';
import { BriefRunner, findCli } from './runner.js';
import { BriefScheduler, type BriefCandidate } from './scheduler.js';
import { BriefStore } from './store.js';
import { BRIEF_RUNNER_DIR } from '../internal-runs.js';

export interface BriefManagerDeps {
  dataDir: string;
  /** One session with its recent conversation (the store's normalized model), or null. */
  session: (id: string) => Session | null;
  adapters?: Record<BriefEngine, BriefEngineAdapter>;
  runner?: BriefRunner;
  findCli?: (name: string) => Promise<string | null>;
  /** The person's home and environment (an engine's own config is read from them). */
  home?: string;
  env?: NodeJS.ProcessEnv;
  /** The saved preferences (another collector on the same data may have changed them). */
  prefs?: () => Pick<Preferences, 'sessionBrief'>;
  now?: () => number;
  setTimer?: (run: () => void, ms: number) => unknown;
  clearTimer?: (timer: unknown) => void;
}
/** The office's colleagues a brief is kept for: local, shown, top-level conversations. */
export function briefCandidates(
  sessions: readonly Session[],
  notices: readonly OfficeNotice[] = [],
): BriefCandidate[] {
  return sessions
    .filter(
      (s) =>
        briefEligible(s) &&
        // Hidden by the person, by the office's own rule (a new conversation brings it back).
        !isVeiled([s], notices as OfficeNotice[]),
    )
    .map((s) => ({
      id: s.id,
      // The snapshot carries a few recent events; its activity names the latest message when
      // tool calls pushed it out of them.
      latestId:
        latestBriefMessage(s.events)?.id ??
        (s.activity && ['request', 'reply'].includes(s.activity.kind)
          ? (s.activity.eventId ?? null)
          : null),
      updatedAt: s.updatedAt,
    }));
}

/**
 * The session brief beta (#462) inside the collector. Off, it holds nothing: no scheduler, no
 * timer, no process, no file. On, it watches each published office through `observe`, writes
 * briefs with the chosen engine and keeps them (and each run's usage) under the data folder.
 * `change` fires whenever what the screens show changed (a brief, a run starting or ending).
 */
export class BriefManager extends EventEmitter {
  private settings: ResolvedBriefSettings = briefSettings(undefined);
  private scheduler: BriefScheduler | null = null;
  private runner: BriefRunner;
  private adapters: Record<BriefEngine, BriefEngineAdapter>;
  private errors = new Map<string, { at: number; message: string }>();
  /** The message each stored brief covers, read from disk once per session. */
  private coveredIds = new Map<string, string | null>();
  private version = 0;
  /** Bumped when turned off, quit or switched: work prepared before it never starts. */
  private generation = 0;
  readonly store: BriefStore;
  readonly runnerDir: string;
  constructor(private deps: BriefManagerDeps) {
    super();
    this.store = new BriefStore(path.join(deps.dataDir, 'briefs'));
    // Absolute: Codex gets it again in argv (`-C`, `--output-schema`) from inside it.
    this.runnerDir = path.resolve(deps.dataDir, BRIEF_RUNNER_DIR);
    this.runner = deps.runner ?? new BriefRunner();
    this.adapters = deps.adapters ?? BRIEF_ENGINE_ADAPTERS;
  }
  private now() {
    return this.deps.now?.() ?? Date.now();
  }
  get enabled() {
    return this.settings.enabled;
  }
  /** Follows the preferences: turning on starts watching, turning off stops everything. */
  sync(prefs: Pick<Preferences, 'sessionBrief'>) {
    const next = briefSettings(prefs.sessionBrief);
    const was = this.settings;
    this.settings = next;
    if (!next.enabled || was.engine !== next.engine || briefModel(was) !== briefModel(next))
      this.generation++;
    if (!next.enabled) {
      if (this.scheduler) {
        this.scheduler.stop();
        this.scheduler = null;
        void this.runner.stopAll();
        this.bump();
      }
      return;
    }
    const options = {
      debounceMs: BRIEF_DEBOUNCE_MS,
      concurrency: BRIEF_CONCURRENCY,
      recentMs: BRIEF_RECENT_MS,
    };
    if (this.scheduler) {
      if (was.engine !== next.engine) this.bump();
      return;
    }
    this.scheduler = new BriefScheduler(
      {
        now: () => this.now(),
        setTimer: this.deps.setTimer ?? ((run, ms) => setTimeout(run, ms).unref()),
        clearTimer: this.deps.clearTimer ?? ((t) => clearTimeout(t as NodeJS.Timeout)),
        run: (id, manual) => this.write(id, manual),
        covered: (id) => this.covered(id),
        changed: () => this.bump(),
      },
      options,
    );
    this.bump();
  }
  /**
   * The newest message a session's brief has read, or was last automatically tried with (kept on
   * disk, so a restart does not send a failed run's messages again). Manual refreshes ignore it.
   */
  private covered(id: string) {
    if (!this.coveredIds.has(id))
      this.coveredIds.set(id, this.store.attempt(id) ?? (this.store.read(id)?.lastEventId || null));
    return this.coveredIds.get(id)!;
  }
  /** The sessions the last published office allows a brief for (shown, not hidden). */
  private visible = new Set<string>();
  /** Each office the collector publishes. A no-op while off. */
  observe(sessions: readonly Session[], notices: readonly OfficeNotice[] = []) {
    if (!this.scheduler) return;
    const candidates = briefCandidates(sessions, notices);
    this.visible = new Set(candidates.map((c) => c.id));
    this.scheduler.observe(candidates);
  }
  /**
   * Whether `id` may be sent now: still briefed (not archived, a helper or a scheduled run),
   * still shown in the office (not hidden, excluded or turned off) and the beta still on. Asked
   * right before the conversation leaves, after every await.
   */
  private sendable(id: string, engine: BriefEngine) {
    // The saved settings, not only this process's: another collector on the same data may have
    // turned the beta off or switched the engine the person agreed to.
    if (this.deps.prefs) this.sync(this.deps.prefs());
    if (!this.settings.enabled || this.settings.engine !== engine || !this.visible.has(id))
      return null;
    const session = this.deps.session(id);
    // Hidden since the last office (perhaps by another collector): the stored session says so.
    if (!session || !briefEligible(session) || isVeiled([session], [])) return null;
    return session;
  }
  /**
   * What changes when anything the panel shows changes; absent while off. Includes the shared
   * ledger's revision, so a brief another collector on the same data wrote shows here too.
   */
  stamp(): string | undefined {
    return this.settings.enabled ? `${this.version}:${this.store.revision()}` : undefined;
  }
  private bump() {
    this.version++;
    this.emit('change');
  }
  view(id: string): BriefView {
    if (!this.settings.enabled) return { brief: null, running: false, error: null };
    const brief = this.store.read(id);
    return {
      brief,
      running: this.scheduler?.isPending(id) ?? false,
      // An error older than the stored brief (another collector succeeded since) is over.
      error: ((e) => (e && brief && e.at < brief.updatedAt ? null : e))(
        this.errors.get(id) ?? null,
      ),
    };
  }
  refresh(id: string) {
    if (!this.scheduler) throw new Error('Session brief is off');
    this.scheduler.request(id);
  }
  usage(): Promise<BriefUsageSummary> {
    return briefUsageSummary(this.store.dir, this.now());
  }
  private fail(id: string, message: string) {
    this.errors.set(id, { at: this.now(), message });
  }
  /** One brief: skipped when there is nothing new; one engine run otherwise. */
  private async write(id: string, manual: boolean): Promise<void | 'busy'> {
    if (this.deps.prefs) this.sync(this.deps.prefs());
    const settings = this.settings;
    const generation = this.generation;
    if (!settings.enabled || !this.sendable(id, settings.engine)) return;
    const adapter = this.adapters[settings.engine];
    const refused = await adapter.preflight?.(
      this.deps.env ?? process.env,
      this.deps.home ?? os.homedir(),
    );
    if (refused) return this.fail(id, refused);
    const binary = await (this.deps.findCli ?? findCli)(adapter.command);
    if (!binary) return this.fail(id, `cli-missing:${adapter.command}`);
    // Turned off (or switched) while the CLI was looked up: nothing is sent.
    if (generation !== this.generation) return;
    const release = this.store.claim(id, BRIEF_TIMEOUT_MS + 60_000, this.now());
    if (!release) return 'busy' as const;
    try {
      // Under the claim: the brief as another collector may just have left it, and the session
      // as it is now (archived, hidden or excluded since it was queued: nothing is sent).
      const session = this.sendable(id, settings.engine);
      if (!session) return;
      const previous = this.store.read(id);
      const input = buildBriefInput({
        events: session.events,
        previous,
        locale: getLocale(),
        // A title made from the first request would repeat old conversation on every run: only
        // a name the person gave or the agent's own.
        title: session.alias || (session.nativeTitle ? session.title : ''),
        project: session.project,
      });
      if (!input) {
        // Nothing new: a manual refresh of a session with no brief says why.
        if (manual && !previous) this.fail(id, 'empty');
        return;
      }
      // Another collector already tried these messages (perhaps it failed): not again on its own.
      if (!manual && this.store.attempt(id) === input.source.id) return;
      await this.spawnBrief(id, adapter, binary, settings, input, generation, release.whileOwned);
    } finally {
      release();
    }
  }
  private async spawnBrief(
    id: string,
    adapter: BriefEngineAdapter,
    binary: string,
    settings: ResolvedBriefSettings,
    input: NonNullable<ReturnType<typeof buildBriefInput>>,
    generation: number,
    whileOwned: (action: () => void) => void,
  ) {
    const schemaFile = path.join(this.runnerDir, 'brief-patch.schema.json');
    try {
      mkdirSync(this.runnerDir, { recursive: true, mode: 0o700 });
      writeFileSync(schemaFile, JSON.stringify(BRIEF_PATCH_JSON_SCHEMA), { mode: 0o600 });
    } catch {
      return this.fail(id, 'runner-dir');
    }
    const model = briefModel(settings);
    if (generation !== this.generation) return;
    // These messages were tried: not again on their own, whatever the outcome, even after a
    // restart. A manual refresh still can.
    this.coveredIds.set(id, input.source.id);
    try {
      this.store.writeAttempt(id, input.source.id);
    } catch {
      /* best effort: the in-memory cursor still holds for this run of the app */
    }
    const stdin = adapter.stdin(input.system, input.prompt);
    const outcome = await this.runner.run(
      adapter,
      binary,
      { model, runnerDir: this.runnerDir, schemaFile, system: input.system },
      stdin,
      BRIEF_TIMEOUT_MS,
    );
    // Turned off while it ran: keep nothing (the run was stopped).
    if (!this.settings.enabled) return;
    try {
      this.store.appendUsage({
        at: this.now(),
        engine: adapter.id,
        model,
        ok: !!outcome.patch,
        ...outcome.usage,
        promptChars: input.system.length + input.prompt.length,
      });
    } catch {
      /* the ledger is best effort; the brief still counts */
    }
    // Its usage is recorded above (it was billed), but an engine or model changed while it ran
    // leaves the brief to the next run.
    if (generation !== this.generation) return;
    whileOwned(() => {
      if (!outcome.patch) return this.fail(id, outcome.error ?? 'invalid-brief');
      try {
        // Applied to the brief as it is now (validated again on write): a patch that does not
        // fit leaves the stored brief as it was.
        const current = this.store.read(id) ?? emptyBrief(id);
        const { doc } = applyBriefPatch(current, outcome.patch, {
          at: this.now(),
          sourceEventId: input.source.id,
        });
        // A first answer that says nothing leaves no brief and no cursor: "지금 갱신" can try again.
        if (!current.lastEventId && briefIsEmpty(doc)) return this.fail(id, 'invalid-brief');
        this.store.write({
          ...doc,
          updatedAt: this.now(),
          lastEventId: input.source.id,
          lastEventAt: input.source.at,
          engine: adapter.id,
          model,
          usage: outcome.usage,
        });
      } catch {
        return this.fail(id, 'save-failed');
      }
      this.coveredIds.set(id, input.source.id);
      this.errors.delete(id);
    });
  }
  /** Quitting: nothing new starts; resolves once every summarizer process has exited. */
  shutdown(): Promise<void> {
    this.generation++;
    this.coveredIds.clear();
    this.scheduler?.stop();
    this.scheduler = null;
    // Within the desktop's 3 s worker deadline: SIGKILL after 1 s.
    return this.runner.stopAll(1000);
  }
}
