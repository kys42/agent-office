import { BrowserWindow, systemPreferences } from 'electron';

/**
 * macOS: which of the app's windows are known to be on the Space (desktop) on screen now, for
 * whether activating the app could switch the screen to another one (`cardActivatesApp`).
 * Electron cannot tell which Space a window is on, and `isVisible()` stays true for a window
 * covered by another app or left on another Space. So: every window counts as here until the
 * person changes Spaces; from then on, only once it is shown or focused again (a window shown
 * from hidden comes onto the Space on screen; focusing one brings the screen to it).
 *
 * The big office is shown at start on the Space on screen, beside the pinned cards brought back
 * with it: pressing into one of those cards may activate the app, as long as the person has not
 * moved to another Space since.
 */
const away = new WeakSet<BrowserWindow>();
let watching = false;

function markAway(window: BrowserWindow) {
  if (window.isDestroyed() || away.has(window)) return;
  away.add(window);
  const back = () => {
    away.delete(window);
    window.off('show', back);
    window.off('focus', back);
  };
  window.on('show', back);
  window.on('focus', back);
}

/** Starts following Space changes (once, macOS only). */
export function watchSpaces(platform: NodeJS.Platform = process.platform) {
  if (watching || platform !== 'darwin') return;
  watching = true;
  systemPreferences.subscribeWorkspaceNotification(
    'NSWorkspaceActiveSpaceDidChangeNotification',
    () => {
      for (const window of BrowserWindow.getAllWindows()) markAway(window);
    },
  );
}

/** Whether `window` is known to be on the Space on screen now (see above). */
export function onThisSpace(window: BrowserWindow) {
  return !away.has(window);
}
