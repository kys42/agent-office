import { useEffect, useState } from 'react';
import { ChevronRight, RefreshCw, Sparkles } from 'lucide-react';
import type { Session, SessionOutput } from '../shared/types';
import {
  briefSettings,
  type BriefSection,
  type BriefView,
  type SessionBriefSettings,
} from '../shared/brief';
import { useI18n } from '../lib/i18n';
import { ago } from '../lib/format';
import { useSessionBrief } from '../lib/useSessionBrief';
import { OutputChips } from './Outputs';
import { WebLink } from './WebLink';

/** A brief error as the person reads it: the known reasons in words, others as the CLI said. */
function errorText(message: string, t: ReturnType<typeof useI18n>['t']['brief']) {
  const known = t.errors as Record<string, unknown>;
  if (message.startsWith('cli-missing:')) return t.errors.cliMissing(message.slice(12));
  const text = known[message];
  return typeof text === 'string' ? text : message.slice(0, 160);
}
const base = (p: string) => p.split(/[\\/]/).filter(Boolean).at(-1) ?? p;
const ext = (p: string) => /\.([a-z0-9]+)$/i.exec(p)?.[1]?.toLowerCase() ?? '';
/**
 * The brief's files as output chips: one the conversation recorded as an output (#350) is that
 * chip, with its actions; any other is a chip with its name only (its path on hover).
 */
export function briefFileChips(files: string[], outputs: SessionOutput[], sessionId: string) {
  const recorded = outputs.filter((o) => o.kind === 'file');
  return files.map((f): SessionOutput => {
    const tail = (p: string) => p.replace(/^~/, '').replace(/^\.\//, '');
    const match = recorded.find(
      (o) => o.path === f || f.endsWith(tail(o.path)) || o.path.endsWith(`/${tail(f)}`),
    );
    if (match) return match;
    const name = base(f);
    return {
      id: `brief:${f}`,
      sessionId,
      kind: 'file',
      via: 'mention',
      name,
      dir: f.slice(0, Math.max(0, f.length - name.length)),
      path: f,
      ext: ext(f),
      createdAt: 0,
      source: { provider: 'claude', project: '', title: '', alias: '' },
    } as SessionOutput;
  });
}

/**
 * The session brief beta (#462) beside the conversation: a fold with the brief's goal, status,
 * decisions, next steps, what waits for the person, and the files and links it mentions; when it
 * was written and by which engine; and "지금 갱신". Drawn only while the beta is on.
 */
export function SessionBriefPanel({
  session,
  settings: value,
  stamp,
  demo,
  privacy,
  outputs = [],
  notify,
}: {
  session: Session;
  settings: SessionBriefSettings | undefined;
  stamp: string | undefined;
  demo: boolean;
  privacy: boolean;
  outputs?: SessionOutput[];
  notify: (s: string) => void;
}) {
  const settings = briefSettings(value);
  const enabled = settings.enabled && !privacy && !session.remote;
  const { view, failed, refresh } = useSessionBrief({ session, enabled, stamp, demo });
  const [open, setOpen] = useState(!settings.startCollapsed);
  useEffect(() => setOpen(!settings.startCollapsed), [settings.startCollapsed]);
  const { t } = useI18n();
  const b = t.brief;
  if (!enabled) return null;
  const running = !!view?.running;
  const brief = view?.brief ?? null;
  const shown = (s: BriefSection) => !settings.hidden.has(s);
  const meta = brief
    ? `${b.panel.updated(ago(brief.updatedAt))} · ${b.panel.engine(b.engines[brief.engine], brief.model)}`
    : '';
  return (
    <section
      className={`session-brief${open ? ' open' : ''}`}
      aria-label={b.panel.title}
      data-session-brief={session.id}
    >
      <header className="session-brief-head">
        <button
          className="session-brief-toggle"
          aria-expanded={open}
          aria-label={open ? b.panel.collapse : b.panel.expand}
          onClick={() => setOpen((o) => !o)}
        >
          <ChevronRight size={14} className="session-brief-chevron" />
          <Sparkles size={13} />
          <b>{b.panel.title}</b>
          <span className="session-brief-beta">{b.panel.beta}</span>
          {!open && brief && <span className="session-brief-peek">{brief.content.goal}</span>}
        </button>
        <button
          className="session-brief-refresh"
          onClick={() =>
            void refresh().catch(() => {
              notify(b.panel.failed);
            })
          }
          disabled={running}
          title={b.panel.refresh}
        >
          <RefreshCw size={12} className={running ? 'spin' : undefined} />
          <span>{running ? b.panel.refreshing : b.panel.refresh}</span>
        </button>
      </header>
      {open && (
        <div className="session-brief-body">
          {brief ? (
            <BriefBody view={view!} shown={shown} outputs={outputs} notify={notify} />
          ) : (
            !running && (
              <div className="session-brief-empty">
                <b>{b.panel.emptyTitle}</b>
                <p>{b.panel.emptyBody}</p>
              </div>
            )
          )}
          {(view?.error || failed) && (
            <p className="session-brief-error" role="status">
              {view?.error ? b.panel.error(errorText(view.error.message, b)) : b.panel.failed}
            </p>
          )}
          {meta && <small className="session-brief-meta">{meta}</small>}
        </div>
      )}
    </section>
  );
}

function BriefBody({
  view,
  shown,
  outputs,
  notify,
}: {
  view: BriefView;
  shown: (s: BriefSection) => boolean;
  outputs: SessionOutput[];
  notify: (s: string) => void;
}) {
  const { t } = useI18n();
  const s = t.brief.panel.sections;
  const c = view.brief!.content;
  const list = (key: 'scope' | 'decisions' | 'nextSteps' | 'openQuestions') =>
    shown(key) &&
    c[key].length > 0 && (
      <div className={`session-brief-section brief-${key}`}>
        <h4>{s[key]}</h4>
        <ul>
          {c[key].map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </div>
    );
  const files = briefFileChips(c.files, outputs, view.brief!.sessionId);
  return (
    <>
      <p className="session-brief-goal" title={s.goal}>
        {c.goal}
      </p>
      {shown('status') && c.status && (
        <div className="session-brief-section brief-status">
          <h4>{s.status}</h4>
          <p>{c.status}</p>
        </div>
      )}
      {list('openQuestions')}
      {list('nextSteps')}
      {list('decisions')}
      {list('scope')}
      {shown('references') && (files.length > 0 || c.links.length > 0) && (
        <div className="session-brief-section brief-references">
          <h4>{s.references}</h4>
          {files.length > 0 && (
            <OutputChips
              outputs={files}
              privacy={false}
              demo={false}
              notify={notify}
              inert={(o) => o.id.startsWith('brief:')}
            />
          )}
          {c.links.length > 0 && (
            <ul className="session-brief-links">
              {c.links.map((l) => (
                <li key={l}>
                  <WebLink href={l}>{l.replace(/^https?:\/\/(www\.)?/, '')}</WebLink>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </>
  );
}
