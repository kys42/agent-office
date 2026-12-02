import { useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';
import type { Preferences } from '../shared/types';
import {
  BRIEF_CONCURRENCY,
  BRIEF_DEFAULT_MODEL,
  BRIEF_ENGINES,
  BRIEF_INTERVALS,
  BRIEF_SECTIONS,
  briefSettings,
  type BriefEngine,
  type BriefUsageSummary,
  type BriefUsageTotals,
  type SessionBriefSettings,
} from '../shared/brief';
import { useI18n } from '../lib/i18n';
import { compact } from '../lib/format';
import { api } from '../lib/api';
import { Modal } from './Modal';

const MODEL_OK = /^(?:[A-Za-z0-9][\w.:@/[\]-]*)?$/;

/**
 * Settings › 기록 › 세션 브리핑 (beta, #462): the switch (with a one-time note that conversation
 * text goes to the engine's provider), the engine and its model, how often and how many at once,
 * what the panel shows, and the usage every run recorded.
 */
export function BriefSettings({
  value,
  stamp,
  demo,
  onPrefs,
}: {
  value: SessionBriefSettings | undefined;
  /** Changes when a run finishes: the usage table reads again. */
  stamp?: string;
  demo: boolean;
  onPrefs: (p: Partial<Preferences>) => Promise<boolean>;
}) {
  const { t } = useI18n();
  const s = t.brief.settings;
  const resolved = briefSettings(value);
  const current: SessionBriefSettings = { enabled: false, engine: 'claude', ...value };
  const save = (patch: Partial<SessionBriefSettings>) =>
    onPrefs({ sessionBrief: { ...current, ...patch } });
  const [asking, setAsking] = useState(false);
  // The engine the note asks about: chosen before anything is sent.
  const [consentEngine, setConsentEngine] = useState<BriefEngine>('claude');
  const engine = resolved.engine;
  const modelKey = engine === 'claude' ? 'claudeModel' : 'codexModel';
  const [model, setModel] = useState(current[modelKey] ?? BRIEF_DEFAULT_MODEL[engine]);
  useEffect(
    () => setModel(current[modelKey] ?? BRIEF_DEFAULT_MODEL[engine]),
    // Again when the engine or a saved model changes (another window may have changed it).
    [engine, value?.claudeModel, value?.codexModel],
  );
  const modelOk = MODEL_OK.test(model.trim());
  const toggle = () => {
    if (resolved.enabled) return void save({ enabled: false });
    if (!resolved.noticeSeen) {
      setConsentEngine(resolved.engine);
      return setAsking(true);
    }
    void save({ enabled: true });
  };
  return (
    <section className="settings-section brief-settings" data-guide-section="brief" tabIndex={-1}>
      <h2>{s.title}</h2>
      <p>{s.body}</p>
      <div className="setting-row" data-setting="session-brief">
        <Sparkles size={18} />
        <div>
          <b>{s.toggle}</b>
          <p>{s.toggleHint}</p>
        </div>
        <button
          className={`toggle ${resolved.enabled ? 'on' : ''}`}
          role="switch"
          aria-checked={resolved.enabled}
          aria-label={s.toggle}
          onClick={toggle}
        >
          <span />
        </button>
      </div>
      {resolved.enabled && (
        <>
          <div className="setting-row brief-row">
            <div>
              <b>{s.engine}</b>
              <p>{s.engineHint}</p>
            </div>
            <select
              aria-label={s.engine}
              value={engine}
              onChange={(e) => void save({ engine: e.target.value as BriefEngine })}
            >
              {BRIEF_ENGINES.map((e) => (
                <option key={e} value={e}>
                  {t.brief.engines[e]}
                </option>
              ))}
            </select>
          </div>
          <div className="setting-row brief-row">
            <div>
              <b>{s.model}</b>
              <p>{modelOk ? s.modelHint(BRIEF_DEFAULT_MODEL[engine]) : s.modelInvalid}</p>
            </div>
            <input
              className="brief-model"
              aria-label={s.model}
              aria-invalid={!modelOk}
              value={model}
              maxLength={80}
              spellCheck={false}
              placeholder={BRIEF_DEFAULT_MODEL[engine] || 'default'}
              onChange={(e) => setModel(e.target.value)}
              onBlur={() => {
                const next = model.trim();
                if (modelOk && next !== (current[modelKey] ?? BRIEF_DEFAULT_MODEL[engine]))
                  void save({ [modelKey]: next });
              }}
              onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
            />
          </div>
          <div className="setting-row brief-row">
            <div>
              <b>{s.interval}</b>
            </div>
            <select
              aria-label={s.interval}
              value={resolved.minIntervalMs / 60_000}
              onChange={(e) => void save({ minIntervalMinutes: Number(e.target.value) })}
            >
              {BRIEF_INTERVALS.map((n) => (
                <option key={n} value={n}>
                  {s.minutes(n)}
                </option>
              ))}
            </select>
          </div>
          <div className="setting-row brief-row">
            <div>
              <b>{s.concurrency}</b>
            </div>
            <select
              aria-label={s.concurrency}
              value={resolved.concurrency}
              onChange={(e) => void save({ concurrency: Number(e.target.value) })}
            >
              {BRIEF_CONCURRENCY.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </div>
          <fieldset className="brief-display">
            <legend>{s.display}</legend>
            {BRIEF_SECTIONS.map((key) => (
              <label key={key}>
                <input
                  type="checkbox"
                  checked={!resolved.hidden.has(key)}
                  onChange={(e) =>
                    void save({
                      hidden: e.target.checked
                        ? [...resolved.hidden].filter((x) => x !== key)
                        : [...resolved.hidden, key],
                    })
                  }
                />
                {t.brief.panel.sections[key]}
              </label>
            ))}
            <label>
              <input
                type="checkbox"
                checked={resolved.startCollapsed}
                onChange={(e) => void save({ startCollapsed: e.target.checked })}
              />
              {s.startCollapsed}
            </label>
          </fieldset>
          {!demo && <BriefUsage stamp={stamp} />}
        </>
      )}
      {asking && (
        <Modal title={s.noticeTitle} onClose={() => setAsking(false)}>
          <div className="brief-notice">
            <label className="brief-notice-engine">
              <span>{s.engine}</span>
              <select
                aria-label={s.engine}
                value={consentEngine}
                onChange={(e) => setConsentEngine(e.target.value as BriefEngine)}
              >
                {BRIEF_ENGINES.map((e) => (
                  <option key={e} value={e}>
                    {t.brief.engines[e]}
                  </option>
                ))}
              </select>
            </label>
            <p>{s.noticeBody(t.brief.engines[consentEngine])}</p>
            <div className="empty-actions">
              <button className="button subtle" onClick={() => setAsking(false)}>
                {s.noticeCancel}
              </button>
              <button
                className="button primary"
                onClick={() => {
                  setAsking(false);
                  void save({ enabled: true, noticeSeen: true, engine: consentEngine });
                }}
              >
                {s.noticeAccept}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </section>
  );
}

/** Today, the last 7 days and all time, from the runs' own reports (read while shown). */
function BriefUsage({ stamp }: { stamp?: string }) {
  const { t } = useI18n();
  const s = t.brief.settings;
  const [usage, setUsage] = useState<BriefUsageSummary | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!api.briefUsage) return;
    let live = true;
    api
      .briefUsage()
      .then((u) => {
        if (!live) return;
        setUsage(u);
        setFailed(false);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [stamp]);
  const row = (label: string, u: BriefUsageTotals) => (
    <tr key={label}>
      <th scope="row">{label}</th>
      <td>{s.runs(u.runs, u.failed)}</td>
      <td>{s.tokens(compact(u.inputTokens), compact(u.outputTokens))}</td>
      <td>
        {u.costUsd === null ? s.noCost : s.cost(u.costUsd.toFixed(u.costUsd < 1 ? 4 : 2))}
        {u.costUsd !== null && u.uncosted > 0 && <small> {s.partialCost(u.uncosted)}</small>}
      </td>
    </tr>
  );
  return (
    <div className="brief-usage">
      <b>{s.usage}</b>
      <p>{s.usageHint}</p>
      {failed ? (
        <p className="inline-error">{s.usageError}</p>
      ) : (
        usage && (
          <table>
            <tbody>
              {row(s.today, usage.today)}
              {row(s.week, usage.week)}
              {row(s.all, usage.all)}
              {BRIEF_ENGINES.map((e) => row(t.brief.engines[e], usage.byEngine[e]))}
            </tbody>
          </table>
        )
      )}
    </div>
  );
}
