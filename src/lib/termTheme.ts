import { useSyncExternalStore } from 'react';
import {
  TERM_PALETTES,
  resolveTermTheme,
  termThemeChoice,
  type TermPalette,
  type TermThemeChoice,
  type TermThemeId,
} from '../shared/term-theme';

/**
 * The terminal windows' theme (Settings › 터미널 테마). Like the terminal text size (termFont.ts)
 * it is a per-viewer convenience in this computer's storage: every window of the app shares it,
 * and the `storage` event carries a change to the other open terminal windows at once — they
 * have no office snapshot to carry it.
 */
const KEY = 'office:term-theme';
const listeners = new Set<() => void>();
const darkQuery = () =>
  typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;

export function termTheme(): TermThemeChoice {
  try {
    return termThemeChoice(localStorage.getItem(KEY));
  } catch {
    return termThemeChoice(null);
  }
}

/** The palette drawn right now: the choice, with `system` resolved against the appearance. */
export function activeTermTheme(): TermThemeId {
  return resolveTermTheme(termTheme(), !!darkQuery()?.matches);
}
export const activeTermPalette = (): TermPalette => TERM_PALETTES[activeTermTheme()];

function apply() {
  const id = activeTermTheme();
  const root = document.documentElement;
  root.dataset.termTheme = id;
  root.dataset.termTone = TERM_PALETTES[id].tone;
}

function changed() {
  apply();
  for (const f of listeners) f();
}

export function setTermTheme(choice: TermThemeChoice) {
  try {
    localStorage.setItem(KEY, choice);
  } catch {
    /* storage unavailable: the theme still applies to this window */
  }
  changed();
}

/** Calls `f` when the theme changes here, in another window, or (for `system`) with the Mac. */
export function onTermTheme(f: () => void): () => void {
  listeners.add(f);
  return () => listeners.delete(f);
}

/** Marks this window's root and follows changes; the stylesheet only reads it in shell-mode. */
export function bootTermTheme() {
  apply();
  addEventListener('storage', (e) => {
    if (e.key === KEY || e.key === null) changed();
  });
  darkQuery()?.addEventListener?.('change', changed);
}

export const useTermTheme = () => useSyncExternalStore(onTermTheme, termTheme);
/** The palette drawn now: changes with the Mac's appearance too when the choice is `system`. */
export const useActiveTermTheme = () => useSyncExternalStore(onTermTheme, activeTermTheme);
