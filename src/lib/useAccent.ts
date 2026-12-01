import { useEffect } from 'react';
import type { AccentColor, Preferences } from '../shared/types';
import { DEFAULT_ACCENT, accentColor, accentStylesheet, isAccentColor } from '../shared/accent';

const CACHE_KEY = 'office:accent:v1';

/** Every window carries the palettes once; the root's `data-accent` picks one. */
function ensureStylesheet() {
  if (document.getElementById('office-accent')) return;
  const style = document.createElement('style');
  style.id = 'office-accent';
  style.textContent = accentStylesheet();
  document.head.appendChild(style);
}

/** Marks this window's root with the accent; blue (the default) is tokens.css as it was. */
function apply(accent: AccentColor) {
  const root = document.documentElement;
  if (accent === DEFAULT_ACCENT) delete root.dataset.accent;
  else root.dataset.accent = accent;
}

function cached(): AccentColor {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null');
    return isAccentColor(value) ? value : DEFAULT_ACCENT;
  } catch {
    return DEFAULT_ACCENT;
  }
}

/**
 * The last choice any window saw, so a new card window doesn't flash blue before its snapshot.
 * Windows without an office snapshot (the terminal manager, a session's own terminal, the mini
 * shell) follow the choice through the same cache when another window writes it.
 */
export function bootAccent() {
  ensureStylesheet();
  apply(cached());
  addEventListener('storage', (event) => {
    if (event.key === CACHE_KEY || event.key === null) apply(cached());
  });
}

/** Every window follows the shared preference, live; the demo never writes the boot cache. */
export function useAccent(
  prefs: Pick<Preferences, 'accentColor'> | undefined,
  ready: boolean,
  demo = false,
) {
  const accent = accentColor(prefs);
  useEffect(() => {
    if (!ready) return;
    apply(accent);
    if (demo) return;
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify(accent));
    } catch {
      // Only the boot cache is lost.
    }
  }, [ready, demo, accent]);
}

/** For a window that has no office snapshot but was handed the choice another way (mobile). */
export function applyAccent(accent: AccentColor | undefined) {
  ensureStylesheet();
  apply(isAccentColor(accent) ? accent : DEFAULT_ACCENT);
}
