import { useState } from 'react';
import { AlertTriangle, RefreshCcw, Server, X } from 'lucide-react';
import { api } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { ago } from '../lib/format';
import type { DaemonAction, DaemonHealth } from '../shared/term-daemon';

/**
 * The built-in terminal's daemon (#458), as main reports it with the session list: a status line
 * (Settings › 터미널) or a banner when it needs the person (an earlier version, no answer:
 * Settings and the terminal manager). It only draws; every action goes to main, which asks in
 * its own dialog before anything ends.
 */
export function TermDaemonStatus({
  health,
  variant,
  onDone,
}: {
  health: DaemonHealth | undefined;
  variant: 'row' | 'banner';
  /** After an action (the list refreshes). */
  onDone?: () => void;
}) {
  const { t } = useI18n();
  const s = t.termDaemon;
  const service = api.termDaemon;
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState('');
  if (!health || !service) return null;
  const waiting = health.handover.state === 'waiting';
  const running = busy !== '' || health.handover.state === 'running';
  const act = async (action: DaemonAction) => {
    setBusy(action);
    setNote('');
    try {
      const said = await service.act(action);
      if (said) setNote(said);
    } catch (e) {
      setNote((e as Error).message);
    } finally {
      setBusy('');
      onDone?.();
    }
  };
  const update = (
    <button
      type="button"
      className="builtin-terms-btn term-daemon-update"
      disabled={running}
      title={s.updateTitle}
      onClick={() => void act('update')}
    >
      <RefreshCcw size={12} />
      {s.update}
    </button>
  );
  const restart = (
    <button
      type="button"
      className="builtin-terms-btn"
      disabled={running || health.state === 'off'}
      title={s.restartTitle}
      onClick={() => void act('restart')}
    >
      <RefreshCcw size={12} />
      {s.restart}
    </button>
  );
  const cancel = (
    <button
      type="button"
      className="builtin-terms-btn icon"
      disabled={running}
      aria-label={s.cancelWait}
      title={s.cancelWait}
      onClick={() => void act('cancel')}
    >
      <X size={12} />
    </button>
  );
  const progress = running
    ? s.running
    : waiting
      ? health.handover.plan?.wait.length
        ? s.waiting(health.handover.plan.wait.length)
        : s.waitingSome
      : '';

  if (variant === 'banner') {
    if (
      health.state !== 'outdated' &&
      health.state !== 'disconnected' &&
      health.state !== 'refused' &&
      !waiting &&
      !note
    )
      return null;
    const outdated = health.state === 'outdated';
    return (
      <div
        className="term-daemon-banner"
        role="status"
        data-daemon-banner={health.state}
        data-handover={health.handover.state}
      >
        <AlertTriangle size={14} aria-hidden />
        <div>
          <b>
            {outdated
              ? s.banner
              : health.state === 'disconnected'
                ? s.bannerLost
                : health.state === 'refused'
                  ? s.bannerRefused
                  : s.title}
          </b>
          <p>
            {progress ||
              note ||
              (outdated
                ? s.bannerDetail
                : health.state === 'disconnected'
                  ? s.bannerLostDetail
                  : health.state === 'refused'
                    ? s.bannerRefusedDetail
                    : '')}
          </p>
        </div>
        <span className="term-daemon-actions">
          {outdated && update}
          {health.state === 'disconnected' && restart}
          {waiting && cancel}
        </span>
      </div>
    );
  }

  return (
    <div
      className="setting-row term-daemon-row"
      data-setting="term-daemon"
      data-daemon={health.state}
    >
      <Server size={18} />
      <div>
        <b>
          {s.title}
          <span className="term-daemon-state" data-daemon-state={health.state}>
            {s.state[health.state]}
          </span>
        </b>
        <p>
          {[
            health.startedAt && health.state !== 'off' ? s.uptime(ago(health.startedAt)) : '',
            health.state !== 'off' ? s.sessions(health.live) : '',
            health.version ? s.version(health.version) : '',
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
        <p>
          {progress ||
            s.stateHint[health.state] +
              (health.state === 'outdated' && health.reasons.length
                ? ` (${health.reasons.map((r) => s.reasons[r]).join(', ')})`
                : '')}
        </p>
        {note && (
          <p className="term-daemon-note" role="status">
            {note}
          </p>
        )}
      </div>
      <span className="term-daemon-actions">
        {health.state === 'outdated' && update}
        {restart}
        {waiting && cancel}
      </span>
    </div>
  );
}
