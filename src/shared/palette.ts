import type { OfficeNotice, Session } from './types';
import { PROVIDERS } from './types';
import { sessionName } from './office';
import { triageGroup, TRIAGE_ORDER } from './triage';

/**
 * The colleague search shared by the big office's ⌘K palette and the dock's quick switch
 * (#466): one matcher, two orders.
 */
export const paletteNorm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * Whether a colleague matches an already normalized query: name, project, area, title, alias
 * and the remote office's label and tags, or the provider's name. While the screen content is
 * hidden only the provider's name is searched.
 */
export function paletteMatches(s: Session, q: string, privacy: boolean) {
  if (!q) return true;
  if (norm(PROVIDERS[s.provider].name).includes(q)) return true;
  if (privacy) return false;
  return norm(
    `${sessionName(s)} ${s.project} ${s.area?.name ?? ''} ${s.title} ${s.alias} ${s.remote?.label ?? ''} ${s.remote?.tags.join(' ') ?? ''}`,
  ).includes(q);
}
const norm = paletteNorm;

/**
 * `office` (⌘K in the big office): who needs the person first (triage), then the latest; before
 * typing only those worth checking, six at most. `recent` (the quick switch): everyone by their
 * last activity, newest first, so the session just left is one ↓ away.
 */
export type PaletteOrder = 'office' | 'recent';

export const SWITCH_LIMIT = 20;

export function paletteSessions(
  sessions: readonly Session[],
  notices: readonly OfficeNotice[],
  query: string,
  privacy: boolean,
  order: PaletteOrder = 'office',
) {
  const q = norm(query);
  const found = sessions.filter((s) => paletteMatches(s, q, privacy));
  if (order === 'recent')
    return found
      .slice()
      .sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id))
      .slice(0, SWITCH_LIMIT);
  const rank = (s: Session) => TRIAGE_ORDER.indexOf(triageGroup(s, notices as OfficeNotice[]));
  return found
    .slice()
    .sort((a, b) => rank(a) - rank(b) || b.updatedAt - a.updatedAt)
    .filter((s) => q || rank(s) < 3)
    .slice(0, q ? 8 : 6);
}

/** ↑/↓ in a list of `length`: stops at either end (as the palette always has). */
export function paletteStep(active: number, delta: number, length: number) {
  if (length <= 0) return 0;
  return Math.min(length - 1, Math.max(0, active + delta));
}

/**
 * The quick switch lists the office's colleagues (one per actor, as the dock draws them, so a
 * choice opens the card the dock would), each dated by the latest activity of any run it stands
 * for: a recent run behind a colleague shown for another of its runs still sorts it first.
 */
export function residentsByActivity(residents: readonly Session[], sessions: readonly Session[]) {
  const at = new Map(sessions.map((s) => [s.id, s.updatedAt]));
  return residents.map((r) => {
    const latest = Math.max(
      r.updatedAt,
      ...(r.resident?.sessionIds ?? []).map((id) => at.get(id) ?? 0),
    );
    return latest === r.updatedAt ? r : { ...r, updatedAt: latest };
  });
}
