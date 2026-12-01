import { app } from 'electron';
import path from 'node:path';
import { appendFile, mkdir, rename, stat } from 'node:fs/promises';
import { cardFocusLogRolls } from '../src/shared/card-focus.js';

/**
 * The card focus log (#456): where card windows say whether pressing into their text box made
 * them the key window, for a report of keys not reaching a card. Written only by a packaged app
 * (or with AGENT_OFFICE_FOCUS_LOG=1), never by test runs. macOS:
 * `~/Library/Logs/Agent Office/card-focus.log`.
 */
const enabled = app.isPackaged || process.env.AGENT_OFFICE_FOCUS_LOG === '1';
let writes: Promise<unknown> = Promise.resolve();

export function cardFocusLogPath() {
  return path.join(app.getPath('logs'), 'card-focus.log');
}

export function writeCardFocusLog(line: string) {
  if (!enabled) return;
  const write = async () => {
    const file = cardFocusLogPath();
    await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
    const size = await stat(file).then(
      (s) => s.size,
      () => 0,
    );
    if (cardFocusLogRolls(size)) await rename(file, `${file}.1`);
    await appendFile(file, line, { mode: 0o600 });
  };
  writes = writes.then(write).catch((error) => console.error('Card focus log:', error));
}
