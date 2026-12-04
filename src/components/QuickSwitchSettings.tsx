import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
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
 * pressing them on the focused 바꾸기 button (leaving it stops recording). Desktop only.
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
  const recorder = useRef<HTMLButtonElement>(null);
  const [status, setStatus] = useState<QuickSwitchStatus | null>(null);
  // Whether the system took the keys: asked when the setting changes, and told by the app each
  // time the registration changes (the dock shown later, another app holding the keys).
  useEffect(() => {
    let live = true;
    void api.quickSwitch
      ?.status()
      .then((s) => live && setStatus(s))
      .catch(() => {});
    const stop = api.quickSwitch?.onStatus((s) => live && setStatus(s));
    return () => {
      live = false;
      stop?.();
    };
  }, [setting.enabled, setting.keys]);
  // Recording ends when the setting is turned off, or the control is hidden (another tab).
  useEffect(() => {
    if (!setting.enabled) setRecording(false);
  }, [setting.enabled]);
  useEffect(() => {
    if (recording) recorder.current?.focus();
  }, [recording]);
  const record = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (!recording) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Escape' && !e.metaKey && !e.ctrlKey && !e.altKey) {
      setRecording(false);
      return;
    }
    const keys = acceleratorFromKeys(e.nativeEvent, isMac);
    if (!keys) return;
    setRecording(false);
    if (keys !== setting.keys) void onPrefs({ quickSwitchKeys: keys });
  };
  const failed = setting.enabled && status?.failed && status.keys === setting.keys;
  return (
    <div className="setting-row quick-switch-setting" data-testid="quick-switch-setting">
      <Keyboard size={18} />
      <div>
        <b>{q.settingTitle}</b>
        <p>{q.settingHint(label, isMac ? '⌘K' : 'Ctrl+K')}</p>
        <div className="quick-switch-keys">
          <kbd aria-label={q.keysLabel(label)}>{recording ? q.recording : label}</kbd>
          <div className="segmented" role="group" aria-label={q.settingTitle}>
            <button
              ref={recorder}
              type="button"
              aria-pressed={recording}
              disabled={!setting.enabled}
              onClick={() => setRecording((on) => !on)}
              onKeyDown={record}
              onBlur={() => setRecording(false)}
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
        {recording && (
          <p className="quick-switch-hint">{q.recordHint(isMac ? '⌘·⌃·⌥' : 'Ctrl·Alt')}</p>
        )}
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
