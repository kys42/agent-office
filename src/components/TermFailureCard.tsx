import { useState } from 'react';
import { AlertTriangle, FolderLock, RefreshCcw } from 'lucide-react';
import { api } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { failureHint, type LaunchFailure } from '../shared/term-failure';

/**
 * A built-in session that ended right after it started (#458): instead of a bare "ended", why it
 * most likely ended (main classified its last screen), its exit, its last output, and what to do
 * (update the terminal daemon, open the Files and Folders pane). Main chose all of it; this only
 * draws, and its buttons go to main.
 */
export function TermFailureCard({ failure }: { failure: LaunchFailure }) {
  const { t } = useI18n();
  const s = t.termDaemon.failure;
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const act = async (action: 'update' | 'privacy-settings') => {
    if (!api.termDaemon) return;
    setBusy(true);
    setNote('');
    try {
      const said = await api.termDaemon.act(action);
      if (said) setNote(said);
    } catch (e) {
      setNote((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const hidden = !!failure.hidden;
  return (
    <div
      className="term-failure"
      role="alert"
      data-failure={failure.kind}
      data-hint={failureHint(failure)}
    >
      <div className="term-failure-head">
        <AlertTriangle size={15} aria-hidden />
        <div>
          <b>{s.title}</b>
          <span className="term-failure-kind">{s.kind[failure.kind]}</span>
        </div>
      </div>
      <p className="term-failure-meta">
        {s.exit(failure.code, failure.signal, failure.seconds)}
        {failure.folder ? ` · ${s.folder[failure.folder]}` : ''}
      </p>
      <p className="term-failure-hint">{s.hint[failureHint(failure)]}</p>
      {(failure.actions.length > 0 || note) && (
        <div className="term-failure-actions">
          {failure.actions.includes('daemon-update') && (
            <button
              type="button"
              className="mini-shell-btn primary"
              disabled={busy}
              onClick={() => void act('update')}
            >
              <RefreshCcw size={12} />
              {s.update}
            </button>
          )}
          {failure.actions.includes('privacy-settings') && (
            <button
              type="button"
              className="mini-shell-btn"
              disabled={busy}
              onClick={() => void act('privacy-settings')}
            >
              <FolderLock size={12} />
              {s.privacy}
            </button>
          )}
          {note && <span className="term-failure-note">{note}</span>}
        </div>
      )}
      <p className="term-failure-label">{s.output}</p>
      {hidden ? (
        <p className="term-failure-empty">{s.hiddenOutput}</p>
      ) : failure.lines.length ? (
        <pre className="term-failure-output">{failure.lines.join('\n')}</pre>
      ) : (
        <p className="term-failure-empty">{s.noOutput}</p>
      )}
    </div>
  );
}
