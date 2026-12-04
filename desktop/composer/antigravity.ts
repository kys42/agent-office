import type { Screen } from './screen.js';
import type { ComposerAdapter, ComposerState } from './types.js';

/**
 * The composer of Antigravity's `agy` CLI. Its rules are re-implemented from the screens Orca
 * captured and the rules it ships for them (stablyai/orca ef7e03f, MIT:
 * `src/main/runtime/agent-state-rules/antigravity.json`, `antigravity-text-composer.ts` and the
 * PTY fixtures `src/main/runtime/__fixtures__/antigravity-*.txt`, agy 1.2.0–1.4.11). Not yet
 * measured by this app (#464): until it is, anything but the exact idle box is refused.
 *
 * At rest the bottom of the screen is
 *
 *     ──────────────────── (a rule)
 *     >                    (the caret row; or `> Plan mode: …`, the edit mode's hint)
 *     ────────────────────
 *     ? for shortcuts        Gemini 3.8 Flash · low
 *
 * agy 1.4 lists running background tasks (`● [14:12:56] sleep 900 running`) below the box,
 * closed by one more rule above the hint row. Mid-turn the hint reads `esc to cancel`; a draft
 * drops the hint and shows `> <text>`; menus and dialogs keep a `> ` on their highlighted row.
 * So only the hint row proves the box is idle and empty, and nothing is typed unless it shows.
 *
 * What is never done here, all unmeasured: clearing a draft (agy's keys for it are unknown),
 * images, multi-line text (agy collapses a multi-line paste and expands it over seconds) and
 * answering its dialogs.
 */

const RULE = /^─{8,}$/;
/** The caret row of an empty box: the caret alone, or the edit mode's hint (agy 1.2.7+). */
const EMPTY_CARET = /^>$|^>\s+[a-z][a-z-]*\s+mode:\s/i;
const HINT = /^\? for shortcuts/i;
/** The slash palette's own hint row (`↑/↓ Navigate · enter Select · tab Complete`). */
const PALETTE = /navigate\s*·\s*enter/i;
const TASK = /^●\s+\[\d{1,2}:\d{2}:\d{2}\]\s+\S/;
/** Words of agy's dialogs and menus, which also draw a `> ` row (Orca's list). */
const DIALOG =
  /do you trust|sign in|select a model|collect usage|choose a theme|press enter to continue/i;
/** At most this many background task rows are read as such (more: not recognised). */
const MAX_TASKS = 6;

/** The screen's rows, trailing blank rows (tmux pads to the pane's height) left out. */
function rows(screen: Screen): string[] {
  const lines = screen.text.split('\n').map((line) => line.replace(/\s+$/, ''));
  while (lines.length && !lines.at(-1)) lines.pop();
  return lines;
}

/** The box: the rows between its two rules, and the row after it (hint, task, footer). */
interface Box {
  /** Row indexes of the two rules. */
  top: number;
  bottom: number;
  /** The rows between them, trimmed. */
  inside: string[];
  /** The rows below the box, trimmed. */
  below: string[];
  width: number;
}

/**
 * The last box drawn at the bottom of the screen: two rules with the caret row right after the
 * first. Null when the bottom of the screen is anything else.
 */
function lastBox(lines: string[]): Box | null {
  // The box sits within the last rows: at most its footer, the task list and its rule below.
  const from = Math.max(0, lines.length - (MAX_TASKS + 16));
  for (let top = lines.length - 3; top >= from; top--) {
    if (!RULE.test(lines[top].trim()) || !lines[top + 1]?.trim().startsWith('>')) continue;
    let bottom = top + 2;
    while (bottom < lines.length && !RULE.test(lines[bottom].trim())) bottom++;
    if (bottom >= lines.length) return null;
    return {
      top,
      bottom,
      inside: lines.slice(top + 1, bottom).map((line) => line.trim()),
      below: lines.slice(bottom + 1).map((line) => line.trim()),
      width: lines[top].trim().length,
    };
  }
  return null;
}

/** The box is empty and agy at rest: the hint row right below it, or below its task list. */
function idle(box: Box): boolean {
  if (box.inside.length !== 1 || !EMPTY_CARET.test(box.inside[0])) return false;
  const below = box.below.filter(Boolean);
  if (below.length === 1) return HINT.test(below[0]);
  // Background tasks: one to six task rows, a rule, then the hint (the last rows on screen).
  const tasks = below.slice(0, -2);
  return (
    tasks.length >= 1 &&
    tasks.length <= MAX_TASKS &&
    tasks.every((row) => TASK.test(row)) &&
    RULE.test(below.at(-2)!) &&
    HINT.test(below.at(-1)!)
  );
}

/**
 * agy's footer with a draft in the box (its hint dropped): `[mode · ]model · effort`, background
 * tasks appended (`· 2 task(s) · /tasks`). Orca's agent-state rules (MIT) describe it.
 */
const FOOTER = /^(?:[a-z][a-z-]* · )?[^·]+ · (?:low|medium|high)(?: · .+)?$/i;

/**
 * Below the box, only what agy draws under a draft: its task rows closed by a rule, then its
 * footer, nothing else.
 */
function footed(box: Box): boolean {
  const below = box.below.filter(Boolean);
  if (!below.length || !FOOTER.test(below.at(-1)!)) return false;
  if (below.length === 1) return true;
  const tasks = below.slice(0, -2);
  return (
    tasks.length >= 1 &&
    tasks.length <= MAX_TASKS &&
    tasks.every((row) => TASK.test(row)) &&
    RULE.test(below.at(-2)!)
  );
}

/** A turn running: the hint row says so, or agy's braille spinner sits right above the box. */
const BUSY = /esc to cancel/i;
const SPINNER = /^[\u2800-\u28ff]/;

/** What the screen shows of agy's composer (see the rules above). */
export function readAntigravityComposer(screen: Screen | null): ComposerState {
  if (!screen) return { kind: 'unreadable' };
  const lines = rows(screen);
  const box = lastBox(lines);
  if (!box) return { kind: 'closed' };
  // A dialog drawn above an older box, or below it, keeps its words on screen. The box itself is
  // left out: the person's own text there may hold the same words ("fix the sign in flow").
  const around = [...lines.slice(Math.max(0, box.top - 12), box.top), ...box.below];
  if (DIALOG.test(around.join('\n'))) return { kind: 'closed' };
  // Mid-turn: whatever the box holds, Enter is not a send now.
  if (box.below.some((row) => BUSY.test(row)) || SPINNER.test(lines[box.top - 1]?.trim() ?? ''))
    return { kind: 'closed' };
  // The slash palette lists commands under a `> /…` row: a menu, not a box to type into.
  const typed = box.inside[0].replace(/^>\s?/, '');
  if (typed.startsWith('/') || box.below.some((row) => PALETTE.test(row)))
    return { kind: 'closed' };
  // A composer reported apart (Orca's `draft`) holding anything is text in the box, under a box
  // whose own rows below are agy's (its hint or footer), nothing else.
  if (typeof screen.composer === 'string' && screen.composer.trim())
    return idle(box) || footed(box)
      ? { kind: 'draft', text: screen.composer, whole: false }
      : { kind: 'closed' };
  if (idle(box)) return { kind: 'empty' };
  // Text after the caret that is no mode hint, under agy's own footer and nothing else: a draft.
  // Its rows as drawn are kept apart (`rows`), for the check before Enter. Any other row below
  // (a prompt that opened meanwhile, "Enter to confirm") is not a draft screen: Enter is not
  // ours then. A draft is never cleared (canClear is off): a send that finds one stops.
  if (typed && !EMPTY_CARET.test(box.inside[0]) && footed(box)) {
    const drawn = [typed, ...box.inside.slice(1)].join('\n');
    return { kind: 'draft', text: drawn, whole: false, rows: drawn };
  }
  return { kind: 'closed' };
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The box holds exactly `text` as typed, and is still agy's composer at rest with that draft in
 * it (no dialog, palette or running turn: the same rules as before typing). Rows are compared as
 * drawn; only where a row wraps may a space be missing (agy drops it at the break).
 */
export function antigravityHolds(screen: Screen | null, text: string): boolean {
  if (!screen || !text.trim()) return false;
  const state = readAntigravityComposer(screen);
  if (state.kind !== 'draft') return false;
  // Reported apart (Orca): exactly the text.
  if (state.rows === undefined) return state.text === text;
  const pattern = state.rows.split('\n').map(escape).join(' ?');
  return new RegExp(`^${pattern}$`).test(text);
}

export const antigravityComposer: ComposerAdapter = {
  agent: 'Antigravity',
  capabilities: () => ({
    delivery: 'terminal',
    canInspect: true,
    canDetectSuggestion: false,
    canClear: false,
  }),
  inspect: async (host) => readAntigravityComposer(await host.read()),
  // Never cleared: agy's keys for emptying its box were not measured.
  clear: async (host) => ({
    status: 'failed',
    state: readAntigravityComposer(await host.read()),
  }),
  holds: (screen, text) => antigravityHolds(screen, text),
  // One line only: a multi-line paste is collapsed and expanded by agy over seconds (Orca
  // tui-agent-config.ts), which the check before Enter cannot follow.
  // Nor a line starting with `/`: agy opens its command palette for it, and the box would then
  // hold an unsendable draft this adapter cannot clear.
  // Nor one that reads like the edit mode's hint (`Plan mode: …`): drawn, it cannot be told
  // from an empty box.
  accepts: (text) =>
    !/[\r\n]/.test(text) &&
    !text.trimStart().startsWith('/') &&
    !EMPTY_CARET.test(`> ${text.trim()}`),
};
