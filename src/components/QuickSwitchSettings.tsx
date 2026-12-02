import { useEffect, useState } from 'react';
import { Keyboard } from 'lucide-react';
import type { Preferences, QuickSwitchStatus } from '../shared/types';
import {
  acceleratorFromKeys,
  acceleratorLabel,
  QUICK_SWITCH_DEFAULT,
  quickSwitchSetting,
} from '../shared/quick-switch';
import { api } from '../lib/api';
import { isMac } from '../lib/platform';
import { useI18n } from '../lib/i18n';

/**
 * Settings: the dock's quick switch shortcut (#466) — on or off, and its keys, recorded by
 * pressing them. Shown in the desktop app only (a browser has no global shortcut).
 */
export function QuickSwitchSettings({
  prefs,
  onPrefs,
}: {
  prefs: Preferences | undefined;
  onPrefs: (p: Partial<Preferences>) => Promise<boolean>;
}) {
  const { t } = useI18n();
  const q = t.palette.quickSwitch;
  const setting = quickSwitchSetting(prefs);
  const label = acceleratorLabel(setting.keys, isMac);
  const [recording, setRecording] = useState(false);
  const [status, setStatus] = useState<QuickSwitchStatus | null>(null);
  // Whether the system took the keys: asked again whenever the setting changes.
  useEffect(() => {
    let live = true;
    const ask = () =>
      api.quickSwitch
        ?.status()
        .then((s) => live && setStatus(s))
        .catch(() => {});
    void ask();
    // The main process registers once the new preferences reach it.
    const later = setTimeout(ask, 600);
    return () => {
      live = false;
      clearTimeout(later);
    };
  }, [setting.enabled, setting.keys]);
  useEffect(() => {
    if (!recording) return;
    const key = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        setRecording(false);
        return;
      }
      const keys = acceleratorFromKeys(e, isMac);
      if (!keys) return;
      setRecording(false);
      if (keys !== setting.keys) void onPrefs({ quickSwitchKeys: keys });
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [recording, setting.keys, onPrefs]);
  const failed = setting.enabled && status?.failed && status.keys === setting.keys;
  return (
    <div className="setting-row quick-switch-setting" data-testid="quick-switch-setting">
      <Keyboard size={18} />
      <div>
        <b>{q.settingTitle}</b>
        <p>{q.settingHint(label)}</p>
        <div className="quick-switch-keys">
          <kbd aria-label={q.keysLabel(label)}>{recording ? q.recording : label}</kbd>
          <div className="segmented" role="group" aria-label={q.settingTitle}>
            <button
              type="button"
              aria-pressed={recording}
              disabled={!setting.enabled}
              onClick={() => setRecording((on) => !on)}
            >
              {q.record}
            </button>
            <button
              type="button"
              disabled={!setting.enabled || setting.keys === QUICK_SWITCH_DEFAULT}
              onClick={() => void onPrefs({ quickSwitchKeys: QUICK_SWITCH_DEFAULT })}
            >
              {q.reset}
            </button>
          </div>
        </div>
        {recording && <p className="quick-switch-hint">{q.recordHint}</p>}
        {failed && (
          <p className="quick-switch-warn" role="alert">
            {q.taken(label)}
          </p>
        )}
      </div>
      <button
        className={`toggle ${setting.enabled ? 'on' : ''}`}
        role="switch"
        aria-checked={setting.enabled}
        aria-label={q.toggle}
        onClick={() => void onPrefs({ quickSwitch: !setting.enabled })}
      >
        <span />
      </button>
    </div>
  );
}
