import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import type { OfficeNotice, Preferences, Session } from '../../src/shared/types.js';
import { isBackground, isHelper } from '../../src/shared/residents.js';
import { isVeiled } from '../../src/shared/veil.js';
import {
  BRIEF_DEBOUNCE_MS,
  BRIEF_JSON_SCHEMA,
  BRIEF_RECENT_MS,
  BRIEF_TIMEOUT_MS,
  aggregateBriefUsage,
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

const WORKING = new Set(['work', 'think']);
export interface BriefManagerDeps {
  dataDir: string;
  /** One session with its recent conversation (the store's normalized model), or null. */
  session: (id: string) => Session | null;
  adapters?: Record<BriefEngine, BriefEngineAdapter>;
  runner?: BriefRunner;
  findCli?: (name: string) => Promise<string | null>;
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
        !s.remote &&
        !s.archived &&
        !s.parentId &&
        !s.attachedTo &&
        !isHelper(s) &&
        !isBackground(s) &&
        // Hidden by the person, by the office's own rule (a new conversation brings it back).
        !isVeiled([s], notices as OfficeNotice[]),
    )
    .map((s) => ({
      id: s.id,
      settled: !WORKING.has(s.status),
      latestId: latestBriefMessage(s.events)?.id ?? null,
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
  readonly store: BriefStore;
  readonly runnerDir: string;
  constructor(private deps: BriefManagerDeps) {
    super();
    this.store = new BriefStore(path.join(deps.dataDir, 'briefs'));
    this.runnerDir = path.join(deps.dataDir, BRIEF_RUNNER_DIR);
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
      minIntervalMs: next.minIntervalMs,
      concurrency: next.concurrency,
      recentMs: BRIEF_RECENT_MS,
    };
    if (this.scheduler) {
      this.scheduler.configure(options);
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
    if (!this.coveredIds.has(id))
      this.coveredIds.set(id, this.store.read(id)?.sourceEventId ?? null);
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
    const settings = this.settings;
    if (!settings.enabled) return;
    const session = this.deps.session(id);
    if (!session) return;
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
    const schemaFile = path.join(this.runnerDir, 'brief.schema.json');
    try {
      mkdirSync(this.runnerDir, { recursive: true, mode: 0o700 });
      writeFileSync(schemaFile, JSON.stringify(BRIEF_JSON_SCHEMA), { mode: 0o600 });
    } catch {
      return this.fail(id, 'runner-dir');
    }
    const model = briefModel(settings);
    const outcome = await this.runner.run(
      adapter,
      binary,
      { model, runnerDir: this.runnerDir, schemaFile },
      input.prompt,
      BRIEF_TIMEOUT_MS,
    );
    // Turned off while it ran: keep nothing.
    if (!this.settings.enabled) return;
    try {
      this.store.appendUsage({
        at: this.now(),
        engine: adapter.id,
        model,
        ok: !!outcome.brief,
        ...outcome.usage,
      });
    } catch {
      /* the ledger is best effort; the brief still counts */
    }
    if (!outcome.brief) return this.fail(id, outcome.error ?? 'invalid-brief');
    try {
      this.store.write({
        sessionId: id,
        content: outcome.brief,
        updatedAt: this.now(),
        sourceEventId: input.source.id,
        sourceAt: input.source.at,
        engine: adapter.id,
        model,
      });
    } catch {
      return this.fail(id, 'save-failed');
    }
    this.coveredIds.set(id, input.source.id);
    this.errors.delete(id);
  }
  shutdown() {
    this.coveredIds.clear();
    this.scheduler?.stop();
    this.scheduler = null;
    this.runner.stopAll();
  }
}
