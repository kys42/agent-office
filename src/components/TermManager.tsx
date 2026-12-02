import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AppWindow,
  EyeOff,
  Moon,
  Power,
  RotateCcw,
  SquareTerminal,
  Sunrise,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import { useI18n, useSharedLocale } from '../lib/i18n';
import { isMac } from '../lib/platform';
import { shortPath } from '../lib/format';
import { OnTopButton, usePopupOnTop } from './WindowPin';
import { TermDaemonStatus } from './TermDaemonStatus';
import {
  BUILTIN_LIST_REFRESH_MS,
  formatBytes,
  groupedOrder,
  groupRows,
  managerKey,
  managerRows,
  outputMoved,
  previewTargets,
  rowPreview,
  stepSelection,
  nextSelection,
  TERM_MANAGER_PREVIEW_MS,
  termRowTitle,
  type BuiltinListing,
  type BuiltinSessionAction,
  type BuiltinSessionRow,
  rowRunning,
  rowSleepable,
  type TermPreview,
} from '../shared/term-list';
import type { TermTarget } from '../shared/term-view';

// xterm.js is loaded only once a session is shown.
const TermPanel = lazy(() => import('./TermPanel'));

const visible = () => document.visibilityState !== 'hidden';

/**
 * The terminal manager (`#terms`, desktop/term-manager.ts): every session of the built-in
 * terminal in one window, cmux/Orca-like. The list and every action come from main (the same
 * list as Settings › 내장 터미널); this page only draws them.
 *
 * Light by design: only the selected session has a live view (TermPanel, keyed by session, so
 * switching detaches one and attaches the next from the daemon's screen). The others show the
 * latest message of the conversation running there, from the list (Settings › 관리 창 미리보기);
 * a row with none shows a few rows of its visible screen, read every few seconds while the
 * window is seen and never while it is hidden. Ended sessions: only the latest few.
 */
export function TermManagerWindow() {
  const { t } = useI18n();
  useSharedLocale();
  const s = t.shell.manager;
  const service = api.termManager;
  const term = api.term;
  const [listing, setListing] = useState<BuiltinListing | null>(null);
  const [target, setTarget] = useState<TermTarget | null>(null);
  // The latest read of each session (kept while it is selected: its title stays the same).
  const [previews, setPreviews] = useState<Record<string, TermPreview>>({});
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [acting, setActing] = useState('');
  const [note, setNote] = useState('');
  const onTop = usePopupOnTop(term?.window);
  /** The session asked for last: a slower answer for an earlier one is dropped. */
  const wanted = useRef<string | null>(null);
  const previous = useRef(new Map<string, BuiltinSessionRow>());
  /** The selected session as some list has had it (only then can it be said to have left). */
  const seenSelected = useRef<string | null>(null);
  const hidden = !!listing?.hidden;
  const previewMode = listing?.preview ?? 'message';
  const sleepOn = !!listing?.sleep;
  const wakeOff = !!listing?.wakeOff;
  // Under project headings; ⌘1…9 and stepping follow the order drawn.
  const groups = useMemo(
    () => groupRows(managerRows(listing, target?.session)),
    [listing, target?.session],
  );
  const rows = useMemo(() => groupedOrder(groups), [groups]);
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const selected = target?.session ?? null;
  const selectedRef = useRef(selected);
  selectedRef.current = selected;

  const refresh = useCallback(async () => {
    if (!service) return;
    try {
      const next = await service.list();
      const moved: Record<string, boolean> = {};
      for (const row of next.sessions)
        moved[row.id] = outputMoved(previous.current.get(row.id), row);
      previous.current = new Map(next.sessions.map((r) => [r.id, r]));
      setBusy(moved);
      setListing(next);
    } catch (e) {
      setNote((e as Error).message);
    }
  }, [service]);

  const choose = useCallback(
    async (session: string | null) => {
      if (!service || !session || session === wanted.current) return;
      wanted.current = session;
      setNote('');
      try {
        const next = await service.select(session);
        if (wanted.current === session) setTarget(next);
      } catch (e) {
        if (wanted.current === session) {
          wanted.current = selectedRef.current;
          setNote((e as Error).message);
        }
      }
    },
    [service],
  );

  // The list, now and every few seconds while the window is seen.
  useEffect(() => {
    if (!service) return;
    void refresh();
    const timer = setInterval(() => {
      if (visible()) void refresh();
    }, BUILTIN_LIST_REFRESH_MS);
    const shown = () => visible() && void refresh();
    document.addEventListener('visibilitychange', shown);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', shown);
    };
  }, [service, refresh]);

  // What main chose for it (a jump opened it there), now and whenever it chooses again.
  useEffect(() => {
    if (!service) return;
    let alive = true;
    void service
      .selected()
      .then((id) => {
        if (alive && id) void choose(id);
      })
      .catch(() => {});
    const off = service.onSelect((id) => void choose(id));
    return () => {
      alive = false;
      off();
    };
  }, [service, choose]);

  // The session shown left the list (the daemon dropped it, or it was closed): the next one.
  useEffect(() => {
    // Only a list the daemon answered says a session left (a failed one omits them all).
    if (!listing || listing.error) return;
    const current = selectedRef.current;
    // Left only once a list had it: one chosen just now may not be in a list from before.
    if (current && listing.sessions.some((r) => r.id === current)) seenSelected.current = current;
    if (current && seenSelected.current !== current) return;
    const next = nextSelection(rows, current, listing.sessions);
    if (next === undefined) return;
    wanted.current = null;
    setTarget(null);
    if (next) void choose(next);
  }, [rows, listing, choose]);

  // Nothing chosen yet: the newest session.
  useEffect(() => {
    const first = rows.find(rowRunning) ?? rows.find((r) => !r.asleep);
    if (!wanted.current && !hidden && first) void choose(first.id);
  }, [rows, hidden, choose]);

  // Screens of the others that need one (no message to show): a few rows each, only while the
  // window is seen.
  const previewKey = previewTargets(rows, selected, hidden, previewMode).join(',');
  useEffect(() => {
    if (!service) return;
    const ids = previewKey ? previewKey.split(',') : [];
    if (hidden) {
      setPreviews({});
      return;
    }
    if (!ids.length) return;
    let alive = true;
    const read = async () => {
      if (!visible()) return;
      try {
        const next = await service.preview(ids);
        if (!alive) return;
        const known = new Set(rowsRef.current.map((r) => r.id));
        setPreviews((before) => {
          const kept = Object.entries(before).filter(([id]) => known.has(id) && !(id in next));
          return { ...Object.fromEntries(kept), ...next };
        });
      } catch {
        /* the next read tries again */
      }
    };
    void read();
    const timer = setInterval(() => void read(), TERM_MANAGER_PREVIEW_MS);
    const shown = () => visible() && void read();
    document.addEventListener('visibilitychange', shown);
    return () => {
      alive = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', shown);
    };
  }, [service, previewKey, hidden]);

  // The selected session is not previewed: read its name once when chosen (its title and last
  // prompt, for a row with no conversation), then follow its live view's title changes.
  useEffect(() => {
    if (!service || !selected || hidden) return;
    if (!rowsRef.current.some((r) => r.id === selected && !r.exit)) return;
    let alive = true;
    void service
      .preview([selected])
      .then((next) => {
        if (alive && next[selected]) setPreviews((before) => ({ ...before, ...next }));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [service, selected, hidden]);
  const titleChanged = useCallback(
    (session: string, title: string) =>
      setPreviews((before) => ({
        ...before,
        [session]: { lines: before[session]?.lines ?? [], title: title.trim() },
      })),
    [],
  );

  // The window's own keys, before the terminal sees them.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const key = managerKey(e);
      if (!key) return;
      e.preventDefault();
      e.stopPropagation();
      if ('close' in key) void term?.window('close').catch(() => window.close());
      else if ('reopen' in key) reopenRef.current();
      else if ('select' in key) pickRef.current(rowsRef.current[key.select] ?? null);
      // Stepping passes over asleep rows: only an explicit choice wakes one.
      else
        void choose(
          stepSelection(
            rowsRef.current.filter((r) => !r.asleep || !!r.exit),
            selectedRef.current,
            key.step,
          ),
        );
    };
    // Enter on an ended session (nothing takes keys there any more): 이어서 다시 열기.
    const onEnter = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.isComposing)
        return;
      // A focused control (a row, a button, a field) takes its own Enter.
      // (The terminal's own key field is no such control: Enter there resumes.)
      if (
        e.target instanceof Element &&
        !e.target.closest('.xterm') &&
        e.target.closest('button, a, input, textarea, select, [role="button"]')
      )
        return;
      const row = rowsRef.current.find((r) => r.id === selectedRef.current);
      if (!row?.exit) return;
      e.preventDefault();
      e.stopPropagation();
      reopenRef.current();
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('keydown', onEnter, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('keydown', onEnter, true);
    };
  }, [choose, term]);

  // The page of a frameless dark window, like a terminal window's.
  useEffect(() => {
    const body = document.body.classList;
    body.add('shell-mode');
    body.toggle('is-mac', isMac);
    const press = (e: PointerEvent) => {
      if (e.target instanceof Element && e.target.closest('.xterm'))
        void term?.window('focus').catch(() => {});
    };
    window.addEventListener('pointerdown', press, true);
    return () => {
      body.remove('shell-mode');
      window.removeEventListener('pointerdown', press, true);
    };
  }, [term]);

  useEffect(() => {
    document.title = s.title;
  }, [s.title]);

  useEffect(() => {
    if (!note) return;
    const timer = setTimeout(() => setNote(''), 6000);
    return () => clearTimeout(timer);
  }, [note]);

  const act = async (row: BuiltinSessionRow, action: BuiltinSessionAction) => {
    if (!service) return;
    if (acting) return;
    setActing(`${row.id}:${action}`);
    setNote('');
    try {
      const said = await service.act(row.id, action);
      // A note from main (a wake whose start was not seen yet).
      if (typeof said === 'string' && said) setNote(said);
    } catch (e) {
      setNote((e as Error).message);
    } finally {
      setActing('');
      void refresh();
    }
  };

  /**
   * A row chosen on purpose (clicked, Enter, ⌘1…9): a running or ended one is shown; an asleep
   * one is woken (main resumes its conversation in a new session and selects that one here),
   * unless waking is off, which is said instead.
   */
  const pick = (row: BuiltinSessionRow | null) => {
    if (!row) return;
    if (!row.asleep || row.exit) return void choose(row.id);
    if (wakeOff) setNote(t.shell.term.wakeOff);
    else void act(row, 'wake');
  };
  const pickRef = useRef(pick);
  pickRef.current = pick;
  /** ⌘R / Enter on the selected ended session: its conversation resumed (이어서 다시 열기). */
  const reopenSelected = () => {
    const row = rowsRef.current.find((r) => r.id === selectedRef.current);
    if (row?.exit && row.reopen && !hidden) void act(row, 'reopen');
  };
  const reopenRef = useRef(reopenSelected);
  reopenRef.current = reopenSelected;

  if (!service || !term)
    return (
      <div className="shell-window">
        <p className="shell-window-error" role="alert">
          {t.launch.builtinUnsupported}
        </p>
      </div>
    );

  const empty = listing?.error
    ? s.error(listing.error)
    : listing && !listing.daemon && !rows.length
      ? s.off
      : listing && !rows.length
        ? s.empty
        : '';
  return (
    <div className="shell-window term-manager">
      <header className="mini-shell-bar term-manager-bar">
        <span className="mini-shell-icon">
          <SquareTerminal size={13} aria-hidden />
        </span>
        <b>{s.title}</b>
        <span className="mini-shell-path">{s.keys}</span>
        <OnTopButton
          className="mini-shell-btn icon"
          size={13}
          on={onTop.on}
          busy={onTop.busy}
          onToggle={() => void onTop.toggle().catch((e: Error) => setNote(e.message))}
        />
        <button
          type="button"
          className="mini-shell-btn icon"
          aria-label={s.close}
          title={s.close}
          onClick={() => void term.window('close').catch(() => window.close())}
        >
          <X size={13} />
        </button>
      </header>
      <TermDaemonStatus health={listing?.health} variant="banner" onDone={() => void refresh()} />
      <div className="term-manager-body">
        <nav className="term-manager-list" aria-label={s.list}>
          {hidden && <p className="term-manager-hint">{s.hidden}</p>}
          {empty && <p className="term-manager-hint">{empty}</p>}
          <ul>
            {groups.map((group) => (
              <li
                key={group.key || '-'}
                className="term-manager-group"
                data-term-project={group.key}
              >
                {group.name && (
                  <div
                    className="term-manager-group-head"
                    title={group.key}
                    aria-label={s.group(group.name, group.rows.length)}
                  >
                    <span>{group.name}</span>
                    <span className="term-manager-group-count">{group.rows.length}</span>
                  </div>
                )}
                <ul>
                  {group.rows.map((row) => {
                    const i = rows.indexOf(row);
                    const title = termRowTitle(row, previews[row.id], hidden, shortPath);
                    const program = hidden ? '' : row.program;
                    const cwd = hidden ? '' : row.cwd;
                    const ended = !!row.exit;
                    const asleep = !ended && !!row.asleep;
                    const state = ended
                      ? 'ended'
                      : asleep
                        ? 'asleep'
                        : row.windowOpen
                          ? 'open'
                          : 'background';
                    const waking = acting === `${row.id}:wake`;
                    const preview =
                      hidden || row.id === selected
                        ? null
                        : rowPreview(row, previews[row.id], previewMode);
                    const isBusy = !ended && !asleep && !!busy[row.id];
                    return (
                      <li
                        key={row.id}
                        data-term-session={row.id}
                        data-state={state}
                        aria-current={row.id === selected ? 'true' : undefined}
                      >
                        <button
                          type="button"
                          className="term-manager-row"
                          onClick={() => pick(row)}
                          disabled={asleep && !!acting}
                          aria-busy={waking || undefined}
                          title={asleep ? t.shell.term.asleepTitle : cwd || undefined}
                        >
                          <span className="term-manager-name">
                            <span
                              className="term-manager-dot"
                              data-busy={isBusy ? 'true' : 'false'}
                              aria-label={
                                ended ? s.ended : asleep ? s.asleep : isBusy ? s.busy : s.idle
                              }
                            />
                            <b data-title-source={title.source}>{title.text}</b>
                            {isMac && i < 9 && <kbd className="term-manager-key">⌘{i + 1}</kbd>}
                          </span>
                          <span className="term-manager-meta">
                            {program && <span className="term-manager-program">{program}</span>}
                            {cwd && title.source !== 'path' && (
                              <span className="term-manager-path">{shortPath(cwd)}</span>
                            )}
                            {asleep ? (
                              <span className="term-manager-state term-asleep-badge">
                                <Moon size={9} aria-hidden />
                                {s.asleep}
                              </span>
                            ) : (
                              <span className="term-manager-state">
                                {ended ? s.ended : row.windowOpen ? s.windowOpen : s.background}
                              </span>
                            )}
                            {ended && row.failed && (
                              <span className="term-failed-badge" data-failed={row.failed}>
                                {t.termDaemon.failure.badge}
                              </span>
                            )}
                            {ended && row.restart && !row.failed && (
                              <span className="term-restart-badge">
                                {t.termDaemon.ended.restart}
                              </span>
                            )}
                            {!asleep && row.rss !== undefined && (
                              <span>{formatBytes(row.rss)}</span>
                            )}
                          </span>
                          {preview && (
                            <span
                              className="term-manager-preview"
                              data-preview={preview.kind}
                              aria-hidden
                            >
                              {preview.kind === 'message' ? preview.text : preview.lines.join('\n')}
                            </span>
                          )}
                        </button>
                        <span className="term-manager-actions">
                          {asleep ? (
                            <>
                              <button
                                type="button"
                                className="mini-shell-btn icon"
                                aria-label={s.wake}
                                title={wakeOff ? t.shell.term.wakeOff : t.shell.term.wakeTitle}
                                disabled={!!acting || wakeOff}
                                onClick={() => void act(row, 'wake')}
                              >
                                <Sunrise size={12} />
                              </button>
                              <button
                                type="button"
                                className="mini-shell-btn icon"
                                aria-label={s.forget}
                                title={t.shell.term.forget}
                                disabled={!!acting}
                                onClick={() => void act(row, 'kill')}
                              >
                                <Trash2 size={12} />
                              </button>
                            </>
                          ) : ended ? (
                            <>
                              <button
                                type="button"
                                className="mini-shell-btn icon"
                                aria-label={t.termDaemon.ended.reopen}
                                title={
                                  row.reopen
                                    ? t.termDaemon.ended.reopenTitle
                                    : t.termDaemon.ended.reopenOff
                                }
                                disabled={!row.reopen || hidden || !!acting}
                                onClick={() => void act(row, 'reopen')}
                              >
                                <RotateCcw size={12} />
                              </button>
                              <button
                                type="button"
                                className="mini-shell-btn icon"
                                aria-label={t.termDaemon.ended.dismiss}
                                title={t.termDaemon.ended.dismissTitle}
                                disabled={!!acting}
                                onClick={() => void act(row, 'dismiss')}
                              >
                                <X size={12} />
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                className="mini-shell-btn icon"
                                aria-label={s.openWindow}
                                title={s.openWindowTitle}
                                disabled={ended || hidden || !!acting}
                                onClick={() => void act(row, 'open')}
                              >
                                <AppWindow size={12} />
                              </button>
                              <button
                                type="button"
                                className="mini-shell-btn icon"
                                aria-label={s.hide}
                                title={s.hideTitle}
                                disabled={!row.windowOpen || !!acting}
                                onClick={() => void act(row, 'hide')}
                              >
                                <EyeOff size={12} />
                              </button>
                              <button
                                type="button"
                                className="mini-shell-btn icon danger"
                                aria-label={s.kill}
                                title={t.shell.term.killTitle}
                                disabled={ended || !!acting}
                                onClick={() => void act(row, 'kill')}
                              >
                                <Power size={12} />
                              </button>
                              {sleepOn && !hidden && rowSleepable(row) && (
                                <button
                                  type="button"
                                  className="mini-shell-btn icon"
                                  aria-label={s.sleepNow}
                                  title={t.shell.term.sleepNowTitle}
                                  disabled={!!acting}
                                  onClick={() => void act(row, 'sleep')}
                                >
                                  <Moon size={12} />
                                </button>
                              )}
                            </>
                          )}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </li>
            ))}
          </ul>
        </nav>
        <main className="term-manager-view">
          {target && !hidden ? (
            <Suspense fallback={null}>
              <TermPanel
                key={target.session}
                target={target}
                embedded
                heading={(() => {
                  const row = rows.find((r) => r.id === target.session);
                  return row
                    ? termRowTitle(row, previews[row.id], hidden, shortPath)?.text
                    : undefined;
                })()}
                onTitle={(title) => titleChanged(target.session, title)}
                ended={(() => {
                  const row = rows.find((r) => r.id === target.session);
                  return row?.exit
                    ? {
                        reopen: !!row.reopen,
                        restart: !!row.restart,
                        onReopen: () => void act(row, 'reopen'),
                        onDismiss: () => void act(row, 'dismiss'),
                      }
                    : undefined;
                })()}
              />
            </Suspense>
          ) : (
            <p className="term-manager-hint center">{hidden ? s.hidden : s.pick}</p>
          )}
        </main>
      </div>
      {note && (
        <footer className="mini-shell-note" role="status">
          {note}
        </footer>
      )}
    </div>
  );
}
