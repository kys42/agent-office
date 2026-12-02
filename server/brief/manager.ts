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
  aggregateBriefUsage,
  applyBriefPatch,
  briefEligible,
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
        (s.activity && ['request', 'reply', 'message'].includes(s.activity.kind)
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
        this.runner.stopAll();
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
  private covered(id: string) {
    if (!this.coveredIds.has(id)) this.coveredIds.set(id, this.store.read(id)?.lastEventId || null);
    return this.coveredIds.get(id)!;
  }
  /** Each office the collector publishes. A no-op while off. */
  observe(sessions: readonly Session[], notices: readonly OfficeNotice[] = []) {
    if (this.scheduler) this.scheduler.observe(briefCandidates(sessions, notices));
  }
  /** What changes when anything the panel shows changes; absent while off. */
  stamp(): string | undefined {
    return this.settings.enabled ? `${this.version}` : undefined;
  }
  private bump() {
    this.version++;
    this.emit('change');
  }
  view(id: string): BriefView {
    if (!this.settings.enabled) return { brief: null, running: false, error: null };
    return {
      brief: this.store.read(id),
      running: this.scheduler?.isPending(id) ?? false,
      error: this.errors.get(id) ?? null,
    };
  }
  refresh(id: string) {
    if (!this.scheduler) throw new Error('Session brief is off');
    this.scheduler.request(id);
  }
  usage(): BriefUsageSummary {
    return aggregateBriefUsage(this.store.usage(), this.now());
  }
  private fail(id: string, message: string) {
    this.errors.set(id, { at: this.now(), message });
  }
  /** One brief: skipped when there is nothing new; one engine run otherwise. */
  private async write(id: string, manual: boolean) {
    if (this.deps.prefs) this.sync(this.deps.prefs());
    const settings = this.settings;
    const generation = this.generation;
    if (!settings.enabled) return;
    const session = this.deps.session(id);
    // Checked again now: it may have been archived, hidden or started working while it waited.
    if (!session || !briefEligible(session)) return;
    const previous = this.store.read(id);
    const input = buildBriefInput({
      events: session.events,
      previous,
      locale: getLocale(),
      title: session.alias || session.title,
      project: session.project,
    });
    if (!input) {
      // Nothing new since the stored brief: a manual refresh says so instead of spending a run.
      if (manual && !previous) this.fail(id, 'empty');
      return;
    }
    const adapter = this.adapters[settings.engine];
    const binary = await (this.deps.findCli ?? findCli)(adapter.command);
    if (!binary) return this.fail(id, `cli-missing:${adapter.command}`);
    // Turned off (or switched) while the CLI was looked up: nothing is sent.
    if (generation !== this.generation || !this.settings.enabled) return;
    const release = this.store.claim(id, BRIEF_TIMEOUT_MS + 60_000, this.now());
    if (!release) return;
    try {
      await this.spawnBrief(id, adapter, binary, settings, input, generation);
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
    // These messages were tried: not again on their own, whatever the outcome.
    this.coveredIds.set(id, input.source.id);
    const stdin = adapter.stdin(input.system, input.prompt);
    const outcome = await this.runner.run(
      adapter,
      binary,
      { model, runnerDir: this.runnerDir, schemaFile, system: input.system },
      stdin,
      BRIEF_TIMEOUT_MS,
    );
    // Turned off while it ran: keep nothing.
    if (!this.settings.enabled || generation !== this.generation) return;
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
    if (!outcome.patch) return this.fail(id, outcome.error ?? 'invalid-brief');
    try {
      // Applied to the brief as it is now (validated again on write): a patch that does not
      // fit leaves the stored brief as it was.
      const current = this.store.read(id) ?? emptyBrief(id);
      const { doc } = applyBriefPatch(current, outcome.patch, {
        at: this.now(),
        sourceEventId: input.source.id,
      });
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
  }
  shutdown() {
    this.generation++;
    this.coveredIds.clear();
    this.scheduler?.stop();
    this.scheduler = null;
    this.runner.stopAll();
  }
}
