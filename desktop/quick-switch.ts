import { app, BrowserWindow, globalShortcut, screen, type WebContents } from 'electron';
import type { QuickSwitchStatus } from '../src/shared/types.js';
import { cardActivatesApp } from '../src/shared/card-windows.js';
import { floatLayer } from '../src/shared/popup-window.js';
import { quickSwitchBounds, quickSwitchWanted } from '../src/shared/quick-switch.js';
import { otherWindows } from './card-windows.js';
import { quiet } from './quiet.js';
import { dropAppMenu } from './window-style.js';

/**
 * The quick switch (#466): a small floating window with the big office's ⌘K palette, opened by a
 * global shortcut while the dock (pet, desk row, floor) is shown, or by ⌘K inside the dock or a
 * card. It opens on the display under the pointer, in the middle, on the Space on screen (it is on
 * every Space, so showing it never moves the screen), and takes the keys at once: the app is
 * activated as a card panel is (`cardActivatesApp`), only when that cannot switch the Space to the
 * big office's. Losing the focus puts it away; it is kept hidden for the next time.
 */
export class QuickSwitchWindow {
  private window: BrowserWindow | null = null;
  private registered: string | null = null;
  private failed: string | null = null;
  private setting = { enabled: true, keys: '' };
  private hideTimer?: ReturnType<typeof setTimeout>;

  constructor(
    private options: {
      index: string;
      preload: string;
      secure: (window: BrowserWindow) => void;
      watch: (window: BrowserWindow) => void;
      /** The person chose a session: open it as the dock would. */
      choose: (id: string) => void;
    },
  ) {}

  owns(sender: WebContents) {
    return !!this.window && !this.window.isDestroyed() && this.window.webContents === sender;
  }
  windows() {
    return this.window && !this.window.isDestroyed() ? [this.window] : [];
  }

  /**
   * Holds the global shortcut only while it is wanted (`quickSwitchWanted`: the setting on and the
   * dock shown); registered again when the keys change, let go otherwise.
   */
  sync(setting: { enabled: boolean; keys: string }, dockShown: boolean) {
    const keyChange = setting.keys !== this.setting.keys;
    this.setting = setting;
    if (keyChange) this.failed = null;
    const want = quickSwitchWanted(setting, dockShown);
    if (this.registered && (!want || this.registered !== setting.keys)) this.unregister();
    if (!want || this.registered || this.failed === setting.keys) return;
    let ok = false;
    try {
      ok = globalShortcut.register(setting.keys, () => this.toggle());
    } catch (error) {
      console.error('Quick switch shortcut:', error);
    }
    if (ok) this.registered = setting.keys;
    else this.failed = setting.keys;
  }
  private unregister() {
    if (!this.registered) return;
    try {
      globalShortcut.unregister(this.registered);
    } catch {
      /* gone with the app already */
    }
    this.registered = null;
  }

  status(): QuickSwitchStatus {
    return {
      enabled: this.setting.enabled,
      keys: this.setting.keys,
      registered: !!this.registered,
      failed: this.failed === this.setting.keys,
    };
  }

  /** The shortcut again while it is open and focused closes it, as ⌘K does the palette. */
  toggle() {
    const w = this.window;
    if (w && !w.isDestroyed() && w.isVisible() && w.isFocused()) this.close();
    else this.open();
  }

  open() {
    if (quiet) return;
    clearTimeout(this.hideTimer);
    const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const bounds = quickSwitchBounds(display.workArea);
    let w = this.window;
    if (!w || w.isDestroyed()) {
      w = this.create(bounds);
      return;
    }
    w.setBounds(bounds);
    this.present(w);
  }

  private create(bounds: Electron.Rectangle) {
    const w = new BrowserWindow({
      ...bounds,
      show: false,
      frame: false,
      transparent: true,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      hasShadow: false,
      ...(process.platform === 'darwin' ? { type: 'panel' as const, acceptFirstMouse: true } : {}),
      webPreferences: {
        preload: this.options.preload,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    this.window = w;
    dropAppMenu(w);
    this.options.secure(w);
    this.options.watch(w);
    const layer = floatLayer(true);
    w.setAlwaysOnTop(layer.alwaysOnTop, layer.level);
    w.setVisibleOnAllWorkspaces(layer.allSpaces, {
      visibleOnFullScreen: true,
      skipTransformProcessType: true,
    });
    // The person went to another window or app: put away (not at once, a show can blur on its way).
    w.on('blur', () => {
      clearTimeout(this.hideTimer);
      this.hideTimer = setTimeout(() => {
        if (!w.isDestroyed() && !w.isFocused()) w.hide();
      }, 120);
    });
    w.on('closed', () => {
      clearTimeout(this.hideTimer);
      if (this.window === w) this.window = null;
    });
    w.webContents.once('did-finish-load', () => this.present(w));
    void w.loadFile(this.options.index, { hash: 'switch' });
    return w;
  }

  private present(w: BrowserWindow) {
    if (w.isDestroyed()) return;
    // Keys reach a panel only while its app is active; activating never moves the screen to
    // another Space here (the same test as a card's).
    if (process.platform === 'darwin' && cardActivatesApp('off', otherWindows(w)))
      app.focus({ steal: true });
    w.webContents.send('office:quick-switch');
    w.show();
    w.focus();
    w.webContents.focus();
  }

  close() {
    clearTimeout(this.hideTimer);
    const w = this.window;
    if (w && !w.isDestroyed() && w.isVisible()) w.hide();
  }

  select(id: string) {
    this.close();
    this.options.choose(id);
  }

  dispose() {
    this.unregister();
    clearTimeout(this.hideTimer);
    if (this.window && !this.window.isDestroyed()) this.window.destroy();
    this.window = null;
  }
}
