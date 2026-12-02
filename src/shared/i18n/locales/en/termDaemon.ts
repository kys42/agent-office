import type { LaunchFailureKind, ProtectedFolder } from '../../../term-failure';
import type { DaemonStaleReason, DaemonState, HandoverSession } from '../../../term-daemon';

/** The built-in terminal's daemon (#458): its state, handing it over, and launch failures. */
export const termDaemon = {
  title: 'Terminal host',
  state: {
    current: 'Up to date',
    outdated: 'Earlier version',
    disconnected: 'Disconnected',
    refused: 'Connection refused',
    off: 'Off',
  } satisfies Record<DaemonState, string>,
  stateHint: {
    current: 'It runs this version of the app.',
    outdated:
      'It was started by an earlier install of the app. Sessions it starts may not be able to read protected folders (Documents, Desktop, Downloads, iCloud).',
    disconnected:
      'The terminal host stopped answering or ended while sessions were running. Restart it to start new sessions.',
    refused:
      'The terminal host turns this app away (its key or protocol does not match). Quit and reopen the app, or end agent-office-term-host in Activity Monitor.',
    off: 'It starts with the first built-in terminal session.',
  } satisfies Record<DaemonState, string>,
  reasons: {
    unreported: 'started by an app from before this check',
    moved: 'runs another copy of the app',
    missing: 'its app was moved or deleted',
    replaced: 'the app was reinstalled since',
    build: 'a different build',
    version: 'another app version',
  } satisfies Record<DaemonStaleReason, string>,
  uptime: (when: string) => `up since ${when}`,
  sessions: (n: number) => `${n} ${n === 1 ? 'session' : 'sessions'}`,
  version: (v: string) => `v${v}`,
  update: 'Update',
  updateTitle:
    'Move the sessions to a terminal host of this version: quiet ones end and resume in the same folder; ones at work are waited for.',
  restart: 'Restart',
  restartTitle: 'Stop the terminal host and start a new one (sessions are moved as for an update)',
  cancelWait: 'Stop waiting',
  waiting: (n: number) =>
    `Waiting for ${n} ${n === 1 ? 'session' : 'sessions'} to finish their work, then it updates by itself.`,
  waitingSome: 'Waiting for sessions to finish their work, then it updates by itself.',
  running: 'Updating the terminal host…',
  banner: 'The terminal host is an earlier version',
  bannerDetail:
    'New sessions in protected folders (Documents, Desktop, …) may end at once. Update moves the running sessions over.',
  bannerLost: 'The terminal host is not answering',
  bannerLostDetail: 'Running sessions may have ended. Restart it to start new ones.',
  bannerRefused: 'The terminal host refuses this app',
  bannerRefusedDetail: 'Its key or protocol does not match. Reopening the app usually fixes it.',
  mode: 'Terminal host updates',
  modeHint:
    'After the app is updated, the terminal host from the earlier version keeps running. Automatically: moves the sessions to the new one once every one is quiet and can be resumed; otherwise it tells you and waits. Ask first: only tells you.',
  modeAuto: 'Automatically',
  modeAsk: 'Ask first',
  why: {
    busy: 'at work or waiting',
    active: 'active just now',
    unknown: 'cannot be resumed',
    off: 'the built-in terminal is off',
  } satisfies Record<NonNullable<HandoverSession['why']>, string>,
  // The confirmation (main's native dialog).
  confirmTitle: 'Update the terminal host',
  confirmMessage: 'Not every session can move now.',
  confirmMove: (n: number) =>
    `${n} ${n === 1 ? 'session ends and resumes' : 'sessions end and resume'} in the new terminal host, in the same folder.`,
  confirmWait: 'Waiting (at work or waiting for you):',
  confirmLose: 'Will end and not come back:',
  confirmWhenQuiet: 'When they finish',
  confirmForce: 'Now…',
  confirmCancel: 'Cancel',
  forceTitle: 'Update now?',
  forceMessage: 'These sessions end now:',
  forceDetail:
    'Work in progress is interrupted. Conversations that can be resumed come back in the same folder; the others are gone. This cannot be undone.',
  forceButton: 'End them and update',
  loseOnlyButton: 'End them and update',
  unnamed: 'Session',
  // Results.
  updated: (woke: number) =>
    woke
      ? `Terminal host updated. ${woke} ${woke === 1 ? 'session' : 'sessions'} resumed.`
      : 'Terminal host updated.',
  wakeUncertain: (n: number) =>
    `${n} ${n === 1 ? 'session' : 'sessions'} may have started but could not be confirmed: check before starting again.`,
  wakeFailed: (n: number) =>
    `${n} ${n === 1 ? 'session' : 'sessions'} could not resume and stay listed as asleep.`,
  updateFailed: 'Could not stop the terminal host. Try again, or quit it from Activity Monitor.',
  nothing: 'The terminal host is up to date.',
  unguardedMessage:
    'This terminal host is from an earlier version: it is stopped only once you confirm.',
  unguardedNothing: 'No session runs there now.',
  answersAgain:
    'The terminal host answers again, so it was not ended. Update it if it is an earlier version.',
  reopenUnknown:
    'The conversation that ran here is not known, so it cannot be resumed. Start it again from its card.',
  notYet: 'The terminal host has not answered for long yet. Try again in a moment.',
  offNow: 'No terminal host runs now. The next built-in session starts a new one.',
  changed: 'Sessions changed meanwhile, so the update stopped. Update again to see them.',
  // Notifications (no screen content: they show even while it is hidden).
  notifyOutdated: 'The terminal host is an earlier version · Update',
  notifyOutdatedBody: 'Open Settings › Terminal, or the terminal manager, to update it.',
  notifyOutdatedAuto: 'It updates by itself once every session is quiet.',
  notifyCrashed: 'The terminal host ended',
  notifyCrashedBody: 'Sessions running there have ended.',
  notifyLost: 'The terminal host is not answering',
  notifyLostBody: 'Restart it in Settings › Terminal.',
  notifyRecovered: 'The terminal host is back',
  notifyRecoveredBody: 'Built-in terminal sessions can start again.',
  // Preflight before a launch into a protected folder.
  preflightTitle: 'The terminal host is an earlier version',
  preflightMessage: (folder: string) =>
    `A session started in ${folder} may not be able to read it, because macOS ties folder access to the app version.`,
  preflightDetail: 'Update moves the running sessions to a terminal host of this version first.',
  preflightUpdate: 'Update and start',
  preflightAnyway: 'Start anyway',
  preflightCancelled: 'Not started.',
  // Launch failure card.
  ended: {
    title: 'The agent ended',
    restart: 'Restart after its update',
    restartHint: 'It updated itself and asked to be started again.',
    reopen: 'Resume again',
    reopenTitle: 'Resume the same conversation in this folder in a new session (⌘R)',
    reopenOff: 'The conversation that ran here is not known, or the built-in terminal is off.',
    dismiss: 'Close',
    dismissTitle: 'Take it off the list now',
  },
  failure: {
    title: 'Ended right after it started',
    kind: {
      'folder-access': 'Folder access problem',
      'not-found': 'Program not found',
      generic: 'It ended with an error',
    } satisfies Record<LaunchFailureKind, string>,
    hint: {
      outdated:
        'The terminal host is an earlier version of the app, and macOS does not let it read this folder. Update it and start again.',
      privacy:
        'macOS did not let it read this folder. Allow Agent Office in System Settings › Privacy & Security › Files and Folders, then start again.',
      folder: 'It could not read its folder. Check that the folder exists and can be opened.',
      notFound:
        'Its program or something it runs was not found. Check the CLI path (Settings › Agents) or run it once in a terminal.',
      generic: 'Its last output is below.',
    },
    folder: {
      documents: 'Documents',
      desktop: 'Desktop',
      downloads: 'Downloads',
      icloud: 'iCloud Drive',
      volume: 'an external volume',
    } satisfies Record<ProtectedFolder, string>,
    exit: (code: number | null, signal: number | null, seconds: number) =>
      `${code !== null ? `exit code ${code}` : signal !== null ? `signal ${signal}` : 'ended'} · after ${seconds < 1 ? '<1' : Math.round(seconds)} s`,
    output: 'Last output',
    noOutput: 'It printed nothing.',
    hiddenOutput: 'Hidden while screen content is hidden.',
    update: 'Update terminal host',
    privacy: 'Open Files and Folders',
    badge: 'Failed to start',
    notify: (kind: string) => `Ended right after it started · ${kind}`,
    notifyBody: 'Open the terminal to see why.',
    launch: (kind: string, hint: string) => `Ended right after it started (${kind}). ${hint}`,
  },
};
