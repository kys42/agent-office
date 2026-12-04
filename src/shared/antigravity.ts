/**
 * Google Antigravity keeps conversations in three places under `~/.gemini`, one per surface:
 * the `agy` CLI (`antigravity-cli`), the Agent Manager app (`antigravity`) and the IDE
 * (`antigravity-ide`). The same conversation id may appear in more than one of them, and only
 * the CLI's own conversations resume with `agy --conversation <id>` (Orca
 * `antigravity-session-origin.ts`, cc-switch `agy.rs` ResumeMode, both MIT).
 *
 * The office reads all three as one agent. A CLI conversation keeps its own id; an app or IDE
 * conversation's id carries its surface (`app-<id>`, `ide-<id>`) so it never collides with a
 * CLI one and every adapter can tell it is read-only without another lookup.
 */
export type AntigravitySurface = 'cli' | 'app' | 'ide';

/** The folder of each surface under `~/.gemini`. */
export const ANTIGRAVITY_ROOTS: Record<AntigravitySurface, string> = {
  cli: 'antigravity-cli',
  app: 'antigravity',
  ide: 'antigravity-ide',
};

const PREFIX: Record<AntigravitySurface, string> = { cli: '', app: 'app-', ide: 'ide-' };

/** The office's id for a conversation of `surface`. */
export const antigravityNativeId = (surface: AntigravitySurface, id: string) =>
  `${PREFIX[surface]}${id}`;

/** Which surface an office id belongs to: app/IDE ids carry their prefix, CLI ids none. */
export function antigravitySurface(nativeId: string): AntigravitySurface {
  if (nativeId.startsWith(PREFIX.app)) return 'app';
  if (nativeId.startsWith(PREFIX.ide)) return 'ide';
  return 'cli';
}

/** Only `agy` conversations are started, resumed or written to from the office. */
export const antigravityReadOnly = (nativeId: string) => antigravitySurface(nativeId) !== 'cli';

/**
 * Agents whose conversations run in a terminal the office can start, resume and type into:
 * Claude Code, Codex and Antigravity's `agy` (never its app or IDE). The screens ask this, never
 * the provider names themselves.
 */
const TERMINAL_AGENTS = new Set(['claude', 'codex', 'antigravity']);
export const runsInTerminal = (s: { provider: string; nativeId?: string }) =>
  TERMINAL_AGENTS.has(s.provider) &&
  !(s.provider === 'antigravity' && antigravityReadOnly(s.nativeId ?? ''));

/**
 * The command that resumes an `agy` conversation in a shell (null: an app or IDE one, read
 * only). The same words as desktop/launch/agents.ts; for the browser preview's copy.
 */
export const agyResumeCommand = (nativeId: string): string | null =>
  antigravityReadOnly(nativeId) ? null : `agy --conversation '${nativeId.replace(/'/g, "'\\''")}'`;

/**
 * Whether a reply of several lines reaches the agent: agy takes one line from the office
 * (desktop/composer/antigravity.ts), so a hand-over, which is never one line, is not offered.
 */
export const takesManyLines = (s: { provider: string }) => s.provider !== 'antigravity';
