import { useEffect, useSyncExternalStore } from 'react';

/**
 * The main office remembers its brief column. Each native popup tracks its own extension
 * so opening or resizing a brief leaves other open cards where they are.
 */
export type BriefPlacement = 'beside' | 'drawer';
export interface BriefPanelState {
  open: boolean;
  width: number;
}
export const BRIEF_WIDTH = { min: 260, max: 480, beside: 340, drawer: 300 } as const;
const KEY = 'office:brief-panel:v1';
type Saved = Partial<Record<BriefPlacement, Partial<BriefPanelState>>>;
const listeners = new Set<() => void>();
let saved: Saved | null = null;
function load(): Saved {
  if (saved) return saved;
  try {
    saved = (JSON.parse(localStorage.getItem(KEY) || '{}') as Saved) ?? {};
    // Each popup opens its own panel; toggling one must not resize all the other desks.
    saved.drawer = JSON.parse(sessionStorage.getItem(KEY) || 'null') ?? {
      width: saved.drawer?.width,
    };
  } catch {
    saved = {};
  }
  return saved;
}
const clampWidth = (w: unknown, fallback: number) =>
  typeof w === 'number' && Number.isFinite(w)
    ? Math.round(Math.min(BRIEF_WIDTH.max, Math.max(BRIEF_WIDTH.min, w)))
    : fallback;
/** The state with defaults: closed unless the person opened it (or it starts open by setting). */
export function briefPanelState(placement: BriefPlacement, startOpen: boolean): BriefPanelState {
  const s = load()[placement] ?? {};
  return {
    open: typeof s.open === 'boolean' ? s.open : startOpen,
    width: clampWidth(s.width, BRIEF_WIDTH[placement]),
  };
}
export function setBriefPanel(placement: BriefPlacement, patch: Partial<BriefPanelState>) {
  const all = load();
  saved = { ...all, [placement]: { ...all[placement], ...patch } };
  try {
    if (placement === 'drawer') sessionStorage.setItem(KEY, JSON.stringify(saved.drawer));
    else localStorage.setItem(KEY, JSON.stringify({ beside: saved.beside }));
  } catch {
    /* remembering is a convenience */
  }
  for (const l of listeners) l();
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  const onStorage = (e: StorageEvent) => {
    if (e.key !== KEY) return;
    saved = null;
    l();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(l);
    window.removeEventListener('storage', onStorage);
  };
};
/** The panel's state in this window, and a toggle. `active`: the beta is on for this card. */
export function useBriefPanel(placement: BriefPlacement, startOpen: boolean, active: boolean) {
  const raw = useSyncExternalStore(subscribe, () => JSON.stringify(load()[placement] ?? null));
  void raw;
  const state = briefPanelState(placement, startOpen);
  const toggle = () => setBriefPanel(placement, { open: !state.open });
  // ⌘⇧B / Ctrl+Shift+B opens and closes the panel while a card with a brief is shown.
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'b' || !e.shiftKey || !(e.metaKey || e.ctrlKey) || e.altKey)
        return;
      e.preventDefault();
      setBriefPanel(placement, { open: !briefPanelState(placement, startOpen).open });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, placement, startOpen]);
  return { ...state, toggle, setWidth: (width: number) => setBriefPanel(placement, { width }) };
}
