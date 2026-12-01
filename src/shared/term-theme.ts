import type { ITheme } from '@xterm/xterm';
import { ACCENT_CHOICES, ACCENT_PALETTES, DEFAULT_ACCENT, accentTokens } from './accent';

/**
 * The look of the built-in terminal windows as one piece: the terminal itself and the chrome
 * around it (the bar, the terminal manager's session list, find bar, menus). Each named palette
 * holds both, so the list beside a dark terminal is dark too. `system` follows the Mac's light or
 * dark appearance with the plain dark / light palettes.
 *
 * Applies only to windows whose body is `shell-mode` (the mini terminal, a session's own
 * terminal window, the terminal manager); everything else keeps the app's appearance.
 */
export const TERM_THEME_IDS = ['dark', 'light', 'solarized-dark', 'solarized-light'] as const;
export type TermThemeId = (typeof TERM_THEME_IDS)[number];
export const TERM_THEME_CHOICES = ['system', ...TERM_THEME_IDS] as const;
export type TermThemeChoice = (typeof TERM_THEME_CHOICES)[number];
/** The dark terminal from before, now with dark chrome around it. */
export const DEFAULT_TERM_THEME: TermThemeChoice = 'dark';

export type TermTone = 'dark' | 'light';

/** The chrome: the same token names the app's stylesheets read, plus the terminal's own. */
export interface TermChrome {
  /** Window, panel, raised: solid colours. */
  bg0: string;
  bg1: string;
  bg2: string;
  /** Hover, pressed and picked fills and the lines are translucent steps of this colour. */
  tint: string;
  text: string;
  text2: string;
  text3: string;
  text4: string;
  /** Find bar and right-click menu over the terminal. */
  pop: string;
}
export interface TermPalette {
  tone: TermTone;
  /** xterm's colours: background, text, cursor, selection and the 16 ANSI colours. */
  xterm: Required<
    Pick<
      ITheme,
      | 'background'
      | 'foreground'
      | 'cursor'
      | 'cursorAccent'
      | 'selectionBackground'
      | 'black'
      | 'red'
      | 'green'
      | 'yellow'
      | 'blue'
      | 'magenta'
      | 'cyan'
      | 'white'
      | 'brightBlack'
      | 'brightRed'
      | 'brightGreen'
      | 'brightYellow'
      | 'brightBlue'
      | 'brightMagenta'
      | 'brightCyan'
      | 'brightWhite'
    >
  >;
  chrome: TermChrome;
}

/**
 * `dark` keeps the terminal exactly as before (xterm's own ANSI colours on #1c1c1e) and gives it
 * the dock HUD's dark chrome. Solarized uses Ethan Schoonover's base and accent colours; its
 * bright colours are lighter steps of the accents rather than the original base tones, so
 * programs that print in bright green or blue stay coloured.
 */
export const TERM_PALETTES: Record<TermThemeId, TermPalette> = {
  dark: {
    tone: 'dark',
    xterm: {
      background: '#1c1c1e',
      foreground: '#e5e5ea',
      cursor: '#e5e5ea',
      cursorAccent: '#1c1c1e',
      selectionBackground: 'rgba(255, 255, 255, 0.3)',
      black: '#2e3436',
      red: '#cc0000',
      green: '#4e9a06',
      yellow: '#c4a000',
      blue: '#3465a4',
      magenta: '#75507b',
      cyan: '#06989a',
      white: '#d3d7cf',
      brightBlack: '#555753',
      brightRed: '#ef2929',
      brightGreen: '#8ae234',
      brightYellow: '#fce94f',
      brightBlue: '#729fcf',
      brightMagenta: '#ad7fa8',
      brightCyan: '#34e2e2',
      brightWhite: '#eeeeec',
    },
    chrome: {
      bg0: '#1c1c1e',
      bg1: '#232325',
      bg2: '#2b2b2e',
      tint: '#ffffff',
      text: '#f5f5f7',
      text2: '#b4b4b9',
      text3: '#a1a1a6',
      text4: '#636366',
      pop: '#2c2c2e',
    },
  },
  light: {
    tone: 'light',
    xterm: {
      background: '#ffffff',
      foreground: '#1d1d1f',
      cursor: '#1d1d1f',
      cursorAccent: '#ffffff',
      selectionBackground: 'rgba(0, 122, 255, 0.2)',
      black: '#1d1d1f',
      red: '#c4161c',
      green: '#18742b',
      yellow: '#8a6100',
      blue: '#0451a5',
      magenta: '#a0219f',
      cyan: '#0b6f7a',
      white: '#8e8e93',
      brightBlack: '#6e6e73',
      brightRed: '#e0352b',
      brightGreen: '#2a8f3d',
      brightYellow: '#a87c00',
      brightBlue: '#2a6bd6',
      brightMagenta: '#bd3fbd',
      brightCyan: '#13879a',
      brightWhite: '#3a3a3c',
    },
    chrome: {
      bg0: '#ececef',
      bg1: '#f5f5f7',
      bg2: '#ffffff',
      tint: '#000000',
      text: '#1d1d1f',
      text2: '#48484d',
      text3: '#636368',
      text4: '#aeaeb2',
      pop: '#ffffff',
    },
  },
  'solarized-dark': {
    tone: 'dark',
    xterm: {
      background: '#002b36',
      foreground: '#93a1a1',
      cursor: '#eee8d5',
      cursorAccent: '#002b36',
      selectionBackground: 'rgba(147, 161, 161, 0.28)',
      black: '#073642',
      red: '#dc322f',
      green: '#859900',
      yellow: '#b58900',
      blue: '#268bd2',
      magenta: '#d33682',
      cyan: '#2aa198',
      white: '#eee8d5',
      brightBlack: '#657b83',
      brightRed: '#ef5a3c',
      brightGreen: '#a4bd1a',
      brightYellow: '#d9a71a',
      brightBlue: '#4ea7e6',
      brightMagenta: '#8f94e0',
      brightCyan: '#45c1b5',
      brightWhite: '#fdf6e3',
    },
    chrome: {
      bg0: '#002b36',
      bg1: '#073642',
      bg2: '#0b3d4a',
      tint: '#fdf6e3',
      text: '#fdf6e3',
      text2: '#c9cdc4',
      text3: '#a5b0ae',
      text4: '#586e75',
      pop: '#0b3d4a',
    },
  },
  'solarized-light': {
    tone: 'light',
    xterm: {
      background: '#fdf6e3',
      foreground: '#4f6168',
      cursor: '#073642',
      cursorAccent: '#fdf6e3',
      selectionBackground: 'rgba(7, 54, 66, 0.14)',
      black: '#073642',
      red: '#c8281f',
      green: '#677800',
      yellow: '#8f6b00',
      blue: '#1f6fae',
      magenta: '#b8286e',
      cyan: '#1d7d74',
      white: '#93a1a1',
      brightBlack: '#657b83',
      brightRed: '#cb4b16',
      brightGreen: '#5a6a00',
      brightYellow: '#7d5d00',
      brightBlue: '#185d93',
      brightMagenta: '#5b5fb0',
      brightCyan: '#176b63',
      brightWhite: '#002b36',
    },
    chrome: {
      bg0: '#e8e1cc',
      bg1: '#eee8d5',
      bg2: '#fdf6e3',
      tint: '#073642',
      text: '#073642',
      text2: '#3e545b',
      text3: '#4f6168',
      text4: '#93a1a1',
      pop: '#fdf6e3',
    },
  },
};

export const isTermThemeChoice = (v: unknown): v is TermThemeChoice =>
  typeof v === 'string' && (TERM_THEME_CHOICES as readonly string[]).includes(v);

/** The saved choice, or the default for nothing saved (or an unknown id from a newer build). */
export const termThemeChoice = (v: unknown): TermThemeChoice =>
  isTermThemeChoice(v) ? v : DEFAULT_TERM_THEME;

/** The palette a choice draws with; `system` follows the appearance. */
export function resolveTermTheme(choice: TermThemeChoice, systemDark: boolean): TermThemeId {
  if (choice !== 'system') return choice;
  return systemDark ? 'dark' : 'light';
}

function rgb(hex: string) {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) throw new Error(`${hex} is not a #rrggbb colour`);
  return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
}
const alpha = (hex: string, a: number) => `rgba(${rgb(hex).join(', ')}, ${a})`;

/** The custom properties a palette sets on a terminal window's body. */
export function termThemeTokens(p: TermPalette): Record<string, string> {
  const c = p.chrome;
  const dark = p.tone === 'dark';
  const [f3, f4, f5] = dark ? [0.06, 0.1, 0.16] : [0.045, 0.075, 0.12];
  return {
    'color-scheme': p.tone,
    '--bg-0': c.bg0,
    '--bg-1': c.bg1,
    '--bg-2': c.bg2,
    '--bg-3': alpha(c.tint, f3),
    '--bg-4': alpha(c.tint, f4),
    '--bg-5': alpha(c.tint, f5),
    '--line': alpha(c.tint, 0.07),
    '--line-2': alpha(c.tint, 0.11),
    '--line-3': alpha(c.tint, 0.18),
    '--text': c.text,
    '--text-2': c.text2,
    '--text-3': c.text3,
    '--text-4': c.text4,
    '--field': dark ? alpha(c.tint, 0.06) : c.bg2,
    '--control': dark ? alpha(c.tint, 0.12) : c.bg2,
    '--control-line': alpha(c.tint, dark ? 0.08 : 0.14),
    '--selection': alpha(c.tint, dark ? 0.1 : 0.075),
    '--term-bg': p.xterm.background,
    '--term-fg': p.xterm.foreground,
    '--term-muted': c.text3,
    '--term-veil': alpha(p.xterm.background, 0.8),
    '--term-pop': c.pop,
    '--term-pop-line': alpha(c.tint, dark ? 0.13 : 0.14),
    '--term-hover': alpha(c.tint, dark ? 0.07 : 0.06),
    '--term-danger': dark ? '#ff453a' : '#d70015',
  };
}

const block = (selector: string, tokens: Record<string, string>) =>
  `${selector}{${Object.entries(tokens)
    .map(([k, v]) => `${k}:${v};`)
    .join('')}}`;

/**
 * The rules of styles/term-theme.css (tests/term-theme.test.ts keeps the file equal to this;
 * regenerate it from here when a palette changes). Each palette sets the chrome tokens on a
 * terminal window's body; the accent (Settings › 강조 색) follows the palette's tone, so a dark
 * terminal window on a light Mac still uses the accent's dark tone.
 */
export function termThemeStylesheet(): string {
  const rules: string[] = [];
  for (const id of TERM_THEME_IDS)
    rules.push(
      block(`:root[data-term-theme='${id}'] body.shell-mode`, termThemeTokens(TERM_PALETTES[id])),
    );
  for (const tone of ['light', 'dark'] as const)
    for (const accent of ACCENT_CHOICES) {
      const which = accent === DEFAULT_ACCENT ? ':not([data-accent])' : `[data-accent='${accent}']`;
      rules.push(
        block(
          `:root[data-term-tone='${tone}']${which} body.shell-mode`,
          accentTokens(ACCENT_PALETTES[accent][tone], tone),
        ),
      );
    }
  return `${rules.join('\n')}\n`;
}
