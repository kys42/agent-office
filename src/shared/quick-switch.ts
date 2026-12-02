import type { Preferences } from './types';

/**
 * The quick switch's global shortcut (#466), as an Electron accelerator. ⌥⌘K on macOS
 * (Ctrl+Alt+K elsewhere): ⌘K with ⌥, so it reads as "⌘K from anywhere". Plain ⌘K belongs to
 * many apps (Slack, browsers, editors); ⌥⌘K is not a macOS system shortcut, and the apps known to
 * use it (Firefox's web console) are rare in this app's use — the person can record another.
 */
export const QUICK_SWITCH_DEFAULT = 'Alt+CommandOrControl+K';

/** Missing: on, with the default keys. A key combination that does not parse falls back too. */
export function quickSwitchSetting(prefs?: Pick<Preferences, 'quickSwitch' | 'quickSwitchKeys'>) {
  const keys = prefs?.quickSwitchKeys;
  return {
    enabled: prefs?.quickSwitch !== false,
    keys: keys && parseAccelerator(keys) ? normalAccelerator(keys)! : QUICK_SWITCH_DEFAULT,
  };
}

export type Modifier = 'CommandOrControl' | 'Command' | 'Control' | 'Alt' | 'Shift' | 'Super';
const MODIFIERS: Record<string, Modifier> = {
  commandorcontrol: 'CommandOrControl',
  cmdorctrl: 'CommandOrControl',
  command: 'Command',
  cmd: 'Command',
  control: 'Control',
  ctrl: 'Control',
  alt: 'Alt',
  option: 'Alt',
  shift: 'Shift',
  super: 'Super',
  meta: 'Super',
};
/** Written in this order, whatever order the person pressed them in. */
const MODIFIER_ORDER: Modifier[] = [
  'Control',
  'Alt',
  'Shift',
  'Super',
  'Command',
  'CommandOrControl',
];
const NAMED_KEYS = new Set([
  'Space',
  'Tab',
  'Enter',
  'Up',
  'Down',
  'Left',
  'Right',
  'Home',
  'End',
  'PageUp',
  'PageDown',
  'Backspace',
  'Delete',
  'Insert',
  ...Array.from({ length: 24 }, (_, i) => `F${i + 1}`),
]);
const PUNCTUATION = new Set([';', '=', ',', '-', '.', '/', '`', '[', '\\', ']', "'"]);

function keyName(token: string) {
  if (/^[a-z0-9]$/i.test(token)) return token.toUpperCase();
  if (PUNCTUATION.has(token)) return token;
  const named = [...NAMED_KEYS].find((k) => k.toLowerCase() === token.toLowerCase());
  return named ?? null;
}

/**
 * An accelerator the app accepts: one or more modifiers and one key. Shift alone is not enough
 * (it would steal typing a capital letter everywhere), nor is a key with no modifier.
 */
export function parseAccelerator(value: string) {
  if (typeof value !== 'string' || value.length > 64) return null;
  const tokens = value.split('+').map((t) => t.trim());
  // `Alt++` is not a thing here: "+" would need its own name.
  if (tokens.some((t) => !t)) return null;
  const key = keyName(tokens.pop()!);
  if (!key) return null;
  const modifiers = new Set<Modifier>();
  for (const t of tokens) {
    const name = t.toLowerCase();
    const m = Object.hasOwn(MODIFIERS, name) ? MODIFIERS[name] : undefined;
    if (!m || modifiers.has(m)) return null;
    modifiers.add(m);
  }
  if (![...modifiers].some((m) => m !== 'Shift')) return null;
  // Command and CommandOrControl together say ⌘ twice on a Mac.
  if (modifiers.has('Command') && modifiers.has('CommandOrControl')) return null;
  return { modifiers: MODIFIER_ORDER.filter((m) => modifiers.has(m)), key };
}

export function normalAccelerator(value: string) {
  const parsed = parseAccelerator(value);
  return parsed ? [...parsed.modifiers, parsed.key].join('+') : null;
}

/** What a keydown carries for recording (`KeyboardEvent`). */
export interface KeyPress {
  code: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}
const CODE_KEYS: Record<string, string> = {
  Space: 'Space',
  Tab: 'Tab',
  Enter: 'Enter',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
  Backspace: 'Backspace',
  Delete: 'Delete',
  Insert: 'Insert',
  Semicolon: ';',
  Equal: '=',
  Comma: ',',
  Minus: '-',
  Period: '.',
  Slash: '/',
  Backquote: '`',
  BracketLeft: '[',
  Backslash: '\\',
  BracketRight: ']',
  Quote: "'",
};

/**
 * A recorded key press as an accelerator, or null while it is only modifiers (or no modifier).
 * Reads the physical key (`code`), so recording works with the Korean input source on (K, not ㅏ).
 * ⌘ on a Mac and Ctrl elsewhere are written as CommandOrControl, so a setting stays meaningful
 * on the person's other computers.
 */
export function acceleratorFromKeys(e: KeyPress, mac: boolean): string | null {
  const key = /^Key[A-Z]$/.test(e.code)
    ? e.code.slice(3)
    : /^Digit\d$/.test(e.code)
      ? e.code.slice(5)
      : /^F\d{1,2}$/.test(e.code)
        ? e.code
        : CODE_KEYS[e.code];
  if (!key) return null;
  const mods: string[] = [];
  const primary = mac ? e.metaKey : e.ctrlKey;
  if (mac && e.ctrlKey) mods.push('Control');
  if (e.altKey) mods.push('Alt');
  if (e.shiftKey) mods.push('Shift');
  if (!mac && e.metaKey) mods.push('Super');
  if (primary) mods.push('CommandOrControl');
  return normalAccelerator([...mods, key].join('+'));
}

/** How the shortcut is shown: ⌥⌘K on a Mac, Ctrl+Alt+K elsewhere. */
export function acceleratorLabel(value: string, mac: boolean) {
  const parsed = parseAccelerator(value);
  if (!parsed) return value;
  const mac_: Record<Modifier, string> = {
    Control: '⌃',
    Alt: '⌥',
    Shift: '⇧',
    Super: '⌘',
    Command: '⌘',
    CommandOrControl: '⌘',
  };
  const other: Record<Modifier, string> = {
    Control: 'Ctrl',
    Alt: 'Alt',
    Shift: 'Shift',
    Super: 'Win',
    Command: 'Win',
    CommandOrControl: 'Ctrl',
  };
  const key = parsed.key;
  if (mac) return `${parsed.modifiers.map((m) => mac_[m]).join('')}${key}`;
  // Ctrl first as Windows writes it, whichever spelling it came from.
  const names = [...new Set(parsed.modifiers.map((m) => other[m]))];
  names.sort((a, b) => ORDER_OTHER.indexOf(a) - ORDER_OTHER.indexOf(b));
  return [...names, key].join('+');
}
const ORDER_OTHER = ['Ctrl', 'Alt', 'Shift', 'Win'];

/** Plain ⌘K (Ctrl+K) inside a dock or card window opens the quick switch too. */
export function isPaletteKey(e: KeyPress & { isComposing?: boolean }, mac: boolean) {
  if (e.isComposing || e.code !== 'KeyK' || e.altKey || e.shiftKey) return false;
  return mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
}

/** The quick switch window: the palette's width, room for about eight sessions. */
export const QUICK_SWITCH_SIZE = { width: 640, height: 460 };

/**
 * Where the quick switch opens on a display's work area: centred across, a little above the
 * middle as a launcher is, and never larger than the area.
 */
export function quickSwitchBounds(area: { x: number; y: number; width: number; height: number }) {
  const width = Math.min(QUICK_SWITCH_SIZE.width, area.width);
  const height = Math.min(QUICK_SWITCH_SIZE.height, area.height);
  return {
    x: Math.round(area.x + (area.width - width) / 2),
    y: Math.round(area.y + Math.max(0, (area.height - height) * 0.3)),
    width,
    height,
  };
}

/**
 * Whether the global shortcut is held: the setting on and the dock shown. With the big office in
 * use ⌘K is right there, and the keys stay free for other apps.
 */
export function quickSwitchWanted(setting: { enabled: boolean; keys: string }, dockShown: boolean) {
  return setting.enabled && dockShown && !!parseAccelerator(setting.keys);
}
