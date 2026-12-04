import type { SnapshotMessage } from './snapshot-patch';
import { m, type Locale, type LocalePreference } from './i18n';
import type { PetCustomization } from './pets';
import type { DeskCustomization } from './desks';
import type { Provider } from './providers';
export { PROVIDER_IDS, type Provider } from './providers';
/**
 * Office status. Observed (work/think/call/error/done) or derived from time since the last
 * activity: ready (just finished, standing by) → idle → sleep (gone home, lounge) → leave.
 * See docs/golden/STATUS-POLICY.md.
 */
export type Mood =
  'work' | 'think' | 'call' | 'error' | 'done' | 'ready' | 'idle' | 'sleep' | 'leave';
export type Evidence = 'observed' | 'derived';
export type OfficeZone = 'office' | 'waiting' | 'archive';
export type ExecutionPhase =
  | 'working'
  | 'thinking'
  | 'needs-input'
  | 'responded'
  | 'interrupted'
  | 'error'
  | 'quiet'
  | 'unknown';
export interface RuntimeObservation {
  phase: ExecutionPhase;
  at: number;
  evidence: Evidence | 'unknown';
  reason: string;
}
export interface WorkspaceIdentity {
  key: string;
  name: string;
  /** Recovered team label only; Session.project remains the original exclusion/filter name. */
  zoneName?: string;
  root: string | null;
  worktree: string | null;
  evidence: 'git-common-dir' | 'record-path' | 'unknown';
  locationSource?: WorkingLocation;
  git?: {
    branch: string | null;
    commit: string | null;
    state: 'branch' | 'detached' | 'unborn' | 'unavailable';
    observedAt: number;
  };
}
/** User-defined office area. Explicit only: path prefixes are never grouped automatically. */
export interface ZoneRule {
  id: string;
  name: string;
  match: 'session' | 'worktree' | 'path' | 'branch';
  /** Session id, worktree path, folder path or branch name (`prefix*` matches a prefix). */
  value: string;
  /** Workspace key the rule was made from, so other repositories never join by accident. */
  repo?: string;
  /** Join an existing project zone (its `projectKey`) instead of a custom area. */
  target?: string;
}
export interface SessionArea {
  key: string;
  name: string;
  ruleId: string;
  match: ZoneRule['match'];
}
export interface SessionRelation {
  kind: 'root' | 'subagent' | 'fork' | 'child' | 'unknown';
  parentNativeId: string | null;
  source: string;
  agentPath?: string;
  role?: string;
  parentSessionKey?: string;
  /**
   * The agent team this session works in as a member (Claude Code agent teams): another
   * session (its lead) started it and talks to it. Its title is its member name. With the
   * lead found it is the lead's helper (`kind: 'subagent'`); without, a desk of its own.
   */
  team?: string;
}
export interface SessionActor {
  id: string;
  name: string;
  source: string;
}
export interface SessionOrigin {
  kind: 'interactive' | 'scheduled' | 'internal' | 'unknown';
  source: string;
  role?: string;
}
/** View projection only: its member sessions remain independently addressable. */
export interface OfficeResident {
  key: string;
  name: string;
  sessionIds: string[];
  activeCount: number;
  backgroundCount: number;
}
export type NoticeKind = 'request' | 'progress' | 'reply' | 'message' | 'attention' | 'error';
export interface OfficeNotice {
  id: string;
  sessionId: string;
  eventId: string;
  kind: NoticeKind;
  /** Native public-message phase; legacy replies without this are not confirmed finals. */
  phase?: OfficeEvent['phase'];
  text: string;
  at: number;
  receivedAt: number;
  version: string;
  seenAt: number | null;
  viewedAt?: number | null;
  background?: boolean;
  dismissedAt: number | null;
  resolvedAt: number | null;
  bootstrap: boolean;
}
export interface NoticeReceipt {
  id: string;
  version: string;
}
export type NoticeAction = 'read' | 'dismiss' | 'unread' | 'view';
/** A page of a conversation: the newest `limit` events before the `before` event. */
export interface DetailPage {
  before?: string;
  /** The `before` event's time: where the page ends should that event have left the record. */
  beforeAt?: number;
  limit?: number;
  /**
   * The newest page, reaching back far enough to hold this event (a bookmark being opened), up
   * to `LOADED_EVENTS`. Without `before` only.
   */
  reach?: string;
  /** The `reach` event's time: found by it should that event have left the record. */
  reachAt?: number;
}
/** One message as a bookmark keeps it: a copy, readable after its source is gone. */
export interface BookmarkLine {
  eventId: string;
  kind: OfficeEvent['kind'];
  phase?: OfficeEvent['phase'];
  at: number;
  text: string;
  /** The copy stops short of the message. */
  truncated?: boolean;
  /** Only the retained notice excerpt was left of the message when it was bookmarked. */
  excerpt?: boolean;
}
/**
 * A message the person marked to keep (#97), copied with how it came about and where it was.
 * The session's own record is never touched: the copy stays when the record moves on or goes.
 */
export interface Bookmark extends BookmarkLine {
  id: string;
  sessionId: string;
  /** When it was bookmarked. */
  createdAt: number;
  note: string;
  /** Whose message it was, as it was then. */
  source: {
    provider: Provider;
    title: string;
    alias: string;
    project: string;
    agentName?: string;
    branch: string | null;
    cwd: string | null;
  };
  /** What led to it: the person's request and what the colleague said on the way. */
  context: {
    /** The last request before it; absent when it is the request, or that left the record. */
    request?: BookmarkLine;
    /** Messages between the request and it, tool calls left out. */
    progress: BookmarkLine[];
    /** Messages of that stretch left out of `progress` (its middle) to keep it short. */
    omitted: number;
    /** Tool calls and results of that stretch, counted only. */
    tools: number;
  };
  /** Where it was, to find it again: in the conversation now, in its source or resume later. */
  anchor: {
    nativeId: string;
    sessionKey?: string;
    sourcePath: string;
    sourceRef: string;
    legacyId?: string;
    /** Its place in the conversation as shown when it was bookmarked (for reference only). */
    index: number;
  };
}
/** Which bookmarks a list shows: newest bookmarked first. */
export interface BookmarkQuery {
  /** Only these sessions' bookmarks; absent means all. */
  sessionIds?: string[];
  /** Words in the message, its note, request, or whose it was. */
  text?: string;
  before?: { createdAt: number; id: string } | null;
  limit?: number;
}
export interface BookmarkPage {
  bookmarks: Bookmark[];
  more: boolean;
  /** Every bookmark matching the query, all pages. */
  total: number;
}
/** A session with one page of its conversation. */
export type SessionDetail = Session & {
  /** A reached archived page has newer messages available via jump-to-latest. */
  newerEvents?: boolean;
  /** Older events exist before this page (absent from callers that send whole sessions). */
  olderEvents?: boolean;
  /**
   * Bounded notices for this page's retained excerpts. Older excerpts arrive on earlier pages.
   */
  notices?: OfficeNotice[];
};
/**
 * How a session made an output (#350): a file it created with its edit tool (Claude `Write` to
 * a new file, Codex `apply_patch` `*** Add File:`), a file it pointed to (`open /path`, a
 * markdown link) that came into being during the conversation, or a Claude Artifact link.
 */
export type OutputVia = 'write' | 'patch' | 'mention' | 'artifact';
/**
 * Adapter-only: an output the record names, before the collector checks and stores it. Removed
 * at the persistence boundary (outputs live in their own table, kept across record windows).
 */
export interface OutputCandidate {
  /** The absolute path, or the link: one output per session. */
  key: string;
  kind: 'file' | 'link';
  at: number;
  via: OutputVia;
  /** A link's own name in the reply (`[title](url)`). */
  title?: string;
  /**
   * The conversation event that produced it (#358): the tool result that reported the file
   * made, or the reply that named it. Absent when the record had no such event.
   */
  eventId?: string;
}
/** A recorded output as the screens show it: redacted, with where and by whom it was made. */
export interface SessionOutput {
  id: string;
  sessionId: string;
  kind: 'file' | 'link';
  via: OutputVia;
  /** File name (redacted), or the link's title. */
  name: string;
  /** Folder (redacted); empty for a link. */
  dir: string;
  /** The whole path (redacted) or the link. */
  path: string;
  /** Lower-case extension without the dot ('' for a link). */
  ext: string;
  createdAt: number;
  /**
   * Where in the conversation it came from (#358): the producing event's id and time. Outputs
   * recorded before that keep neither; the chat then places them by `createdAt`.
   */
  eventId?: string;
  eventAt?: number;
  /** Whose output it was, as it was then (the screens prefer the colleague as shown now). */
  source: {
    provider: Provider;
    project: string;
    title: string;
    alias: string;
  };
  /** Whether the file is there now (a stat when the page was read); absent for links. */
  exists?: boolean;
}
/** Which outputs a list shows: newest first. */
export interface OutputQuery {
  /** Only these sessions' outputs; absent means all. */
  sessionIds?: string[];
  /** Words in the name, folder or whose it was. */
  text?: string;
  before?: { createdAt: number; id: string } | null;
  limit?: number;
}
export interface OutputPage {
  outputs: SessionOutput[];
  more: boolean;
  /** Every output matching the query, all pages. */
  total: number;
}
/** An output read for the reader window, only when asked (never while listing). */
export interface OutputPreview {
  id: string;
  name: string;
  format: 'markdown' | 'html';
  text: string;
  /** Only the beginning of a large file. */
  truncated: boolean;
}
/** What a desktop action on an output did. */
export type OutputActionResult = 'opened' | 'revealed' | 'copied' | 'previewed' | 'missing';
export interface Artifact {
  url: string;
  kind: 'pull' | 'issues';
  repo: string;
  number: number;
  title?: string;
  state?: 'open' | 'closed' | 'merged' | 'draft';
  verifiedAt?: number;
}
export interface OfficeEvent {
  id: string;
  /** Prior transport-ordinal key, solely for preserving local read receipts. */
  legacyId?: string;
  at: number;
  kind: 'user' | 'assistant' | 'tool' | 'result' | 'lifecycle';
  text: string;
  tool?: string;
  intent?: 'request-input' | 'tool-use';
  /**
   * Native id of the tool call a tool or result event belongs to (Claude `tool_use.id` /
   * `tool_use_id`, Codex `call_id`), pairing a call with its answer. Optional: absent in older
   * records and in sources that do not provide it.
   */
  callId?: string;
  phase?: 'commentary' | 'final';
  /** Locally retained public notice excerpt, not the complete source message. */
  excerpt?: boolean;
  lifecycle?: 'started' | 'completed' | 'aborted';
  sourceRef: string;
  /**
   * What an open request for input asks: a question or a plan to approve. Optional: absent in
   * older records and once answered. Permission prompts are never stored here (their tool input
   * stays out of the store; the desktop app reads what they ask from the screen).
   */
  request?: InputRequest;
}
/** One option of a question, as the agent wrote it. */
export interface RequestOption {
  label: string;
  description?: string;
  /**
   * Claude Code AskUserQuestion `preview`: a mockup or snippet shown beside the options. A
   * single-select question with one draws a side-by-side layout (no text row; notes instead).
   * Shown only (never compared), so a cap here never marks the request `truncated`;
   * `previewCut` says it was cut or left out.
   */
  preview?: string;
  previewCut?: true;
}
export interface RequestQuestion {
  /** A short chip-like title (AskUserQuestion `header`). */
  header?: string;
  question: string;
  multiSelect: boolean;
  options: RequestOption[];
}
/**
 * What a request for input asks: questions (AskUserQuestion, Codex request_user_input) and a
 * plan to approve (ExitPlanMode), as recorded — agent content (data), redacted and capped at
 * rest, never translated; `truncated` when a cap cut something (never answered from the app
 * then). `permission` is only ever derived on read (a live permission prompt): the tool's name,
 * never its input.
 */
export type InputRequest =
  | { kind: 'question'; questions: RequestQuestion[]; truncated?: true }
  | { kind: 'plan'; plan: string; planFile?: string; truncated?: true }
  | { kind: 'permission'; tool: string };
export interface Activity {
  text: string;
  kind: 'progress' | 'reply' | 'message' | 'request' | 'status';
  at: number;
  eventId?: string;
  tool?: { name: string; at: number };
}
export interface Usage {
  input: number | null;
  output: number | null;
  cached: number | null;
  total: number | null;
  contextUsed: number | null;
  contextWindow: number | null;
  scope: 'session' | 'sample';
  source: string;
}
export interface UsageEntry {
  id: string;
  at: number;
  model: string | null;
  input: number;
  output: number;
  cached: number;
  cacheWrite: number;
  cacheWriteHour: number;
}
export interface SessionCost {
  usd: number | null;
  priced: number;
  unpriced: number;
  tokens: number;
  since: number | null;
  rateVersion: string;
}
export interface WorkingLocation {
  path: string;
  at: number;
  /**
   * Work evidence: `file-edit` (a file it changed there) or `git-write` (commit, push, new
   * branch/worktree, PR). `tool-workdir`/`shell-cd` are the older cd-based rule, kept only so
   * stored records still read.
   */
  source: 'file-edit' | 'git-write' | 'tool-workdir' | 'shell-cd';
}
export interface QuotaWindow {
  key: string;
  label: string;
  usedPercent: number;
  resetsAt: number | null;
}
export interface ProviderQuota {
  provider: Provider;
  state: 'ok' | 'unavailable' | 'error';
  windows: QuotaWindow[];
  checkedAt: number;
  source: string;
  message: string;
}
export interface Session {
  /** Beta view only; never stored by the local collector. */
  remote?: import('./federation').RemoteSource;
  protocolVersion?: 1;
  id: string;
  nativeId: string;
  identity?: {
    evidence: 'database' | 'native-header' | 'subagent-path' | 'filename-fallback';
    transportId: string;
  };
  /** All observed transports for this native conversation, never a grouping key. */
  sourcePaths?: string[];
  provider: Provider;
  agentName?: string;
  actor?: SessionActor;
  origin?: SessionOrigin;
  sessionKey?: string;
  resident?: OfficeResident;
  title: string;
  nativeTitle?: boolean;
  alias: string;
  project: string;
  cwd: string | null;
  workingLocation?: WorkingLocation;
  /** Adapter-only usage samples; removed at the persistence boundary. */
  usageEntries?: UsageEntry[];
  /** Adapter-only outputs the record names (#350); removed at the persistence boundary. */
  outputs?: OutputCandidate[];
  cost?: SessionCost;
  branch: string | null;
  gitCommit?: string | null;
  model: string | null;
  startedAt: number;
  /** Latest own user request/native turn start, retained beyond compact event windows. */
  taskStartedAt?: number;
  updatedAt: number;
  observedAt: number;
  status: Mood;
  observedStatus?: Mood;
  statusEvidence: Evidence;
  statusReason: string;
  action: string;
  activity?: Activity;
  sourcePath: string;
  sourceKind: 'jsonl' | 'sqlite' | 'demo';
  sourceVersion: string;
  partial: boolean;
  /** Only the head and tail of the source were read (a large file): evidence in between is unseen. */
  windowed?: boolean;
  archived: boolean;
  pinned: boolean;
  parentId: string | null;
  relation?: SessionRelation;
  runtime?: RuntimeObservation;
  workspace?: WorkspaceIdentity;
  attachedTo?: string;
  /** Custom office area from preferences; replaces the project zone only in the office view. */
  area?: SessionArea;
  usage: Usage;
  events: OfficeEvent[];
  artifacts: string[];
  notes: string;
  revision: string;
  completed: boolean;
  officeSeat?: number;
  zone?: OfficeZone;
  lastViewedAt?: number;
  openCount?: number;
  returnedAt?: number;
  /** The person hid this colleague at this time; shown again on their next conversation. */
  hiddenAt?: number | null;
}
export interface Connector {
  provider: Provider;
  state: 'connected' | 'missing' | 'error' | 'paused';
  path: string;
  count: number;
  lastSync: number | null;
  message: string;
}
export interface Preferences {
  paused: boolean;
  reducedMotion: boolean;
  privacy: boolean;
  excludedProjects: string[];
  enabledProviders: Provider[];
  maxSessions: number;
  standbyHours?: number;
  archiveDays?: number;
  autoArchive?: boolean;
  bubbleHours?: number;
  /** Minutes a colleague stands by ('대기 중') after its last activity before resting. */
  readyMinutes?: number;
  zoneRules?: ZoneRule[];
  /** UI and collector language. Missing means `auto` (system language, else English). */
  locale?: LocalePreference;
  petAppearance?: PetCustomization;
  /** Desk tops, monitors, chairs and items: office → project → colleague (#305). */
  deskAppearance?: DeskCustomization;
  /** Desktop OS notifications (#229). Missing: calls and errors only, silently. */
  notifications?: NotifyPreferences;
  // #228 — every one optional; a missing value keeps the behaviour from before it existed.
  /** Tiny (쪼꼬미) desks carry a small name. Missing: on. */
  tinyNames?: boolean;
  /** The work card's Details lists the teammate's outputs (#350). Missing: on. */
  cardOutputs?: boolean;
  /** The card's chat shows a chip row of outputs under the message that made them (#358). Missing: on. */
  chatOutputs?: boolean;
  /** Tiny desks' dot also says "a final reply waits". Off: only calls and errors. Missing: on. */
  tinyFinalDot?: boolean;
  /** How the dock's pill shows at rest. Missing: `subdued`. */
  dockPill?: DockPillVisibility;
  /** When the person asked the dock pill back home (ms). The dock forgets older spots. */
  dockPillResetAt?: number;
  /** When the person asked the big office's dragged column widths back (ms). */
  panelWidthsResetAt?: number;
  /** A work card reads its colleague's final replies. Missing: on. */
  readOnOpen?: boolean;
  /** Seconds a card stays on one colleague before it reads. Missing: 1.5. */
  readDwellSeconds?: number;
  /** Helper desks beside their colleague in the office, row and floor. Missing: on. */
  helperDesks?: boolean;
  /** From this many helpers on one colleague they share one stacked desk. Missing: 4. */
  helperStackAt?: number;
  /** Minutes a quiet helper still mid-task keeps its desk. Missing: 30. */
  helperRetainMinutes?: number;
  /**
   * Desktop: tmux resume/summon launches Claude Code with `--dangerously-skip-permissions` and
   * Codex with `--dangerously-bypass-approvals-and-sandbox`. Missing: off.
   */
  tmuxSkipPermissions?: boolean;
  /** Desktop: cards pinned when the app last ran open again where they were. Missing: on. */
  restorePinnedCards?: boolean;
  /**
   * Desktop: a global shortcut opens the quick switch while the dock (pet, desk row, floor) is
   * shown (#466). Missing: on.
   */
  quickSwitch?: boolean;
  /** Desktop: the quick switch's shortcut, an Electron accelerator. Missing: ⌥⌘K (Ctrl+Alt+K). */
  quickSwitchKeys?: string;
  /**
   * Desktop: the installed app asks GitHub once per launch for a newer stable release (#369).
   * Off sends no request at all. Missing: on.
   */
  startupUpdateCheck?: boolean;
  /**
   * Desktop: where the person last started a session (#318): the launch sheet offers it first
   * while it is available, else Orca, else tmux. Missing: never chosen.
   */
  launchDestination?: import('./launch').LaunchDestinationId;
  /**
   * Desktop, experimental (#401): the app's own terminal is offered as a launch destination
   * (macOS and Linux). Sessions already running there are recognised either way. Missing: off.
   */
  builtinTerminal?: boolean;
  /**
   * Desktop: a session started in the built-in terminal opens its terminal window at once;
   * off, it starts hidden (running in the background; Settings › 내장 터미널 lists and opens it).
   * Missing: on.
   */
  builtinTerminalWindow?: boolean;
  /**
   * Desktop: where "go to its terminal" opens a built-in session: the terminal manager (one
   * window, one live view at a time) or that session's own window. Missing: the manager.
   */
  builtinTerminalOpenIn?: import('./term-list').BuiltinOpenIn;
  /**
   * Desktop: what the terminal manager shows under a session it is not showing: the latest
   * message of the conversation there (its screen when none is linked), a few rows of its
   * screen, or nothing. Missing: the message.
   */
  builtinTerminalPreview?: import('./term-list').TermPreviewMode;
  /**
   * Desktop: a built-in session left idle for `builtinTerminalSleepMinutes` (no output or
   * input, no window or manager view on it, its conversation neither working nor waiting) is put
   * to sleep: its agent ends to free memory and the session stays listed as asleep, resumed
   * when opened. Only conversations that can be resumed sleep. Missing: off.
   */
  builtinTerminalSleep?: boolean;
  /** Minutes of quiet before a built-in session sleeps (`BUILTIN_SLEEP_MINUTES`). Missing: 30. */
  builtinTerminalSleepMinutes?: import('./term-list').BuiltinSleepMinutes;
  /**
   * Desktop (#458): when the built-in terminal's daemon is of an earlier install, `auto` hands
   * its sessions over to a new one by itself once every one is quiet and can be resumed (and
   * says so, waiting, otherwise); `ask` only says so. Missing: auto.
   */
  builtinTerminalDaemonUpdate?: import('./term-daemon').DaemonUpdateMode;
  /** Size of reading text (#246) in every window. Missing: `normal`. */
  textSize?: TextSize;
  /** Font of reading text (#246); pixel lettering keeps its own. Missing: `system`. */
  readingFont?: ReadingFont;
  /**
   * The accent of every window's chrome: the person's chat bubbles, primary buttons, picked
   * rows, focus rings and links. Missing: `blue`, the look from before.
   */
  accentColor?: AccentColor;
  /**
   * How see-through the work card popup and the big office's side columns are, in percent
   * (0 solid … GLASS_MAX). Missing or null: each platform's own look from before.
   */
  windowGlass?: number | null;
  /**
   * What each screen shows (#324), mode by mode. Every key is optional: a missing one keeps the
   * look from before it existed (see `viewPrefs`).
   */
  views?: ViewSettings;
  /**
   * Session briefs, beta (#462): a light model (Claude or Codex CLI) keeps a short brief of each
   * recently active session beside its conversation. Missing (or `enabled` false): off — no
   * process, timer, call or file.
   */
  antigravityReplyBeta?: boolean;
  sessionBrief?: import('./brief').SessionBriefSettings;
}
/** The groups a numbers pill (the pet's, the row's, tiny's) can count, in triage order. */
export type PetTallyGroup = 'attention' | 'results' | 'working' | 'standby';
/** When the desk pet shows its colleague's name: while it speaks (or is picked/hovered), always, never. */
export type PetNameMode = 'speaking' | 'always' | 'never';
/** The desk effects a desk scene can draw (row/floor, big office). */
export interface DeskViewSettings {
  /** The branch tag under each desk (office row and the big office; the floor has plates). */
  branch?: boolean;
  /** Papers stacking up on a busy desk. */
  papers?: boolean;
  /** The light over a desk at work. */
  beacon?: boolean;
  /** Sparks and heat around a colleague deep in work. */
  focus?: boolean;
}
export interface ViewSettings {
  pet?: {
    /** The coloured numbers pill. Off: the single-label pill from before. */
    tally?: boolean;
    tallyGroups?: PetTallyGroup[];
    name?: PetNameMode;
    /** The slide and puff when the pet turns to someone else. */
    turnEffect?: boolean;
    /** Rubbing the pet pats it (and the pointer becomes a hand). */
    petting?: boolean;
  };
  /** The office row and the floor desks. */
  dock?: DeskViewSettings & {
    /** A read final reply leaves its desk (a peek brings it back). */
    hideRead?: boolean;
    /** The pill counts by group like the pet (the pet's `tallyGroups`). Off: "N명 · 기다려요 N". */
    tally?: boolean;
    /** The terminal-manager button on the pill (row, floor and tiny; with the built-in terminal on). */
    terminalButton?: boolean;
  };
  tiny?: {
    /** Focus effects and paper piles on tiny desks. */
    effects?: boolean;
    /** The tiny pill counts by group like the pet. Off: the bare number from before. */
    tally?: boolean;
  };
  /** The big office. */
  office?: DeskViewSettings & {
    /** The floating button back to the dock's last look (desktop app only). Missing: on. */
    returnButton?: boolean;
  };
}
export type ViewMode = keyof ViewSettings;
export type TextSize = 'small' | 'normal' | 'large' | 'larger';
/** `system`: the app's stack from before (system font, then Pretendard). */
export type ReadingFont = 'system' | 'pretendard' | 'mono';
/** The chrome's accent colour (see accent.ts). */
export type AccentColor = 'blue' | 'green' | 'purple' | 'orange' | 'pink' | 'teal';
/** `always`: solid. `subdued`: faint until hovered. `hover`: hidden until the pointer nears it. */
export type DockPillVisibility = 'always' | 'subdued' | 'hover';
/** Which news raises an OS notification, and whether it plays a sound. */
export interface NotifyPreferences {
  finals: boolean;
  /** Calls (a question or permission waiting) and errors. */
  calls: boolean;
  sound: boolean;
}
export interface Snapshot {
  federation?: import('./federation').FederationState;
  sessions: Session[];
  connectors: Connector[];
  preferences: Preferences;
  lastSync: number | null;
  error: string | null;
  version: number;
  /** The collector run `version` counts in; a new run starts its versions again. */
  epoch?: string;
  /**
   * The notices the office needs live (the latest per colleague, every open call and unread
   * final, the most recent ones); a conversation reads older excerpts with its pages.
   */
  notices?: OfficeNotice[];
  /** Exact over all visible notices, not only the ones carried in `notices`. */
  noticeStats?: { unread: number; total: number };
  /** Bookmarked messages of the listed colleagues: event ids by session id. */
  bookmarked?: Record<string, string[]>;
  /** Changes whenever any bookmark is added, removed or edited: lists read again. */
  bookmarkStamp?: string;
  /** Changes whenever an output is recorded (#350): output lists read again. */
  outputStamp?: string;
  /** Session brief beta (#462): changes whenever a brief or a run changes. Absent while off. */
  briefStamp?: string;
  /**
   * The collector's resolved language: its sessions, notices and messages are written in it.
   * With the `auto` preference the UI follows it, so both sides always agree. Demo snapshots
   * may omit it.
   */
  locale?: Locale;
}
export interface SearchHit {
  session: Session;
  snippet: string;
  eventId: string | null;
}
export interface Handoff {
  markdown: string;
  revision: string;
  createdAt: number;
}
/** Who a session is natively: enough for the desktop app to find its terminal. */
export type SessionIdentity = Pick<Session, 'id' | 'provider' | 'nativeId' | 'sourcePath'>;
export type SessionPatch = Partial<
  Pick<Session, 'alias' | 'notes' | 'pinned' | 'archived' | 'completed'>
>;
/**
 * Where a follow-up can go, observed by the desktop app only. Never carries a handle.
 * Orca/tmux type into the live terminal of a Claude Code session; `codex` hands the message
 * to the shared Codex CLI daemon (`codex queue`), which every attached screen shows.
 */
export interface TerminalTarget {
  /** Display-only destination; remote responses never carry handles. */
  remoteOffice?: string;
  codexRemote?: boolean;
  /** An explicit send may open the verified existing Codex conversation first. */
  canPrepare?: boolean;
  /** `builtin`: a session of the app's own terminal host (#401). */
  kind: 'orca' | 'tmux' | 'builtin' | 'codex';
  label: string;
  /** Agent CLI process state, e.g. idle, busy, shell. */
  status: string;
  canSend: boolean;
  /** The app can bring the session's terminal to the front. */
  canFocus: boolean;
  /** Current screen destination, independent of the message transport. No handles or sockets. */
  focus?: { kind: 'orca' | 'tmux' | 'builtin'; label: string };
  /** Goes through the session's own queue (Codex), never typed into a terminal. */
  queues?: boolean;
  /** Delivered to the existing local Codex Desktop owner, without terminal typing. */
  desktop?: boolean;
  /**
   * Only the conversation's Orca tab was found, not a live agent process: a place to jump to,
   * never to type into (it may hold a bare shell).
   */
  tabOnly?: boolean;
  /**
   * How images reach it, when they can: attached as images (Claude Code's own paste, Codex
   * Desktop) or as file paths in the text (Codex CLI queue). Absent: no images (see attachments).
   */
  images?: import('./attachments').ImageDelivery;
}
/**
 * What a follow-up send did. `needs-confirm`: the agent's composer already holds text (a draft,
 * or text the screen cannot tell from a suggestion), so nothing was typed; sending again with
 * `replaceDraft` set to exactly that text clears it (after backing up readable text) first.
 * Partial drafts require allowPartialDraft as well, because hidden content may be lost.
 */
export type SendResult =
  | {
      status: 'sent';
      message: string;
      /** The composer's earlier text was cleared and is on the clipboard. */
      cleared?: boolean;
      /** Only the readable parts of a partially hidden composer could be backed up. */
      partialBackup?: boolean;
      /**
       * The agent's record will not show this as a request of its own (images alone to Codex
       * Desktop: its record keeps text only), so no "sent" receipt waits for it there.
       */
      unrecorded?: boolean;
    }
  | {
      status: 'needs-confirm';
      /** What the composer holds, as shown on screen. */
      draft: string;
      /** The agent whose composer it is, e.g. "Claude". */
      agent: string;
      /** The screen cannot tell this text from the agent's own suggestion. */
      maybeSuggestion?: boolean;
      /** A confirmed text was no longer what the composer held: this is the new one. */
      changed?: boolean;
      /** Text an earlier, interrupted clearing took is on the clipboard. */
      clipboard?: boolean;
      /** False when this adapter cannot clear the composer. */
      clearable?: boolean;
      /** Some content may be hidden; replacing it requires an explicit additional opt-in. */
      partial?: boolean;
      /** A failed send can offer this freshly read draft as an explicit recovery. */
      reason?: string;
    };
/**
 * What the agent's terminal input box holds right now, read by the desktop app from the verified
 * terminal for the work card's preview (never stored). `draft`: text sitting there, not sent;
 * `suggestion`: only the agent's own suggestion, told by its style; `empty`: nothing (or a
 * suggestion where only inferred); `unknown`: not read, and why.
 */
export type ComposerDraftView =
  | {
      kind: 'draft';
      /**
       * The box's rows as drawn, indents kept (only its frame taken off): the box's own wrapping
       * may show as line breaks. [Send as is] hands this very string back, and Enter goes only
       * while the box still draws exactly it.
       */
      text: string;
      /**
       * The text as typed (its own line breaks and indents, not the box's wrapping), when that
       * can be told for sure. Taking it into the card needs it; absent, the screen cannot say
       * where a URL, path or word was merely wrapped.
       */
      logical?: string;
      /** The agent whose box it is, e.g. "Claude". A brand, never translated. */
      agent: string;
      /** It can be submitted as it is from here: known whole, on an agent that allows it. */
      submittable: boolean;
      /** Not all of it is on screen (a box too short, a collapsed paste, an image). */
      partial?: boolean;
      /** The screen cannot tell it from the agent's own suggestion. */
      maybeSuggestion?: boolean;
      /**
       * With `maybeSuggestion`: sent with `{ suggestion: true }` — the agent's accept key first
       * (a suggestion is taken in, typed text stays as it is), then Enter only while the box holds
       * exactly this text. One line known whole only.
       */
      acceptsSuggestion?: boolean;
    }
  | {
      /**
       * The agent's own suggestion (Claude Code's prompt suggestion, accepted with Tab), told
       * apart from typing by its style: the box holds nothing typed. Never the person's draft.
       */
      kind: 'suggestion';
      /** As drawn on its one row. [Send suggestion] hands it back to compare. */
      text: string;
      agent: string;
      /** Taken in and submitted from here: all of it shows, on a host that tells it apart. */
      submittable: boolean;
    }
  | { kind: 'empty' }
  | { kind: 'unknown'; reason: ComposerDraftUnknown };
/**
 * Why the box was not read: sending is off, the agent's box is not read from here, no verified
 * terminal, the agent is not taking input, a dialog or menu replaced the box, the pane is too
 * short to show the box whole (its lower edge cut off), the screen could not be read, or a send
 * is typing into it right now.
 */
export type ComposerDraftUnknown =
  'off' | 'unsupported' | 'no-terminal' | 'not-ready' | 'closed' | 'cut' | 'unreadable' | 'sending';
/**
 * What submitting the box as it is did. `sent`: Enter went in while the box held exactly the
 * previewed text. `changed`: it held something else, so nothing was pressed; `draft` is the
 * fresh read to show instead, `message` why.
 */
export type DraftSubmitResult =
  | {
      status: 'sent';
      message: string;
      /** The text as typed, from the look right before Enter, when the screen could tell. */
      logical?: string;
    }
  | { status: 'changed'; message: string; draft: ComposerDraftView };
export interface SendOptions {
  /** Clear exactly this text from the composer first (it goes to the clipboard), then send. */
  replaceDraft?: string;
  /** The person accepted losing content that the screen could not fully show or back up. */
  allowPartialDraft?: boolean;
  /**
   * `replaceDraft` is the box's rows as drawn (indents kept) when the person took them into the
   * card to edit: replaced only while the box still draws exactly that — a change in spaces,
   * line breaks or indents there is asked about (`changed`), never cleared silently.
   */
  exactDraft?: boolean;
  /** Ids from `attachImage`, in order. Desktop main resolves them to its own files. */
  images?: string[];
}
/** Sends a follow-up to a session; `replaceDraft` is the composer text the person agreed to clear. */
export type ReplySender = (
  sessionId: string,
  text: string,
  replaceDraft?: string,
  allowPartialDraft?: boolean,
  images?: string[],
  /** See `SendOptions.exactDraft`. */
  exactDraft?: boolean,
) => Promise<SendResult>;
export interface JumpResult {
  action: 'focused' | 'opened' | 'copy';
  text: string;
}
/**
 * A one-shot choice drawn on the agent's dialog right now, as the screen shows it: allow this
 * once (or approve the plan with every edit still asked), or deny. Choices that keep applying
 * (don't ask again, always allow, switch to auto mode / accept edits) are never offered here.
 */
export interface DialogChoice {
  /** The number the dialog draws in front of it (1-based). */
  number: number;
  label: string;
  role: 'allow' | 'deny';
}
/** What a permission prompt on screen is about, read from the screen itself. */
export interface PromptSubject {
  /** The dialog's heading, e.g. "Bash command", "Create file", "Fetch". */
  title: string;
  command?: string;
  path?: string;
  url?: string;
}
/** Why a request cannot be answered from the app right now (the card says why and offers Jump). */
export type PromptUnavailable =
  | 'unsupported'
  | 'no-terminal'
  | 'not-waiting'
  | 'closed'
  | 'mismatch'
  | 'unreadable'
  | 'no-request'
  /** The request cannot be checked against a screen (cut at rest, no call id, no transcript). */
  | 'unverifiable'
  /** A dialog is open, drawn in a way the app cannot read (a new layout): nothing is pressed. */
  | 'unknown';
/**
 * The dialog on the session's terminal, read by the desktop app and checked against the open
 * request it recorded. `ready` only when both say the same (same kind, same question and
 * option texts, or the same tool and command).
 */
export type PromptView =
  | {
      status: 'ready';
      agent: string;
      kind: InputRequest['kind'];
      /** The request event the dialog matched. */
      eventId: string;
      /** The open call the screen shows: an answer must name it (the screen may move on). */
      callId: string;
      /** Plan approval and permission prompts: the one-shot choices, exactly as drawn. */
      choices: DialogChoice[];
      /** The dialog also offers choices that keep applying or take words: terminal only. */
      more?: boolean;
      /** Questions: per question, whether typed words can be sent (never for multi-select). */
      other?: boolean[];
      /**
       * Questions: per question, why typed words cannot be sent from here (null where they can):
       * `preview` the dialog takes notes instead, typed in the terminal; `multi` a multi-select
       * question; `none` the dialog has no text row.
       */
      noText?: (PromptNoText | null)[];
      /**
       * Questions: the dialog offers "Chat about this": leave the questions unanswered and tell
       * the agent you want to talk about them first (it asks what; the reply goes in the chat).
       */
      chat?: true;
      /**
       * Permission prompts: the tool of the call the screen shows (the record may mark another
       * call of the same batch) and what the screen says it does. The card shows these.
       */
      tool?: string;
      subject?: PromptSubject;
      /**
       * Answering this kind is not on yet (never asked, or turned off): the first press asks
       * natively before anything is sent, and turns it on when the person agrees.
       */
      consent?: 'unset' | 'off';
    }
  | { status: 'unavailable'; agent: string; reason: PromptUnavailable; message: string };
/** Why a question takes no typed answer from the card (PromptView.noText). */
export type PromptNoText = 'preview' | 'multi' | 'none';
/** One question's answer: picked options (indices into the recorded options) or typed words. */
export type QuestionAnswer = { options: number[] } | { other: string };
/**
 * `callId`: the open call the card was shown (PromptView.callId); nothing else is answered.
 * `chat`: no answers, the dialog's "Chat about this" instead (PromptView.chat).
 */
export type AnswerChoice =
  | { kind: 'question'; eventId: string; callId: string; answers: QuestionAnswer[] }
  | { kind: 'question'; eventId: string; callId: string; chat: true }
  | { kind: 'plan' | 'permission'; eventId: string; callId: string; number: number; label: string };
export interface AnswerResult {
  /** `cancelled`: the person declined the first-use confirmation; nothing was sent. */
  status: 'answered' | 'cancelled';
  message: string;
}
/**
 * One answering setting: never asked yet, turned on, or turned off explicitly. Unless it is on,
 * the card still offers the choices and the first press asks natively (agreeing turns it on).
 */
export type AnswerSetting = 'unset' | 'on' | 'off';
/** Desktop profile settings (never shared preferences): off until the person agrees. */
export interface AnswerSettings {
  /** Answer questions and plan approvals by keys. */
  questions: AnswerSetting;
  /** Answer permission prompts by keys. */
  permissions: AnswerSetting;
}
/**
 * Desk pet window: a small floating pet, the office as one row (zones on rugs), or the
 * floor version (desks standing right on the screen's bottom edge, zones marked by flags).
 */
export type DockMode = 'pet' | 'row' | 'floor';
/** A rectangle in screen coordinates (CSS pixels on the desktop). */
export interface ScreenRect {
  x: number;
  y: number;
  width: number;
  height: number;
}
/** What the dock card shows: a colleague, opened from its bubble (news first) or its desk. */
/** The quick switch's global shortcut as the desktop app holds it (#466). */
export interface QuickSwitchStatus {
  enabled: boolean;
  keys: string;
  /** Registered with the system now (only while the dock is shown). */
  registered: boolean;
  /** The system refused these keys (another app holds them). */
  failed: boolean;
}
export interface CardTarget {
  id: string;
  /**
   * Explicit navigation to the conversation (a bubble opened the card): shown even when that
   * colleague's card is already open on another tab.
   */
  conversation?: boolean;
  /** Explicit navigation intent, also delivered when reusing another pinned window. */
  bookmark?: { eventId: string; at: number };
  /** The quick switch chose it (#466): the card puts the caret in its message box. */
  compose?: boolean;
}
/** Native popup presentation state; independent of the colleague's office pin. */
export interface CardWindowState {
  briefLayout?: { side: 'left' | 'right'; width: number; minCardWidth: number };
  /** Kept open (pinned, pinned on top, or in its own window). */
  pinned: boolean;
  /**
   * Which pin (src/shared/card-windows.ts `CardPin`): the preview, pinned, pinned on top, or in
   * its own app window.
   */
  pin?: import('./card-windows').CardPin;
  positionRemembered: boolean;
  /** Initial state handshake also recovers a target sent before the renderer subscribed. */
  target?: CardTarget | null;
}
/** A popup window's own on-top control: read it (`top`), or set it on top or back to ordinary. */
export type PopupOnTopAction = 'top' | 'top-on' | 'top-off';
/** `tiny-on`/`tiny-off`: the row and floor at helper-desk size (remembered by the main process). */
export type DockAction =
  | DockMode
  | 'tiny-on'
  | 'tiny-off'
  | 'drag-start'
  | 'drag-end'
  | 'solid'
  | 'through'
  /** A dialog (row, floor) or the 보기 menu (any look) is open: room above for it, and back. */
  | 'room-on'
  | 'room-off';
export interface OfficeAPI {
  startupRelease?: (
    manual?: boolean,
    skipped?: string,
  ) => Promise<{ version: string; url: string } | null>;
  appHealth?: () => Promise<import('./app-health').AppHealth>;
  openPrivacy?: (pane: import('./app-health').PrivacyPane) => Promise<void>;
  mobile?: (
    command: import('./mobile').MobileCommand,
  ) => Promise<import('./mobile').MobileSettings>;
  /** Separate desktop IPC; not part of the collector HTTP API. */
  federation?: (
    command: import('./federation').FederationCommand,
  ) => Promise<import('./federation').FederationState>;
  quotas: () => Promise<ProviderQuota[]>;
  /** One page of a colleague's conversation; without `page`, the newest one. */
  detail: (id: string, page?: DetailPage) => Promise<SessionDetail>;
  visit: (id: string) => Promise<Snapshot>;
  returnToOffice: (id: string) => Promise<Snapshot>;
  notices: (receipts: NoticeReceipt[], action: NoticeAction) => Promise<Snapshot>;
  /**
   * Read every unread final reply of one run received by `asOf`, carried in the snapshot or not
   * (a message sent to it, a jump to its terminal; #300). Calls and errors stay.
   */
  readReplies: (sessionId: string, asOf: number) => Promise<Snapshot>;
  artifacts: (id: string) => Promise<Artifact[]>;
  openArtifact: (url: string) => Promise<void>;
  /** Open a web page (http/https only) from session text in the default browser. */
  openLink?: (url: string) => Promise<void>;
  /** Desktop only: a file named in session text — opened if a document, else shown in its folder. */
  openFile?: (path: string) => Promise<'opened' | 'revealed' | 'missing'>;
  /** Put text on the clipboard (desktop: through the main process, no permission prompt). */
  copyText?: (text: string) => Promise<void>;
  snapshot: () => Promise<Snapshot>;
  refresh: () => Promise<Snapshot>;
  patch: (id: string, patch: SessionPatch) => Promise<Snapshot>;
  /** Hide colleagues until their next conversation (`on`), or bring them back. */
  veil: (ids: string[], on: boolean) => Promise<Snapshot>;
  /** Pin or unpin colleagues (e.g. all runs of a persona) in one step: all of them or none. */
  pin: (ids: string[], on: boolean) => Promise<Snapshot>;
  /** Desks of one zone in this order (ids of any of a persona's runs), for every presentation. */
  reorderSeats: (ids: string[]) => Promise<Snapshot>;
  search: (query: string, provider?: Provider) => Promise<SearchHit[]>;
  /** A page of the person's bookmarks. */
  bookmarks: (query?: BookmarkQuery) => Promise<BookmarkPage>;
  /** Bookmark a message (again: the same bookmark, `note` replacing its note when given). */
  bookmark: (
    sessionId: string,
    eventId: string,
    note?: string,
  ) => Promise<{ bookmark: Bookmark; snapshot: Snapshot }>;
  unbookmark: (id: string) => Promise<Snapshot>;
  /** Take the bookmark of one message off (no-op when it has none). */
  unbookmarkMessage: (sessionId: string, eventId: string) => Promise<Snapshot>;
  bookmarkNote: (id: string, note: string) => Promise<Bookmark>;
  /** One bookmark by id; null when it was removed or the settings no longer show it. */
  bookmarkById: (id: string) => Promise<Bookmark | null>;
  /** A page of the outputs sessions made (#350): paths only, nothing is read or opened. */
  outputs?: (query?: OutputQuery) => Promise<OutputPage>;
  /** Session brief beta (#462): one session's brief, and asking for a new one now. */
  brief?: (sessionId: string) => Promise<import('./brief').BriefView>;
  briefRefresh?: (sessionId: string) => Promise<import('./brief').BriefView>;
  briefUsage?: () => Promise<import('./brief').BriefUsageSummary>;
  /**
   * Desktop only: act on one recorded output, by id (main looks the path up itself and never
   * takes one from the page): open it in its app, show it in its folder, copy its path, or read
   * it in a reader window (markdown, HTML).
   */
  outputAction?: (
    action: 'open' | 'reveal' | 'copy' | 'preview',
    id: string,
  ) => Promise<OutputActionResult>;
  /** Desktop reader window: the output's content, read now; null when it is not there. */
  outputPreview?: (id: string) => Promise<OutputPreview | null>;
  /**
   * Desktop only: the bookmark reader's own window, one per bookmark. `open` opens it beside the
   * asking window (or brings it forward) with only the bookmark's id; in that window, `target`
   * reads which bookmark it shows, `focus`/`close` act on it and `go` shows the big office at
   * the bookmarked message. `top` reads whether that window stays on top and `top-on`/`top-off`
   * set it (`onPopupOnTop` hears each change).
   */
  bookmarkWindow?: {
    (action: 'open', target: import('./bookmark-window').ReaderTarget): Promise<void>;
    (action: 'target'): Promise<import('./bookmark-window').ReaderTarget>;
    (action: 'focus' | 'close' | 'go'): Promise<void>;
    (action: PopupOnTopAction): Promise<boolean>;
  };
  /**
   * Desktop popup windows (mini terminal, bookmark reader): whether this window stays on top,
   * each time that changes (set by its own toggle, or floated again by a floating opener).
   */
  onPopupOnTop?: (callback: (on: boolean) => void) => () => void;
  /**
   * Desktop reader window: its output was asked to be previewed again while open (#350), so it
   * reads the file again.
   */
  onReaderRefresh?: (callback: () => void) => () => void;
  handoff: (id: string, revision: string) => Promise<Handoff>;
  preferences: (patch: Partial<Preferences>) => Promise<Snapshot>;
  /**
   * The office as it changes: a whole snapshot or a patch on the version held. `since` tells a
   * poller (the web preview) what is held, so it can ask for only what changed.
   */
  subscribe: (
    callback: (message: SnapshotMessage) => void,
    since?: () => Pick<Snapshot, 'epoch' | 'version'> | null,
    health?: (error: string | null) => void,
  ) => () => void;
  window: (action: 'mini' | 'main' | 'hide' | 'quit', sessionId?: string) => Promise<void>;
  reveal: (id: string) => Promise<void>;
  resume: (id: string) => Promise<string>;
  remoteLaunch?: (
    id: string,
    action: 'status' | 'start',
    spec: import('./remote-launch').RemoteLaunchSpec,
  ) => Promise<import('./remote-launch').RemoteLaunchInfo>;
  /**
   * Desktop (macOS) only: brings Orca to the front, where a tab whose start was unconfirmed
   * starts. With a conversation's id whose tab sleeps, or may, in an Orca workspace (#380), main
   * wakes that workspace and switches to its tab when matched; main finds the workspace itself.
   */
  orcaReveal?: (id?: string) => Promise<OrcaRevealResult>;
  /**
   * Desktop (macOS) only (#342): the sleeping Orca workspace this conversation's tab rests in,
   * or may rest in, as the duplicate check says (null otherwise). `sure`: its tab was matched
   * there; without it the folder only lies in that workspace (it may come back there).
   * Read-only.
   */
  orcaSleeping?: (id: string) => Promise<{ workspace: string; sure?: boolean } | null>;
  /**
   * Desktop only (#318): probe, start or open one launch (new, resume, fork) at one
   * destination. Starting asks a native confirmation in the main process; a refusal is an
   * answer, not an error (`state: 'refused'` with its reason). The launch sheet (#319) is its
   * only window caller.
   */
  launch?: (request: import('./launch').LaunchRequest) => Promise<import('./launch').LaunchResult>;
  /** Desktop only: whether this platform can launch at all, and which destinations open. */
  launchSupport?: () => Promise<import('./launch').LaunchSupport>;
  /** Desktop only: every destination probed for an intent, with the one to offer first. */
  launchOptions?: (
    intent: import('./launch').LaunchIntent,
  ) => Promise<import('./launch').LaunchOptions>;
  /** Desktop (macOS/Linux) only: the mini terminal, kept alive by tmux (see mini-shell.ts). */
  shell?: {
    command: <C extends import('./mini-shell').ShellCommand>(
      command: C,
    ) => Promise<
      C['type'] extends 'open' | 'attach'
        ? import('./mini-shell').ShellAttachment
        : C['type'] extends 'list'
          ? import('./mini-shell').ShellInfo[]
          : C['type'] extends 'kill'
            ? boolean
            : void
    >;
    /** Keystrokes for this window's own attachment. */
    input: (ptyId: string, data: string) => void;
    onData: (cb: (ptyId: string, data: string) => void) => () => void;
    onExit: (cb: (ptyId: string) => void) => () => void;
    /**
     * The mini terminal's own window, one per folder shell: `open` opens it beside the asking
     * window (or brings it forward); in that window, `target` reads what it shows, `focus` takes
     * the keyboard and `close` closes it (detaching). `close-all` is the big office's only.
     * `top` reads whether that window stays on top and `top-on`/`top-off` set it.
     */
    window: {
      (action: 'open', target: import('./mini-shell').ShellTarget): Promise<void>;
      (action: 'target'): Promise<import('./mini-shell').ShellTarget>;
      (action: 'close' | 'focus' | 'close-all'): Promise<void>;
      (action: PopupOnTopAction): Promise<boolean>;
    };
  };
  /**
   * Desktop (macOS/Linux) only (#401): a built-in terminal window's view of its own session.
   * The window never names a session: main attaches the one it opened the window for.
   */
  term?: {
    command: <C extends import('./term-view').TermCommand>(
      command: C,
    ) => Promise<
      C['type'] extends 'attach'
        ? import('./term-view').TermAttachment
        : C['type'] extends 'kill'
          ? boolean
          : void
    >;
    /** Keystrokes for this window's own view. */
    input: (viewId: string, data: string) => void;
    onData: (cb: (viewId: string, data: Uint8Array) => void) => () => void;
    /** The view fell behind: clear it and draw this screen instead, taken at `cols`×`rows`. */
    onResync: (
      cb: (viewId: string, restore: string, cols: number, rows: number) => void,
    ) => () => void;
    onExit: (
      cb: (viewId: string, exit: { code: number | null; signal: number | null }) => void,
    ) => () => void;
    /** The view's connection to the daemon closed without the session ending. */
    onLost: (cb: (viewId: string) => void) => () => void;
    /**
     * The window itself: `target` reads what it shows, `focus` takes the keyboard, `close`
     * closes it (detaching). `top` reads whether it stays on top and `top-on`/`top-off` set it.
     * On an ended session (#458, its own window only): `ended` reads whether it can be resumed
     * and asked to be restarted (null: not ended), `reopen` resumes it (a note, or ''), and
     * `dismiss` takes it off the list.
     */
    window: {
      (action: 'target'): Promise<import('./term-view').TermTarget>;
      (action: 'close' | 'focus'): Promise<void>;
      (action: PopupOnTopAction): Promise<boolean>;
      (action: 'ended'): Promise<{ reopen: boolean; restart: boolean } | null>;
      (action: 'reopen'): Promise<string>;
      (action: 'dismiss'): Promise<boolean>;
    };
  };

  /**
   * Desktop (macOS/Linux) only: what the two terminal windows (mini and built-in) need beyond
   * their own view. `paste` pastes the clipboard where the window's keyboard is (main's own
   * paste, so the page never reads the clipboard); `pathForFile` is a dropped file's path ('' if
   * it has none).
   */
  termView?: {
    paste: () => Promise<void>;
    pathForFile: (file: File) => string;
  };

  /**
   * Desktop (macOS/Linux) only: the built-in terminal's sessions running in the background
   * (Settings › 내장 터미널), and opening, hiding or ending one (ending asks first, in main).
   */
  builtinTerminals?: {
    list: () => Promise<import('./term-list').BuiltinListing>;
    /** true/false: done or not; a string: a note to show (a wake that may have started unseen). */
    act: (
      session: string,
      action: import('./term-list').BuiltinSessionAction,
    ) => Promise<boolean | string>;
    /** Opens (or brings forward) the terminal manager. */
    manager?: () => Promise<string>;
  };

  /**
   * Desktop (macOS/Linux), the terminal manager's window only (터미널 관리 창): the same list as
   * Settings, choosing the one session its view attaches, a few rows of the others' screens,
   * and the same actions (its own window, hiding it, ending it after main asks).
   */
  termManager?: {
    list: () => Promise<import('./term-list').BuiltinListing>;
    /** The session main has chosen for it (a jump opened it there), or null. */
    selected: () => Promise<string | null>;
    select: (session: string) => Promise<import('./term-view').TermTarget>;
    preview: (sessions: string[]) => Promise<Record<string, import('./term-list').TermPreview>>;
    /** true/false: done or not; a string: a note to show (a wake that may have started unseen). */
    act: (
      session: string,
      action: import('./term-list').BuiltinSessionAction,
    ) => Promise<boolean | string>;
    /** Main chose a session for it (a jump while it was open). */
    onSelect: (cb: (session: string) => void) => () => void;
  };

  /**
   * Desktop (macOS/Linux): the built-in terminal's daemon (#458). `health`: its state and what
   * an update would do now; `act`: update, restart, stop waiting, or open the Files and Folders
   * pane (main asks before anything ends; answers a note to show or ''); `failure` (a terminal
   * window or the manager only): why its session ended right after it started, or null.
   */
  termDaemon?: {
    health: () => Promise<import('./term-daemon').DaemonHealth>;
    act: (action: import('./term-daemon').DaemonAction) => Promise<string>;
    failure: () => Promise<import('./term-failure').LaunchFailure | null>;
  };

  /** Desktop only: where each session can take a follow-up, if that can be verified. */
  terminals?: (ids: string[]) => Promise<Record<string, TerminalTarget | null>>;
  /** Desktop only: focus the live terminal, or fall back to resume. */
  jump?: (id: string) => Promise<JumpResult>;
  /**
   * Desktop only, on by default: type into an idle Claude terminal, or queue into Codex CLI.
   * Text already in the composer is never added to: it comes back as `needs-confirm`.
   */
  send?: (id: string, text: string, options?: SendOptions) => Promise<SendResult>;
  /**
   * Desktop only, with `send` on: renames the agent's own session by typing its rename command
   * (`/rename <title>`) into the live terminal as one line (src/shared/session-rename.ts). A
   * draft in its input box is refused, never cleared; the new title shows once the agent records it.
   */
  renameSession?: (id: string, title: string) => Promise<SendResult>;
  /**
   * Desktop only: saves an image's bytes (PNG, JPEG, GIF, WebP; checked in main) into the app's
   * attachments folder and returns an opaque id for `send`. No path ever crosses back.
   */
  attachImage?: (bytes: Uint8Array) => Promise<{ id: string }>;
  /** Desktop only: an attached image's bytes by id (app-owned files only), or null when gone. */
  attachmentPreview?: (id: string) => Promise<{ type: string; bytes: Uint8Array } | null>;
  /** Desktop only: reads the owned terminal's current draft without typing or submitting. */
  inspectDraft?: (id: string) => Promise<Extract<SendResult, { status: 'needs-confirm' }> | null>;
  /**
   * Desktop only, read-only: what the session's terminal input box holds now (briefly cached in
   * main, so several windows share one screen read). Nothing is typed or pressed.
   */
  composerDraft?: (id: string) => Promise<ComposerDraftView>;
  /**
   * Desktop only: submits the box as it is (Enter, nothing typed), only while it still holds
   * exactly `text` — main reads the screen again right before the key.
   */
  submitDraft?: (
    id: string,
    text: string,
    /**
     * `suggestion`: `text` is the agent's own suggestion — taken into the box (Tab) only while
     * it is all the box holds, then submitted only if the box then holds exactly it.
     */
    options?: { suggestion?: boolean },
  ) => Promise<DraftSubmitResult>;
  /**
   * Desktop only: read, or change, the setting for `send` (on by default). Kept in the desktop
   * profile, outside the preferences shared with the web preview; turning it back on asks for
   * native confirmation.
   */
  terminalSend?: (enable?: boolean) => Promise<boolean>;
  /** Desktop only: the dialog on the session's terminal, checked against its open request. */
  prompt?: (id: string) => Promise<PromptView>;
  /**
   * Desktop only: answer the open request by pressing the dialog's keys, after checking the
   * screen still shows the same request. Off until confirmed once (native dialog in main).
   */
  answer?: (id: string, choice: AnswerChoice) => Promise<AnswerResult>;
  /** Desktop only: read, or change (turning on asks natively), the answering settings. */
  answerSettings?: (
    patch?: Partial<Record<keyof AnswerSettings, boolean>>,
  ) => Promise<AnswerSettings>;
  /**
   * Desktop only: called after the desktop-only settings (terminal send, answering) change in
   * any window, so every window re-reads them.
   */
  onDesktopSettings?: (callback: () => void) => () => void;
  /**
   * Desktop dock only: open the colleague card at a clicked desk or bubble, or (from the card)
   * close it or go to the full office.
   */
  card?: (
    action:
      | 'open'
      | 'close'
      | 'expand'
      | 'drag-start'
      | 'drag-end'
      | 'select'
      /** From a kept card: show another colleague beside it, leaving it as it is (#377). */
      | 'reveal'
      | import('./card-windows').CardPinAction
      | 'position-on'
      | 'position-off'
      | 'focus',
    target?: CardTarget,
    anchor?: ScreenRect,
  ) => Promise<void>;
  /** The dock card window: which colleague to show. */
  onCard?: (callback: (target: CardTarget | null) => void) => () => void;
  cardBriefWidth?: (sessionId: string, width: number) => Promise<void>;
  cardState?: () => Promise<CardWindowState>;
  onCardState?: (callback: (state: CardWindowState) => void) => () => void;
  /** Desktop: whether this window is on screen, and each time that changes. */
  visible?: () => Promise<boolean>;
  onVisibility?: (callback: (shown: boolean) => void) => () => void;
  exportFile: (name: string, content: string) => Promise<boolean>;
  /** The big office is asked to show a colleague (at a bookmarked message, when given). */
  onSelect?: (
    callback: (id: string, bookmark?: { eventId: string; at: number }) => void,
  ) => () => void;
  /** Desktop big office only: the colleague card open now, so a notification about it is skipped. */
  selected?: (id: string | null) => void;
  /**
   * Desktop only: the quick switch window (#466). `open` from the dock or a card (⌘K), `close`
   * and `select` from the switch window; `status` says whether the global shortcut is registered;
   * the switch window hears each open (`onOpen`) to start over with an empty search.
   */
  quickSwitch?: {
    open: () => Promise<void>;
    close: () => Promise<void>;
    select: (id: string) => Promise<void>;
    status: () => Promise<QuickSwitchStatus>;
    onOpen: (callback: () => void) => () => void;
    /** The big office and the settings window: each change of the shortcut's registration. */
    onStatus: (callback: (status: QuickSwitchStatus) => void) => () => void;
  };
  /** Desktop only. Browser previews switch the dock layout locally. */
  dock?: (action: DockAction) => Promise<void>;
  /** `tiny` comes along from the desktop main process (undefined: unchanged). */
  onDock?: (callback: (mode: DockMode, tiny?: boolean) => void) => () => void;
  /** Desktop only: which edge of its window (grown for room) the pet stands at. */
  onDockSide?: (callback: (side: 'left' | 'right') => void) => () => void;
  /**
   * Desktop only: the dock's look (pet, row, floor; tiny), for the big office's button that
   * goes back to it, and each time it changes. Raw: read it with `readDockLook`.
   */
  dockLook?: () => Promise<unknown>;
  onDockLook?: (callback: (look: unknown) => void) => () => void;
  /**
   * Desktop only: the settings window (`#settings`), which stays open when it loses focus.
   * `open` shows it at a section; the window hears later opens through `onOpen`.
   */
  settings?: {
    open: (section?: import('./settings').SettingsSection) => Promise<void>;
    onOpen: (
      callback: (section: import('./settings').SettingsSection | null) => void,
    ) => () => void;
  };
}
// Labels are getters: they read the active language at use time, never at import time.
const provider = (key: Provider, name: string, short: string, color: string) => ({
  name,
  short,
  color,
  get description() {
    return m().shared.provider[key];
  },
});
export const PROVIDERS: Record<
  Provider,
  { name: string; short: string; color: string; description: string }
> = {
  claude: provider('claude', 'Claude Code', 'Claude', '#ec9a6c'),
  codex: provider('codex', 'Codex', 'Codex', '#7fd6c0'),
  openclaw: provider('openclaw', 'OpenClaw', 'OpenClaw', '#f2878f'),
  antigravity: provider('antigravity', 'Antigravity', 'Antigravity', '#8fb4ff'),
};
const mood = (key: Mood, color: string, rank: number) => ({
  get label() {
    return m().shared.mood[key];
  },
  color,
  rank,
});
export const MOODS: Record<Mood, { label: string; color: string; rank: number }> = {
  call: mood('call', '#ff7a8a', 0),
  error: mood('error', '#f6b24f', 1),
  work: mood('work', '#5fd69b', 2),
  think: mood('think', '#ab9cff', 3),
  done: mood('done', '#78b6ff', 4),
  ready: mood('ready', '#7fc4d9', 5),
  idle: mood('idle', '#a7a3ad', 6),
  sleep: mood('sleep', '#85818d', 7),
  leave: mood('leave', '#6d6975', 8),
};

/** Whether a saved conversation can open in a new Orca tab, and what a start did. */
/**
 * Where a conversation already runs, or is open, as checked right before a launch. `builtin`:
 * the app's own terminal (#401).
 */
export type LaunchPlace = 'orca' | 'tmux' | 'builtin' | 'other';
/**
 * The app whose terminal holds a running agent, read from its process's parents when no tab
 * or pane could be verified (#376). `swarm`: Claude's own tmux server for teammates
 * (`claude-swarm-<pid>`); `background`: a Claude background session, in a pty of Claude's own
 * daemon; `app`: another macOS app, named by its bundle; `unknown`: none found (ssh, a
 * daemonized server).
 */
export type HostApp =
  | 'orca'
  | 'terminal'
  | 'iterm'
  | 'ghostty'
  | 'cmux'
  | 'vscode'
  | 'warp'
  | 'tmux'
  | 'swarm'
  | 'background'
  | 'builtin'
  | 'app'
  | 'unknown';
/** Where a running agent is when its terminal tab could not be verified (#376). */
export interface RunningHost {
  app: HostApp;
  /** `app`: the macOS app's own name. */
  name?: string;
  /** Moved to the background (← for agents): Claude's agents view in that app shows it. */
  parked?: true;
  /** The main process can bring that place forward (its tab, its pane, or at least the app). */
  canGo?: true;
  /** A background session no window shows: the command that attaches a terminal to it. */
  attach?: string;
}
/**
 * The duplicate-launch check shared by the tmux and Orca launchers. `running`: the agent
 * process for this conversation is alive (never launched again). `open`: a tab or tmux session
 * of the conversation exists but the agent is not verified running (launch only after a
 * warning). `unknown`: it could not be verified that it is open nowhere else.
 */
export type DuplicateCheck =
  | { state: 'none' }
  /**
   * `sleeping`: its folder lies in a sleeping Orca workspace (`workspace`) and no tab there is
   * surely this one: `count` tabs of its agent rest there (left out when Orca lists none,
   * which a sleeping workspace often does though it starts its tabs again once opened). Its
   * tab may come back there, so opening that workspace first is the way (#342).
   */
  | { state: 'unknown'; sleeping?: { workspace: string; count?: number } }
  /**
   * `pending`: a launch held for a while where it went: not confirmed yet (an Orca tab opening
   * Orca starts; Terminal or tmux cut off, maybe running), or with `starting` just handed over
   * (a Terminal window, an Orca tab) and the agent not seen running yet.
   * `sleeping`: its tab rests in a sleeping Orca workspace (`workspace`): no terminal to switch
   * to, but opening that workspace in Orca brings the tab back (#342).
   */
  | {
      state: 'open';
      where: LaunchPlace;
      pending?: true;
      starting?: true;
      sleeping?: { workspace: string };
    }
  /**
   * `inOwnTmux`: the agent was verified running in a pane of the app's own tmux session for
   * this conversation (main matched the terminal it found to that session's panes). Without
   * it the conversation may run elsewhere while the own pane shows another one.
   * `host`: its process lives but no terminal tab of it was verified: the app it runs in, read
   * from its process (#376). Left out when its terminal was verified (`where` is that terminal).
   */
  | { state: 'running'; where: LaunchPlace; inOwnTmux?: true; host?: RunningHost };
/**
 * What "Go to Orca" did (#380): `tab` woke the conversation's sleeping workspace and switched to
 * its own tab; `workspace` woke that workspace (its tab not matched, or not back yet); `front`
 * only brought Orca to the front, as before (no sleeping workspace, or waking it failed).
 */
export type OrcaRevealResult = 'tab' | 'workspace' | 'front';
export interface OrcaLaunchInfo {
  available: boolean;
  /** Set by `status`: whether this conversation already runs or is open somewhere. */
  duplicate?: DuplicateCheck;
  /** The command typed into the new tab's shell (shown before confirming). */
  command?: string;
  /** Set after `start`: false when the person cancelled, or when Orca did not confirm it. */
  launched?: boolean;
  /**
   * Set after `start`: Orca made the tab but its start was not seen yet. Not a failure: the tab
   * starts once Orca shows it, and launching it again is cautioned for a while meanwhile.
   */
  uncertain?: boolean;
  /** Set by `status` when the folder cannot take a new Orca tab: why (not a workspace, etc.). */
  reason?: string;
  message?: string;
}
export interface TmuxResumeInfo {
  /** Set by a resume `status`: whether this conversation already runs or is open somewhere. */
  duplicate?: DuplicateCheck;
  connections?: { id?: string; name: string; label: string; command?: string }[];
  name: string;
  cwd: string;
  command: string;
  running: boolean;
  canOpen: boolean;
}
