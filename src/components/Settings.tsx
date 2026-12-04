import { Modal } from './Modal';
import { durationLabel, officeSchedule } from '../shared/lifecycle';
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { ModePreview, usePreviewOffice } from './ModePreview';
import { TRIAGE_LABELS } from '../shared/triage';
import { PetCustomizer } from './PetCustomizer';
import { DeskCustomizer, DeskPreview, type DeskZone } from './DeskCustomizer';
import { DESK_CHAIRS, DESK_ITEMS, DESK_MONITORS, DESK_TOPS, deskLook } from '../shared/desks';
import { zoneLabel } from '../shared/zones';
import { MobileSettings } from './MobileSettings';
import { FederationSettings } from './FederationSettings';
import { AppHealth } from './AppHealth';
import { BriefSettings } from './BriefSettings';
import { BuiltinTerminals } from './BuiltinTerminals';
import { BUILTIN_SLEEP_MINUTES, builtinSleepMinutes } from '../shared/term-list';
import { daemonUpdateMode } from '../shared/term-daemon';
import { petLook, PET_CHARACTERS, PET_ACCESSORIES } from '../shared/pets';
import {
  ShieldCheck,
  RotateCw,
  RefreshCcw,
  Check,
  Eye,
  Pause,
  Sparkles,
  LayoutGrid,
  Terminal,
  SquareTerminal,
  AppWindow,
  Moon,
  ALargeSmall,
  Languages,
  X,
  Pencil,
  MessageCircleQuestion,
  ShieldOff,
  ShieldQuestion,
  SlidersHorizontal,
  Palette,
  Building2,
  Plug,
  Database,
  Bell,
  BellRing,
  Volume2,
  BookOpenCheck,
  Timer,
  Tag,
  CircleDot,
  PanelBottom,
  MoveHorizontal,
  Columns3,
  Users,
  Layers,
  Clock,
  Type,
  CaseSensitive,
  ChevronRight,
  Files,
  Flame,
  GitBranch,
  Hand,
  Hash,
  IdCard,
  Lightbulb,
  ListFilter,
  MessageSquareOff,
  WandSparkles,
  type LucideIcon,
  Pin,
  PictureInPicture2,
  PackageOpen,
  FileText,
  Download,
} from 'lucide-react';
import type {
  AnswerSettings,
  Preferences,
  Snapshot,
  Provider,
  ViewMode,
  ViewSettings,
} from '../shared/types';
import { PROVIDER_IDS, PROVIDERS } from '../shared/types';
import { GLASS_MAX, GLASS_STEP, glassLevel } from '../shared/glass';
import { Sprite } from './Sprite';
import { shortPath, ago } from '../lib/format';
import { ZONE_MATCH_LABELS, isCustomZone, ruleZoneKey } from '../shared/zones';
import { projectKey } from '../shared/office';
import { LOCALES, type LocalePreference } from '../shared/i18n';
import { useI18n } from '../lib/i18n';
import { isMac, isWindows } from '../lib/platform';
import { setTermFontSize, useTermFontSize } from '../lib/termFont';
import { setTermTheme, useActiveTermTheme, useTermTheme } from '../lib/termTheme';
import {
  TERM_PALETTES,
  TERM_THEME_CHOICES,
  termThemeChoice,
  type TermThemeChoice,
} from '../shared/term-theme';
import { TERM_FONT } from '../shared/term-keys';
import { TERM_PREVIEW_MODES } from '../shared/term-list';
import { api, isDesktop } from '../lib/api';
import { QuickSwitchSettings } from './QuickSwitchSettings';
import { notifyPreferences } from '../shared/notify-plan';
import { cardReadSettings } from '../shared/card-reads';
import {
  DOCK_PILL_CHOICES,
  HELPER_RETAIN_CHOICES,
  HELPER_STACK_CHOICES,
  PET_NAME_CHOICES,
  PET_TALLY_GROUPS,
  READ_DWELL_CHOICES,
  mergeViews,
  resolveViews,
  viewPrefs,
} from '../shared/view-prefs';
import { READING_FONT_CHOICES, TEXT_SIZE_CHOICES, textPrefs } from '../shared/text-prefs';
import { ACCENT_CHOICES, ACCENT_PALETTES, accentColor } from '../shared/accent';
import {
  SETTINGS_CATEGORIES,
  settingsAnchor,
  settingsCategory,
  type SettingsCategory,
  type SettingsSection,
} from '../shared/settings';
export type { SettingsSection } from '../shared/settings';
const CATEGORY_KEY = 'agent-office:settings-category';
function lastPageCategory(): SettingsCategory {
  try {
    const saved = sessionStorage.getItem(CATEGORY_KEY);
    return (SETTINGS_CATEGORIES as readonly string[]).includes(saved ?? '')
      ? (saved as SettingsCategory)
      : 'general';
  } catch {
    return 'general';
  }
}
const CATEGORY_ICONS: Record<SettingsCategory, LucideIcon> = {
  general: SlidersHorizontal,
  terminal: SquareTerminal,
  appearance: Palette,
  office: Building2,
  spaces: LayoutGrid,
  connections: Plug,
  records: Database,
};
function Toggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: () => void;
  label: string;
}) {
  return (
    <button
      className={`toggle ${checked ? 'on' : ''}`}
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={onChange}
    >
      <span />
    </button>
  );
}
/** A switch row: icon, what it is and a line about it, the switch. */
function SwitchRow({
  icon: Icon,
  label,
  hint,
  checked,
  onChange,
}: {
  icon: LucideIcon;
  label: string;
  hint: string;
  checked: boolean;
  onChange: () => void;
}) {
  return (
    <div className="setting-row">
      <Icon size={18} />
      <div>
        <b>{label}</b>
        <p>{hint}</p>
      </div>
      <Toggle checked={checked} label={label} onChange={onChange} />
    </div>
  );
}
/**
 * One screen's card in 'What each screen shows' (#324): a clean first look — its line, the live
 * preview and the main choices — and the finer ones folded under a native 'More'.
 */
function ViewCard({
  mode,
  anchor,
  title,
  hint,
  more,
  preview,
  children,
  details,
}: {
  mode: ViewMode;
  /** A deep-link target kept from an older section (`data-guide-section`). */
  anchor?: SettingsSection;
  title: string;
  hint: string;
  more: string;
  preview: ReactNode;
  children: ReactNode;
  details: ReactNode;
}) {
  return (
    <article
      className="view-card"
      data-view-mode={mode}
      data-guide-section={anchor}
      tabIndex={anchor ? -1 : undefined}
      aria-label={title}
    >
      <header>
        <h3>{title}</h3>
        <p>{hint}</p>
      </header>
      {preview}
      {children}
      <details className="view-card-more">
        <summary aria-label={`${title} · ${more}`}>
          <ChevronRight size={14} />
          {more}
        </summary>
        {details}
      </details>
    </article>
  );
}
/**
 * One settings surface, two frames: the big office's page (category list on the left) and the
 * settings window (tabs on top). Every control and deep link is the same in both.
 */
export function Settings({
  demo = false,
  layout = 'page',
  snapshot,
  onPrefs,
  onRefresh,
  notify,
  terminalSend,
  onTerminalSend,
  answers,
  onAnswers,
  focusSection,
  onSectionFocused,
}: {
  demo?: boolean;
  layout?: 'page' | 'popup';
  snapshot: Snapshot;
  onPrefs: (p: Partial<Preferences>) => Promise<boolean>;
  onRefresh: () => void;
  notify: (s: string) => void;
  /** Desktop only; undefined hides the setting (web preview, demo). */
  terminalSend?: boolean;
  onTerminalSend?: () => void;
  /** Desktop only; undefined hides the answering settings (web preview, demo). */
  answers?: AnswerSettings;
  onAnswers?: (key: keyof AnswerSettings) => void;
  focusSection?: { section: SettingsSection; at: number };
  onSectionFocused?: () => void;
}) {
  const { t } = useI18n();
  const s = t.settings;
  const p = snapshot.preferences;
  const termFont = useTermFontSize();
  const termThemeNow = useTermTheme();
  const view = viewPrefs(p);
  const text = textPrefs(p);
  const accent = accentColor(p);
  const read = cardReadSettings(p);
  const dwell = read.dwellMs / 1000;
  const retainMinutes = Math.round(view.helperUnfinishedMs / 60_000);
  /** A reset stamp every window hears (the dock and the big office are other renderers). */
  const stampReset = async (
    key: 'dockPillResetAt' | 'panelWidthsResetAt',
    done: string,
  ): Promise<void> => {
    if (await onPrefs({ [key]: Date.now() })) notify(done);
  };
  const [manualRelease, setManualRelease] = useState<{ version: string; url: string } | null>(null);
  const [checkingRelease, setCheckingRelease] = useState(false);
  const [customizing, setCustomizing] = useState<Provider | null>(null);
  const [decorating, setDecorating] = useState(false);
  // #324: screen choices saved but not back yet, so quick clicks build on each other (a second
  // click before the first comes back must not undo it).
  const [viewsDraft, setViewsDraft] = useState<ViewSettings | undefined>();
  useEffect(() => setViewsDraft(undefined), [snapshot.preferences.views]);
  const [category, setCategory] = useState<SettingsCategory>(() =>
    focusSection
      ? settingsCategory(focusSection.section)
      : layout === 'page'
        ? lastPageCategory()
        : 'general',
  );
  // One office for all four previews, built only while the Look tab is shown.
  const previewOffice = usePreviewOffice(snapshot, category === 'appearance');
  // The page comes back to the category last open in this session.
  useEffect(() => {
    if (layout !== 'page') return;
    try {
      sessionStorage.setItem(CATEGORY_KEY, category);
    } catch {
      /* storage blocked: start at the first category next time */
    }
  }, [layout, category]);
  // A deep link first switches category, then scrolls once that category is drawn.
  const [pending, setPending] = useState<SettingsSection | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const ids = useId();
  useEffect(() => {
    if (!focusSection) return;
    setCategory(settingsCategory(focusSection.section));
    setPending(focusSection.section);
    onSectionFocused?.();
  }, [focusSection, onSectionFocused]);
  useEffect(() => {
    if (!pending) return;
    // A desktop-only section missing or empty here (web preview) falls back to its category's top.
    const found = panel.current?.querySelector<HTMLElement>(
      `.settings-category[data-category="${category}"] [data-guide-section="${settingsAnchor(pending)}"]`,
    );
    const section = found && found.offsetHeight > 0 ? found : panel.current;
    section?.scrollIntoView({ block: 'start' });
    section?.focus({ preventScroll: true });
    setPending(null);
  }, [pending, category]);
  const choose = (next: SettingsCategory) => {
    setCategory(next);
    panel.current?.scrollIntoView({ block: 'nearest' });
  };
  // 터미널 is the desktop app's (the web preview has no terminal to set up): its tab is left out
  // there, though a deep link still opens its note.
  const categories = SETTINGS_CATEGORIES.filter(
    (c) => c !== 'terminal' || terminalSend !== undefined,
  );
  const onTabKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    // The page's list is vertical (Up/Down), the window's tabs horizontal (Left/Right).
    const step = (
      layout === 'page'
        ? { ArrowDown: 1, ArrowUp: -1 }
        : ({ ArrowRight: 1, ArrowLeft: -1 } as Record<string, number>)
    )[e.key];
    const edge = e.key === 'Home' ? 0 : e.key === 'End' ? categories.length - 1 : null;
    if (step === undefined && edge === null) return;
    e.preventDefault();
    const at = categories.indexOf(category);
    const next = categories[edge ?? (at + step! + categories.length) % categories.length];
    choose(next);
    root.current?.querySelector<HTMLElement>(`#${CSS.escape(`${ids}-tab-${next}`)}`)?.focus();
  };
  const projects = [
    ...new Set([...snapshot.sessions.map((s) => s.project), ...p.excludedProjects]),
  ].sort();
  const zoneRules = p.zoneRules ?? [];
  const zones = [...new Set(zoneRules.map(ruleZoneKey))].sort(
    (a, b) => Number(isCustomZone(b)) - Number(isCustomZone(a)) || a.localeCompare(b),
  );
  // Project zones with desks in the office, for a project's own desk look — and any project
  // already dressed, even with nobody in it now, so its look can still be changed or reset.
  const deskZones: DeskZone[] = [
    ...new Map([
      ...Object.keys(p.deskAppearance?.projects ?? {}).map(
        (key) => [key, { key, name: key }] as const,
      ),
      ...snapshot.sessions
        .filter((s) => s.zone === 'office' && !s.attachedTo && !s.remote)
        .map((s) => [projectKey(s), { key: projectKey(s), name: zoneLabel(s) }] as const),
    ]).values(),
  ].sort((a, b) => a.name.localeCompare(b.name));
  const desk = deskLook(p.deskAppearance);
  const members = (key: string) =>
    snapshot.sessions.filter(
      (s) => s.area && projectKey(s) === key && s.zone === 'office' && !s.attachedTo,
    ).length;
  const general = (
    <>
      <section className="settings-section" data-guide-section="language" tabIndex={-1}>
        <div className="setting-row">
          <Languages size={18} />
          <div>
            <b>{s.language.title}</b>
            <p>{s.language.hint}</p>
          </div>
          <select
            aria-label={s.language.title}
            value={p.locale ?? 'auto'}
            onChange={(e) => onPrefs({ locale: e.target.value as LocalePreference })}
          >
            <option value="auto">{t.common.language.auto}</option>
            {(Object.keys(LOCALES) as (keyof typeof LOCALES)[]).map((locale) => (
              <option key={locale} value={locale}>
                {LOCALES[locale].label}
              </option>
            ))}
          </select>
        </div>
      </section>
      <section className="settings-section" data-guide-section="privacy" tabIndex={-1}>
        <h2>{s.rhythm.title}</h2>
        <div className="setting-row">
          <Pause size={18} />
          <div>
            <b>{s.rhythm.pause}</b>
            <p>{s.rhythm.pauseHint}</p>
          </div>
          <Toggle
            checked={p.paused}
            label={s.rhythm.pauseAria}
            onChange={() => onPrefs({ paused: !p.paused })}
          />
        </div>
        <div className="setting-row">
          <Eye size={18} />
          <div>
            <b>{s.rhythm.privacy}</b>
            <p>{s.rhythm.privacyHint}</p>
          </div>
          <Toggle
            checked={p.privacy}
            label={s.rhythm.privacyAria}
            onChange={() => onPrefs({ privacy: !p.privacy })}
          />
        </div>
      </section>
      <section className="settings-section" data-guide-section="reading" tabIndex={-1}>
        <h2>{s.reading.title}</h2>
        <div className="setting-row">
          <BookOpenCheck size={18} />
          <div>
            <b>{s.reading.readOnOpen}</b>
            <p>{s.reading.readOnOpenHint}</p>
          </div>
          <Toggle
            checked={read.enabled}
            label={s.reading.readOnOpen}
            onChange={() => onPrefs({ readOnOpen: !read.enabled })}
          />
        </div>
        <div className="setting-row">
          <Timer size={18} />
          <div>
            <b>{s.reading.dwell}</b>
            {read.enabled && dwell === 0 && <p>{s.reading.nowHint}</p>}
          </div>
          <select
            aria-label={s.reading.dwellAria}
            disabled={!read.enabled}
            value={dwell}
            onChange={(e) => onPrefs({ readDwellSeconds: Number(e.target.value) })}
          >
            {[...new Set([...READ_DWELL_CHOICES, dwell])]
              .sort((a, b) => a - b)
              .map((n) => (
                <option key={n} value={n}>
                  {n === 0 ? s.reading.now : s.reading.seconds(n)}
                </option>
              ))}
          </select>
        </div>
        {/* Desktop: popup cards are the app's windows. */}
        {isDesktop && (
          <div className="setting-row">
            <Pin size={18} />
            <div>
              <b>{s.reading.restorePinned}</b>
              <p>{s.reading.restorePinnedHint}</p>
            </div>
            <Toggle
              checked={snapshot.preferences?.restorePinnedCards !== false}
              label={s.reading.restorePinned}
              onChange={() =>
                onPrefs({
                  restorePinnedCards: snapshot.preferences?.restorePinnedCards === false,
                })
              }
            />
          </div>
        )}
        {/* Desktop: the dock's quick switch shortcut (#466). */}
        {isDesktop && <QuickSwitchSettings prefs={snapshot.preferences} onPrefs={onPrefs} />}
      </section>
      {isDesktop && !demo && (
        <section className="settings-section" data-guide-section="notifications" tabIndex={-1}>
          <h2>{s.notifications.title}</h2>
          {(
            [
              ['finals', BellRing],
              ['calls', Bell],
              ['sound', Volume2],
            ] as const
          ).map(([key, Icon]) => {
            const want = notifyPreferences(p);
            return (
              <div className="setting-row" key={key}>
                <Icon size={18} />
                <div>
                  <b>{s.notifications[key]}</b>
                  <p>{s.notifications[`${key}Hint`]}</p>
                </div>
                <Toggle
                  checked={want[key]}
                  label={s.notifications[key]}
                  onChange={() => onPrefs({ notifications: { ...want, [key]: !want[key] } })}
                />
              </div>
            );
          })}
          <p className="notify-history-note">{s.notifications.historyNote}</p>
        </section>
      )}
      {/* Desktop: the installed app's launch-time release check (#369). Off: no request. */}
      {isDesktop && !demo && (
        <section className="settings-section" data-guide-section="updates" tabIndex={-1}>
          <h2>{s.updates.title}</h2>
          {manualRelease && (
            <Modal
              title={t.app.releaseNotice.available(manualRelease.version)}
              onClose={() => setManualRelease(null)}
            >
              <button className="button" onClick={() => void api.openLink?.(manualRelease.url)}>
                {t.app.releaseNotice.view}
              </button>
            </Modal>
          )}
          <button
            className="button"
            disabled={checkingRelease}
            onClick={async () => {
              setCheckingRelease(true);
              try {
                const next = await api.startupRelease?.(true);
                if (next) setManualRelease(next);
                else notify(s.updates.current);
              } catch {
                notify(s.updates.failed);
              } finally {
                setCheckingRelease(false);
              }
            }}
          >
            {s.updates.check}
          </button>
          <div className="setting-row">
            <Download size={18} />
            <div>
              <b>{s.updates.startupCheck}</b>
              <p>{s.updates.startupCheckHint}</p>
            </div>
            <Toggle
              checked={p.startupUpdateCheck !== false}
              label={s.updates.startupCheck}
              onChange={() => onPrefs({ startupUpdateCheck: p.startupUpdateCheck === false })}
            />
          </div>
        </section>
      )}
      {((terminalSend !== undefined && onTerminalSend) || (answers && onAnswers)) && (
        <section className="settings-section" data-guide-section="answers" tabIndex={-1}>
          <h2>{s.terminalTitle}</h2>
          {terminalSend !== undefined && onTerminalSend && (
            <div className="setting-row">
              <Terminal size={18} />
              <div>
                <b>{s.rhythm.terminal}</b>
                <p>{s.rhythm.terminalHint}</p>
              </div>
              <Toggle checked={terminalSend} label={s.rhythm.terminal} onChange={onTerminalSend} />
            </div>
          )}
          {isMac && terminalSend && (
            <div className="setting-row">
              <Terminal size={18} />
              <div>
                <b>{s.agyReplyBeta}</b>
                <p>{s.agyReplyHint}</p>
              </div>
              <Toggle
                checked={p.antigravityReplyBeta === true}
                label={s.agyReplyBeta}
                onChange={() => onPrefs({ antigravityReplyBeta: p.antigravityReplyBeta !== true })}
              />
            </div>
          )}
          {terminalSend !== undefined && (
            <div className="setting-row">
              <ShieldOff size={18} />
              <div>
                <b>{s.tmuxSkip}</b>
                <p>{s.tmuxSkipHint}</p>
              </div>
              <Toggle
                checked={snapshot.preferences?.tmuxSkipPermissions === true}
                label={s.tmuxSkip}
                onChange={() =>
                  onPrefs({ tmuxSkipPermissions: !snapshot.preferences?.tmuxSkipPermissions })
                }
              />
            </div>
          )}
          {answers &&
            onAnswers &&
            (['questions', 'permissions'] as const).map((key) => (
              <div className="setting-row" key={key}>
                {key === 'questions' ? (
                  <MessageCircleQuestion size={18} />
                ) : (
                  <ShieldQuestion size={18} />
                )}
                <div>
                  <b>{t.prompts.settings[key]}</b>
                  <p>
                    {key === 'questions'
                      ? t.prompts.settings.questionsHint
                      : t.prompts.settings.permissionsHint}
                  </p>
                </div>
                <Toggle
                  checked={answers[key] === 'on'}
                  label={t.prompts.settings[key]}
                  onChange={() => onAnswers(key)}
                />
              </div>
            ))}
        </section>
      )}
      <section className="local-promise">
        <ShieldCheck size={25} />
        <div>
          <h3>{s.local.title}</h3>
          <p>{s.local.body}</p>
        </div>
      </section>
    </>
  );
  // Settings › 터미널: the built-in terminal, its options, sleeping idle sessions and the
  // sessions running (desktop on macOS and Linux).
  const hasBuiltin = terminalSend !== undefined && !isWindows;
  const terminal = (
    <>
      {hasBuiltin && (
        <section className="settings-section" data-guide-section="builtin" tabIndex={-1}>
          <h2>{s.builtinTitle}</h2>
          {terminalSend !== undefined && !isWindows && (
            <div className="setting-row" data-setting="builtin-terminal">
              <SquareTerminal size={18} />
              <div>
                <b>{s.builtinTerminal}</b>
                <p>{s.builtinTerminalHint}</p>
              </div>
              <Toggle
                checked={snapshot.preferences?.builtinTerminal === true}
                label={s.builtinTerminal}
                onChange={() =>
                  onPrefs({ builtinTerminal: !snapshot.preferences?.builtinTerminal })
                }
              />
            </div>
          )}
          {terminalSend !== undefined &&
            !isWindows &&
            snapshot.preferences?.builtinTerminal === true && (
              <div className="setting-row" data-setting="builtin-terminal-window">
                <AppWindow size={18} />
                <div>
                  <b>{s.builtinTerminalWindow}</b>
                  <p>{s.builtinTerminalWindowHint}</p>
                </div>
                <Toggle
                  checked={snapshot.preferences?.builtinTerminalWindow !== false}
                  label={s.builtinTerminalWindow}
                  onChange={() =>
                    onPrefs({
                      builtinTerminalWindow: snapshot.preferences?.builtinTerminalWindow === false,
                    })
                  }
                />
              </div>
            )}
          {terminalSend !== undefined &&
            !isWindows &&
            snapshot.preferences?.builtinTerminal === true && (
              <div className="setting-row" data-setting="builtin-terminal-open-in">
                <SquareTerminal size={18} />
                <div>
                  <b>{s.builtinOpenIn}</b>
                  <p>{s.builtinOpenInHint}</p>
                </div>
                <select
                  aria-label={s.builtinOpenIn}
                  value={snapshot.preferences?.builtinTerminalOpenIn ?? 'manager'}
                  onChange={(e) =>
                    onPrefs({
                      builtinTerminalOpenIn: e.target.value === 'window' ? 'window' : 'manager',
                    })
                  }
                >
                  <option value="manager">{s.builtinOpenInManager}</option>
                  <option value="window">{s.builtinOpenInWindow}</option>
                </select>
              </div>
            )}
          {terminalSend !== undefined &&
            !isWindows &&
            snapshot.preferences?.builtinTerminal === true && (
              <div className="setting-row" data-setting="builtin-terminal-preview">
                <SquareTerminal size={18} />
                <div>
                  <b>{s.builtinPreview}</b>
                  <p>{s.builtinPreviewHint}</p>
                </div>
                <select
                  aria-label={s.builtinPreview}
                  value={snapshot.preferences?.builtinTerminalPreview ?? 'message'}
                  onChange={(e) =>
                    onPrefs({
                      builtinTerminalPreview: TERM_PREVIEW_MODES.find((m) => m === e.target.value),
                    })
                  }
                >
                  <option value="message">{s.builtinPreviewMessage}</option>
                  <option value="screen">{s.builtinPreviewScreen}</option>
                  <option value="off">{s.builtinPreviewOff}</option>
                </select>
              </div>
            )}
          {terminalSend !== undefined &&
            !isWindows &&
            snapshot.preferences?.builtinTerminal === true && (
              <div className="setting-row" data-setting="builtin-terminal-sleep">
                <Moon size={18} />
                <div>
                  <b>{s.builtinSleep}</b>
                  <p>{s.builtinSleepHint}</p>
                </div>
                <Toggle
                  checked={snapshot.preferences?.builtinTerminalSleep === true}
                  label={s.builtinSleep}
                  onChange={() =>
                    onPrefs({ builtinTerminalSleep: !snapshot.preferences?.builtinTerminalSleep })
                  }
                />
              </div>
            )}
          {terminalSend !== undefined &&
            !isWindows &&
            snapshot.preferences?.builtinTerminal === true &&
            snapshot.preferences?.builtinTerminalSleep === true && (
              <div className="setting-row" data-setting="builtin-terminal-sleep-minutes">
                <Timer size={18} />
                <div>
                  <b>{s.builtinSleepMinutes}</b>
                  <p>{s.builtinSleepMinutesHint}</p>
                </div>
                <select
                  aria-label={s.builtinSleepMinutes}
                  value={builtinSleepMinutes(snapshot.preferences?.builtinTerminalSleepMinutes)}
                  onChange={(e) =>
                    onPrefs({
                      builtinTerminalSleepMinutes: builtinSleepMinutes(Number(e.target.value)),
                    })
                  }
                >
                  {BUILTIN_SLEEP_MINUTES.map((minutes) => (
                    <option key={minutes} value={minutes}>
                      {s.builtinSleepAfter(minutes)}
                    </option>
                  ))}
                </select>
              </div>
            )}
          {terminalSend !== undefined &&
            !isWindows &&
            snapshot.preferences?.builtinTerminal === true && (
              <div className="setting-row" data-setting="builtin-terminal-daemon-update">
                <RefreshCcw size={18} />
                <div>
                  <b>{t.termDaemon.mode}</b>
                  <p>{t.termDaemon.modeHint}</p>
                </div>
                <select
                  aria-label={t.termDaemon.mode}
                  value={daemonUpdateMode(snapshot.preferences?.builtinTerminalDaemonUpdate)}
                  onChange={(e) =>
                    onPrefs({ builtinTerminalDaemonUpdate: daemonUpdateMode(e.target.value) })
                  }
                >
                  <option value="auto">{t.termDaemon.modeAuto}</option>
                  <option value="ask">{t.termDaemon.modeAsk}</option>
                </select>
              </div>
            )}
          {terminalSend !== undefined && !isWindows && (
            <div className="setting-row" data-setting="term-font-size">
              <ALargeSmall size={18} />
              <div>
                <b>{s.termFontSize}</b>
                <p>{s.termFontSizeHint}</p>
              </div>
              <select
                aria-label={s.termFontSize}
                value={termFont}
                onChange={(e) => setTermFontSize(Number(e.target.value))}
              >
                {Array.from(
                  { length: TERM_FONT.max - TERM_FONT.min + 1 },
                  (_, i) => TERM_FONT.min + i,
                ).map((px) => (
                  <option key={px} value={px}>
                    {px}px
                  </option>
                ))}
              </select>
            </div>
          )}
          {terminalSend !== undefined && !isWindows && (
            <div className="setting-row term-theme-row" data-setting="term-theme">
              <Palette size={18} />
              <div>
                <b>{s.termTheme}</b>
                <p>{s.termThemeHint}</p>
              </div>
              <div className="term-theme-pick">
                <TermThemeSwatch choice={termThemeNow} label={s.termThemePreview} />
                <select
                  aria-label={s.termTheme}
                  value={termThemeNow}
                  onChange={(e) => setTermTheme(termThemeChoice(e.target.value))}
                >
                  {TERM_THEME_CHOICES.map((choice) => (
                    <option key={choice} value={choice}>
                      {s.termThemes[choice]}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}
          {terminalSend !== undefined && !isWindows && (
            <BuiltinTerminals
              enabled={snapshot.preferences?.builtinTerminal === true}
              privacy={!!snapshot.preferences?.privacy}
              sleepOn={
                snapshot.preferences?.builtinTerminal === true &&
                snapshot.preferences?.builtinTerminalSleep === true
              }
            />
          )}
        </section>
      )}
      {!hasBuiltin && (
        <section className="settings-section">
          <p>
            {isWindows && terminalSend !== undefined ? s.builtinUnsupported : s.terminalDesktopOnly}
          </p>
        </section>
      )}
    </>
  );
  // #324: what each screen shows. Each card: a line, the live preview, the main choices, and
  // the rest under 'More'. The dock's cards are the desktop app's (a browser has no dock).
  const shows = viewsDraft ? resolveViews(viewsDraft) : view.views;
  const v = s.views;
  const setView = <M extends ViewMode>(mode: M, patch: NonNullable<ViewSettings[M]>) => {
    const next = mergeViews(viewsDraft ?? snapshot.preferences.views, { [mode]: patch });
    setViewsDraft(next);
    void onPrefs({ views: { [mode]: next[mode] } });
  };
  const deskSwitch = (
    mode: 'dock' | 'office',
    key: 'branch' | 'papers' | 'beacon' | 'focus',
    icon: LucideIcon,
  ) => (
    <SwitchRow
      icon={icon}
      label={v.desk[key]}
      hint={v.desk[`${key}Hint`]}
      checked={shows[mode][key]}
      onChange={() => setView(mode, { [key]: !shows[mode][key] })}
    />
  );
  const preview = (mode: ViewMode) =>
    previewOffice && <ModePreview mode={mode} office={previewOffice} demo={demo} />;
  const viewsSection = (
    <section className="settings-section" data-guide-section="views" tabIndex={-1}>
      <h2>{v.title}</h2>
      <p>{v.hint}</p>
      <div className="view-cards">
        {isDesktop && (
          <ViewCard
            mode="pet"
            title={v.modes.pet.title}
            hint={v.modes.pet.hint}
            more={v.more}
            preview={preview('pet')}
            details={
              <>
                <div className="setting-row text-choice-row">
                  <ListFilter size={18} />
                  <div>
                    <b>{v.pet.groups}</b>
                    <p>{v.pet.groupsHint}</p>
                  </div>
                  <div className="segmented view-groups" role="group" aria-label={v.pet.groups}>
                    {PET_TALLY_GROUPS.map((group) => {
                      const counted = shows.pet.tallyGroups.includes(group);
                      return (
                        <button
                          type="button"
                          key={group}
                          aria-pressed={counted}
                          // The pill counts at least one group: the last one stays on.
                          // Shared by every numbers pill: off only when none of them counts.
                          disabled={
                            !(shows.pet.tally || shows.dock.tally || shows.tiny.tally) ||
                            (counted && shows.pet.tallyGroups.length === 1)
                          }
                          onClick={() =>
                            setView('pet', {
                              tallyGroups: counted
                                ? shows.pet.tallyGroups.filter((g) => g !== group)
                                : [...shows.pet.tallyGroups, group],
                            })
                          }
                        >
                          {TRIAGE_LABELS[group]}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <SwitchRow
                  icon={WandSparkles}
                  label={v.pet.turnEffect}
                  hint={v.pet.turnEffectHint}
                  checked={shows.pet.turnEffect}
                  onChange={() => setView('pet', { turnEffect: !shows.pet.turnEffect })}
                />
                <SwitchRow
                  icon={Hand}
                  label={v.pet.petting}
                  hint={v.pet.pettingHint}
                  checked={shows.pet.petting}
                  onChange={() => setView('pet', { petting: !shows.pet.petting })}
                />
              </>
            }
          >
            <SwitchRow
              icon={Hash}
              label={v.pet.tally}
              hint={v.pet.tallyHint}
              checked={shows.pet.tally}
              onChange={() => setView('pet', { tally: !shows.pet.tally })}
            />
            <div className="setting-row text-choice-row">
              <IdCard size={18} />
              <div>
                <b>{v.pet.name}</b>
                <p>{v.pet.nameHint}</p>
              </div>
              <div className="segmented" role="group" aria-label={v.pet.name}>
                {PET_NAME_CHOICES.map((choice) => (
                  <button
                    type="button"
                    key={choice}
                    aria-pressed={shows.pet.name === choice}
                    onClick={() => setView('pet', { name: choice })}
                  >
                    {v.pet.names[choice]}
                  </button>
                ))}
              </div>
            </div>
          </ViewCard>
        )}
        {isDesktop && (
          // Keeps the old dock section's anchor: `#settings=dock` lands on the dock's controls.
          <ViewCard
            mode="dock"
            anchor="dock"
            title={v.modes.dock.title}
            hint={v.modes.dock.hint}
            more={v.more}
            preview={preview('dock')}
            details={
              <>
                {deskSwitch('dock', 'branch', GitBranch)}
                {deskSwitch('dock', 'papers', Files)}
                {deskSwitch('dock', 'beacon', Lightbulb)}
                {deskSwitch('dock', 'focus', Flame)}
                <div className="setting-row">
                  <MoveHorizontal size={18} />
                  <div>
                    <b>{s.dock.pillReset}</b>
                    <p>{s.dock.pillResetHint}</p>
                  </div>
                  <button
                    type="button"
                    className="setting-action"
                    aria-label={s.dock.pillReset}
                    onClick={() => void stampReset('dockPillResetAt', s.dock.pillResetDone)}
                  >
                    {s.dock.resetButton}
                  </button>
                </div>
              </>
            }
          >
            <div className="setting-row">
              <PanelBottom size={18} />
              <div>
                <b>{s.dock.pill}</b>
                <p>{s.dock.pillHint}</p>
              </div>
              <select
                aria-label={s.dock.pill}
                value={view.dockPill}
                onChange={(e) => onPrefs({ dockPill: e.target.value as typeof view.dockPill })}
              >
                {DOCK_PILL_CHOICES.map((choice) => (
                  <option key={choice} value={choice}>
                    {s.dock.pillChoices[choice]}
                  </option>
                ))}
              </select>
            </div>
            <SwitchRow
              icon={Hash}
              label={v.desk.tally}
              hint={v.desk.tallyHint}
              checked={shows.dock.tally}
              onChange={() => setView('dock', { tally: !shows.dock.tally })}
            />
            <SwitchRow
              icon={MessageSquareOff}
              label={v.desk.hideRead}
              hint={v.desk.hideReadHint}
              checked={shows.dock.hideRead}
              onChange={() => setView('dock', { hideRead: !shows.dock.hideRead })}
            />
            {snapshot.preferences?.builtinTerminal === true && !!api.builtinTerminals?.manager && (
              <SwitchRow
                icon={SquareTerminal}
                label={v.desk.terminalButton}
                hint={v.desk.terminalButtonHint}
                checked={shows.dock.terminalButton}
                onChange={() => setView('dock', { terminalButton: !shows.dock.terminalButton })}
              />
            )}
          </ViewCard>
        )}
        {isDesktop && (
          <ViewCard
            mode="tiny"
            title={v.modes.tiny.title}
            hint={v.modes.tiny.hint}
            more={v.more}
            preview={preview('tiny')}
            details={
              <SwitchRow
                icon={Flame}
                label={v.desk.effects}
                hint={v.desk.effectsHint}
                checked={shows.tiny.effects}
                onChange={() => setView('tiny', { effects: !shows.tiny.effects })}
              />
            }
          >
            <SwitchRow
              icon={Hash}
              label={v.desk.tally}
              hint={v.desk.tinyTallyHint}
              checked={shows.tiny.tally}
              onChange={() => setView('tiny', { tally: !shows.tiny.tally })}
            />
            <SwitchRow
              icon={Tag}
              label={s.dock.tinyNames}
              hint={s.dock.tinyNamesHint}
              checked={view.tinyNames}
              onChange={() => onPrefs({ tinyNames: !view.tinyNames })}
            />
            <SwitchRow
              icon={CircleDot}
              label={s.dock.tinyFinalDot}
              hint={s.dock.tinyFinalDotHint}
              checked={view.tinyFinalDot}
              onChange={() => onPrefs({ tinyFinalDot: !view.tinyFinalDot })}
            />
          </ViewCard>
        )}
        <ViewCard
          mode="office"
          title={v.modes.office.title}
          hint={v.modes.office.hint}
          more={v.more}
          preview={preview('office')}
          details={
            <>
              {deskSwitch('office', 'papers', Files)}
              {deskSwitch('office', 'beacon', Lightbulb)}
              {deskSwitch('office', 'focus', Flame)}
              {/* The work card (big office and popup cards alike) lists outputs (#350). */}
              <SwitchRow
                icon={PackageOpen}
                label={v.desk.cardOutputs}
                hint={v.desk.cardOutputsHint}
                checked={view.cardOutputs}
                onChange={() => onPrefs({ cardOutputs: !view.cardOutputs })}
              />
              {/* The card's chat puts outputs under the message that made them (#358). */}
              <SwitchRow
                icon={FileText}
                label={v.desk.chatOutputs}
                hint={v.desk.chatOutputsHint}
                checked={view.chatOutputs}
                onChange={() => onPrefs({ chatOutputs: !view.chatOutputs })}
              />
            </>
          }
        >
          {deskSwitch('office', 'branch', GitBranch)}
          {/* The floating way back to the dock: the desktop app only (a browser has no dock). */}
          {isDesktop && (
            <SwitchRow
              icon={PictureInPicture2}
              label={v.desk.returnButton}
              hint={v.desk.returnButtonHint}
              checked={shows.office.returnButton}
              onChange={() => setView('office', { returnButton: !shows.office.returnButton })}
            />
          )}
        </ViewCard>
      </div>
    </section>
  );
  const appearance = (
    <>
      <section
        className="pet-settings settings-section"
        data-guide-section="appearance"
        tabIndex={-1}
      >
        <div className="section-title">
          <div>
            <span className="eyebrow">Little colleagues</span>
            <h2>{t.pets.settingsTitle}</h2>
          </div>
          <span className="pet-settings-count">{t.pets.newFriends}</span>
        </div>
        <p>{t.pets.settingsHint}</p>
        <div className="pet-provider-grid">
          {PROVIDER_IDS.map((provider) => {
            const look = petLook(provider, p.petAppearance);
            return (
              <button
                className="pet-provider-card"
                key={provider}
                onClick={() => setCustomizing(provider)}
                aria-label={t.pets.providerLabel(PROVIDERS[provider].short)}
              >
                <div className={`pet-provider-portrait face-${provider}`}>
                  <Sprite provider={provider} size={80} />
                </div>
                <div>
                  <span>{PROVIDERS[provider].short}</span>
                  <b>{PET_CHARACTERS[look.character].name}</b>
                  <small>
                    {PET_ACCESSORIES[look.accessory]} · {t.pets.changeCharacter}
                  </small>
                </div>
                <Pencil size={15} />
              </button>
            );
          })}
        </div>
      </section>
      <section className="pet-settings settings-section" data-guide-section="desks" tabIndex={-1}>
        <div className="section-title">
          <div>
            <span className="eyebrow">Desk corner</span>
            <h2>{t.desks.settingsTitle}</h2>
          </div>
        </div>
        <p>{t.desks.settingsHint}</p>
        <button
          className="desk-settings-card"
          onClick={() => setDecorating(true)}
          aria-label={t.desks.open}
        >
          <DeskPreview look={desk} scale={0.6} />
          <div>
            <b>
              {DESK_TOPS[desk.top].name} · {DESK_MONITORS[desk.monitor].name}
            </b>
            <small>
              {DESK_CHAIRS[desk.chair]} · {DESK_ITEMS[desk.itemLeft]} · {DESK_ITEMS[desk.itemRight]}
            </small>
          </div>
          <Pencil size={15} />
        </button>
      </section>
      {viewsSection}
      <section className="settings-section" data-guide-section="motion" tabIndex={-1}>
        <div className="setting-row">
          <Sparkles size={18} />
          <div>
            <b>{s.rhythm.motion}</b>
            <p>{s.rhythm.motionHint}</p>
          </div>
          <Toggle
            checked={p.reducedMotion}
            label={s.rhythm.motion}
            onChange={() => onPrefs({ reducedMotion: !p.reducedMotion })}
          />
        </div>
      </section>
      {/* The chrome's accent: each swatch shows its own colour for the window's appearance, and
          the preview bubble follows the saved choice live, like every window. */}
      <section className="settings-section" data-guide-section="accent" tabIndex={-1}>
        <h2>{s.accent.title}</h2>
        <div className="setting-row text-choice-row">
          <Palette size={18} />
          <div>
            <b>{s.accent.label}</b>
            <p>{s.accent.hint}</p>
          </div>
          <div className="accent-swatches" role="radiogroup" aria-label={s.accent.label}>
            {ACCENT_CHOICES.map((choice) => {
              const tones = ACCENT_PALETTES[choice];
              return (
                <button
                  type="button"
                  role="radio"
                  key={choice}
                  className="accent-swatch"
                  aria-checked={accent === choice}
                  aria-label={s.accent.names[choice]}
                  title={s.accent.names[choice]}
                  data-accent-choice={choice}
                  style={
                    {
                      '--swatch-light': tones.light.accent,
                      '--swatch-dark': tones.dark.accent,
                    } as React.CSSProperties
                  }
                  onClick={() => onPrefs({ accentColor: choice })}
                >
                  <span aria-hidden="true" />
                </button>
              );
            })}
          </div>
        </div>
        <figure className="text-preview accent-preview">
          <figcaption>
            {s.text.preview} · {s.accent.names[accent]}
          </figcaption>
          <p className="accent-preview-bubble">{s.accent.previewText}</p>
        </figure>
      </section>
      {/* #246: reading text only; the preview line follows the choice live, like every window. */}
      <section className="settings-section" data-guide-section="text" tabIndex={-1}>
        <h2>{s.text.title}</h2>
        <div className="setting-row text-choice-row">
          <Type size={18} />
          <div>
            <b>{s.text.size}</b>
            <p>{s.text.sizeHint}</p>
          </div>
          <div className="segmented" role="group" aria-label={s.text.size}>
            {TEXT_SIZE_CHOICES.map((choice) => (
              <button
                type="button"
                key={choice}
                aria-pressed={text.size === choice}
                onClick={() => onPrefs({ textSize: choice })}
              >
                {s.text.sizes[choice]}
              </button>
            ))}
          </div>
        </div>
        <div className="setting-row text-choice-row">
          <CaseSensitive size={18} />
          <div>
            <b>{s.text.font}</b>
            <p>{s.text.fontHint}</p>
          </div>
          <div className="segmented" role="group" aria-label={s.text.font}>
            {READING_FONT_CHOICES.map((choice) => (
              <button
                type="button"
                key={choice}
                aria-pressed={text.font === choice}
                onClick={() => onPrefs({ readingFont: choice })}
              >
                {s.text.fonts[choice]}
              </button>
            ))}
          </div>
        </div>
        <figure className="text-preview">
          <figcaption>{s.text.preview}</figcaption>
          <p>{s.text.previewText}</p>
        </figure>
      </section>
      {isDesktop && (
        <section className="settings-section" data-guide-section="glass" tabIndex={-1}>
          <h2>{s.glass.title}</h2>
          <GlassSetting
            level={glassLevel(p)}
            onChange={(windowGlass) => onPrefs({ windowGlass })}
          />
        </section>
      )}
      <section className="settings-section" data-guide-section="panels" tabIndex={-1}>
        <h2>{s.panels.title}</h2>
        <div className="setting-row">
          <Columns3 size={18} />
          <div>
            <b>{s.panels.reset}</b>
            <p>{s.panels.resetHint}</p>
          </div>
          <button
            type="button"
            className="setting-action"
            aria-label={s.panels.reset}
            onClick={() => void stampReset('panelWidthsResetAt', s.panels.resetDone)}
          >
            {s.dock.resetButton}
          </button>
        </div>
      </section>
    </>
  );
  const office = (
    <>
      <section className="settings-section" data-guide-section="office" tabIndex={-1}>
        <h2>{s.office.title}</h2>
        <p>{s.office.body}</p>
        <div className="setting-row">
          <div>
            <b>{s.office.autoArchive}</b>
            <p>{s.office.autoArchiveHint}</p>
          </div>
          <Toggle
            checked={p.autoArchive !== false}
            label={s.office.autoArchive}
            onChange={() =>
              onPrefs({
                autoArchive: p.autoArchive === false,
                archiveDays: Math.max(
                  p.archiveDays ?? 7,
                  Math.floor((p.standbyHours ?? 4) / 24) + 1,
                ),
              })
            }
          />
        </div>
        <div className="lifecycle-settings">
          <label>
            {s.office.bubble}
            <select
              aria-label={s.office.bubbleAria}
              value={p.bubbleHours ?? 3}
              onChange={(e) => onPrefs({ bubbleHours: Number(e.target.value) })}
            >
              {[1, 3, 6, 12, 24].map((h) => (
                <option key={h} value={h}>
                  {s.office.hours(h)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {s.office.ready}
            <select
              aria-label={s.office.readyAria}
              value={p.readyMinutes ?? 30}
              onChange={(e) => onPrefs({ readyMinutes: Number(e.target.value) })}
            >
              {[...new Set([10, 20, 30, 60, p.readyMinutes ?? 30])]
                .sort((a, b) => a - b)
                .map((m) => (
                  <option key={m} value={m} disabled={m >= (p.standbyHours ?? 4) * 60}>
                    {s.office.forMinutes(m)}
                  </option>
                ))}
            </select>
          </label>
          <label>
            {s.office.standby}
            <select
              aria-label={s.office.standbyAria}
              value={p.standbyHours ?? 4}
              onChange={(e) => {
                const standbyHours = Number(e.target.value);
                const ready = p.readyMinutes ?? 30;
                onPrefs({
                  standbyHours,
                  archiveDays: Math.max(p.archiveDays ?? 7, Math.floor(standbyHours / 24) + 1),
                  // Standing by must end before going home.
                  ...(ready >= standbyHours * 60 ? { readyMinutes: 30 } : {}),
                });
              }}
            >
              {[...new Set([1, 2, 4, 8, 24, 48, 72, 168, 336, 720, 2160, p.standbyHours ?? 4])]
                .sort((a, b) => a - b)
                .map((h) => (
                  <option key={h} value={h}>
                    {s.office.after(durationLabel(h))}
                  </option>
                ))}
            </select>
          </label>
          <label>
            {s.office.archive}
            <select
              aria-label={s.office.archiveAria}
              disabled={p.autoArchive === false}
              value={p.archiveDays ?? 7}
              onChange={(e) => onPrefs({ archiveDays: Number(e.target.value) })}
            >
              {[...new Set([1, 3, 7, 14, 30, 60, 90, 180, 365, p.archiveDays ?? 7])]
                .sort((a, b) => a - b)
                .map((d) => (
                  <option key={d} value={d} disabled={d * 24 <= (p.standbyHours ?? 4)}>
                    {s.office.afterDays(d)}
                  </option>
                ))}
            </select>
          </label>
        </div>
        <p className="office-schedule-preview" aria-live="polite">
          {s.office.schedule(officeSchedule(p))}
        </p>
        <p className="helper-lifecycle-note">{s.office.helperNote}</p>
      </section>
      <section className="settings-section" data-guide-section="helpers" tabIndex={-1}>
        <h2>{s.helpers.title}</h2>
        <div className="setting-row">
          <Users size={18} />
          <div>
            <b>{s.helpers.show}</b>
            <p>{s.helpers.showHint}</p>
          </div>
          <Toggle
            checked={view.helperDesks}
            label={s.helpers.show}
            onChange={() => onPrefs({ helperDesks: !view.helperDesks })}
          />
        </div>
        <div className="setting-row">
          <Layers size={18} />
          <div>
            <b>{s.helpers.stackAt}</b>
          </div>
          <select
            aria-label={s.helpers.stackAtAria}
            disabled={!view.helperDesks}
            value={view.helperStackAt}
            onChange={(e) => onPrefs({ helperStackAt: Number(e.target.value) })}
          >
            {HELPER_STACK_CHOICES.map((n) => (
              <option key={n} value={n}>
                {s.helpers.people(n)}
              </option>
            ))}
          </select>
        </div>
        <div className="setting-row">
          <Clock size={18} />
          <div>
            <b>{s.helpers.retain}</b>
          </div>
          <select
            aria-label={s.helpers.retainAria}
            value={retainMinutes}
            onChange={(e) => onPrefs({ helperRetainMinutes: Number(e.target.value) })}
          >
            {[...new Set([...HELPER_RETAIN_CHOICES, retainMinutes])]
              .sort((a, b) => a - b)
              .map((m) => (
                <option key={m} value={m}>
                  {s.helpers.minutes(m)}
                </option>
              ))}
          </select>
        </div>
      </section>
    </>
  );
  const spaces = (
    <section className="settings-section zone-settings" data-guide-section="zones" tabIndex={-1}>
      <h2>
        <LayoutGrid size={16} /> {s.zones.title}
      </h2>
      <p>{s.zones.body}</p>
      {zones.length === 0 ? (
        <small>{s.zones.empty}</small>
      ) : (
        <ul className="zone-list">
          {zones.map((key) => {
            const rules = zoneRules.filter((r) => ruleZoneKey(r) === key);
            const name = rules[0].name;
            return (
              <li key={key}>
                <div className="zone-list-head">
                  {isCustomZone(key) ? (
                    <input
                      aria-label={s.zones.nameAria(name)}
                      defaultValue={name}
                      maxLength={40}
                      onBlur={(e) => {
                        const next = e.target.value.trim();
                        if (!next) e.target.value = name;
                        else if (next !== name)
                          onPrefs({
                            zoneRules: zoneRules.map((r) =>
                              ruleZoneKey(r) === key ? { ...r, name: next } : r,
                            ),
                          });
                      }}
                      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                    />
                  ) : (
                    <b title={s.zones.projectRuleTitle}>
                      {p.privacy ? s.projectHidden : name}
                      <em>{s.zones.projectZone}</em>
                    </b>
                  )}
                  <small>{s.zones.sent(members(key))}</small>
                </div>
                <div className="project-chips">
                  {rules.map((r) => (
                    <button
                      key={r.id}
                      title={s.zones.removeRule(r.value)}
                      onClick={() => onPrefs({ zoneRules: zoneRules.filter((x) => x.id !== r.id) })}
                    >
                      {ZONE_MATCH_LABELS[r.match]} ·{' '}
                      {p.privacy
                        ? s.zones.hidden
                        : r.match === 'session'
                          ? s.zones.oneSession
                          : r.match === 'branch'
                            ? r.value
                            : shortPath(r.value)}
                      <X size={11} />
                    </button>
                  ))}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
  const connections = (
    <>
      {!demo && <AppHealth active={category === 'connections'} notify={notify} />}
      <section className="settings-section" data-guide-section="connections" tabIndex={-1}>
        {isWindows && <p className="windows-support-note">{s.windowsSupport}</p>}
        <div className="section-title">
          <h2>{s.connectors.title}</h2>
          <button className="icon-btn" aria-label={s.connectors.refresh} onClick={onRefresh}>
            <RotateCw size={16} />
          </button>
        </div>
        {snapshot.connectors.map((c) => (
          <div className="connector-card" key={c.provider}>
            <div className="connector-title">
              <div className={`face face-lg face-${c.provider}`}>
                <Sprite
                  provider={c.provider}
                  mood={c.state === 'connected' ? 'idle' : 'sleep'}
                  size={40}
                />
              </div>
              <div>
                <h3>
                  {PROVIDERS[c.provider].name}
                  <em>{s.connectors.count(c.count)}</em>
                </h3>
                <span className={`connection-state connection-${c.state}`}>
                  {c.state === 'connected'
                    ? s.connectors.connected
                    : c.state === 'paused'
                      ? s.connectors.paused
                      : c.state === 'missing'
                        ? s.connectors.missing
                        : s.connectors.error}
                </span>
              </div>
              <Toggle
                checked={p.enabledProviders.includes(c.provider)}
                label={s.connectors.collect(PROVIDERS[c.provider].name)}
                onChange={() =>
                  onPrefs({
                    enabledProviders: p.enabledProviders.includes(c.provider)
                      ? p.enabledProviders.filter((x) => x !== c.provider)
                      : [...p.enabledProviders, c.provider],
                  })
                }
              />
            </div>
            <code>{p.privacy ? s.connectors.pathHidden : shortPath(c.path)}</code>
            <p>{c.message}</p>
            <small>
              {c.lastSync ? s.connectors.checkedAgo(ago(c.lastSync)) : s.connectors.notChecked} ·{' '}
              {s.connectors.readOnly}
            </small>
          </div>
        ))}
      </section>
      {!demo && (
        <div className="settings-anchor" data-guide-section="federation" tabIndex={-1}>
          <FederationSettings snapshot={snapshot.federation} />
        </div>
      )}
      {!demo && (
        <div className="settings-anchor" data-guide-section="mobile" tabIndex={-1}>
          <MobileSettings privacy={p.privacy} />
        </div>
      )}
    </>
  );
  const records = (
    <>
      <section className="settings-section" data-guide-section="records" tabIndex={-1}>
        <h2>{s.records.title}</h2>
        <p>{s.records.body}</p>
        <select
          className="record-limit"
          aria-label={s.records.aria}
          value={p.maxSessions}
          onChange={(e) => onPrefs({ maxSessions: Number(e.target.value) })}
        >
          {[60, 120, 300].map((n) => (
            <option key={n} value={n}>
              {s.records.recent(n)}
            </option>
          ))}
        </select>
      </section>
      <section
        className="settings-section scope-settings"
        data-guide-section="exclude"
        tabIndex={-1}
      >
        <h2>{s.exclude.title}</h2>
        <p>{s.exclude.body}</p>
        <div className="project-chips">
          {projects.map((project) => (
            <button
              key={project}
              className={p.excludedProjects.includes(project) ? 'excluded' : ''}
              onClick={() =>
                onPrefs({
                  excludedProjects: p.excludedProjects.includes(project)
                    ? p.excludedProjects.filter((x) => x !== project)
                    : [...p.excludedProjects, project],
                })
              }
            >
              {p.excludedProjects.includes(project) && <Check size={12} />}{' '}
              {p.privacy ? s.projectHidden : project}
            </button>
          ))}
        </div>
      </section>
      <BriefSettings
        value={p.sessionBrief}
        stamp={snapshot.briefStamp}
        active={category === 'records'}
        demo={demo}
        onPrefs={onPrefs}
      />
      <section className="settings-section mcp-card" data-guide-section="mcp" tabIndex={-1}>
        <span className="eyebrow">MEMORY, WITH YOUR AGENTS</span>
        <h2>{s.mcp.title}</h2>
        <p>
          {s.mcp.bodyBefore}
          <code>npm run mcp</code>
          {s.mcp.bodyAfter}
        </p>
        <small>{s.mcp.footnote}</small>
      </section>
    </>
  );
  // Every category stays mounted and only the open one is shown, so stateful parts (the
  // federation and phone pairing panels) keep their state across tab switches.
  const panels = { general, terminal, appearance, office, spaces, connections, records };
  return (
    <div
      className={`settings-page settings-${layout}${layout === 'page' ? ' page' : ''}`}
      ref={root}
    >
      {layout === 'page' && (
        <header className="page-head">
          <div>
            <span className="eyebrow">Settings</span>
            <h1>{s.title}</h1>
            <p>{s.subtitle}</p>
          </div>
        </header>
      )}
      <div className="settings-layout">
        <div
          className="settings-nav"
          role="tablist"
          aria-label={s.categoriesAria}
          aria-orientation={layout === 'page' ? 'vertical' : 'horizontal'}
        >
          {categories.map((c) => {
            const Icon = CATEGORY_ICONS[c];
            return (
              <button
                key={c}
                id={`${ids}-tab-${c}`}
                role="tab"
                aria-selected={c === category}
                aria-controls={`${ids}-panel`}
                tabIndex={c === category ? 0 : -1}
                data-category={c}
                onClick={() => choose(c)}
                onKeyDown={onTabKey}
              >
                <Icon size={15} />
                <span>{s.categories[c].label}</span>
              </button>
            );
          })}
        </div>
        <div
          className="settings-panel"
          role="tabpanel"
          id={`${ids}-panel`}
          aria-labelledby={`${ids}-tab-${category}`}
          data-category={category}
          tabIndex={-1}
          ref={panel}
        >
          <header className="settings-panel-head">
            <h2>{s.categories[category].label}</h2>
            <p>{s.categories[category].hint}</p>
          </header>
          {SETTINGS_CATEGORIES.map((c) => (
            <div key={c} className="settings-category" data-category={c} hidden={c !== category}>
              {panels[c]}
            </div>
          ))}
        </div>
      </div>
      {customizing && (
        <PetCustomizer
          provider={customizing}
          onPrefs={onPrefs}
          onClose={() => setCustomizing(null)}
        />
      )}
      {decorating && (
        <DeskCustomizer
          zones={deskZones}
          privacy={p.privacy}
          onPrefs={onPrefs}
          onClose={() => setDecorating(false)}
        />
      )}
    </div>
  );
}

/**
 * The glass slider: saves once the hand stops (a drag would otherwise write the preferences on
 * every step); every window, this one too, follows the saved value. `null` is each platform's
 * look from before.
 */
function GlassSetting({
  level,
  onChange,
}: {
  level: number | null;
  onChange: (level: number | null) => void;
}) {
  const { t } = useI18n();
  const s = t.settings.glass;
  const id = useId();
  const [draft, setDraft] = useState<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** A value still waiting for its save: leaving the page saves it rather than dropping it. */
  const pending = useRef<number | null>(null);
  const save = useRef(onChange);
  save.current = onChange;
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      if (pending.current !== null) save.current(pending.current);
    },
    [],
  );
  // The draft holds until the saved value comes back, so the slider never jumps back meanwhile.
  useEffect(() => {
    if (draft !== null && level === draft && pending.current === null) setDraft(null);
  }, [level, draft]);
  const shown = draft ?? level;
  const move = (value: number) => {
    setDraft(value);
    pending.current = value;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      pending.current = null;
      onChange(value);
    }, 250);
  };
  return (
    <>
      <div className="setting-row glass-row">
        <Layers size={18} />
        <div>
          <b id={id}>{s.level}</b>
          <p>{s.hint}</p>
          <p>{s.platformHint}</p>
        </div>
        <div className="glass-control">
          <input
            type="range"
            min={0}
            max={GLASS_MAX}
            step={GLASS_STEP}
            value={shown ?? 10}
            aria-labelledby={id}
            aria-valuetext={shown === null ? s.off : s.value(shown)}
            onChange={(e) => move(Number(e.target.value))}
          />
          <output aria-live="polite">{shown === null ? s.off : s.value(shown)}</output>
        </div>
      </div>
      {level !== null && (
        <div className="setting-row">
          <div>
            <b>{s.reset}</b>
            <p>{s.resetHint}</p>
          </div>
          <button
            type="button"
            className="setting-action"
            onClick={() => {
              clearTimeout(timer.current);
              pending.current = null;
              setDraft(null);
              onChange(null);
            }}
          >
            {s.off}
          </button>
        </div>
      )}
    </>
  );
}

/**
 * A few cells of the chosen terminal theme: its background, text, prompt colours and the panel
 * beside it, so the choice reads without opening a terminal. `system` shows what it draws now.
 */
function TermThemeSwatch({ choice, label }: { choice: TermThemeChoice; label: string }) {
  const drawn = useActiveTermTheme();
  const p = TERM_PALETTES[choice === 'system' ? drawn : choice];
  const x = p.xterm;
  return (
    <span
      className="term-theme-swatch"
      role="img"
      aria-label={label}
      data-term-swatch={choice}
      style={{ background: x.background, borderColor: p.chrome.bg1 }}
    >
      <i style={{ background: p.chrome.bg1 }} />
      <b style={{ color: x.green }}>$</b>
      <b style={{ color: x.foreground }}>ls</b>
      <b style={{ color: x.blue }}>src</b>
      <b style={{ color: x.red }}>!</b>
    </span>
  );
}
