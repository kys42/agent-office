import { useRef, useState, type ReactNode } from 'react';
import {
  Activity,
  ChevronDown,
  CircleHelp,
  Gavel,
  ListChecks,
  Paperclip,
  RefreshCw,
  Sparkles,
  Square,
  SquareCheck,
  Target,
  X,
} from 'lucide-react';
import type { Session } from '../shared/types';
import {
  briefEligible,
  briefFileChips,
  briefIsEmpty,
  briefSettings,
  type BriefSection,
  type SessionBrief,
  type SessionBriefSettings,
} from '../shared/brief';
import { OUTPUT_PAGE_MAX } from '../shared/outputs';
import { useI18n } from '../lib/i18n';
import { ago } from '../lib/format';
import { api } from '../lib/api';
import { useOutputs } from '../lib/useOutputs';
import { useSessionBrief } from '../lib/useSessionBrief';
import { BRIEF_WIDTH, useBriefPanel, type BriefPlacement } from '../lib/useBriefPanel';
import { OutputChips } from './Outputs';
import { WebLink } from './WebLink';

type BriefMessages = ReturnType<typeof useI18n>['t']['brief'];
/** A brief error as the person reads it: the known reasons in words, others as the CLI said. */
function errorText(message: string, t: BriefMessages) {
  const known = t.errors as Record<string, unknown>;
  if (message.startsWith('cli-missing:')) return t.errors.cliMissing(message.slice(12));
  if (message.startsWith('exit-')) return t.errors.exited;
  const text = known[message];
  return typeof text === 'string' ? text : message.slice(0, 160);
}
/** Whether a card shows the brief panel at all: the beta on, a session briefs are kept for. */
export function briefShown(
  settings: SessionBriefSettings | undefined,
  session: Session,
  privacy: boolean,
) {
  return briefSettings(settings).enabled && !privacy && briefEligible(session);
}

/**
 * The session brief beta (#462) as its own side panel: in the big office a column beside the
 * card; the native popup expands its own window to add a column.
 * Opened and closed by the card header's button or ⌘⇧B; its width is remembered.
 */
export function BriefSide({
  session,
  settings,
  stamp,
  demo,
  privacy,
  placement,
  attachedSide,
  outputStamp = '',
  outputVisibility = '',
  notify,
}: {
  session: Session;
  settings: SessionBriefSettings | undefined;
  stamp: string | undefined;
  demo: boolean;
  privacy: boolean;
  placement: BriefPlacement;
  attachedSide?: 'left' | 'right';
  outputStamp?: string;
  outputVisibility?: string;
  notify: (s: string) => void;
}) {
  const resolved = briefSettings(settings);
  const shown = briefShown(settings, session, privacy);
  const panel = useBriefPanel(placement, placement === 'beside' && !resolved.startCollapsed, shown);
  const open = shown && panel.open;
  const { view, failed, refresh } = useSessionBrief({ session, enabled: open, stamp, demo });
  const outputs = useOutputs({
    sessionIds: [session.id],
    stamp: outputStamp,
    visibility: outputVisibility,
    demo,
    limit: OUTPUT_PAGE_MAX,
    enabled: open && !demo && !!api.outputs,
  });
  const { t } = useI18n();
  const b = t.brief;
  const drag = useRef<{ x: number; width: number } | null>(null);
  if (!open || (placement === 'drawer' && !attachedSide)) return null;
  const resizeLeft = placement === 'beside' || attachedSide === 'left';
  const running = !!view?.running;
  const brief = view?.brief ?? null;
  return (
    <aside
      className={`brief-side brief-${placement}`}
      style={placement === 'beside' ? { width: panel.width } : undefined}
      aria-label={b.panel.title}
      data-session-brief={session.id}
    >
      <div
        className="brief-resize"
        role="separator"
        aria-orientation="vertical"
        aria-label={b.panel.resize}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { x: e.screenX, width: panel.width };
        }}
        onPointerMove={(e) => {
          if (!drag.current) return;
          const dx = e.screenX - drag.current.x;
          panel.setWidth(drag.current.width + (resizeLeft ? -dx : dx));
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
        onKeyDown={(e) => {
          const step = e.key === 'ArrowLeft' ? 16 : e.key === 'ArrowRight' ? -16 : 0;
          if (!step) return;
          e.preventDefault();
          panel.setWidth(panel.width + (resizeLeft ? step : -step));
        }}
        tabIndex={0}
        aria-valuemin={BRIEF_WIDTH.min}
        aria-valuemax={BRIEF_WIDTH.max}
        aria-valuenow={panel.width}
      />
      <header className="brief-side-head">
        <Sparkles size={15} />
        <h2>{b.panel.title}</h2>
        <span className="brief-beta">{b.panel.beta}</span>
        <button
          className="icon-btn brief-refresh"
          aria-label={b.panel.refresh}
          data-tip={b.panel.refresh}
          disabled={running}
          onClick={() => void refresh()}
        >
          <RefreshCw size={14} className={running ? 'spin' : undefined} />
        </button>
        <button
          className="icon-btn"
          aria-label={b.panel.collapse}
          data-tip={`${b.panel.collapse} · ⌘⇧B`}
          onClick={panel.toggle}
        >
          <X size={15} />
        </button>
      </header>
      <div className="brief-side-body">
        {running && (
          <p className="brief-running" role="status">
            <RefreshCw size={12} className="spin" /> {b.panel.refreshing}
          </p>
        )}
        {(view?.error || failed) && (
          <p className="brief-error" role="status">
            {view?.error ? b.panel.error(errorText(view.error.message, b)) : b.panel.failed}
          </p>
        )}
        {brief && !briefIsEmpty(brief) ? (
          <BriefCards
            brief={brief}
            hidden={resolved.hidden}
            outputs={outputs.list}
            notify={notify}
          />
        ) : (
          !running && (
            <div className="brief-empty">
              <Sparkles size={22} />
              <b>{b.panel.emptyTitle}</b>
              <p>{b.panel.emptyBody}</p>
            </div>
          )
        )}
      </div>
    </aside>
  );
}

/** One collapsible card of the brief: an icon, a title (and a count), its items. */
function BriefCard({
  section,
  icon,
  title,
  count,
  tone,
  children,
}: {
  section: string;
  icon: ReactNode;
  title: string;
  count?: number;
  tone?: 'ask';
  children: ReactNode;
}) {
  const [open, setOpen] = useState(true);
  return (
    <section className={`brief-card brief-card-${section}${tone ? ` tone-${tone}` : ''}`}>
      <button className="brief-card-head" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className="brief-card-icon">{icon}</span>
        <span className="brief-card-title">{title}</span>
        {count !== undefined && <span className="brief-count">{count}</span>}
        <ChevronDown size={14} className="brief-card-chevron" />
      </button>
      {open && <div className="brief-card-body">{children}</div>}
    </section>
  );
}
/** A long line folds to two lines; a click shows all of it. */
function Clamp({ text }: { text: string }) {
  const [all, setAll] = useState(false);
  return (
    <span
      className={all ? 'brief-text' : 'brief-text clamp'}
      title={all ? undefined : text}
      onClick={() => setAll((x) => !x)}
    >
      {text}
    </span>
  );
}

/** The brief's document drawn as cards; sections the settings hide or that are empty are left out. */
export function BriefCards({
  brief,
  hidden,
  outputs,
  notify,
}: {
  brief: SessionBrief;
  hidden: Set<BriefSection>;
  outputs: Parameters<typeof briefFileChips>[1];
  notify: (s: string) => void;
}) {
  const { t } = useI18n();
  const b = t.brief;
  const s = b.panel.sections;
  const show = (k: BriefSection) => !hidden.has(k);
  const open = brief.questions.filter((q) => q.status === 'open');
  const answered = brief.questions.filter((q) => q.status === 'answered');
  const [showAnswered, setShowAnswered] = useState(false);
  const files = brief.refs.filter((r) => r.path).map((r) => r.path!);
  const links = brief.refs.filter((r) => r.url).map((r) => r.url!);
  const chips = briefFileChips(files, outputs, brief.sessionId);
  return (
    <div className="brief-cards">
      <section className="brief-goal">
        <span className="brief-eyebrow">
          <Target size={12} /> {s.goal}
        </span>
        <h3>{brief.goal || b.panel.noGoal}</h3>
        <small className="brief-meta">
          {b.panel.updated(ago(brief.updatedAt))} ·{' '}
          {b.panel.engine(b.engines[brief.engine], brief.model)}
        </small>
      </section>
      {show('status') && brief.status && (
        <BriefCard section="status" icon={<Activity size={14} />} title={s.status}>
          <p className="brief-status">
            <Clamp text={brief.status} />
          </p>
        </BriefCard>
      )}
      {show('openQuestions') && (open.length > 0 || answered.length > 0) && (
        <BriefCard
          section="questions"
          icon={<CircleHelp size={14} />}
          title={s.openQuestions}
          count={open.length}
          tone={open.length ? 'ask' : undefined}
        >
          {open.length ? (
            <ul className="brief-list">
              {open.map((q) => (
                <li key={q.id} data-brief-item={q.id}>
                  <Clamp text={q.text} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="brief-none">{b.panel.noOpenQuestions}</p>
          )}
          {answered.length > 0 && (
            <>
              <button className="brief-more" onClick={() => setShowAnswered((x) => !x)}>
                {b.panel.answered(answered.length)}
              </button>
              {showAnswered && (
                <ul className="brief-list is-answered">
                  {answered.map((q) => (
                    <li key={q.id} data-brief-item={q.id}>
                      <Clamp text={q.text} />
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </BriefCard>
      )}
      {show('nextSteps') && brief.nextSteps.length > 0 && (
        <BriefCard
          section="steps"
          icon={<ListChecks size={14} />}
          title={s.nextSteps}
          count={brief.nextSteps.filter((x) => !x.done).length}
        >
          <ul className="brief-checklist">
            {brief.nextSteps.map((step) => (
              <li key={step.id} className={step.done ? 'is-done' : ''} data-brief-item={step.id}>
                {step.done ? <SquareCheck size={14} /> : <Square size={14} />}
                <Clamp text={step.text} />
              </li>
            ))}
          </ul>
        </BriefCard>
      )}
      {show('decisions') && brief.decisions.length > 0 && (
        <BriefCard section="decisions" icon={<Gavel size={14} />} title={s.decisions}>
          <ul className="brief-list">
            {brief.decisions.map((d) => (
              <li key={d.id} data-brief-item={d.id}>
                <Clamp text={d.text} />
              </li>
            ))}
          </ul>
        </BriefCard>
      )}
      {show('scope') && brief.scope.length > 0 && (
        <BriefCard section="scope" icon={<Target size={14} />} title={s.scope}>
          <ul className="brief-chips">
            {brief.scope.map((x) => (
              <li key={x.id} title={x.text} data-brief-item={x.id}>
                {x.text}
              </li>
            ))}
          </ul>
        </BriefCard>
      )}
      {show('references') && (chips.length > 0 || links.length > 0) && (
        <BriefCard section="refs" icon={<Paperclip size={14} />} title={s.references}>
          {chips.length > 0 && (
            <OutputChips
              outputs={chips}
              privacy={false}
              demo={false}
              notify={notify}
              inert={(o) => o.id.startsWith('brief:')}
            />
          )}
          {links.length > 0 && (
            <ul className="brief-links">
              {links.map((l) => (
                <li key={l}>
                  <WebLink href={l}>{l.replace(/^https?:\/\/(www\.)?/, '')}</WebLink>
                </li>
              ))}
            </ul>
          )}
        </BriefCard>
      )}
    </div>
  );
}

/** The card header's button that opens and closes the panel (⌘⇧B). */
export function BriefToggle({
  placement,
  settings,
}: {
  placement: BriefPlacement;
  settings: SessionBriefSettings | undefined;
}) {
  const resolved = briefSettings(settings);
  const panel = useBriefPanel(placement, placement === 'beside' && !resolved.startCollapsed, false);
  const { t } = useI18n();
  const label = panel.open ? t.brief.panel.collapse : t.brief.panel.expand;
  return (
    <button
      className={`icon-btn brief-toggle${panel.open ? ' is-on' : ''}`}
      aria-label={label}
      aria-pressed={panel.open}
      data-tip={`${label} · ⌘⇧B`}
      onClick={panel.toggle}
    >
      <Sparkles size={15} />
    </button>
  );
}
