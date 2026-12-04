import { z } from 'zod';
import { m } from './i18n';
import type { DuplicateCheck, LaunchPlace, RunningHost } from './types';
import { PROVIDER_IDS } from './providers';

/**
 * One launch request from a window (#318): what to start, where, and whether to only look
 * (`probe`) or start it. The main process resolves every session id to its saved folder and
 * conversation itself; a window never sends a path, a command or an executable.
 */

/**
 * Where a launch can go, in the order a launch sheet offers them. `builtin` (#401): the app's
 * own terminal, offered only while its experimental setting is on.
 */
export const LAUNCH_DESTINATIONS = ['orca', 'tmux', 'builtin', 'terminalApp', 'copy'] as const;
export type LaunchDestinationId = (typeof LAUNCH_DESTINATIONS)[number];
export type LaunchKind = 'new' | 'resume' | 'fork';

const sessionId = z.string().min(1).max(400);
/** The same rule as a tmux/Orca summon name: shown in the office, tmux and the tab title. */
export const launchNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(40)
  .regex(/^[\p{L}\p{N} _-]+$/u);
/** One first message, sent once as the new conversation's first prompt. */
export const launchMessageSchema = z
  .string()
  .max(4000)
  .regex(/^[^\x00-\x08\x0b\x0c\x0e-\x1f\x7f]*$/)
  .default('');

export const launchIntentSchema = z.discriminatedUnion('kind', [
  /** A new conversation in the folder of `at` (any session of that project). */
  z
    .object({
      kind: z.literal('new'),
      at: sessionId,
      provider: z.enum(PROVIDER_IDS),
      name: launchNameSchema,
      initialMessage: launchMessageSchema,
    })
    .strict(),
  /** The saved conversation itself, continued. */
  z.object({ kind: z.literal('resume'), session: sessionId }).strict(),
  /**
   * A new conversation branched off `session` (its context copied, the original untouched), in
   * the original's folder. Never blocked by the original running: it is another conversation.
   */
  z
    .object({
      kind: z.literal('fork'),
      session: sessionId,
      name: launchNameSchema,
      initialMessage: launchMessageSchema,
    })
    .strict(),
]);
export type LaunchIntent = z.input<typeof launchIntentSchema>;

export const launchRequestSchema = z
  .object({
    intent: launchIntentSchema,
    destination: z.enum(LAUNCH_DESTINATIONS),
    /**
     * `open`: this launch's own place as it is now, nothing started. tmux opens its running
     * session in a terminal (a resume's, or a new/fork slot of that name); Orca brings a
     * resume's open tab to the front. Other destinations have nothing of their own to open.
     */
    action: z.enum(['probe', 'start', 'open']),
  })
  .strict();
export type LaunchRequest = z.input<typeof launchRequestSchema>;

/** Whether one destination can take the launch now, and why not. */
export interface LaunchProbe {
  available: boolean;
  /** Why not, in the person's language. */
  reason?: string;
  /** What it would run (the tmux reconnect command, the tab's command, the copied text). */
  command?: string;
  /** tmux: this launch's own session already runs there (starting opens nothing new). */
  running?: boolean;
}

/**
 * `office:launch-support`: what this computer's platform can ever do, before any intent.
 * `supported`: at least one destination can work here (else the sheet's entry points hide);
 * `opens`: the destinations whose own place `open` can bring to the front here.
 */
export interface LaunchSupport {
  supported: boolean;
  opens: LaunchDestinationId[];
}

/** `office:launch-options`: every destination probed for one intent. */
export interface LaunchOptions {
  destinations: { id: LaunchDestinationId; probe: LaunchProbe }[];
  /** The remembered choice when available, else Orca, else tmux (a fork: where it runs). */
  default: LaunchDestinationId | null;
  /** The person's last choice (`preferences.launchDestination`), available or not. */
  remembered?: LaunchDestinationId;
  /** A resume: whether it already runs or is open; new and fork: a launch still starting. */
  duplicate: DuplicateCheck;
  /** A fork: where the original conversation runs or is open now, when known. */
  origin?: LaunchPlace;
}

/** A running place's name as notices say it (#376): another app by its own name. */
export function hostPlaceName(host: RunningHost): string {
  return host.app === 'app' && host.name ? host.name : m().tmux.hostPlace[host.app];
}

/**
 * Where a running conversation is, as the duplicate check names it: the app read from its
 * process when no terminal of it was verified, else the verified place.
 */
export const runningPlaceName = (check: { where: LaunchPlace; host?: RunningHost }) =>
  check.host ? hostPlaceName(check.host) : m().tmux.place[check.where];

/**
 * What to tell about a launch held pending (`DuplicateCheck.pending`) at `where`: an Orca tab
 * starts once Orca shows it; Terminal or tmux may already be running it unseen. `starting`: it
 * was just handed over there and the agent may still be starting. Never a suggestion to start
 * it elsewhere.
 */
export function pendingNotice(where: LaunchPlace, starting = false): string {
  if (starting) return m().launch.starting(m().tmux.place[where]);
  if (where === 'orca') return m().tmux.orcaUncertain;
  if (where === 'builtin') return m().launch.builtinUncertain;
  return where === 'tmux' ? m().launch.tmuxUncertain : m().launch.terminalAppUncertain;
}

/**
 * What a start did:
 * - `launched`: it started (Orca confirmed the tab, tmux saw the agent alive, Terminal opened).
 * - `running`: this launch's own tmux session already runs; nothing new was started.
 *   A Terminal window or an Orca tab only shows it was handed over: it stays reserved
 *   (`DuplicateCheck.starting`) while the agent starts, so a second start is cautioned.
 * - `uncertain`: it may have started but was not seen to: Orca made the tab (it starts once Orca
 *   shows it), or Terminal/tmux was cut off after it may have taken the command. Launching it
 *   again is cautioned as "open" there for a while. Never suggest another place.
 * - `copied`: the command is on the clipboard.
 * - `cancelled`: the person said no in the confirmation.
 * - `refused`: nothing started, with why; `duplicate` when it already runs or changed meanwhile.
 * - `opened`: an `open` brought its own place to the front (nothing started).
 */
export type LaunchResult =
  | { state: 'probed'; destination: LaunchDestinationId; probe: LaunchProbe }
  | {
      state: 'launched' | 'running' | 'uncertain' | 'copied' | 'opened';
      destination: LaunchDestinationId;
      message: string;
      command?: string;
    }
  | { state: 'cancelled'; destination: LaunchDestinationId }
  | {
      state: 'refused';
      destination: LaunchDestinationId;
      reason: string;
      duplicate?: DuplicateCheck;
    };
