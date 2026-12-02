// The built-in terminal's daemon as the person sees it (#458): whether it is the one this app
// would start, what moving its sessions to a new one would do, and which changes are news. Main
// decides all of it (desktop/term-health.ts, desktop/term-handover.ts); Settings, the terminal
// manager and the terminal windows only draw it.

/**
 * - `current`: the daemon runs this app's own build (버전 일치);
 * - `outdated`: it was started by an earlier install (이전 버전): sessions it starts may not
 *   read protected folders, so it should be handed over to a new one;
 * - `disconnected`: a daemon should be there but does not answer, or ended while sessions ran
 *   (연결 끊김);
 * - `refused`: one answers but turns this app away (its token or protocol): not silence, so
 *   never a reason to end it (연결 거절);
 * - `off`: none runs (꺼짐; the next launch starts one).
 */
export type DaemonState = 'current' | 'outdated' | 'disconnected' | 'refused' | 'off';

/** Why a daemon is outdated (desktop/term-host/identity.ts `StaleReason`). */
export type DaemonStaleReason =
  'unreported' | 'moved' | 'missing' | 'replaced' | 'build' | 'version';

/**
 * Whether these reasons let a handover go ahead by itself (on `auto`): the daemon's app is gone
 * or was replaced (an update), or it predates the check. Another copy of the app that still
 * exists (`moved`, `build` or `version` alone: a development build beside the installed one)
 * is only said: two apps sharing one daemon must not hand it back and forth.
 */
export const updatesByItself = (reasons: readonly DaemonStaleReason[]) =>
  reasons.some((r) => r === 'unreported' || r === 'missing' || r === 'replaced');

/** Settings › 터미널 › 데몬 업데이트: hand over by itself when it can, or only say so. */
export const DAEMON_UPDATE_MODES = ['auto', 'ask'] as const;
export type DaemonUpdateMode = (typeof DAEMON_UPDATE_MODES)[number];
export const daemonUpdateMode = (value: unknown): DaemonUpdateMode =>
  value === 'ask' ? 'ask' : 'auto';

/** A session as a handover sees it, for the person: its name and why it cannot move now. */
export interface HandoverSession {
  id: string;
  /** Its row name (conversation, program, folder); empty while screen content is hidden. */
  name: string;
  /**
   * `busy`: at work, waiting for an answer, or with other work running under it; `active`: it
   * printed or was typed into a moment ago; `unknown`: it cannot be resumed (a shell, a program
   * the office does not know, no single conversation); `off`: the built-in terminal setting is
   * off, so nothing can be resumed.
   */
  why?: 'busy' | 'active' | 'unknown' | 'off';
}

/** What a handover would do now with each live session. */
export interface HandoverPlan {
  /** Resumable and quiet: ended, then resumed in the new daemon in the same folder. */
  move: HandoverSession[];
  /** Working or waiting: never ended automatically; the handover waits for them. */
  wait: HandoverSession[];
  /** Cannot be resumed: a forced handover loses them. */
  lose: HandoverSession[];
}

/** Where a handover is. */
export interface HandoverStatus {
  /** `waiting`: it goes ahead by itself once every session can move (작업 끝나면 자동으로). */
  state: 'idle' | 'running' | 'waiting';
  /** What it would do now (missing while no daemon answers). */
  plan?: HandoverPlan;
  /** The latest failure, in the person's language. */
  error?: string;
}

export interface DaemonHealth {
  state: DaemonState;
  /** Why it is outdated (empty otherwise). */
  reasons: DaemonStaleReason[];
  pid?: number;
  /** Epoch ms the daemon started. */
  startedAt?: number;
  /** The app version that started it, when it said. */
  version?: string;
  /** Live sessions in it. */
  live: number;
  /**
   * It honours a conditional shutdown (`guardedShutdown`): only such a daemon is handed over
   * by itself; an earlier one only after the person confirms.
   */
  guarded?: boolean;
  handover: HandoverStatus;
  /** Settings › 터미널 › 데몬 업데이트. */
  mode: DaemonUpdateMode;
}

/** What the person can ask of the daemon (Settings, the manager, a failure card). */
export type DaemonAction =
  /** Hand over to a new daemon now: sessions that can move, move; the rest is asked about. */
  | 'update'
  /** The same for a daemon that is current (or stuck): a fresh start. */
  | 'restart'
  /** Stop waiting (작업 끝나면 자동으로 was chosen). */
  | 'cancel'
  /** System Settings › Privacy & Security › Files and Folders (macOS). */
  | 'privacy-settings';
export const DAEMON_ACTIONS: readonly DaemonAction[] = [
  'update',
  'restart',
  'cancel',
  'privacy-settings',
];
export const parseDaemonAction = (value: unknown): DaemonAction => {
  if (!DAEMON_ACTIONS.includes(value as DaemonAction)) throw new Error('bad action');
  return value as DaemonAction;
};

/** One look at the daemon, as the watcher keeps it between looks. */
export interface HealthLook {
  state: DaemonState;
  pid?: number;
  live: number;
  /** Epoch ms of the look. */
  at: number;
}

/**
 * What is news between two looks (pure), for a notification and the banners:
 * - `outdated`: a daemon of an earlier install is found (once per daemon);
 * - `crashed`: the daemon ended while sessions ran in it, and nobody asked it to;
 * - `lost`: it stopped answering: at least `LOST_AFTER` looks in a row over at least
 *   `LOST_AFTER_MS` (a slow answer or a burst of lookups is no news);
 * - `recovered`: a daemon answers again after `crashed` or `lost`.
 * `expected`: the app itself stopped it (a handover, a restart): its end is no news.
 */
export type HealthNotice = 'outdated' | 'crashed' | 'lost' | 'recovered';

export interface HealthMemory {
  last: HealthLook | null;
  /** Looks in a row that found it not answering. */
  silent: number;
  /** When the first of them was (epoch ms; 0 while it answers). */
  silentSince: number;
  /** A crash or loss was said and no recovery yet. */
  down: boolean;
  /** Daemons (by pid) already said to be outdated. */
  warned: number[];
}

/** Looks in a row without an answer before it is said to be lost… */
export const LOST_AFTER = 3;
/** …spread over at least this long. */
export const LOST_AFTER_MS = 30_000;

/** It has not answered long enough to be called lost (`lost` said, or about to be). */
export const unresponsive = (m: Pick<HealthMemory, 'silent' | 'silentSince'>, now: number) =>
  m.silent >= LOST_AFTER && now - m.silentSince >= LOST_AFTER_MS;

export const freshHealthMemory = (): HealthMemory => ({
  last: null,
  silent: 0,
  silentSince: 0,
  down: false,
  warned: [],
});

export function healthNotices(
  memory: HealthMemory,
  look: HealthLook,
  expected = false,
): { memory: HealthMemory; notices: HealthNotice[] } {
  const notices: HealthNotice[] = [];
  const last = memory.last;
  let { silent, silentSince, down, warned } = memory;
  if (look.state === 'disconnected') {
    if (silent === 0) silentSince = look.at;
    silent++;
  } else {
    silent = 0;
    silentSince = 0;
  }
  const answers = look.state === 'current' || look.state === 'outdated';
  if (answers && down) {
    notices.push('recovered');
    down = false;
  }
  if (!expected && !down) {
    if (
      look.state === 'off' &&
      last &&
      (last.state === 'current' || last.state === 'outdated') &&
      last.live > 0
    ) {
      notices.push('crashed');
      down = true;
    } else if (look.state === 'disconnected' && unresponsive({ silent, silentSince }, look.at)) {
      notices.push('lost');
      down = true;
    }
  }
  if (look.state === 'outdated' && look.pid !== undefined && !warned.includes(look.pid)) {
    notices.push('outdated');
    warned = [...warned, look.pid].slice(-8);
  }
  // A look without an answer is not remembered as the last state (an end after it is judged
  // against the last answer).
  const kept = look.state === 'disconnected' && last ? last : look;
  return { memory: { last: kept, silent, silentSince, down, warned }, notices };
}
