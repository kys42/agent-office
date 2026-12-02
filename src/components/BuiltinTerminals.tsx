import { useCallback, useEffect, useRef, useState } from 'react';
import {
  RotateCcw,
  X,
  AppWindow,
  EyeOff,
  Moon,
  PanelsLeftBottom,
  Power,
  RotateCw,
  SquareTerminal,
  Sunrise,
  Trash2,
} from 'lucide-react';
import { api } from '../lib/api';
import { TermDaemonStatus } from './TermDaemonStatus';
import { useI18n } from '../lib/i18n';
import { ago, shortPath } from '../lib/format';
import {
  BUILTIN_LIST_REFRESH_MS,
  formatBytes,
  groupRows,
  rowSleepable,
  termRowTitle,
  type BuiltinListing,
  type BuiltinSessionAction,
  type BuiltinSessionRow,
} from '../shared/term-list';

/**
 * Settings › 내장 터미널: the sessions the built-in terminal keeps running in the background,
 * as main lists them (desktop/term-list.ts), with 열기 · 숨기기 · 종료 on each. It only draws:
 * the list, the names and every action come from main. Refreshed every few seconds while it is
 * on screen, and right after an action.
 */
export function BuiltinTerminals({
  enabled,
  privacy = false,
  sleepOn = false,
}: {
  enabled: boolean;
  /** Sleeping idle sessions is on: rows offer 지금 재우기. */
  sleepOn?: boolean;
  /** Screen content hidden now: masks a list already loaded before the next refresh. */
  privacy?: boolean;
}) {
  const { t } = useI18n();
  const s = t.settings.builtinList;
  const service = api.builtinTerminals;
  const [listing, setListing] = useState<BuiltinListing | null>(null);
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState('');
  const root = useRef<HTMLDivElement>(null);

  const refresh = useCallback(async () => {
    if (!service) return;
    try {
      setListing(await service.list());
    } catch (e) {
      setNote((e as Error).message);
    }
  }, [service]);

  useEffect(() => {
    if (!service) return;
    void refresh();
    // Only while it can be seen: on screen, in a window that is shown.
    let onScreen = true;
    const io =
      typeof IntersectionObserver === 'function' && root.current
        ? new IntersectionObserver((entries) => {
            onScreen = entries.some((e) => e.isIntersecting);
            if (onScreen) void refresh();
          })
        : null;
    if (io && root.current) io.observe(root.current);
    const timer = setInterval(() => {
      if (onScreen && document.visibilityState !== 'hidden') void refresh();
    }, BUILTIN_LIST_REFRESH_MS);
    return () => {
      clearInterval(timer);
      io?.disconnect();
    };
  }, [service, refresh]);

  if (!service || (listing && !listing.supported)) return null;
  const hidden = privacy || !!listing?.hidden;
  // Off and nothing running: nothing to show.
  if (!enabled && (!listing || (!listing.daemon && !listing.error && !listing.sessions.length)))
    return null;

  const act = async (row: BuiltinSessionRow, action: BuiltinSessionAction) => {
    setBusy(`${row.id}:${action}`);
    setNote('');
    try {
      const said = await service.act(row.id, action);
      // A note from main (a wake whose start was not seen yet).
      if (typeof said === 'string' && said) setNote(said);
    } catch (e) {
      setNote((e as Error).message);
    } finally {
      setBusy('');
      void refresh();
    }
  };

  const daemon = listing?.daemon;
  return (
    <div className="builtin-terms" data-setting="builtin-terminal-list" ref={root}>
      <div className="setting-row builtin-terms-head">
        <SquareTerminal size={18} />
        <div>
          <b>{s.title}</b>
          <p>
            {listing?.error
              ? s.daemonError(listing.error)
              : daemon
                ? s.summary(daemon.live, formatBytes(daemon.rss))
                : listing
                  ? s.daemonOff
                  : s.hint}
          </p>
        </div>
        {service.manager && daemon && (
          <button
            type="button"
            className="builtin-terms-btn"
            title={s.managerTitle}
            onClick={() => void service.manager!().catch((e: Error) => setNote(e.message))}
          >
            <PanelsLeftBottom size={12} />
            {s.manager}
          </button>
        )}
        <button
          type="button"
          className="builtin-terms-btn icon"
          aria-label={s.refresh}
          title={s.refresh}
          onClick={() => void refresh()}
        >
          <RotateCw size={13} />
        </button>
      </div>
      <TermDaemonStatus health={listing?.health} variant="banner" onDone={() => void refresh()} />
      <TermDaemonStatus health={listing?.health} variant="row" onDone={() => void refresh()} />
      {(daemon || !!listing?.sessions.length) && (
        <>
          <p className="builtin-terms-hint">{hidden ? s.hidden : s.hint}</p>
          {listing!.sessions.length === 0 ? (
            <p className="builtin-terms-empty">{s.empty}</p>
          ) : (
            groupRows(
              hidden
                ? listing!.sessions.map((r) => ({ ...r, project: undefined }))
                : listing!.sessions,
            ).map((group) => (
              <div
                key={group.key || '-'}
                className="builtin-terms-group"
                data-term-project={hidden ? '' : group.key}
              >
                {!hidden && group.name && (
                  <p
                    className="builtin-terms-group-head"
                    title={group.key}
                    aria-label={s.group(group.name, group.rows.length)}
                  >
                    {group.name}
                    <span>{group.rows.length}</span>
                  </p>
                )}
                <ul className="builtin-terms-list">
                  {group.rows.map((row) => {
                    const title = termRowTitle(row, undefined, hidden, shortPath);
                    const linked = !hidden && row.agents.length > 0;
                    const program = hidden ? '' : row.program;
                    const cwd = hidden ? '' : row.cwd;
                    const ended = !!row.exit;
                    const asleep = !ended && !!row.asleep;
                    return (
                      <li
                        key={row.id}
                        data-term-session={row.id}
                        data-state={
                          ended
                            ? 'ended'
                            : asleep
                              ? 'asleep'
                              : row.windowOpen
                                ? 'open'
                                : 'background'
                        }
                        title={asleep ? t.shell.term.asleepTitle : undefined}
                      >
                        <div className="builtin-terms-main">
                          <b
                            title={linked ? title.text : undefined}
                            data-title-source={title.source}
                          >
                            {title.text}
                            {program && title.source !== 'program' && (
                              <span className="builtin-terms-program">{program}</span>
                            )}
                          </b>
                          {cwd && title.source !== 'path' && (
                            <span className="builtin-terms-path" title={cwd}>
                              {shortPath(cwd)}
                            </span>
                          )}
                          <span className="builtin-terms-meta">
                            {asleep ? (
                              <span className="builtin-terms-state term-asleep-badge">
                                <Moon size={10} aria-hidden />
                                {s.asleep}
                              </span>
                            ) : (
                              <span className="builtin-terms-state">
                                {ended
                                  ? s.ended(row.exit!.code)
                                  : row.windowOpen
                                    ? s.windowOpen
                                    : s.background}
                              </span>
                            )}
                            {asleep ? (
                              <span>{s.asleepAt(ago(row.asleep!.at))}</span>
                            ) : (
                              <span>{s.started(ago(row.startedAt))}</span>
                            )}
                            {!asleep && row.rss !== undefined && (
                              <span>{s.memory(formatBytes(row.rss))}</span>
                            )}
                            {!ended && !asleep && <span>{s.pid(row.pid)}</span>}
                            {!linked && !hidden && !ended && <span>{s.unknown}</span>}
                            {ended && row.restart && !row.failed && (
                              <span className="term-restart-badge">
                                {t.termDaemon.ended.restart}
                              </span>
                            )}
                            {ended && row.failed && (
                              <span className="term-failed-badge" data-failed={row.failed}>
                                {t.termDaemon.failure.badge} ·{' '}
                                {t.termDaemon.failure.kind[row.failed]}
                              </span>
                            )}
                          </span>
                        </div>
                        <div className="builtin-terms-actions">
                          {ended && (
                            <>
                              <button
                                type="button"
                                className="builtin-terms-btn"
                                disabled={!!busy || !row.reopen || hidden}
                                title={
                                  row.reopen
                                    ? t.termDaemon.ended.reopenTitle
                                    : t.termDaemon.ended.reopenOff
                                }
                                onClick={() => void act(row, 'reopen')}
                              >
                                <RotateCcw size={12} />
                                {t.termDaemon.ended.reopen}
                              </button>
                              <button
                                type="button"
                                className="builtin-terms-btn"
                                disabled={!!busy}
                                title={t.termDaemon.ended.dismissTitle}
                                onClick={() => void act(row, 'dismiss')}
                              >
                                <X size={12} />
                                {t.termDaemon.ended.dismiss}
                              </button>
                            </>
                          )}
                          {!ended && (
                            <>
                              {asleep ? (
                                <button
                                  type="button"
                                  className="builtin-terms-btn"
                                  disabled={!!busy || !enabled}
                                  title={enabled ? t.shell.term.wakeTitle : t.shell.term.wakeOff}
                                  onClick={() => void act(row, 'wake')}
                                >
                                  <Sunrise size={12} />
                                  {t.shell.term.wake}
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  className="builtin-terms-btn"
                                  disabled={ended || !!busy}
                                  onClick={() => void act(row, 'open')}
                                >
                                  <AppWindow size={12} />
                                  {s.open}
                                </button>
                              )}
                              {sleepOn && enabled && !hidden && rowSleepable(row) && (
                                <button
                                  type="button"
                                  className="builtin-terms-btn"
                                  disabled={!!busy}
                                  title={t.shell.term.sleepNowTitle}
                                  onClick={() => void act(row, 'sleep')}
                                >
                                  <Moon size={12} />
                                  {t.shell.term.sleepNow}
                                </button>
                              )}
                              {!asleep && (
                                <button
                                  type="button"
                                  className="builtin-terms-btn"
                                  disabled={!row.windowOpen || !!busy}
                                  title={t.shell.term.hideTitle('')}
                                  onClick={() => void act(row, 'hide')}
                                >
                                  <EyeOff size={12} />
                                  {s.hide}
                                </button>
                              )}
                              {asleep ? (
                                <button
                                  type="button"
                                  className="builtin-terms-btn"
                                  disabled={!!busy}
                                  title={t.shell.term.forget}
                                  aria-label={t.shell.term.forget}
                                  onClick={() => void act(row, 'kill')}
                                >
                                  <Trash2 size={12} />
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  className="builtin-terms-btn danger"
                                  disabled={ended || !!busy}
                                  title={t.shell.term.killTitle}
                                  onClick={() => void act(row, 'kill')}
                                >
                                  <Power size={12} />
                                  {s.kill}
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))
          )}
        </>
      )}
      {note && (
        <p className="builtin-terms-note" role="status">
          {note}
        </p>
      )}
    </div>
  );
}
