import headlessModule from '@xterm/headless';
import type { ScreenRestore } from './protocol.js';

const { Terminal: HeadlessTerminal } = headlessModule;

/**
 * The text of a restored screen (an ended session's last screen from `attach`): every row of
 * its history and visible screen as drawn, trailing blanks trimmed, blank rows at the end left
 * out. For the launch-failure card (#458), which shows what the program printed before it ended.
 */
export async function restoreText(restore: Pick<ScreenRestore, 'snapshot' | 'cols' | 'rows'>) {
  if (!restore.snapshot) return [];
  const term = new HeadlessTerminal({
    cols: Math.max(1, Math.min(restore.cols || 80, 1000)),
    rows: Math.max(1, Math.min(restore.rows || 24, 1000)),
    scrollback: 1000,
    allowProposedApi: true,
  });
  try {
    await new Promise<void>((resolve) => term.write(restore.snapshot, resolve));
    const buffer = term.buffer.active;
    const lines: string[] = [];
    for (let i = 0; i < buffer.length; i++)
      lines.push(buffer.getLine(i)?.translateToString(true) ?? '');
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
    return lines;
  } finally {
    term.dispose();
  }
}
