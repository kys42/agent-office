// A built-in session that ended right after it started (#458): what it printed, why it most
// likely ended, and what the person can do. Pure: main reads the last screen and the daemon's
// state, this decides; the terminal windows and the manager only draw the card.

/**
 * - `folder-access`: it could not read its own folder (EINTR, EPERM, "Operation not permitted",
 *   "Can't read the current directory"), most often macOS folder permissions (Documents,
 *   Desktop, Downloads, iCloud, removable volumes);
 * - `not-found`: its program (or something it runs) was not found;
 * - `generic`: anything else: its output says.
 */
export type LaunchFailureKind = 'folder-access' | 'not-found' | 'generic';

/** A macOS folder whose access is granted per app (System Settings › Files and Folders). */
export type ProtectedFolder = 'documents' | 'desktop' | 'downloads' | 'icloud' | 'volume';

/** What the card offers. */
export type LaunchFailureAction = 'daemon-update' | 'privacy-settings';

export interface LaunchFailure {
  session: string;
  kind: LaunchFailureKind;
  code: number | null;
  signal: number | null;
  /** Seconds it ran. */
  seconds: number;
  /** The protected folder its folder is in, if any. */
  folder?: ProtectedFolder;
  /** The daemon that ran it is of an earlier install (the likely cause of `folder-access`). */
  daemonOutdated: boolean;
  actions: LaunchFailureAction[];
  /** The last lines it printed (none while screen content is hidden). */
  lines: string[];
  /** Its folder and program (empty while screen content is hidden). */
  cwd: string;
  program: string;
  /** Screen content is hidden: no lines, folder or program. */
  hidden?: boolean;
}

/** Ended this soon after starting: it never really started. */
export const QUICK_EXIT_MS = 10_000;
/** Lines of its last screen the card shows. */
export const FAILURE_LINES = 12;

/**
 * An ended session's row that ended right after it started, and not as asked: a clean exit
 * (code 0, no signal: `/exit`, Ctrl+D) is no failure.
 */
export function quickExit(
  row: {
    startedAt: number;
    exit?: { at: number; code?: number | null; signal?: number | null } | null;
  },
  ms = QUICK_EXIT_MS,
): boolean {
  const exit = row.exit;
  if (!exit || (exit.code === 0 && (exit.signal ?? null) === null)) return false;
  return exit.at - row.startedAt >= 0 && exit.at - row.startedAt < ms;
}

/**
 * The protected folder `cwd` is in (null: none). `home`: the person's home folder. macOS asks
 * per app (and per code signature) before a program reads these.
 */
export function protectedFolder(cwd: string, home: string): ProtectedFolder | null {
  if (!cwd) return null;
  const under = (dir: string) => cwd === dir || cwd.startsWith(`${dir}/`);
  if (/^\/Volumes\/[^/]+/.test(cwd)) return 'volume';
  if (!home) return null;
  const h = home.replace(/\/+$/, '');
  if (under(`${h}/Documents`)) return 'documents';
  if (under(`${h}/Desktop`)) return 'desktop';
  if (under(`${h}/Downloads`)) return 'downloads';
  if (under(`${h}/Library/Mobile Documents`) || under(`${h}/Library/CloudStorage`)) return 'icloud';
  return null;
}

const FOLDER_ACCESS = [
  /can'?t read the current directory/i,
  /\bEINTR\b/,
  /\bEPERM\b/,
  /\bEACCES\b.*(?:cwd|director|uv_cwd|scandir|getcwd)/i,
  /operation not permitted/i,
  /uv_cwd/i,
  /getcwd/i,
  /shell-init: error retrieving current directory/i,
];
const NOT_FOUND = [
  /command not found/i,
  /no such file or directory/i,
  /\bENOENT\b/,
  /not found in PATH/i,
  /exec(?:vp)?\(\d*\)? failed/i,
];

/**
 * Why a quick exit most likely happened, and what to offer. Folder access wins over a missing
 * file (a folder that cannot be read also says "no such file" in some programs) only when its
 * own words are there; a protected folder with a non-zero exit and no other clue is still
 * reported as generic (its output says).
 */
export function classifyLaunchFailure(input: {
  session: string;
  lines: string[];
  code: number | null;
  signal: number | null;
  seconds: number;
  cwd: string;
  program: string;
  home: string;
  daemonOutdated: boolean;
  /** The platform has the Files and Folders pane (macOS). */
  mac: boolean;
}): LaunchFailure {
  const text = input.lines.join('\n');
  // Folder permissions tied to an app's signature are macOS's: elsewhere neither the protected
  // folder nor an earlier daemon explains anything.
  const folder = input.mac ? (protectedFolder(input.cwd, input.home) ?? undefined) : undefined;
  const outdated = input.mac && input.daemonOutdated;
  const kind: LaunchFailureKind = FOLDER_ACCESS.some((re) => re.test(text))
    ? 'folder-access'
    : NOT_FOUND.some((re) => re.test(text)) || input.code === 127
      ? 'not-found'
      : 'generic';
  const actions: LaunchFailureAction[] = [];
  if (kind === 'folder-access' || (folder && outdated)) {
    if (outdated) actions.push('daemon-update');
    else if (input.mac) actions.push('privacy-settings');
  }
  return {
    session: input.session,
    kind,
    code: input.code,
    signal: input.signal,
    seconds: input.seconds,
    ...(folder && { folder }),
    daemonOutdated: outdated,
    actions,
    lines: lastLines(input.lines),
    cwd: input.cwd,
    program: input.program,
  };
}

/** Which advice the card (and the launch's error) gives. */
export type FailureHint = 'outdated' | 'privacy' | 'folder' | 'notFound' | 'generic';

export function failureHint(
  f: Pick<LaunchFailure, 'kind' | 'daemonOutdated' | 'folder' | 'actions'>,
): FailureHint {
  if (f.kind === 'folder-access')
    return f.daemonOutdated
      ? 'outdated'
      : f.actions.includes('privacy-settings')
        ? 'privacy'
        : 'folder';
  if (f.kind === 'not-found') return 'notFound';
  // Nothing in its output says why, but its folder is protected and the daemon is old.
  return f.daemonOutdated && f.folder ? 'outdated' : 'generic';
}

/** The last non-blank stretch of a screen, at most `FAILURE_LINES` lines of 300 characters. */
export function lastLines(lines: string[], max = FAILURE_LINES): string[] {
  const kept = [...lines];
  while (kept.length && !kept[kept.length - 1].trim()) kept.pop();
  while (kept.length && !kept[0].trim()) kept.shift();
  return kept.slice(-max).map((line) => (line.length > 300 ? `${line.slice(0, 299)}…` : line));
}

/** The card with nothing of the screen in it (screen content hidden). */
export function hiddenFailure(failure: LaunchFailure): LaunchFailure {
  const { folder: _folder, ...rest } = failure;
  void _folder;
  return { ...rest, lines: [], cwd: '', program: '', hidden: true };
}
