/**
 * How a card window got on screen, for the focus diagnostics (desktop/card-windows.ts):
 * opened by the person just now (`fresh`), brought back pinned at start or once its colleague
 * returned (`restored`), or moved into a new window across the panel / own-window line
 * (`transfer`).
 */
export type CardOrigin = 'fresh' | 'restored' | 'transfer';

/**
 * Whether bringing a card forward shows it the way a freshly opened card is shown first
 * (`BrowserWindow.show()`, which on macOS also activates the app and makes the window key).
 * A card only ever shown inactive (`showInactive`: restored at start, or brought back as its
 * colleague came back) never went through that: asked for the keys now (`steal`, a press into
 * its text box), it is, so it takes them exactly as a fresh card does (#456). A quiet run never
 * shows a window actively.
 */
export function cardShowsFirst(card: {
  steal: boolean;
  shownActive: boolean;
  visible: boolean;
  quiet: boolean;
}) {
  return card.steal && !card.shownActive && card.visible && !card.quiet;
}

/** What the focus diagnostics read from the card window and the app, right after a focus. */
export interface CardFocusState {
  /** `BrowserWindow.id` of the card. */
  window: number;
  origin: CardOrigin;
  pin: string;
  /** Shown once by `show()` (not only `showInactive()`). */
  shownActive: boolean;
  visible: boolean;
  /** `BrowserWindow.isFocused()`: the key window as AppKit sees it. */
  focused: boolean;
  /** `BrowserWindow.getFocusedWindow()?.id`, or null when no app window is key. */
  focusedWindow: number | null;
  /** `BrowserWindow.isFocusable()`; null where Electron has none (Linux). */
  focusable: boolean | null;
  /** `webContents.isFocused()`. */
  pageFocused: boolean;
  /** macOS `did-become-active` / `did-resign-active`; null before the first one. */
  appActive: boolean | null;
  /** `cardActivatesApp` allowed `app.focus({ steal })`. */
  activated: boolean;
  /** Shown first as a fresh card is (`cardShowsFirst`). */
  showedFirst: boolean;
}

/**
 * Whether a focus that did not take is tried once more: the person asked for the keys (`steal`),
 * the card is still on screen, and no window of the app became key (another of the app's
 * windows being key means the person moved there: left alone). `left`: since asking, the card
 * lost the focus or the app stopped being active — the focus took and the person went to another
 * app, which is never taken back.
 */
export function cardFocusRetry(
  state: CardFocusState,
  steal: boolean,
  quiet: boolean,
  left = false,
) {
  return (
    steal && !quiet && !left && state.visible && !state.focused && state.focusedWindow === null
  );
}

/**
 * One line of the card focus log: the event and window state only — never a colleague, a name,
 * a path or text typed.
 */
export function cardFocusLine(
  event: 'press' | 'reveal' | 'retry' | 'keys',
  at: number,
  state: CardFocusState | null,
  extra: { keys?: number; window?: number } = {},
) {
  return `${JSON.stringify({ t: new Date(at).toISOString(), event, ...extra, ...(state ?? {}) })}\n`;
}

/** The focus log is kept short: past `max` bytes it starts again (the previous kept as `.1`). */
export function cardFocusLogRolls(size: number, max = 256 * 1024) {
  return size >= max;
}
