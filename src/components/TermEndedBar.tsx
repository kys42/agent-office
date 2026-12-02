import { RotateCcw, Sparkles, X } from 'lucide-react';
import { useI18n } from '../lib/i18n';

/**
 * An ended built-in session (#458): what ended, and what the person can do — resume the same
 * conversation in a new session (이어서 다시 열기, ⌘R) or take the row off the list (닫기). An
 * agent that ended asking to be restarted (it updated itself) says so, resume first. Main
 * decides whether resuming is possible; this only draws.
 */
export function TermEndedBar({
  reopen,
  restart,
  busy,
  onReopen,
  onDismiss,
}: {
  reopen: boolean;
  restart: boolean;
  busy: boolean;
  onReopen: () => void;
  onDismiss: () => void;
}) {
  const { t } = useI18n();
  const s = t.termDaemon.ended;
  return (
    <div className="term-ended" role="status" data-restart={restart ? 'true' : 'false'}>
      <div className="term-ended-text">
        {restart && <Sparkles size={13} aria-hidden />}
        <b>{restart ? s.restart : s.title}</b>
        {restart && <span>{s.restartHint}</span>}
      </div>
      <span className="term-ended-actions">
        <button
          type="button"
          className={`mini-shell-btn${restart ? ' primary' : ''}`}
          disabled={busy || !reopen}
          title={reopen ? s.reopenTitle : s.reopenOff}
          onClick={onReopen}
        >
          <RotateCcw size={12} />
          {s.reopen}
        </button>
        <button
          type="button"
          className="mini-shell-btn"
          disabled={busy}
          title={s.dismissTitle}
          onClick={onDismiss}
        >
          <X size={12} />
          {s.dismiss}
        </button>
      </span>
    </div>
  );
}
