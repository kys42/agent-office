import type { AccentColor, Preferences } from './types';

/**
 * The accent the app's chrome is drawn in: the person's own chat bubbles, primary buttons, the
 * picked tab or row, focus rings, selection and links. The pixel office keeps its own palette and
 * status colours (`--st-*`) keep their meaning whatever the accent.
 *
 * `blue` is the look from before and stays in tokens.css; the others are drawn here and laid over
 * it by a `data-accent` mark on each window's root, so a missing choice changes nothing.
 */
export const ACCENT_CHOICES = [
  'blue',
  'green',
  'purple',
  'orange',
  'pink',
  'teal',
] as const satisfies readonly AccentColor[];
export const DEFAULT_ACCENT: AccentColor = 'blue';

/** One appearance of an accent. `ink` is the text on a filled accent (bubble, primary button). */
export interface AccentTone {
  accent: string;
  /** The stronger step: hover/pressed in light, brighter text on dark. */
  accent2: string;
  ink: string;
}
export interface AccentPalette {
  light: AccentTone;
  dark: AccentTone;
}

/**
 * Light tones are deep enough for white text on the bubble and for accent text on the light
 * surfaces (WCAG AA, 4.5:1); dark tones are bright enough to read on the dark surfaces, so the
 * bubble's text turns dark there. tests/accent.test.ts holds every new palette to that.
 * Blue is the macOS system blue from before, kept as it was.
 */
export const ACCENT_PALETTES: Record<AccentColor, AccentPalette> = {
  blue: {
    light: { accent: '#007aff', accent2: '#0063d1', ink: '#ffffff' },
    dark: { accent: '#0a84ff', accent2: '#5eb0ff', ink: '#ffffff' },
  },
  green: {
    light: { accent: '#157034', accent2: '#0f5a28', ink: '#ffffff' },
    dark: { accent: '#3dd068', accent2: '#7ee29a', ink: '#141416' },
  },
  purple: {
    light: { accent: '#6d43c9', accent2: '#5833ad', ink: '#ffffff' },
    dark: { accent: '#c09cff', accent2: '#d6bfff', ink: '#141416' },
  },
  orange: {
    light: { accent: '#a3410a', accent2: '#85340a', ink: '#ffffff' },
    dark: { accent: '#ff9f45', accent2: '#ffbf80', ink: '#141416' },
  },
  pink: {
    light: { accent: '#b0286d', accent2: '#8f1f58', ink: '#ffffff' },
    dark: { accent: '#ff85b5', accent2: '#ffaccb', ink: '#141416' },
  },
  teal: {
    light: { accent: '#0a6a75', accent2: '#075560', ink: '#ffffff' },
    dark: { accent: '#2ccfc4', accent2: '#7ae3dc', ink: '#141416' },
  },
};

export const isAccentColor = (v: unknown): v is AccentColor =>
  typeof v === 'string' && (ACCENT_CHOICES as readonly string[]).includes(v);

/** The saved choice, or blue when there is none (or an unknown one from a newer build). */
export function accentColor(p?: Pick<Preferences, 'accentColor'> | null): AccentColor {
  return isAccentColor(p?.accentColor) ? p.accentColor : DEFAULT_ACCENT;
}

function rgb(hex: string) {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) throw new Error(`${hex} is not a #rrggbb colour`);
  return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
}

/** The CSS custom properties one tone sets; soft/line alphas match the blue ones in tokens.css. */
export function accentTokens(tone: AccentTone, mode: 'light' | 'dark'): Record<string, string> {
  const [r, g, b] = rgb(tone.accent);
  const [soft, line] = mode === 'light' ? [0.1, 0.3] : [0.16, 0.4];
  return {
    '--accent': tone.accent,
    '--accent-2': tone.accent2,
    '--accent-ink': tone.ink,
    '--accent-soft': `rgba(${r}, ${g}, ${b}, ${soft})`,
    '--accent-line': `rgba(${r}, ${g}, ${b}, ${line})`,
  };
}

const block = (selector: string, tokens: Record<string, string>) =>
  `${selector}{${Object.entries(tokens)
    .map(([k, v]) => `${k}:${v};`)
    .join('')}}`;

/**
 * The rules of styles/accent.css (tests/accent.test.ts keeps the file equal to this; regenerate
 * it from here when a palette changes). The stylesheet behind every non-default accent, for every appearance a window can be in: the
 * light page, the dark page (system dark), and the dock's HUD windows that are dark in both
 * (`body.dock-mode`, native.css). Each selector outranks the one it overrides, so the order of
 * stylesheets does not matter.
 */
export function accentStylesheet(): string {
  const rules: string[] = [];
  const dark: string[] = [];
  for (const id of ACCENT_CHOICES) {
    if (id === DEFAULT_ACCENT) continue;
    const { light, dark: night } = ACCENT_PALETTES[id];
    const root = `:root[data-accent='${id}']`;
    rules.push(block(root, accentTokens(light, 'light')));
    dark.push(block(root, accentTokens(night, 'dark')));
    rules.push(block(`${root} body.dock-mode`, accentTokens(night, 'dark')));
  }
  return `${rules.join('\n')}\n@media (prefers-color-scheme: dark){\n${dark.join('\n')}\n}\n`;
}

/** WCAG relative luminance and contrast ratio, for the tests and the swatch picker. */
export function luminance(hex: string) {
  return rgb(hex)
    .map((n) => n / 255)
    .map((n) => (n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4))
    .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
}
export function contrastRatio(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
