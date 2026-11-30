/**
 * Bounds for the native launch confirmation. A native message box neither scrolls nor caps its
 * height, so an unbounded field (the typed command carrying the whole first prompt, a pasted
 * reference conversation, a long list) grows it past the screen and pushes its buttons away.
 * The essential fields (agent, conversation, name, folder) stay whole; these long ones are clipped,
 * so the box stays about the height of a card (`CARD_MIN`) and stays a sheet on it: a free-standing
 * box would sit below a floating card's window level, hidden behind it.
 */
export interface ClipLimits {
  /** At most this many lines are kept. */
  lines: number;
  /** At most this many characters (code points) are kept, newlines included. */
  chars: number;
}

export const LAUNCH_CONFIRM_LIMITS = {
  /** The command a shell types: its long quoted prompt is already shown below it. */
  command: { lines: 3, chars: 240 },
  /** The first message, a reference conversation pasted in included. */
  message: { lines: 6, chars: 360 },
  /** A list, such as the agents already connected to the project. */
  list: { lines: 6, chars: 600 },
} as const satisfies Record<string, ClipLimits>;

/**
 * `text` within `limits`: the head that fits, then `…` and `note(n)` for the `n` characters left
 * out. Text already within the limits comes back unchanged.
 */
export function clipText(
  text: string,
  limits: ClipLimits,
  note: (omitted: number) => string,
): string {
  const all = Array.from(text);
  const lines = text.split('\n');
  if (lines.length <= limits.lines && all.length <= limits.chars) return text;
  const head = Array.from(lines.slice(0, Math.max(1, limits.lines)).join('\n'));
  const kept = head.slice(0, limits.chars).join('').trimEnd();
  return `${kept}…\n${note(all.length - Array.from(kept).length)}`;
}
