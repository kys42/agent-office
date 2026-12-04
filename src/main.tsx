import React from 'react';
import ReactDOM from 'react-dom/client';
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css';
import '@fontsource/jetbrains-mono/latin-400.css';
import '@fontsource/jetbrains-mono/latin-500.css';
import './styles/fonts.css';
import App from './App';
import { DeskDock } from './components/DeskDock';
import { DockCard } from './components/DockCard';
import { SettingsWindow } from './components/SettingsWindow';
import { ShellWindow } from './components/ShellWindow';
import { TermWindow } from './components/TermWindow';
import { TermManagerWindow } from './components/TermManager';
import { ReaderWindow } from './components/ReaderWindow';
import { QuickSwitch } from './components/QuickSwitch';
import { bootLocale, useI18n } from './lib/i18n';
import { isWindows } from './lib/platform';
import { startFrameClock } from './lib/frame-clock';
import { bootReadingText } from './lib/useReadingText';
import { bootGlass } from './lib/useGlass';
import { bootAccent } from './lib/useAccent';
import { bootTermTheme } from './lib/termTheme';
import { bootPatCursor } from './lib/patCursor';
import './styles/tokens.css';
import './styles/shell.css';
import './styles/office.css';
import './styles/panel.css';
import './styles/pages.css';
import './styles/ux.css';
import './styles/usage.css';
import './styles/dock.css';
import './styles/veil.css';
import './styles/speech.css';
import './styles/effects.css';
import './styles/pets.css';
import './styles/desks.css';
import './styles/views-settings.css';
import './styles/guide.css';
import './styles/tmux.css';
import './styles/launch-sheet.css';
import './styles/mini-shell.css';
import './styles/native.css';
import './styles/accent.css';
import './styles/term-theme.css';
import './styles/windows.css';
import './styles/office-list.css';
class Boundary extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? <Crashed /> : this.props.children;
  }
}
function Crashed() {
  const { t } = useI18n();
  return (
    <div className="empty-state">
      <h1>{t.common.crash.title}</h1>
      <p>{t.common.crash.body}</p>
      <button className="button primary" onClick={() => location.reload()}>
        {t.common.crash.reload}
      </button>
    </div>
  );
}
bootLocale();
bootReadingText();
bootGlass();
bootAccent();
bootTermTheme();
bootPatCursor();
document.body.classList.toggle('is-windows', !!window.office && isWindows);
// The office's own frame rate for every looping animation (see frame-clock.ts).
startFrameClock();
// Same office core, six presentations: the big office window, the floating desk pet, the
// colleague card the pet opens at a desk, the settings window, and the popup windows beside
// them (the mini terminal, the bookmark reader).
const dock = location.hash.startsWith('#mini');
const card = location.hash === '#card';
const settings = /^#settings(=|$)/.test(location.hash);
const shellWindow = location.hash === '#shell';
const readerWindow = location.hash === '#reader';
const termWindow = location.hash === '#term';
const termManager = location.hash === '#terms';
const quickSwitch = location.hash === '#switch';
// Only the opt-in sample dock may open a desktop surface on the public site.
const hosted = import.meta.env.VITE_PUBLIC_OFFICE_DEMO === '1';
const sampleDock = dock && new URLSearchParams(location.search).has('demo');
ReactDOM.createRoot(document.getElementById('root')!).render(
  <Boundary>
    {hosted && sampleDock ? (
      <DeskDock />
    ) : hosted ? (
      <App />
    ) : card ? (
      <DockCard />
    ) : settings ? (
      <SettingsWindow />
    ) : shellWindow ? (
      <ShellWindow />
    ) : readerWindow ? (
      <ReaderWindow />
    ) : termWindow ? (
      <TermWindow />
    ) : termManager ? (
      <TermManagerWindow />
    ) : quickSwitch ? (
      <QuickSwitch />
    ) : dock ? (
      <DeskDock />
    ) : (
      <App />
    )}
  </Boundary>,
);
