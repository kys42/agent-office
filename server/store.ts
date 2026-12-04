import { mergeBriefSettings } from '../src/shared/brief.js';
import { NoticeIndex, prepareNoticeIndex, type NoticeLatestCache } from './notice-index.js';
import { summarizeCost } from './pricing.js';
import {
  recoverWorkspace,
  recoverWorkspaces,
  workspaceProof,
} from '../src/shared/workspace-recovery.js';
import { validOfficeSchedule } from '../src/shared/lifecycle.js';
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { mkdirSync, chmodSync } from 'node:fs';
import path from 'node:path';
import { officeDataDir } from './data-dir.js';
import type {
  Bookmark,
  BookmarkPage,
  BookmarkQuery,
  Handoff,
  Preferences,
  Provider,
  SearchHit,
  Session,
  SessionIdentity,
  SessionPatch,
  OfficeNotice,
  NoticeReceipt,
  DetailPage,
  SessionDetail,
  UsageEntry,
} from '../src/shared/types.js';
import { redact } from './adapters/normalize.js';
import {
  OUTPUTS_SCHEMA,
  OutputLog,
  fileExists,
  shownOutput,
  type StoredOutput,
} from './outputs.js';
import type { OutputCandidate, OutputPage, OutputQuery } from '../src/shared/types.js';
import { PROVIDER_IDS } from '../src/shared/types.js';
import { mergeOutputs } from './adapters/outputs.js';
import { OUTPUT_PAGE, OUTPUT_PAGE_MAX, outputMatches, outputOrder } from '../src/shared/outputs.js';
import { deriveState } from '../src/shared/runtime.js';
import {
  allocateSeats,
  officeZone,
  attachSessions,
  reorderSeatMap,
  projectKey,
  seatKey,
} from '../src/shared/office.js';
import { officeResidents, isBackground, isHelper } from '../src/shared/residents.js';
import { helperUnfinishedMs, mergeViews } from '../src/shared/view-prefs.js';
import {
  isFinalNotice,
  localizeNotice,
  noticeCandidates,
  noticeContentVersion,
  requestClosedAt,
  unreadNoticeCount,
} from '../src/shared/notices.js';
import { noticeOrder, residentNotices } from '../src/shared/notice-pages.js';
import { detailPage } from '../src/shared/conversation-pages.js';
import { retainedConversation } from '../src/shared/conversation.js';
import {
  BOOKMARK_NOTE,
  BOOKMARK_PAGE,
  BOOKMARK_PAGE_MAX,
  bookmarkMatches,
  bookmarkOrder,
  makeBookmark,
} from '../src/shared/bookmarks.js';
import { applyZone } from '../src/shared/zones.js';
import { snapshotEvents } from '../src/shared/speech.js';
import { getLocale, m, messagesFor, type Locale } from '../src/shared/i18n/index.js';
import { CANONICAL, canonicalProject, localizeSession } from '../src/shared/canonical.js';
import { mergePetCustomization, normalizePetCustomization } from '../src/shared/pets.js';
import { mergeDeskCustomization, normalizeDeskCustomization } from '../src/shared/desks.js';

/** A session first seen this soon after its start is a live one, not history. */
export const NEW_SESSION_MS = 2 * 60_000;
export const defaultDataDir = officeDataDir;
export const DEFAULT_PREFS: Preferences = {
  paused: false,
  reducedMotion: false,
  privacy: false,
  excludedProjects: [],
  enabledProviders: [...PROVIDER_IDS],
  maxSessions: 120,
  standbyHours: 4,
  archiveDays: 7,
  autoArchive: true,
  bubbleHours: 3,
  readyMinutes: 30,
};
const SCHEMA = `PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY, provider TEXT NOT NULL, project TEXT NOT NULL, updated_at INTEGER NOT NULL, data TEXT NOT NULL); CREATE TABLE IF NOT EXISTS personal(id TEXT PRIMARY KEY, data TEXT NOT NULL); CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value TEXT NOT NULL); CREATE VIRTUAL TABLE IF NOT EXISTS session_search USING fts5(id UNINDEXED,title,body,tokenize='unicode61'); CREATE TABLE IF NOT EXISTS notices(id TEXT PRIMARY KEY, session_id TEXT NOT NULL, at INTEGER NOT NULL, data TEXT NOT NULL); CREATE INDEX IF NOT EXISTS notices_session ON notices(session_id,at); CREATE TABLE IF NOT EXISTS notice_cursors(session_id TEXT PRIMARY KEY, at INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS notice_observed(session_id TEXT NOT NULL,event_id TEXT NOT NULL,version TEXT NOT NULL,PRIMARY KEY(session_id,event_id)); CREATE TABLE IF NOT EXISTS usage_ledger(session_id TEXT NOT NULL, entry_id TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY(session_id,entry_id)); CREATE TABLE IF NOT EXISTS bookmarks(id TEXT PRIMARY KEY, session_id TEXT NOT NULL, event_id TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, data TEXT NOT NULL, UNIQUE(session_id,event_id)); CREATE INDEX IF NOT EXISTS bookmarks_created ON bookmarks(created_at); PRAGMA user_version=5;`;
/** A notice read more than 30 days ago is no longer listed. */
const fresh = (n: OfficeNotice) => !n.seenAt || Date.now() - n.seenAt < 30 * 86400_000;
const isBusy = (e: unknown) =>
  /database is locked|SQLITE_BUSY/i.test(e instanceof Error ? e.message : String(e));
/** Startup only: block this thread briefly (the collector runs in its own worker). */
const pause = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
/** Sessions newest first, then by id: one total order on disk and in memory alike. */
const byIdDesc = (a: string, b: string) => (a < b ? 1 : a > b ? -1 : 0);
/** Usage ledger access for one session: on disk, or staged in memory by the hot path. */
interface LedgerIO {
  hasNative(): boolean;
  dropFallback(): void;
  get(entryId: string): UsageEntry | undefined;
  put(entry: UsageEntry): void;
  all(): Iterable<UsageEntry>;
}
/** Notice, observation and cursor access for one session: on disk, or staged in memory. */
interface NoticeIO {
  cursor(): number | undefined;
  setCursor(at: number): void;
  /** Observed versions by event id; kept current by `setVersion`. */
  versions(): Map<string, string>;
  setVersion(eventId: string, version: string): void;
  get(id: string): OfficeNotice | undefined;
  put(n: OfficeNotice): void;
  del(id: string): void;
  /** Ids of notices with a phase, and unphased replies/progress (legacy rows to reclassify). */
  phases(): { phased: Set<string>; unphased: Map<string, OfficeNotice> };
  before(at: number): OfficeNotice[];
  /** Unresolved calls. */
  openCalls(): OfficeNotice[];
}
/** A session the hot path took in without writing it yet (`OfficeStore.stage`). */
interface Staged {
  provider: Provider;
  /** The row as `upsert` will store it, and what the office keeps of it. */
  row: Session;
  resident: Session;
  /** Notices written (null: deleted) since the disk. */
  notices: Map<string, OfficeNotice | null>;
  versions: Map<string, string> | null;
  /** Event ids whose observed version moved. */
  observed: Set<string>;
  cursor: number | undefined;
  /** The session's notices and cursor on disk when it was first staged (null: no cursor). */
  disk?: Map<string, OfficeNotice>;
  diskCursor?: number | null;
  ledger: { entries: Map<string, UsageEntry>; dirty: Set<string>; dropped: boolean } | null;
  /**
   * Outputs the hot path's parses named (#350): `storedForm` drops them from the row, so they
   * wait here and the next write records them, even when the record window moved on by then.
   */
  outputs?: OutputCandidate[];
}
export class OfficeStore {
  db: DatabaseSync;
  private indexedNotices = false;
  private latestNotices: NoticeLatestCache = new Map();
  /**
   * Writer only: stored sessions already parsed, by id. Our own writes drop their ids (upsert),
   * a commit from another connection (a dev server or second app on the same data) drops all of
   * them (`PRAGMA data_version`, compared on this one connection). A read-only store (MCP) has
   * no cache and always reads what is on disk. Returned sessions share these objects (and their
   * events, workspace, usage): callers treat what `list`/`officeView` return as read-only.
   */
  private cached: Map<string, Session> | null = null;
  private dataVersion = -1;
  /**
   * Sessions whose notices this run already took in, by revision and event ids. Each collector
   * run takes every session in once (a newer collector may classify notices differently), then
   * an unchanged session costs nothing.
   */
  private ingested = new Map<string, string>();
  /**
   * Sessions the collector's hot path took in since their provider was last written, by id: read
   * by every query of this store, written by the next `upsert` of that provider (or on close).
   */
  private staged = new Map<string, Staged>();
  /** The outputs sessions made (#350), kept across record windows. */
  outputLog: OutputLog;
  constructor(dir = defaultDataDir(), readOnly = false) {
    if (!readOnly) mkdirSync(dir, { recursive: true, mode: 0o700 });
    const file = path.join(dir, 'office.sqlite');
    this.db = new DatabaseSync(file, { readOnly });
    this.db.exec('PRAGMA busy_timeout=3000');
    if (!readOnly) {
      // Another Agent Office on the same data (a second window, a dev server) can hold the write
      // lock for a while. Wait it out at startup instead of leaving the collector dead.
      let version: number | undefined;
      for (let attempt = 0; ; attempt++) {
        try {
          version ??= (this.db.prepare('PRAGMA user_version').get() as { user_version: number })
            .user_version;
          this.db.exec(SCHEMA);
          // Nothing reads `session_search` (#91; search matches the sessions themselves): its
          // rows go, once after a build that wrote them (those set version 4). The empty table
          // stays, so an older build still running on the same data keeps writing instead of failing.
          if (version < 5) this.db.exec('DELETE FROM session_search');
          break;
        } catch (e) {
          if (!isBusy(e) || attempt >= 8) throw e;
          pause(500);
        }
      }
      // Bookmarks from a build before their change time was kept: give them one.
      const columns = this.db.prepare('PRAGMA table_info(bookmarks)').all() as { name: string }[];
      if (!columns.some((c) => c.name === 'updated_at'))
        this.db.exec(
          'ALTER TABLE bookmarks ADD COLUMN updated_at INTEGER NOT NULL DEFAULT 0; UPDATE bookmarks SET updated_at=created_at',
        );
      // Outputs (#350): a table of their own, added to databases of earlier builds as they open.
      this.db.exec(OUTPUTS_SCHEMA);
      chmodSync(file, 0o600);
      this.cached = new Map();
    } else this.db.exec('PRAGMA query_only=ON');
    this.indexedNotices = prepareNoticeIndex(this.db, readOnly);
    this.outputLog = new OutputLog(this.db);
  }
  close() {
    // What the hot path showed is written before the store goes (best effort: the next run
    // re-derives every session from its source anyway).
    try {
      if (this.staged.size) this.persistStaged();
    } catch {
      /* the database is locked or gone: nothing more to do */
    }
    this.db.close();
  }
  preferences(patch?: Partial<Preferences>): Preferences {
    if (!patch || this.db.isTransaction) return this.readPreferences(patch);
    // A change is read, merged and written in one write transaction: another collector on the
    // same data saving at the same moment (turning the brief beta off, say) is never undone.
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const prefs = this.readPreferences(patch);
      this.db.exec('COMMIT');
      return prefs;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }
  private readPreferences(patch?: Partial<Preferences>): Preferences {
    const value = this.db.prepare("SELECT value FROM settings WHERE key='preferences'").get() as
      { value: string } | undefined;
    const prefs = { ...DEFAULT_PREFS, ...(value ? JSON.parse(value.value) : {}) };
    if (patch) {
      const petAppearance = patch.petAppearance
        ? mergePetCustomization(prefs.petAppearance, patch.petAppearance)
        : prefs.petAppearance;
      const deskAppearance = patch.deskAppearance
        ? mergeDeskCustomization(prefs.deskAppearance, patch.deskAppearance)
        : prefs.deskAppearance;
      const views = patch.views ? mergeViews(prefs.views, patch.views) : prefs.views;
      const sessionBrief = patch.sessionBrief
        ? mergeBriefSettings(prefs.sessionBrief, patch.sessionBrief)
        : prefs.sessionBrief;
      Object.assign(prefs, patch, { petAppearance, deskAppearance, views });
      if (sessionBrief) prefs.sessionBrief = sessionBrief;
      if (!views) delete prefs.views;
      if (patch.excludedProjects)
        prefs.excludedProjects = [...new Set(patch.excludedProjects.map(canonicalProject))];
      if (!validOfficeSchedule(prefs)) throw new Error(m().server.prefs.scheduleOrder);
      this.db
        .prepare("INSERT OR REPLACE INTO settings VALUES ('preferences',?)")
        .run(JSON.stringify(prefs));
    }
    if (prefs.petAppearance) prefs.petAppearance = normalizePetCustomization(prefs.petAppearance);
    if (prefs.deskAppearance)
      prefs.deskAppearance = normalizeDeskCustomization(prefs.deskAppearance);
    return prefs;
  }
  /**
   * Stores one provider's collected sessions. A full pass (`partial` false) is the provider's
   * whole list: stored sessions missing from it are deleted. A `partial` pass writes only the
   * sessions it carries and leaves every other one as it is. Either way, what the hot path staged
   * in memory for these sessions (all of the provider's, on a full pass) is written first, exactly
   * as it was shown, then the sessions are taken in as always.
   */
  upsert(sessions: Session[], provider: Provider, partial = false) {
    const put = this.db.prepare('INSERT OR REPLACE INTO sessions VALUES (?,?,?,?,?)');
    const get = this.db.prepare('SELECT data FROM sessions WHERE id=?');
    const standbyHours = this.preferences().standbyHours ?? DEFAULT_PREFS.standbyHours!;
    const ids = new Set(sessions.map((s) => s.id));
    const staged = [...this.staged].filter(([id, x]) =>
      partial ? ids.has(id) : x.provider === provider,
    );
    this.db.exec('BEGIN');
    try {
      // Mentioned files that were not there yet are asked about again (rate-limited), whether
      // or not their sessions changed.
      this.outputLog.retry();
      for (const [id, x] of staged) this.flushStaged(id, x);
      for (const s of sessions) {
        const prior = get.get(s.id) as { data: string } | undefined;
        const previous: Session | undefined = prior ? JSON.parse(prior.data) : undefined;
        // What the stored form builds on: the staged row if the hot path showed one.
        const base = this.staged.get(s.id)?.row ?? previous;
        // Unchanged since this run took it in: nothing about its notices can become new with time
        // alone (time only retires old requests), so a quiet cycle writes nothing.
        const seen = `${s.revision}\n${s.events.map((e) => e.id).join('\n')}`;
        // A place stored by the old cd rule is rewritten even when the record didn't change.
        const legacyPlace = ['shell-cd', 'tool-workdir'].includes(
          previous?.workingLocation?.source ?? '',
        );
        // A staged version that differs (e.g. a live wait the hot path showed and that ended
        // before this pass) still has to be taken in over: its notices may need resolving.
        const stagedOther = !!base && base !== previous && base.revision !== s.revision;
        if (
          previous?.revision === s.revision &&
          this.ingested.get(s.id) === seen &&
          !legacyPlace &&
          !stagedOther
        )
          continue;
        this.ingestNotices(s, this.noticesOnDisk(s.id, s), standbyHours);
        this.ingested.set(s.id, seen);
        this.outputLog.record(s);
        if (previous?.revision === s.revision && !legacyPlace) continue;
        this.cached?.delete(s.id);
        const row = this.storedForm(s, base, this.ledgerOnDisk(s.id));
        put.run(s.id, provider, row.project, s.updatedAt, JSON.stringify(row));
      }
      const present = new Set(sessions.map((s) => s.id));
      for (const row of (partial
        ? []
        : this.db.prepare('SELECT id FROM sessions WHERE provider=?').all(provider)) as {
        id: string;
      }[]) {
        if (!present.has(row.id)) {
          this.db.prepare('DELETE FROM sessions WHERE id=?').run(row.id);
          this.cached?.delete(row.id);
          this.ingested.delete(row.id);
        }
      }
      this.db.exec('COMMIT');
      for (const [id] of staged) this.staged.delete(id);
    } catch (e) {
      this.db.exec('ROLLBACK');
      // Nothing of this pass was kept: take everything in again next time (staged stays staged).
      this.ingested.clear();
      this.cached?.clear();
      throw e;
    }
  }
  /**
   * The collector's hot path: takes these sessions in exactly as `upsert` would (stored form,
   * usage, notices with the person's receipts) but only in memory. Every read of this store sees
   * them at once; the next `upsert` of their provider writes them. An oversized pending overlay checkpoints before accepting more.
   */
  stage(sessions: Session[], provider: Provider) {
    // Normally flushed every full pass. If a disk/collector failure lasts, do not let the
    // unsaved overlay grow forever. A failed checkpoint stops new staging, preserving what
    // was already accepted; the regular full scan retries and recovers from source logs.
    let pending = 0;
    for (const x of this.staged.values())
      pending +=
        x.notices.size +
        (x.versions?.size ?? 0) +
        (x.disk?.size ?? 0) +
        (x.ledger?.entries.size ?? 0);
    if (pending >= 4096) this.persistStaged();
    const standbyHours = this.preferences().standbyHours ?? DEFAULT_PREFS.standbyHours!;
    for (const s of sessions) {
      let x = this.staged.get(s.id);
      const base =
        x?.row ??
        (() => {
          const row = this.db.prepare('SELECT data FROM sessions WHERE id=?').get(s.id) as
            { data: string } | undefined;
          return row ? (JSON.parse(row.data) as Session) : undefined;
        })();
      if (base?.revision === s.revision) continue;
      x ??= {
        provider,
        row: base!,
        resident: base!,
        notices: new Map(),
        versions: null,
        observed: new Set(),
        cursor: undefined,
        ledger: null,
      };
      this.ingestNotices(s, this.noticesStaged(s.id, x, s), standbyHours);
      const row = this.storedForm(s, base, this.ledgerStaged(s.id, x));
      Object.assign(x, { row, resident: { ...row, events: snapshotEvents(row) } });
      if (s.outputs?.length) x.outputs = mergeOutputs([x.outputs, s.outputs]);
      this.staged.set(s.id, x);
    }
  }
  /**
   * Writes what the hot path staged for one session: notices, observations, cursor, usage, and
   * the outputs its parses named.
   */
  private flushStaged(id: string, x: Staged) {
    if (x.outputs?.length) this.outputLog.record({ ...x.row, outputs: x.outputs });
    const put = this.db.prepare('INSERT OR REPLACE INTO notices VALUES(?,?,?,?)');
    const drop = this.db.prepare('DELETE FROM notices WHERE id=?');
    for (const [nid, n] of x.notices)
      if (n) put.run(n.id, n.sessionId, n.at, JSON.stringify(n));
      else drop.run(nid);
    const remember = this.db.prepare('INSERT OR REPLACE INTO notice_observed VALUES(?,?,?)');
    for (const eventId of x.observed) remember.run(id, eventId, x.versions!.get(eventId)!);
    if (x.cursor !== undefined)
      this.db.prepare('INSERT OR REPLACE INTO notice_cursors VALUES(?,?)').run(id, x.cursor);
    if (x.ledger) {
      if (x.ledger.dropped)
        this.db
          .prepare("DELETE FROM usage_ledger WHERE session_id=? AND entry_id LIKE 'codex:%'")
          .run(id);
      const ledgerPut = this.db.prepare('INSERT OR REPLACE INTO usage_ledger VALUES(?,?,?)');
      for (const entryId of x.ledger.dirty)
        ledgerPut.run(id, entryId, JSON.stringify(x.ledger.entries.get(entryId)));
    }
  }
  /** Writes everything staged (sessions included), e.g. before the store closes. */
  persistStaged() {
    const byProvider = new Map<Provider, Session[]>();
    for (const x of this.staged.values())
      byProvider.set(x.provider, [...(byProvider.get(x.provider) ?? []), x.row]);
    // One provider failing (rolled back, still staged) does not keep the others from being written.
    let failure: unknown;
    for (const [provider, rows] of byProvider)
      try {
        this.upsert(rows, provider, true);
      } catch (e) {
        failure ??= e;
      }
    if (failure) throw failure;
  }
  /** Sessions staged by the hot path and not yet written (for tests and diagnostics). */
  stagedIds(): string[] {
    return [...this.staged.keys()];
  }
  /**
   * The row `upsert` stores for `s` over `previous`: usage taken into the ledger (`ledger`) and
   * summed, the working location kept from `previous` when a partial tail lost its evidence.
   */
  private storedForm(s: Session, previous: Session | undefined, ledger: LedgerIO): Session {
    const taskStartedAt = Math.max(s.taskStartedAt ?? 0, previous?.taskStartedAt ?? 0) || undefined;
    const hasNative =
      (s.usageEntries ?? []).some((e) => e.id.startsWith('response:')) || ledger.hasNative();
    if (hasNative) ledger.dropFallback();
    for (const entry of s.usageEntries ?? []) {
      if (hasNative && entry.id.startsWith('codex:')) continue;
      const prev = ledger.get(entry.id);
      // Streaming snapshots sometimes regress; preserve the fullest message.
      if (!prev || entry.output >= prev.output)
        ledger.put({ ...entry, model: entry.model ?? prev?.model ?? null });
    }
    const { usageEntries: _transient, outputs: _outputs, ...stored } = s;
    // A partial tail may miss the evidence; keep the last one — but never an old cd-based guess.
    const retainLocation =
      !s.workingLocation &&
      s.windowed &&
      ['file-edit', 'git-write'].includes(previous?.workingLocation?.source ?? '') &&
      previous?.workingLocation;
    const location = s.workingLocation ?? (retainLocation ? previous?.workingLocation : undefined);
    const workspace = retainLocation ? previous?.workspace : s.workspace;
    const project = retainLocation ? previous!.project : s.project;
    // As stored and read back: a JSON round trip, so a staged row is the row the disk will hold.
    return JSON.parse(
      JSON.stringify({
        ...stored,
        workingLocation: location,
        workspace,
        project,
        cost: summarizeCost(ledger.all()),
        taskStartedAt,
      }),
    );
  }
  private ledgerOnDisk(id: string): LedgerIO {
    return {
      hasNative: () =>
        !!this.db
          .prepare(
            "SELECT 1 FROM usage_ledger WHERE session_id=? AND entry_id LIKE 'response:%' LIMIT 1",
          )
          .get(id),
      dropFallback: () =>
        void this.db
          .prepare("DELETE FROM usage_ledger WHERE session_id=? AND entry_id LIKE 'codex:%'")
          .run(id),
      get: (entryId) => {
        const row = this.db
          .prepare('SELECT data FROM usage_ledger WHERE session_id=? AND entry_id=?')
          .get(id, entryId) as { data: string } | undefined;
        return row ? JSON.parse(row.data) : undefined;
      },
      put: (entry) =>
        void this.db
          .prepare('INSERT OR REPLACE INTO usage_ledger VALUES(?,?,?)')
          .run(id, entry.id, JSON.stringify(entry)),
      all: () => {
        const rows = this.db
          .prepare('SELECT data FROM usage_ledger WHERE session_id=? ORDER BY entry_id')
          .iterate(id);
        return (function* () {
          for (const row of rows) yield JSON.parse(row.data as string) as UsageEntry;
        })();
      },
    };
  }
  private ledgerStaged(id: string, x: Staged): LedgerIO {
    const disk = this.ledgerOnDisk(id);
    const ledger = (x.ledger ??= { entries: new Map(), dirty: new Set(), dropped: false });
    return {
      hasNative: () =>
        [...ledger.entries.keys()].some((k) => k.startsWith('response:')) || disk.hasNative(),
      dropFallback: () => {
        ledger.dropped = true;
        for (const key of ledger.entries.keys())
          if (key.startsWith('codex:')) {
            ledger.entries.delete(key);
            ledger.dirty.delete(key);
          }
      },
      get: (entryId) =>
        ledger.entries.get(entryId) ??
        (ledger.dropped && entryId.startsWith('codex:') ? undefined : disk.get(entryId)),
      put: (entry) => {
        ledger.entries.set(entry.id, structuredClone(entry));
        ledger.dirty.add(entry.id);
      },
      all: function* () {
        // Merge sorted dirty entries into the disk iterator: bounded memory and identical sum order.
        const changes = [...ledger.entries.values()].sort((a, b) =>
          a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
        );
        let i = 0;
        for (const entry of disk.all()) {
          while (i < changes.length && changes[i].id < entry.id) yield changes[i++];
          if (changes[i]?.id === entry.id) yield changes[i++];
          else if (!ledger.dropped || !entry.id.startsWith('codex:')) yield entry;
        }
        while (i < changes.length) yield changes[i++];
      },
    };
  }
  /** One session's notices, observations and cursor as stored. */
  private noticesOnDisk(id: string, session?: Session): NoticeIO {
    const eventIds = session
      ? [...new Set(session.events.flatMap((e) => [e.id, ...(e.legacyId ? [e.legacyId] : [])]))]
      : null;
    const eventScope = eventIds ? ' AND event_id IN (SELECT value FROM json_each(?))' : '';
    const noticeScope = eventIds
      ? "id IN (SELECT ? || '::' || value FROM json_each(?))"
      : 'session_id=?';
    const parse = (rows: { data: string }[]) => rows.map((r) => JSON.parse(r.data) as OfficeNotice);
    let versions: Map<string, string> | null = null;
    return {
      cursor: () =>
        (
          this.db.prepare('SELECT at FROM notice_cursors WHERE session_id=?').get(id) as
            { at: number } | undefined
        )?.at,
      setCursor: (at) =>
        void this.db.prepare('INSERT OR REPLACE INTO notice_cursors VALUES(?,?)').run(id, at),
      versions: () =>
        (versions ??= new Map(
          (
            this.db
              .prepare(
                'SELECT event_id, version FROM notice_observed WHERE session_id=?' + eventScope,
              )
              .all(id, ...(eventIds ? [JSON.stringify(eventIds)] : [])) as {
              event_id: string;
              version: string;
            }[]
          ).map((r) => [r.event_id, r.version]),
        )),
      setVersion: (eventId, version) => {
        this.db
          .prepare('INSERT OR REPLACE INTO notice_observed VALUES(?,?,?)')
          .run(id, eventId, version);
        versions?.set(eventId, version);
      },
      get: (nid) => {
        const row = this.db.prepare('SELECT data FROM notices WHERE id=?').get(nid) as
          { data: string } | undefined;
        return row ? JSON.parse(row.data) : undefined;
      },
      put: (n) =>
        void this.db
          .prepare('INSERT OR REPLACE INTO notices VALUES(?,?,?,?)')
          .run(n.id, n.sessionId, n.at, JSON.stringify(n)),
      del: (nid) => void this.db.prepare('DELETE FROM notices WHERE id=?').run(nid),
      phases: () => {
        const phased = new Set<string>();
        const unphased = new Map<string, OfficeNotice>();
        for (const r of this.db
          .prepare(
            "SELECT id, COALESCE(json_extract(data,'$.phase'),'')<>'' AS phased, CASE WHEN COALESCE(json_extract(data,'$.phase'),'')='' AND json_extract(data,'$.kind') IN ('reply','progress') THEN data END AS legacy FROM notices WHERE " +
              noticeScope,
          )
          .all(...(eventIds ? [id, JSON.stringify(eventIds)] : [id])) as {
          id: string;
          phased: number;
          legacy: string | null;
        }[]) {
          if (r.phased) phased.add(r.id);
          if (r.legacy !== null) unphased.set(r.id, JSON.parse(r.legacy));
        }
        return { phased, unphased };
      },
      before: (at) =>
        parse(
          this.db
            .prepare(
              'SELECT data FROM notices WHERE id IN (SELECT id FROM notice_meta WHERE session_id=? AND at<? AND attention=1)',
            )
            .all(id, at) as {
            data: string;
          }[],
        ),
      openCalls: () =>
        parse(
          this.db
            .prepare(
              "SELECT data FROM notices WHERE id IN (SELECT id FROM notice_meta WHERE session_id=? AND attention=1) AND json_extract(data,'$.kind')='attention'",
            )
            .all(id) as { data: string }[],
        ),
    };
  }
  /** The same, for the hot path: reads the disk under what is staged, writes only to `x`. */
  private noticesStaged(id: string, x: Staged, session: Session): NoticeIO {
    const disk = this.noticesOnDisk(id, session);
    // Keep only records touched by this hot window. Old history stays in SQLite.
    x.disk ??= new Map();
    if (x.cursor === undefined && x.diskCursor === undefined) x.diskCursor = disk.cursor() ?? null;
    const current = (rows: OfficeNotice[]) =>
      rows
        .filter((n) => !x.notices.has(n.id))
        .concat([...x.notices.values()].filter((n): n is OfficeNotice => !!n));
    const versions = new Map([...disk.versions(), ...(x.versions ?? [])]);
    x.versions = versions;
    return {
      cursor: () => x.cursor ?? x.diskCursor ?? undefined,
      setCursor: (at) => void (x.cursor = at),
      versions: () => versions,
      setVersion: (eventId, version) => {
        versions.set(eventId, version);
        x.observed.add(eventId);
      },
      get: (nid) => {
        if (x.notices.has(nid)) return x.notices.get(nid) ?? undefined;
        const found = x.disk!.get(nid) ?? disk.get(nid);
        if (found) x.disk!.set(nid, found);
        return found;
      },
      put: (n) => void x.notices.set(n.id, JSON.parse(JSON.stringify(n))),
      del: (nid) => void x.notices.set(nid, null),
      phases: () => {
        const { phased, unphased } = disk.phases();
        for (const [nid, n] of x.notices) {
          phased.delete(nid);
          unphased.delete(nid);
          if (n?.phase) phased.add(nid);
          else if (n && ['reply', 'progress'].includes(n.kind)) unphased.set(nid, n);
        }
        return { phased, unphased };
      },
      before: (at) =>
        current(disk.before(at)).filter(
          (n) => n.at < at && !n.resolvedAt && ['attention', 'error'].includes(n.kind),
        ),
      openCalls: () =>
        current(disk.openCalls()).filter((n) => n.kind === 'attention' && n.resolvedAt == null),
    };
  }
  /** The session's notices with what the hot path staged laid over them, in `noticeOrder`. */
  private withStagedNotices(rows: OfficeNotice[], sessionIds?: Set<string>): OfficeNotice[] {
    const staged = [...this.staged].filter(
      ([id, x]) => x.notices.size && (!sessionIds || sessionIds.has(id)),
    );
    if (!staged.length) return rows;
    const replaced = new Set(staged.flatMap(([, x]) => [...x.notices.keys()]));
    return rows
      .filter((n) => !replaced.has(n.id))
      .concat(
        staged.flatMap(([, x]) => [...x.notices.values()].filter((n): n is OfficeNotice => !!n)),
      )
      .sort(noticeOrder);
  }
  /** A notice by id as the office sees it (staged first), and where to write a change to it. */
  private noticeById(id: string): { n: OfficeNotice; staged?: Staged } | undefined {
    for (const x of this.staged.values()) {
      if (x.notices.has(id)) {
        const n = x.notices.get(id);
        return n ? { n, staged: x } : undefined;
      }
      const n = x.disk?.get(id);
      if (n) return { n, staged: x };
    }
    const row = this.db.prepare('SELECT data FROM notices WHERE id=?').get(id) as
      { data: string } | undefined;
    return row ? { n: JSON.parse(row.data) } : undefined;
  }
  /**
   * A person's receipt (read, dismissed, viewed, unread) goes to disk at once, even for a notice
   * only the hot path has shown so far, so a quit before the next full pass cannot lose it. The
   * staged copy is updated too, so writing what was staged later writes the same notice.
   */
  private writeNotice(n: OfficeNotice, staged?: Staged) {
    this.db
      .prepare('INSERT OR REPLACE INTO notices VALUES(?,?,?,?)')
      .run(n.id, n.sessionId, n.at, JSON.stringify(n));
    if (staged) this.restageNotice(n, staged);
  }
  /** The staged copy of a notice whose change is on disk. */
  private restageNotice(n: OfficeNotice, staged: Staged) {
    if (staged.notices.has(n.id)) staged.notices.set(n.id, n);
    else staged.disk?.set(n.id, n);
  }
  private ingestNotices(s: Session, io: NoticeIO, standbyHours = DEFAULT_PREFS.standbyHours!) {
    const now = Date.now();
    const cursor = io.cursor();
    // A conversation first seen within minutes of its start is live, not history: its first
    // request and replies are news (the arrival plays), unlike an old session found on scan.
    const born = cursor === undefined && now - s.startedAt < NEW_SESSION_MS;
    const all = noticeCandidates(s, now, cursor === undefined && !born);
    // Parser upgrades must not turn already-read messages into fresh notices.
    // Transfer ONLY when the old ordinal key has exactly the same content version.
    const legacyIds = new Map(s.events.filter((e) => e.legacyId).map((e) => [e.id, e.legacyId!]));
    for (const n of all) {
      const legacy = legacyIds.get(n.eventId);
      if (!legacy) continue;
      if (io.versions().get(legacy) === n.version) io.setVersion(n.eventId, n.version);
      const oldId = `${s.id}::${legacy}`;
      const old = io.get(oldId);
      if (!old || io.get(n.id)) continue;
      if (old.version !== n.version) continue;
      io.put({ ...old, id: n.id, eventId: n.eventId });
      io.del(oldId);
    }
    // What this session's events were last observed as, read once; written only when it moves
    // (rewriting the same version every pass was most of a busy colleague's write cost).
    const versions = io.versions();
    const observe = (eventId: string, version: string) => {
      if (versions.get(eventId) !== version) io.setVersion(eventId, version);
    };
    // Classify legacy replies without turning a parser upgrade into a fresh notification.
    // Old rows outside the retained source window stay available in All, but never count as finals.
    // Stored notices with a phase need nothing here; unphased replies/progress may be reclassified.
    const { phased, unphased } = io.phases();
    for (const n of all) {
      // Legacy unphased assistants used the reply kind, even when bootstrap suppressed
      // their notice rows. Advance that cursor too, rather than backfilling old progress.
      if (
        !phased.has(n.id) &&
        n.kind !== 'reply' &&
        versions.get(n.eventId) === noticeContentVersion('reply', n.text, n.at)
      )
        observe(n.eventId, n.version);
      const old = unphased.get(n.id);
      if (old && old.text === n.text && old.at === n.at)
        io.put({ ...old, kind: n.kind, phase: n.phase, version: n.version });
    }
    // An unanswered request older than the off-duty time belongs to a colleague who has gone
    // home (STATUS-POLICY §3): history, not news. E.g. a plan approval abandoned days ago that a
    // newer collector recognizes for the first time. It is remembered below, never notified.
    const news = all.filter((n) => n.kind !== 'attention' || now - n.at < standbyHours * 3600_000);
    const recent =
      cursor !== undefined || born
        ? news.filter((n) => versions.get(n.eventId) !== n.version)
        : news.filter((n) => now - n.at <= 3 * 3600_000).slice(-1);
    for (const n of all) observe(n.eventId, n.version);
    for (const n of recent) {
      const old = io.get(n.id);
      if (old?.version === n.version) continue;
      if (
        old &&
        !s.events.some((e) => e.id === n.eventId) &&
        old.text.startsWith(n.text.replace(/…$/, ''))
      )
        continue;
      io.put(
        old
          ? {
              ...n,
              receivedAt: now,
              bootstrap: old.bootstrap,
              seenAt: null,
              viewedAt: null,
              dismissedAt: null,
              resolvedAt: old.resolvedAt,
            }
          : n,
      );
    }
    // A later human request or resumed work resolves a prior attention cue, not its unread record.
    const resumed = s.events
      .filter(
        (e) =>
          e.kind === 'user' ||
          (e.kind === 'tool' && e.intent !== 'request-input') ||
          e.lifecycle === 'completed' ||
          e.lifecycle === 'aborted',
      )
      .at(-1)?.at;
    if (resumed)
      for (const n of io.before(resumed))
        if (!n.resolvedAt && ['attention', 'error'].includes(n.kind))
          io.put({ ...n, resolvedAt: resumed });
    // A request that is no longer open resolves its own cue: answered (its result), moved past,
    // or no longer waiting live (a permission prompt that was approved). Requests outside the
    // read window are left to the rule above.
    const open = new Set(all.filter((n) => n.kind === 'attention').map((n) => n.eventId));
    for (const n of io.openCalls()) {
      const request = s.events.find((e) => e.id === n.eventId);
      if (!request || open.has(n.eventId)) continue;
      const resolvedAt = requestClosedAt(s.events, request) ?? now;
      io.put({ ...n, resolvedAt });
    }
    io.setCursor(Math.max(cursor ?? 0, s.updatedAt));
  }
  private noticeIndex(sessions: Session[]) {
    const overrides = new Map<string, OfficeNotice | null>();
    for (const x of this.staged.values()) for (const [id, n] of x.notices) overrides.set(id, n);
    return new NoticeIndex(this.db, sessions, overrides, this.latestNotices);
  }
  /** Every visible notice in `locale`, in `noticeOrder`; stored rows stay canonical. */
  noticeList(
    locale: Locale = getLocale(),
    sessions: Session[] = this.list(false, CANONICAL),
  ): OfficeNotice[] {
    const visible = new Set(sessions.map((s) => s.id));
    const background = new Set(
      sessions.filter((s) => isBackground(s) || isHelper(s)).map((s) => s.id),
    );
    const rows = this.db.prepare('SELECT data FROM notices ORDER BY at DESC, id DESC').all() as {
      data: string;
    }[];
    return this.withStagedNotices(rows.map((r) => JSON.parse(r.data) as OfficeNotice))
      .filter((n) => visible.has(n.sessionId) && fresh(n))
      .map((n) => ({ ...localizeNotice(n, locale), background: background.has(n.sessionId) }));
  }
  /** What a snapshot carries: the notices the office needs live, and exact counts of all. */
  noticeView(
    locale: Locale = getLocale(),
    sessions: Session[] = this.list(false, CANONICAL),
  ): { notices: OfficeNotice[]; noticeStats: { unread: number; total: number } } {
    if (!this.indexedNotices) {
      const all = this.noticeList(locale, sessions);
      return {
        notices: residentNotices(all),
        noticeStats: { unread: unreadNoticeCount(all), total: all.length },
      };
    }
    const visible = new Set(sessions.map((s) => s.id));
    for (const id of this.latestNotices.keys()) if (!visible.has(id)) this.latestNotices.delete(id);
    const query = this.noticeIndex(sessions);
    const counts = query.counts();
    return {
      notices: query.resident().map((n) => localizeNotice(n, locale)),
      noticeStats: { unread: counts.inbox, total: counts.total },
    };
  }
  /**
   * All receipts or none (#90): every notice is looked up and checked first (a hidden session
   * throws before anything is written), then the rows go to disk in one transaction, and the
   * staged copies change only once it is committed.
   */
  noticeReceipt(receipts: NoticeReceipt[], action: 'read' | 'dismiss' | 'unread' | 'view') {
    const changes: { n: OfficeNotice; staged?: Staged }[] = [];
    const checked = new Set<string>();
    for (const receipt of receipts) {
      // A notice the hot path showed may not be written yet: its receipt goes with it.
      const found = this.noticeById(receipt.id);
      if (!found) continue;
      const n = found.n;
      if (!checked.has(n.sessionId)) {
        this.get(n.sessionId); // same exclusion policy as detail/search/MCP
        checked.add(n.sessionId);
      }
      if (n.version !== receipt.version) continue;
      const next = {
        ...n,
        ...(action === 'view'
          ? { viewedAt: n.viewedAt ?? Date.now() }
          : action === 'read'
            ? { seenAt: Date.now() }
            : action === 'unread'
              ? { seenAt: null }
              : { dismissedAt: Date.now() }),
      };
      changes.push({ n: next, staged: found.staged });
    }
    if (!changes.length) return;
    this.db.exec('BEGIN');
    try {
      for (const { n } of changes) this.writeNotice(n);
      this.db.exec('COMMIT');
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
    for (const { n, staged } of changes) if (staged) this.restageNotice(n, staged);
  }
  /**
   * The person reached a colleague's run outside its card (sent it a message, jumped to its
   * terminal, #300): every unread final reply of that run received by `asOf` is read, carried in
   * a snapshot or not. Calls and errors stay until handled, as do replies that came later.
   * Background runs and helpers have no results to read (their replies never count).
   */
  noticeReadReplies(sessionId: string, asOf: number) {
    const session = this.get(sessionId); // same exclusion policy as detail/search/MCP
    if (isBackground(session) || isHelper(session)) return;
    const now = Date.now();
    this.db.exec('BEGIN');
    try {
      if (this.indexedNotices) {
        const index = this.noticeIndex([session]);
        let before: { at: number; id: string } | undefined;
        for (;;) {
          const batch = index.unreadReplies(session.id, asOf, before);
          if (!batch.length) break;
          for (const n of batch) {
            const found = this.noticeById(n.id);
            if (found) this.writeNotice({ ...found.n, seenAt: now }, found.staged);
          }
          before = { at: batch.at(-1)!.at, id: batch.at(-1)!.id };
        }
      } else {
        for (const n of this.noticeList(CANONICAL, [session]))
          if (!n.seenAt && isFinalNotice(n) && n.receivedAt <= asOf) {
            const found = this.noticeById(n.id);
            if (found) this.writeNotice({ ...found.n, seenAt: now }, found.staged);
          }
      }
      this.db.exec('COMMIT');
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }
  visible(s: Pick<Session, 'provider' | 'project'>, prefs = this.preferences()): boolean {
    // Canonical on both sides: an exclusion made in any language keeps matching after a switch.
    const project = canonicalProject(s.project);
    return (
      prefs.enabledProviders.includes(s.provider) &&
      !prefs.excludedProjects.some((x) => canonicalProject(x) === project)
    );
  }
  /** `prefs` is read once by the caller: a list decorates every session with the same settings. */
  decorate(s: Session, prefs: Preferences, personal?: Map<string, string>): Session {
    const data = personal
      ? personal.get(s.id)
      : (
          this.db.prepare('SELECT data FROM personal WHERE id=?').get(s.id) as
            { data: string } | undefined
        )?.data;
    const session = { ...s, ...(data ? JSON.parse(data) : {}) };
    const state = deriveState(
      s.observedStatus ?? s.status,
      s.updatedAt,
      Date.now(),
      session.archived,
      prefs.standbyHours,
      prefs.readyMinutes,
    );
    // The adapter derives with the default hours (#15). When these settings derive nothing, its
    // reason is stale: the observed one it kept in `runtime` stands instead.
    const stale = !state.reason && s.statusEvidence === 'derived' && !!s.runtime;
    return {
      ...applyZone(session, prefs.zoneRules),
      status: state.status,
      statusReason: state.reason ?? (stale ? s.runtime!.reason : s.statusReason),
      statusEvidence: state.reason ? 'derived' : stale ? 'observed' : s.statusEvidence,
      zone: officeZone(session, prefs),
    };
  }
  /** Keeps desks for the colleagues in the office; written only when they change. */
  assignSeats(listed: Session[] = this.list(false, CANONICAL)): Record<string, number> {
    const sessions = officeResidents(listed, Date.now(), {
      unfinishedMs: helperUnfinishedMs(this.preferences()),
    }).sessions.filter((s) => s.zone === 'office');
    const row = this.db.prepare("SELECT value FROM settings WHERE key='office_seats'").get() as
      { value: string } | undefined;
    const previous = row ? JSON.parse(row.value) : {};
    const next = allocateSeats(sessions, previous);
    const value = JSON.stringify(next);
    if (row?.value !== value)
      this.db.prepare("INSERT OR REPLACE INTO settings VALUES ('office_seats',?)").run(value);
    return next;
  }
  /**
   * Desks in the order the person dragged them to. A resident speaks through any of its runs,
   * so ids go to their seat keys; ids without a desk (helpers, unknown) are left out.
   */
  reorderSeats(ids: string[]) {
    // One read of the visible sessions, as the office shows them (zones from their settings).
    const previous = this.seats();
    const shown = new Map(this.decorated(false, previous).map((s) => [s.id, s]));
    // Desks reorder only within their own zone: a list spanning zones reorders each zone's
    // part with that zone's own tokens, never trading a token across zones.
    const zones = new Map<string, string[]>();
    for (const id of ids) {
      const s = shown.get(id);
      if (!s) continue;
      const zone = projectKey(s);
      zones.set(zone, [...(zones.get(zone) ?? []), seatKey(s)]);
    }
    let next = previous;
    for (const keys of zones.values()) next = reorderSeatMap(next, keys);
    const value = JSON.stringify(next);
    if (value !== JSON.stringify(previous))
      this.db.prepare("INSERT OR REPLACE INTO settings VALUES ('office_seats',?)").run(value);
  }
  visit(id: string, returnToOffice = false) {
    this.get(id);
    const row = this.db.prepare('SELECT data FROM personal WHERE id=?').get(id) as
      { data: string } | undefined;
    const p = row ? JSON.parse(row.data) : {};
    const now = Date.now();
    const next = {
      ...p,
      lastViewedAt: now,
      openCount: (p.openCount || 0) + (now - (p.lastViewedAt || 0) > 10_000 ? 1 : 0),
      ...(returnToOffice ? { returnedAt: now, archived: false } : {}),
    };
    this.db.prepare('INSERT OR REPLACE INTO personal VALUES (?,?)').run(id, JSON.stringify(next));
  }
  /**
   * Stored sessions, newest first. The writer parses only rows it has not parsed yet and keeps
   * just what the office shows of each (`snapshotEvents`, a few events), never the whole
   * conversation: `full` reads (search, recovery) go to the database every time.
   */
  private rows(full = false): Session[] {
    const rows = this.diskRows(full);
    if (!this.staged.size) return rows;
    // Staged sessions in place of their rows, and in their place by time (a stable sort keeps
    // the database's order for everyone else).
    return rows
      .map((s) => {
        const x = this.staged.get(s.id);
        return x ? (full ? x.row : x.resident) : s;
      })
      .sort((a, b) => b.updatedAt - a.updatedAt || byIdDesc(a.id, b.id));
  }
  private diskRows(full = false): Session[] {
    const resident = (s: Session): Session => ({ ...s, events: snapshotEvents(s) });
    // Parse and trim each row before reading the next. A cold cache/read-only window must not
    // materialize every full session transcript at once, even transiently.
    const read = () => {
      const result: Session[] = [];
      for (const row of this.db
        .prepare('SELECT data FROM sessions ORDER BY updated_at DESC, id DESC')
        .iterate()) {
        const session = JSON.parse(row.data as string) as Session;
        result.push(full ? session : resident(session));
      }
      return result;
    };
    if (!this.cached || full) return read();
    const { data_version: version } = this.db.prepare('PRAGMA data_version').get() as {
      data_version: number;
    };
    if (version !== this.dataVersion) {
      this.cached.clear();
      this.dataVersion = version;
    }
    if (!this.cached.size) {
      const kept = read();
      for (const s of kept) this.cached.set(s.id, s);
      return kept;
    }
    const rowById = this.db.prepare('SELECT data FROM sessions WHERE id=?');
    const ids = this.db
      .prepare('SELECT id FROM sessions ORDER BY updated_at DESC, id DESC')
      .all() as {
      id: string;
    }[];
    const result: Session[] = [];
    const present = new Set<string>();
    for (const { id } of ids) {
      present.add(id);
      let s = this.cached.get(id);
      if (!s) {
        const row = rowById.get(id) as { data: string } | undefined;
        if (!row) continue;
        s = resident(JSON.parse(row.data) as Session);
        this.cached.set(id, s);
      }
      result.push(s);
    }
    if (this.cached.size > present.size)
      for (const id of this.cached.keys()) if (!present.has(id)) this.cached.delete(id);
    return result;
  }
  /** Visible sessions decorated with the person's settings and desks, before grouping. */
  private decorated(full: boolean, seats: Record<string, number>): Session[] {
    const prefs = this.preferences();
    const personal = new Map(
      (
        this.db.prepare('SELECT id, data FROM personal').all() as { id: string; data: string }[]
      ).map((r) => [r.id, r.data]),
    );
    const rows = this.rows(full).filter((s) => this.visible(s, prefs));
    this.workspacePeers = workspaceProof(rows);
    return rows
      .map((s) => recoverWorkspace(s, this.workspacePeers.get(s.workspace?.root ?? '')))
      .map((s) => {
        const d = {
          ...this.decorate(s, prefs, personal),
          officeSeat: seats[seatKey(s)] ?? seats[s.id],
        };
        return full ? d : { ...d, events: snapshotEvents(d) };
      });
  }
  private seats(): Record<string, number> {
    const row = this.db.prepare("SELECT value FROM settings WHERE key='office_seats'").get() as
      { value: string } | undefined;
    return row ? JSON.parse(row.value) : {};
  }
  /** Last complete view's exact-worktree proof: hot row patches must keep the same grouping. */
  private workspacePeers: ReturnType<typeof workspaceProof> = new Map();
  /**
   * One provider's stored records exactly as collected: no settings, no visibility filter. For
   * the collector to keep what it could not read this pass (a hidden project's records included).
   */
  storedRecords(provider: Provider): Session[] {
    return (
      this.db.prepare('SELECT data FROM sessions WHERE provider=?').all(provider) as {
        data: string;
      }[]
    ).map((r) => {
      const s = JSON.parse(r.data) as Session;
      return this.staged.get(s.id)?.row ?? s;
    });
  }
  /** Visible sessions in `locale` (the collector's stored rows are canonical). */
  list(full = false, locale: Locale = getLocale()): Session[] {
    return attachSessions(this.decorated(full, this.seats())).map((s) =>
      localizeSession(s, locale),
    );
  }
  /**
   * What the office shows, from one read of the sessions: desks kept up to date, notices of the
   * same colleagues, all in `locale`. The same result as `assignSeats`, `noticeList` and `list`
   * called in turn, without reading and parsing every session three times.
   */
  officeView(locale: Locale = getLocale()): {
    sessions: Session[];
    notices: OfficeNotice[];
    noticeStats: { unread: number; total: number };
    /** Every visible notice the carried ones were chosen from (`noticeList`). */
    all: OfficeNotice[];
  } {
    const stored = this.seats();
    const base = this.decorated(false, stored);
    const listed = attachSessions(base);
    const seats = this.assignSeats(listed);
    const sessions =
      JSON.stringify(seats) === JSON.stringify(stored)
        ? listed
        : attachSessions(base.map((s) => ({ ...s, officeSeat: seats[seatKey(s)] ?? seats[s.id] })));
    const view = this.noticeView(locale, sessions);
    return {
      sessions: sessions.map((s) => localizeSession(s, locale)),
      ...view,
      all: view.notices,
    };
  }
  /**
   * One session as `officeView` lists it before attachment and localization: decorated with the
   * person's settings, seated, events cut to what the office shows. Null when it is not stored
   * or not visible. Reads one row, for a collector pass that changed only a few sessions.
   */
  officeRow(id: string): Session | null {
    const s = this.residentRow(id);
    if (!s) return null;
    const prefs = this.preferences();
    if (!this.visible(s, prefs)) return null;
    const seats = this.seats();
    const recovered = recoverWorkspace(s, this.workspacePeers.get(s.workspace?.root ?? ''));
    const d = { ...this.decorate(recovered, prefs), officeSeat: seats[seatKey(s)] ?? seats[s.id] };
    return { ...d, events: snapshotEvents(d) };
  }
  /** Stored session ids in the order `officeView` lists them (newest first). */
  sessionOrder(): string[] {
    const rows = this.db
      .prepare('SELECT id, updated_at FROM sessions ORDER BY updated_at DESC, id DESC')
      .all() as {
      id: string;
      updated_at: number;
    }[];
    if (this.staged.size) {
      for (const r of rows) r.updated_at = this.staged.get(r.id)?.row.updatedAt ?? r.updated_at;
      rows.sort((a, b) => b.updated_at - a.updated_at || byIdDesc(a.id, b.id));
    }
    return rows.map((r) => r.id);
  }
  /**
   * `noticeList` for just these (visible) sessions, in `noticeOrder`: what a collector pass that
   * changed only them merges into the office's notices. `background` as `noticeList` marks it.
   */
  noticesOf(ids: string[], background: Set<string>, locale: Locale = getLocale()): OfficeNotice[] {
    const rows = (
      this.db
        .prepare(
          'SELECT data FROM notices WHERE session_id IN (SELECT value FROM json_each(?)) ORDER BY at DESC, id DESC',
        )
        .all(JSON.stringify(ids)) as { data: string }[]
    ).map((r) => JSON.parse(r.data) as OfficeNotice);
    return this.withStagedNotices(rows, new Set(ids))
      .filter(fresh)
      .map((n) => ({ ...localizeNotice(n, locale), background: background.has(n.sessionId) }));
  }
  /** One stored row as `rows` keeps it, through the same cache and invalidation. */
  private residentRow(id: string): Session | null {
    const staged = this.staged.get(id);
    if (staged) return staged.resident;
    const read = () => {
      const row = this.db.prepare('SELECT data FROM sessions WHERE id=?').get(id) as
        { data: string } | undefined;
      if (!row) return null;
      const s = JSON.parse(row.data) as Session;
      return { ...s, events: snapshotEvents(s) };
    };
    if (!this.cached) return read();
    const { data_version: version } = this.db.prepare('PRAGMA data_version').get() as {
      data_version: number;
    };
    if (version !== this.dataVersion) {
      this.cached.clear();
      this.dataVersion = version;
    }
    let s = this.cached.get(id);
    if (!s) {
      const row = read();
      if (!row) return null;
      this.cached.set(id, (s = row));
    }
    return s;
  }
  /** The stored (canonical) session, if the person's settings let it be seen. */
  private stored(id: string, prefs: Preferences): Session {
    // What the hot path took in shows at once (an open work card reads the newest page).
    const staged = this.staged.get(id)?.row;
    const row = staged
      ? undefined
      : (this.db.prepare('SELECT data FROM sessions WHERE id=?').get(id) as
          { data: string } | undefined);
    if (!staged && !row) throw new Error(m().server.store.notFound);
    const s = staged ?? (JSON.parse(row!.data) as Session);
    if (!this.visible(s, prefs)) throw new Error(m().server.store.excluded);
    return s;
  }
  get(id: string, locale: Locale = getLocale()): Session {
    const prefs = this.preferences();
    const stored = this.stored(id, prefs);
    const s =
      stored.workspace?.evidence === 'record-path'
        ? recoverWorkspaces([stored, ...this.rows().filter((s) => this.visible(s, prefs))])[0]
        : stored;
    return localizeSession(this.decorate(s, prefs), locale);
  }
  /**
   * One page of the conversation (the newest without `before`), with the same visibility as
   * `get`, and the session's notices the page's excerpts need.
   */
  detail(id: string, page: DetailPage = {}, locale: Locale = getLocale()): SessionDetail {
    const s = this.get(id, locale);
    if (this.indexedNotices) {
      const query = this.noticeIndex([s]);
      const native = page.before ? s.events.findIndex((e) => e.id === page.before) : -1;
      const excerpt = page.before && native < 0 ? query.cursor(id, page.before) : undefined;
      const at = native >= 0 ? s.events[native].at : (excerpt?.at ?? page.beforeAt);
      if (page.before && at === undefined)
        return { ...s, events: [], notices: [], olderEvents: false };
      const source = page.before
        ? native >= 0
          ? s.events.slice(0, native)
          : s.events.filter((e) => (excerpt ? e.at <= at! : e.at < at!))
        : s.events;
      const limit = Math.min(400, page.limit ?? 40);
      const take = (page.reach || page.reachAt !== undefined ? 400 : limit) + s.events.length + 1;
      const notices = query
        .excerpts(
          id,
          page.before ? { at: at!, ...(excerpt ? { id: excerpt.id } : {}) } : undefined,
          take,
        )
        .map((n) => localizeNotice(n, locale));
      // Native ordering survives equal timestamps; excerpt ties use their persistent notice id.
      const events = retainedConversation(source, [...notices].reverse());
      // A saved/selected excerpt can be arbitrarily far back. Reach its bounded neighborhood
      // directly, rather than expanding a page from today all the way to that message.
      if (page.reach && !events.some((e) => e.id === page.reach)) {
        const target = query.cursor(id, page.reach);
        if (target) {
          const earlier = query
            .through(id, target, limit + 1)
            .map((n) => localizeNotice(n, locale));
          const reached = detailPage(
            { ...s, events: retainedConversation([], [...earlier].reverse()) },
            { limit },
            earlier,
          );
          return {
            ...reached,
            olderEvents: reached.olderEvents || earlier.length > limit,
            newerEvents: true,
          };
        }
      }
      const detail = detailPage(
        { ...s, events },
        { limit, reach: page.reach, reachAt: page.reachAt },
        notices,
      );
      detail.olderEvents ||= notices.length === take;
      return detail;
    }
    const notices = this.noticeList(locale, [s]);
    return detailPage(s, page, notices);
  }

  /**
   * Who these sessions are natively, for finding their terminals: the same visibility as `get`,
   * read in one query without loading, decorating or localizing their events. Unknown and
   * excluded ids are left out.
   */
  identities(ids: string[]): SessionIdentity[] {
    const prefs = this.preferences();
    const rows = this.db
      .prepare(
        `SELECT id, json_extract(data,'$.provider') AS provider,
          json_extract(data,'$.project') AS project, json_extract(data,'$.nativeId') AS nativeId,
          json_extract(data,'$.sourcePath') AS sourcePath
        FROM sessions WHERE id IN (SELECT value FROM json_each(?))`,
      )
      .all(JSON.stringify(ids)) as unknown as (SessionIdentity & { project: string })[];
    return rows
      .filter((r) => this.visible(r, prefs))
      .map(({ id, provider, nativeId, sourcePath }) => ({ id, provider, nativeId, sourcePath }));
  }
  patch(id: string, patch: SessionPatch) {
    this.get(id);
    const row = this.db.prepare('SELECT data FROM personal WHERE id=?').get(id) as
      { data: string } | undefined;
    this.db.prepare('INSERT OR REPLACE INTO personal VALUES (?,?)').run(
      id,
      JSON.stringify({
        ...(row ? JSON.parse(row.data) : {}),
        ...patch,
        alias:
          patch.alias === undefined
            ? row
              ? (JSON.parse(row.data).alias ?? '')
              : ''
            : redact(patch.alias, 60, getLocale()),
        // The person's own words: kept as written (placeholders in their language), never localized.
        ...(patch.notes !== undefined ? { notes: redact(patch.notes, 12000, getLocale()) } : {}),
      }),
    );
  }
  /**
   * Hide colleagues until their next conversation, or bring them back. One transaction and
   * the service's own clock, so a renderer cannot stamp a future time.
   */
  veil(ids: string[], on: boolean, now = Date.now()) {
    this.personalize(ids, { hiddenAt: on ? now : null });
  }
  /** Pin or unpin colleagues, e.g. every run of a persona: all of them or none. */
  pin(ids: string[], on: boolean) {
    this.personalize(ids, { pinned: on });
  }
  /** Set the same personal fields on several visible sessions in one transaction. */
  private personalize(ids: string[], fields: Partial<Session>) {
    const read = this.db.prepare('SELECT data FROM personal WHERE id=?');
    const write = this.db.prepare('INSERT OR REPLACE INTO personal VALUES (?,?)');
    const prefs = this.preferences();
    this.db.exec('BEGIN');
    try {
      for (const id of ids) {
        this.stored(id, prefs);
        const row = read.get(id) as { data: string } | undefined;
        write.run(id, JSON.stringify({ ...(row ? JSON.parse(row.data) : {}), ...fields }));
      }
      this.db.exec('COMMIT');
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }
  /** Matches what the reader sees: sessions are searched in `locale`. */
  search(query: string, provider?: Provider, locale: Locale = getLocale()): SearchHit[] {
    const q = query.trim().slice(0, 200);
    if (!q)
      return this.list(false, locale)
        .filter((s) => !provider || s.provider === provider)
        .slice(0, 40)
        .map((session) => ({ session, snippet: session.action, eventId: null }));
    // Literal substring matching also supports Korean partial words and punctuation. Bounded local corpus.
    const terms = q.toLocaleLowerCase().split(/\s+/);
    const hits: SearchHit[] = [];
    for (const s of this.list(true, locale)) {
      if (provider && s.provider !== provider) continue;
      const base = [s.title, s.alias, s.project, s.notes, s.cwd ?? '', s.model ?? '']
        .join(' ')
        .toLowerCase();
      const combined =
        base +
        ' ' +
        s.events
          .map((e) => e.text)
          .join(' ')
          .toLowerCase();
      if (!terms.every((t) => combined.includes(t))) continue;
      const event = s.events.find((e) => terms.some((t) => e.text.toLowerCase().includes(t)));
      const text = event?.text ?? s.notes ?? s.title;
      const at = Math.max(0, text.toLowerCase().indexOf(terms[0]) - 70);
      hits.push({
        session: { ...s, events: s.events.slice(-4) },
        snippet: text.slice(at, at + 280),
        eventId: event?.id ?? null,
      });
      if (hits.length >= 50) break;
    }
    return hits;
  }
  /**
   * Bookmarks `eventId` of a visible session: the message, the request that led to it and what
   * was said on the way are copied from the stored record (what the renderer shows is never
   * taken on its word), with where it was. The same message again is the same bookmark; `note`,
   * when given, replaces its note.
   */
  bookmark(sessionId: string, eventId: string, note?: string, now = Date.now()): Bookmark {
    const held = this.bookmarkRow('session_id=? AND event_id=?', sessionId, eventId);
    if (held) return note === undefined ? held : this.bookmarkNote(held.id, note, now);
    // Only the saved message's neighborhood is needed, including archived notice excerpts.
    const s = this.detail(sessionId, { reach: eventId, limit: 400 });
    const b = makeBookmark(
      s,
      retainedConversation(s.events, s.notices ?? []),
      eventId,
      randomUUID(),
      now,
      note,
    );
    if (!b) throw new Error(m().server.store.noMessage);
    this.db
      .prepare(
        'INSERT INTO bookmarks(id, session_id, event_id, created_at, updated_at, data) VALUES (?,?,?,?,?,?)',
      )
      .run(b.id, b.sessionId, b.eventId, b.createdAt, now, JSON.stringify(b));
    this.touchBookmarks();
    return b;
  }
  /**
   * The bookmark of one row, when the settings show it: by its colleague as stored now, or as
   * it was when bookmarked once the record is gone. Hidden ones are not there to read or change.
   */
  private bookmarkRow(where: string, ...args: string[]): Bookmark | null {
    const row = this.db.prepare(`SELECT data FROM bookmarks WHERE ${where}`).get(...args) as
      { data: string } | undefined;
    if (!row) return null;
    const b = JSON.parse(row.data) as Bookmark;
    if (!this.bookmarkShown(b, this.preferences(), this.placesOf([b.sessionId])))
      throw new Error(m().server.store.excluded);
    return b;
  }
  /** Tool and project of these stored sessions (the hot path's staged ones as staged). */
  private placesOf(ids?: string[]): Map<string, Pick<Session, 'provider' | 'project'>> {
    const rows = (
      ids
        ? this.db
            .prepare(
              'SELECT id, provider, project FROM sessions WHERE id IN (SELECT value FROM json_each(?))',
            )
            .all(JSON.stringify(ids))
        : this.db.prepare('SELECT id, provider, project FROM sessions').all()
    ) as { id: string; provider: Provider; project: string }[];
    const places = new Map(rows.map((r) => [r.id, { provider: r.provider, project: r.project }]));
    for (const [id, { row }] of this.staged)
      if (!ids || ids.includes(id))
        places.set(id, { provider: row.provider, project: row.project });
    return places;
  }
  private bookmarkShown(
    b: Bookmark,
    prefs: Preferences,
    places: Map<string, Pick<Session, 'provider' | 'project'>>,
  ) {
    return this.visible(places.get(b.sessionId) ?? b.source, prefs);
  }
  /**
   * One bookmark by its id, for a reader window: null when it was removed, or when the settings
   * no longer show it (an excluded project, a tool turned off) — the same filter as the list.
   */
  bookmarkById(id: string): Bookmark | null {
    let row: { data: string } | undefined;
    try {
      row = this.db.prepare('SELECT data FROM bookmarks WHERE id=?').get(id) as typeof row;
    } catch (e) {
      if (/no such table/.test(String(e))) return null;
      throw e;
    }
    if (!row) return null;
    let b: Bookmark;
    try {
      b = JSON.parse(row.data) as Bookmark;
    } catch {
      return null;
    }
    return this.bookmarkShown(b, this.preferences(), this.placesOf([b.sessionId])) ? b : null;
  }
  unbookmark(id: string) {
    if (!this.bookmarkRow('id=?', id)) return;
    this.db.prepare('DELETE FROM bookmarks WHERE id=?').run(id);
    this.touchBookmarks();
  }
  /** Takes the bookmark of one message off, if it has one. */
  unbookmarkMessage(sessionId: string, eventId: string) {
    const b = this.bookmarkRow('session_id=? AND event_id=?', sessionId, eventId);
    if (!b) return;
    this.db.prepare('DELETE FROM bookmarks WHERE id=?').run(b.id);
    this.touchBookmarks();
  }
  bookmarkNote(id: string, note: string, now = Date.now()): Bookmark {
    const held = this.bookmarkRow('id=?', id);
    if (!held) throw new Error(m().server.store.noBookmark);
    const b: Bookmark = { ...held, note: note.slice(0, BOOKMARK_NOTE) };
    this.db
      .prepare('UPDATE bookmarks SET data=?, updated_at=? WHERE id=?')
      .run(JSON.stringify(b), now, id);
    this.touchBookmarks();
    return b;
  }
  /**
   * Every bookmark, newest first; none on a database from before bookmarks (read-only). A row
   * that cannot be read is left out rather than failing the list.
   */
  private allBookmarks(): Bookmark[] {
    let rows: { data: string }[];
    try {
      rows = this.db
        .prepare('SELECT data FROM bookmarks ORDER BY created_at DESC, id DESC')
        .all() as typeof rows;
    } catch (e) {
      if (/no such table/.test(String(e))) return [];
      throw e;
    }
    return rows.flatMap((r) => {
      try {
        return [JSON.parse(r.data) as Bookmark];
      } catch {
        return [];
      }
    });
  }
  /**
   * A page of the bookmarks whose tool and project the settings show (the others are kept, only
   * not listed). A person's bookmarks run to hundreds, not more: they are filtered here.
   */
  bookmarks(query: BookmarkQuery = {}): BookmarkPage {
    const prefs = this.preferences();
    const places = this.placesOf();
    const ids = query.sessionIds && new Set(query.sessionIds);
    const all = this.allBookmarks().filter(
      (b) =>
        this.bookmarkShown(b, prefs, places) &&
        (!ids || ids.has(b.sessionId)) &&
        bookmarkMatches(b, query.text ?? ''),
    );
    const before = query.before;
    const start = before
      ? all.findIndex(
          (b) => bookmarkOrder(b, { createdAt: before.createdAt, id: before.id } as Bookmark) > 0,
        )
      : 0;
    const from = start < 0 ? all.length : start;
    const limit = Math.max(1, Math.min(query.limit ?? BOOKMARK_PAGE, BOOKMARK_PAGE_MAX));
    return {
      bookmarks: all.slice(from, from + limit),
      more: from + limit < all.length,
      total: all.length,
    };
  }
  /** Which messages of these sessions are bookmarked: event ids by session id. */
  bookmarkMarks(sessionIds: string[]): Record<string, string[]> {
    const marks: Record<string, string[]> = {};
    if (!sessionIds.length) return marks;
    let rows: { session_id: string; event_id: string }[];
    try {
      rows = this.db
        .prepare(
          'SELECT session_id, event_id FROM bookmarks WHERE session_id IN (SELECT value FROM json_each(?)) ORDER BY session_id, event_id',
        )
        .all(JSON.stringify(sessionIds)) as typeof rows;
    } catch (e) {
      if (/no such table/.test(String(e))) return marks;
      throw e;
    }
    for (const r of rows) (marks[r.session_id] ??= []).push(r.event_id);
    return marks;
  }
  /** Counts every bookmark write (any process on this data): what `bookmarkStamp` reports. */
  private touchBookmarks() {
    this.db
      .prepare(
        "INSERT INTO settings VALUES ('bookmarks_revision','1') ON CONFLICT(key) DO UPDATE SET value=CAST(value AS INTEGER)+1",
      )
      .run();
  }
  /** Changes whenever a bookmark is added, removed or its note edited, so lists read again. */
  bookmarkStamp(): string {
    const row = this.db
      .prepare("SELECT value FROM settings WHERE key='bookmarks_revision'")
      .get() as { value: string } | undefined;
    return row?.value ?? '0';
  }
  /** Whether the settings show this output: by its colleague as stored now, or as recorded. */
  private outputShown(
    o: StoredOutput,
    prefs: Preferences,
    places: Map<string, Pick<Session, 'provider' | 'project'>>,
  ) {
    return this.visible(places.get(o.sessionId) ?? o.source, prefs);
  }
  /**
   * A page of the outputs sessions made (#350) whose tool and project the settings show, newest
   * first, redacted. Only the files on this page are stat'ed (are they still there?).
   */
  outputs(query: OutputQuery = {}): OutputPage {
    const prefs = this.preferences();
    const places = this.placesOf(query.sessionIds);
    const all = this.outputLog
      .all(query.sessionIds)
      .filter((o) => this.outputShown(o, prefs, places))
      .map((o) => ({ o, shown: shownOutput(o) }))
      .filter(({ shown }) => outputMatches(shown, query.text ?? ''));
    const before = query.before;
    const start = before ? all.findIndex(({ shown }) => outputOrder(shown, before) > 0) : 0;
    const from = start < 0 ? all.length : start;
    const limit = Math.max(1, Math.min(query.limit ?? OUTPUT_PAGE, OUTPUT_PAGE_MAX));
    return {
      outputs: all
        .slice(from, from + limit)
        .map(({ o }) => shownOutput(o, o.kind === 'file' ? fileExists(o.key) : undefined)),
      more: from + limit < all.length,
      total: all.length,
    };
  }
  /**
   * The recorded output itself (its real path or link), for the desktop's own actions only; null
   * when there is none, or the settings no longer show it. Never sent to a page.
   */
  outputTarget(id: string): StoredOutput | null {
    const o = this.outputLog.byId(id);
    if (!o) return null;
    return this.outputShown(o, this.preferences(), this.placesOf([o.sessionId])) ? o : null;
  }
  /** Changes whenever an output is recorded, so lists read again. */
  outputStamp(): string {
    return this.outputLog.stamp();
  }
  /**
   * Handoff Markdown in `locale`, from one read of the session. Errors use the active language,
   * which can differ (the MCP server answers agents in English but writes the office language).
   */
  handoff(id: string, revision: string, locale: Locale = getLocale()): Handoff {
    const s = this.get(id, locale);
    if (s.revision !== revision) throw new Error(m().server.store.changed);
    const excerpts = s.events
      .filter((e) => ['user', 'assistant', 'lifecycle'].includes(e.kind))
      .slice(-8);
    const t = messagesFor(locale).server.handoff;
    const f = t.field;
    const markdown = redact(
      [
        `# ${t.title(s.alias || s.title)}`,
        ``,
        `> ${t.disclaimer}`,
        ``,
        `- ${f.tool}: ${s.provider}`,
        `- ${f.session}: ${s.nativeId}`,
        `- ${f.project}: ${s.project}`,
        `- ${f.location}: ${s.cwd ?? t.unknown}`,
        `- ${f.branch}: ${s.branch ?? t.unknown}`,
        `- ${f.model}: ${s.model ?? t.notCollected}`,
        `- ${f.lastActivity}: ${new Date(s.updatedAt).toISOString()}`,
        `- ${f.snapshot}: ${s.revision}`,
        `- ${f.scope}: ${s.partial ? t.partial : t.full}`,
        ``,
        `## ${t.notes}`,
        s.notes || t.noNotes,
        ``,
        `## ${t.evidence}`,
        ...excerpts.flatMap((e) => [
          ``,
          `### ${e.kind} · ${new Date(e.at).toISOString()}`,
          `${t.source}: ${e.sourceRef}`,
          e.text
            .slice(0, 1500)
            .split('\n')
            .map((l) => '> ' + l)
            .join('\n'),
        ]),
        ``,
        `## ${t.results}`,
        ...s.artifacts.map((a) => '- ' + a),
        s.artifacts.length ? '' : t.noResults,
        ``,
        `## ${t.next}`,
        `- ${t.nextSource}`,
        `- ${t.nextDone}`,
      ].join('\n'),
      18000,
      locale,
    );
    return { markdown, revision: s.revision, createdAt: Date.now() };
  }
}
