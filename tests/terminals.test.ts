import { claudeLiveness } from '../desktop/launch-guard.js';
import { reachHost } from '../desktop/host-app.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { chmod, mkdtemp, readFile, readdir, writeFile, rm } from 'node:fs/promises';
import { writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  cleanInput,
  claudeAbsent,
  claudeAttachCommand,
  claudeNoTerminalReason,
  stillLive,
  titleNames,
  findClaudeProcess,
  findHost,
  focusTerminal,
  locateTerminal,
  lookupTerminal,
  parseClaudeProcess,
  parseProcessEnv,
  promptHolds,
  placeholderIds,
  readPrompt,
  ptyOwner,
  sendToTerminal,
  inspectTerminalDraft,
  previewTerminalDraft,
  submitTerminalDraft,
  SUBMIT_SETTLE,
  terminalTarget,
  TerminalInputError,
  type LiveTerminal,
  type RunOptions,
  type TerminalDeps,
} from '../desktop/terminals.js';
import { OfficeService } from '../server/service.js';
import { forget, liveClaudeProcesses, titleKey } from '../server/adapters/claude-live.js';
import type { SendResult } from '../src/shared/types.js';
import { claudeCodeComposer, codexQueueComposer, composerFor } from '../desktop/composer/index.js';
import { setLocale } from '../src/shared/i18n/index.js';
// These tests assert the original Korean copy: pin the language so results never depend on the
// machine (services resolve `auto` through AGENT_OFFICE_LOCALE first).
process.env.AGENT_OFFICE_LOCALE = 'ko';
setLocale('ko');

const SESSION = '6dfc48fb-f723-4025-aab6-eaa73f743e5b';
const START = 'Tue Oct  6 13:05:12 2026';
const HANDLE = 'term_205af179-74b5-4973-9cd8-0fb07bf63fa9';
const TAB = '75d9bc44-0187-4bcf-bec0-d3f8e1ce6a7f';
const ARGS = 'claude -n ao-send-test';
const ORCA_HELPER =
  '/Applications/Orca.app/Contents/Frameworks/Orca Helper.app/Contents/MacOS/Orca Helper';
const SOCKET = '/private/tmp/tmux-501/default';

function record(pid: number, over: Record<string, unknown> = {}) {
  return JSON.stringify({
    pid,
    sessionId: SESSION,
    procStart: START,
    status: 'idle',
    kind: 'interactive',
    updatedAt: 1000,
    ...over,
  });
}

/** claude(4242) ← zsh(4000) ← login(3900), all on one tty, under the program holding the pty. */
const processTable = (owner: string, tty = 'ttys012') =>
  [
    `  4242  4000 ${tty}    claude`,
    `  4000  3900 ${tty}    -zsh`,
    `  3900  3146 ${tty}    login`,
    `  3146     1 ??       ${owner}`,
    `  9999     1 ttys099  -zsh`,
  ].join('\n');

const RULE = '─'.repeat(40);
/** Claude Code 2.1.296 as rendered at rest or mid-turn: the prompt box is the last thing. */
const claudeScreen = (typed: string) =>
  [
    '⏺ Done.',
    '',
    `${RULE} ao-send-test ─`,
    `❯ ${typed.split('\n').join('\n  ')}`.trimEnd(),
    RULE,
    '  ⏸ manual mode on · ← for agents',
  ].join('\n');
/** A permission prompt replaces the prompt box (measured on 2.1.296). */
const permissionScreen = [
  `${RULE} earlier output`,
  '⏺ Waiting 8 seconds',
  '  ⎿  $ sleep 8 && date > out.txt',
  '',
  RULE,
  ' Bash command',
  ' sleep 8 && date > out.txt',
  ' Do you want to proceed?',
  ' ❯ 1. Yes',
  '   2. Yes, and always allow access to this folder',
  '   3. No',
  '',
  ' Esc to cancel · Tab to amend',
].join('\n');
/** The agents view (← for agents) has a prompt of its own: Enter there starts a new session. */
const agentsScreen = (typed: string) =>
  [
    'Your conversation moved to the background — enter opens it · esc returns to it',
    'Needs input',
    ' ✻ current session  ao-send-test',
    RULE,
    `❯ ${typed || 'describe a task for a new session'}`,
    RULE,
    typed
      ? '  enter to create · esc to clear · ctrl+f to find'
      : '  enter to return · space to reply',
  ].join('\n');
/** `@` completions drawn above the prompt: Enter would pick a file. */
const suggestScreen = (typed: string) =>
  [
    '    ◇ src/app.ts',
    '    ◇ src/api.ts',
    `${RULE} ao-send-test ─`,
    `❯ ${typed}`,
    RULE,
    '  ⏸ manual mode on',
  ].join('\n');

/** Fake process table and CLIs. Every call is recorded so tests can check exact arguments. */
function fakeDeps(
  sessionsDir: string,
  options: {
    alive?: number[];
    lstart?: Record<number, string>;
    env?: string;
    args?: string;
    table?: string;
    tmuxShow?: string;
    orcaShow?: unknown;
    orcaSend?: unknown;
    orcaSwitch?: unknown;
    /** `ps -o stat=,pgid=,tpgid=` of the Claude process. */
    fg?: string;
    /** The rendered terminal for what sits in the prompt; the nth read (from 0). */
    screen?: (typed: string, read: number) => string;
    /** `#{pane_height}` (default 40: the prompt box shows up to 15 rows). */
    paneHeight?: number;
    /** `#{pane_in_mode}`: 1 while the tmux pane is scrolled back. */
    paneMode?: string;
    /** `#{cursor_x} #{cursor_y}` for what the prompt holds (absent: not reported). */
    paneCursor?: (typed: string) => [number, number];
    /** `source` of `orca terminal read --screen`. */
    orcaSource?: string;
    /** Fails `orca terminal send --enter` only. */
    enterRefused?: boolean;
    /**
     * Orca 1.4.216: the composer comes apart as `draft` (absent when empty) and the prompt line
     * shows the marker only. Given what the prompt holds (typed text), what `draft` reports.
     */
    orcaDraft?: (typed: string, read: number) => string | undefined;
    /** With `orcaDraft`: the rendered prompt line (measured: the suggestion is drawn there). */
    orcaTail?: (typed: string) => string;
    fail?: (file: string, args: string[]) => Error | undefined;
    /** The title `orca terminal show` reports now (default: `orcaShow`'s). */
    showTitle?: () => string;
  } = {},
) {
  const calls: { file: string; args: string[]; options?: RunOptions }[] = [];
  // What the prompt holds: typed or pasted text, cleared by Enter.
  let typed = '';
  let loaded = '';
  let reads = 0;
  const screen = () => (options.screen ?? claudeScreen)(typed, reads++);
  const deps: TerminalDeps = {
    sessionsDir,
    codexHome: '/nonexistent/codex-home',
    alive: (pid) => (options.alive ?? [4242]).includes(pid),
    bin: (name) => `/bin/${name}`,
    wait: async () => {},
    run: async (file, args, runOptions) => {
      calls.push({ file, args, options: runOptions });
      const failure = options.fail?.(file, args);
      if (failure) throw failure;
      if (file === '/bin/ps') {
        const pid = Number(args.at(-1));
        if (args.includes('lstart=')) return `${options.lstart?.[pid] ?? START}   \n`;
        if (args.includes('-axo')) return options.table ?? processTable(ORCA_HELPER);
        if (args.includes('-wwE')) return `${options.args ?? ARGS} ${options.env ?? ''}\n`;
        if (args.includes('-ww')) return `${options.args ?? ARGS}\n`;
        if (args.includes('stat=,pgid=,tpgid=')) return `${options.fg ?? 'S+ 4242 4242'}\n`;
      }
      if (file === '/bin/tmux' && args.some((a) => a.startsWith('#{pane_in_mode}')))
        return `${options.paneMode ?? '0'} ${options.paneHeight ?? 40}${
          options.paneCursor ? ` 1 1 ${options.paneCursor(typed).join(' ')}` : ''
        }\n`;
      if (file === '/bin/tmux' && args.includes('display-message')) return options.tmuxShow ?? '';
      if (file === '/bin/tmux' && args.includes('load-buffer')) loaded = runOptions?.input ?? '';
      if (file === '/bin/tmux' && args.includes('paste-buffer')) typed += loaded;
      // Enter submits; Ctrl+K/Ctrl+U pairs (the composer adapter's clearing) empty the prompt.
      if (file === '/bin/tmux' && args.includes('send-keys'))
        typed =
          args.includes('Enter') || clears(args) ? '' : typed + (args.at(-1) === 'l' ? 'l' : '');
      if (file === '/bin/tmux' && args.includes('capture-pane')) return screen();
      if (file === '/bin/orca' && args[1] === 'read') {
        const draft = options.orcaDraft?.(typed, reads);
        const tail = (
          options.orcaDraft ? (options.orcaTail?.(typed) ?? claudeScreen('')) : screen()
        ).split('\n');
        if (options.orcaDraft) reads++;
        return JSON.stringify({
          ok: true,
          result: {
            terminal: {
              tail,
              source: options.orcaSource ?? 'screen',
              ...(draft !== undefined && { draft }),
            },
          },
        });
      }
      if (file === '/bin/orca' && args[1] === 'show') {
        const shown = options.orcaShow as { result?: { terminal?: Record<string, unknown> } };
        const title = options.showTitle?.();
        return JSON.stringify(
          title === undefined
            ? (shown ?? {})
            : { ...shown, result: { terminal: { ...shown?.result?.terminal, title } } },
        );
      }
      if (file === '/bin/orca' && args[1] === 'list') {
        const t = (options.orcaShow as { result?: { terminal?: unknown } })?.result?.terminal;
        return JSON.stringify({ ok: true, result: { terminals: t ? [t] : [] } });
      }
      if (file === '/bin/orca' && args[1] === 'switch')
        return JSON.stringify(
          options.orcaSwitch ?? { ok: true, result: { focus: { navigated: true } } },
        );
      if (file === '/bin/orca' && args[1] === 'send') {
        const text = args.find((arg) => arg.startsWith('--text='));
        if (clears(args)) typed = '';
        else if (text === '--text=\x7f') typed = [...typed].slice(0, -1).join('');
        else if (text) typed += text.slice('--text='.length).replace(/\x1b\[20[01]~/g, '');
        if (args.includes('--enter')) {
          if (options.enterRefused)
            return JSON.stringify({ ok: true, result: { send: { accepted: false } } });
          typed = '';
        }
        return JSON.stringify(
          options.orcaSend ?? { ok: true, result: { send: { accepted: true } } },
        );
      }
      return '';
    },
  };
  return { deps, calls };
}

async function withSessions(files: Record<string, string>, fn: (dir: string) => Promise<void>) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'office-terminals-'));
  try {
    for (const [name, text] of Object.entries(files)) await writeFile(path.join(dir, name), text);
    await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const orcaShow = (over: Record<string, unknown> = {}) => ({
  ok: true,
  result: {
    terminal: {
      handle: HANDLE,
      tabId: TAB,
      title: '✳ ao-send-test',
      connected: true,
      writable: true,
      orphaned: false,
      ...over,
    },
  },
});
const ORCA_ENV = `ORCA_TERMINAL_HANDLE=${HANDLE} ORCA_TAB_ID=${TAB}`;
const TMUX_ENV = `TMUX=${SOCKET},812,0 TMUX_PANE=%3 ${ORCA_ENV}`;

test('Session records must be well-formed, interactive, and named after their own pid', () => {
  assert.equal(parseClaudeProcess('4242.json', record(4242))?.sessionId, SESSION);
  assert.equal(parseClaudeProcess('4242.json', record(4343)), null);
  assert.equal(parseClaudeProcess('4242.json', record(4242, { kind: 'headless' })), null);
  assert.equal(parseClaudeProcess('4242.json', record(4242, { sessionId: '../x' })), null);
  assert.equal(parseClaudeProcess('4242.json', record(4242, { procStart: undefined })), null);
  assert.equal(parseClaudeProcess('4242.json', '{broken'), null);
});

test('A live session process is matched by id and verified against PID reuse', async () => {
  await withSessions(
    {
      '4242.json': record(4242),
      '5151.json': record(5151, { updatedAt: 9000 }),
      '6000.json': record(6000, { sessionId: 'other-session-0000' }),
      'notes.txt': 'ignored',
    },
    async (dir) => {
      // 5151 is newer but dead; 4242 is alive and started when recorded.
      const { deps, calls } = fakeDeps(dir, { alive: [4242, 6000] });
      assert.equal((await findClaudeProcess(SESSION, deps))?.pid, 4242);
      const lstart = calls.find((c) => c.args.includes('lstart='))!;
      assert.equal(lstart.options?.env?.TZ, 'UTC');
      assert.equal(lstart.options?.env?.LC_ALL, 'C');

      const recycled = fakeDeps(dir, {
        alive: [4242],
        lstart: { 4242: 'Wed Oct  7 09:00:00 2026' },
      });
      assert.equal(await findClaudeProcess(SESSION, recycled.deps), null);
      assert.equal(await findClaudeProcess('missing-session', deps), null);
    },
  );
  const { deps } = fakeDeps('/nonexistent/agent-office-sessions');
  assert.equal(await findClaudeProcess(SESSION, deps), null);
});

test('Only the environment part of ps output is read, never look-alike arguments', () => {
  const args = `claude --note ORCA_TERMINAL_HANDLE=term_fake TMUX_PANE=%99`;
  const env = `HOME=/Users/me ${ORCA_ENV} TMUX=${SOCKET},812,0 TMUX_PANE=%3`;
  assert.deepEqual(parseProcessEnv(`${args} ${env}`, args), {
    inTmux: true,
    orcaHandle: HANDLE,
    orcaTab: TAB,
    tmuxSocket: SOCKET,
    tmuxPane: '%3',
  });
  // Arguments alone carry no environment.
  assert.deepEqual(parseProcessEnv(args, args), {
    inTmux: false,
    orcaHandle: undefined,
    orcaTab: undefined,
    tmuxSocket: undefined,
    tmuxPane: undefined,
  });
  // Malformed values are ignored rather than passed to a CLI.
  assert.equal(parseProcessEnv(`x TMUX_PANE=%1;rm`, 'x').tmuxPane, undefined);
  assert.equal(parseProcessEnv(`x ORCA_TERMINAL_HANDLE=term_a$b`, 'x').orcaHandle, undefined);
});

test('The pty owner is the first ancestor on another terminal', () => {
  assert.deepEqual(ptyOwner(processTable(ORCA_HELPER), 4242), {
    tty: 'ttys012',
    command: ORCA_HELPER,
  });
  assert.deepEqual(ptyOwner(processTable('tmux'), 4242), { tty: 'ttys012', command: 'tmux' });
  // nvim :terminal inside Orca: the inner shell's pty belongs to nvim on the outer tty.
  const nested = [
    '  4242  4000 ttys020    claude',
    '  4000  3800 ttys020    -zsh',
    '  3800  3700 ttys012    nvim',
    '  3700  3146 ttys012    -zsh',
    `  3146     1 ??       ${ORCA_HELPER}`,
  ].join('\n');
  assert.equal(ptyOwner(nested, 4242)?.command, 'nvim');
  assert.equal(ptyOwner(processTable(ORCA_HELPER, '??'), 4242), null);
  assert.equal(ptyOwner(processTable(ORCA_HELPER), 1234), null);
});

test('tmux is accepted only when tmux holds the pty and the pane tty matches', async () => {
  const ok = fakeDeps('/x', {
    env: TMUX_ENV,
    table: processTable('tmux'),
    tmuxShow: '/dev/ttys012\twork:1.0\n',
  });
  assert.deepEqual(await findHost(4242, ok.deps), {
    kind: 'tmux',
    socket: SOCKET,
    pane: '%3',
    label: 'work:1.0',
  });
  const display = ok.calls.find((c) => c.args.includes('display-message'))!;
  assert.deepEqual(display.args.slice(0, 6), ['-S', SOCKET, 'display-message', '-p', '-t', '%3']);
  // A pane on another tty never falls back to the inherited outer Orca terminal.
  const other = fakeDeps('/x', {
    env: TMUX_ENV,
    table: processTable('tmux'),
    tmuxShow: '/dev/ttys099\twork:1.0\n',
    orcaShow: orcaShow(),
  });
  assert.equal(await findHost(4242, other.deps), null);
  const malformed = fakeDeps('/x', {
    env: `TMUX=relative,1,0 ${ORCA_ENV}`,
    table: processTable('tmux'),
    orcaShow: orcaShow(),
  });
  assert.equal(await findHost(4242, malformed.deps), null);
  assert.ok(!malformed.calls.some((c) => c.file === '/bin/orca'));
});

test('Orca is accepted only when Orca holds the pty, for a live writable terminal of the same tab', async () => {
  const ok = fakeDeps('/x', { env: ORCA_ENV, orcaShow: orcaShow() });
  assert.deepEqual(await findHost(4242, ok.deps), {
    kind: 'orca',
    handle: HANDLE,
    title: '✳ ao-send-test',
  });
  // One list call covers every Orca terminal; no per-handle CLI call.
  assert.deepEqual(
    ok.calls.filter((c) => c.file === '/bin/orca').map((c) => c.args),
    [['terminal', 'list', '--limit=10000', '--json']],
  );
  for (const over of [
    { connected: false },
    { writable: false },
    { orphaned: true },
    { tabId: 'another-tab' },
    { handle: 'term_other' },
  ]) {
    const bad = fakeDeps('/x', { env: ORCA_ENV, orcaShow: orcaShow(over) });
    assert.equal(await findHost(4242, bad.deps), null, JSON.stringify(over));
  }
  // screen, zellij or nvim inside an Orca tab inherit the Orca handle but own the pty.
  for (const owner of ['screen', 'zellij', 'nvim']) {
    const nested = fakeDeps('/x', {
      env: ORCA_ENV,
      table: processTable(owner),
      orcaShow: orcaShow(),
    });
    assert.equal(await findHost(4242, nested.deps), null, owner);
  }
  const none = fakeDeps('/x', { env: 'HOME=/Users/me' });
  assert.equal(await findHost(4242, none.deps), null);
});

test('Locating combines process and host; the renderer view never carries a handle', async () => {
  await withSessions({ '4242.json': record(4242, { status: 'busy' }) }, async (dir) => {
    const { deps } = fakeDeps(dir, { env: ORCA_ENV, orcaShow: orcaShow() });
    const live = await locateTerminal(SESSION, { fresh: true, deps });
    assert.ok(live);
    const view = terminalTarget(live);
    assert.deepEqual(view, {
      kind: 'orca',
      label: '✳ ao-send-test',
      status: 'busy',
      canSend: true,
      canFocus: true,
      focus: { kind: 'orca', label: '✳ ao-send-test' },
      images: 'attach',
    });
    assert.ok(!JSON.stringify(view).includes(HANDLE));
  });
});

test('Input is plain typed text within limits', () => {
  assert.equal(cleanInput('  hi\r\nthere\u001b[31m\u0007\t!  '), 'hi\nthere[31m\t!');
  assert.equal(cleanInput('a\u001b[201~b'), 'a[201~b');
  assert.throws(() => cleanInput('   '), TerminalInputError);
  assert.throws(() => cleanInput(42), TerminalInputError);
  assert.throws(() => cleanInput('x'.repeat(4001)), TerminalInputError);
  assert.equal(cleanInput('x'.repeat(4000)).length, 4000);
});

const orcaLive = (status = 'idle'): LiveTerminal => ({
  process: { pid: 4242, sessionId: SESSION, procStart: START, status, updatedAt: 0 },
  host: { kind: 'orca', handle: HANDLE, title: '✳ ao-send-test' },
});
const tmuxLive = (status = 'idle'): LiveTerminal => ({
  process: { pid: 4242, sessionId: SESSION, procStart: START, status, updatedAt: 0 },
  host: { kind: 'tmux', socket: SOCKET, pane: '%3', label: 'work:1.0' },
});

test('A failed send can inspect the current whole draft without any input or clipboard changes', async () => {
  for (const live of [tmuxLive(), orcaLive()]) {
    const { deps, calls } = fakeDeps('/x', { screen: () => claudeScreen('existing message') });
    const draft = await inspectTerminalDraft(live, claudeCodeComposer, deps);
    assert.equal(draft?.status, 'needs-confirm');
    assert.equal(draft?.draft, 'existing message');
    assert.notEqual(draft?.clearable, false);
    assert.ok(
      !calls.some(
        (c) =>
          c.args.includes('send-keys') || c.args.includes('send') || c.args.includes('load-buffer'),
      ),
    );
  }
});

test('Read-only draft recovery refuses dialogs or a foreign foreground and marks partial text uncleared', async () => {
  const foreign = fakeDeps('/x', { fg: 'T 4242 4000', screen: () => claudeScreen('mine') });
  assert.equal(await inspectTerminalDraft(tmuxLive(), claudeCodeComposer, foreign.deps), null);
  const partial = fakeDeps('/x', { screen: () => claudeScreen('[Pasted text #1 +12 lines]') });
  assert.equal(
    (await inspectTerminalDraft(tmuxLive(), claudeCodeComposer, partial.deps))?.partial,
    true,
  );
  const closed = fakeDeps('/x', {
    screen: () => 'Do you want to allow this command? Enter to confirm · Esc to cancel',
  });
  assert.equal(await inspectTerminalDraft(tmuxLive(), claudeCodeComposer, closed.deps), null);
});

const sent = (calls: { args: string[] }[]) =>
  calls.some(
    (c) => (c.args.includes('send-keys') && c.args.includes('Enter')) || c.args.includes('--enter'),
  );
/** The message of a finished send, or what came back instead. */
const said = async (result: Promise<SendResult>) => {
  const r = await result;
  return r.status === 'sent' ? r.message : `needs-confirm: ${r.draft}`;
};
/** Keys that delete from the prompt: tmux key names, or Orca's control bytes. */
const clears = (args: string[]) =>
  args.includes('send-keys')
    ? args.some((a) => a === 'C-u' || a === 'BSpace' || a === 'C-k')
    : args.some((a) => a.startsWith('--text=') && /[\x0b\x15\x7f]/.test(a));
/** Text typed: a paste, or Orca text that is more than the clearing keys' control bytes. */
const typedAny = (calls: { args: string[] }[]) =>
  calls.some(
    (c) =>
      c.args.includes('paste-buffer') ||
      c.args.some((a) => a.startsWith('--text=') && /[^\x0b\x15]/.test(a.slice(7))),
  );

test("Claude's prompt is read from the screen: a dialog, menu or other view is never it", () => {
  assert.equal(readPrompt(claudeScreen('')), '');
  assert.equal(readPrompt(claudeScreen('Try "fix lint errors"')), 'Try "fix lint errors"');
  assert.equal(readPrompt(claudeScreen('first\nsecond')), 'first\nsecond');
  assert.equal(readPrompt(permissionScreen), null);
  assert.equal(readPrompt(claudeScreen('').replace('❯', '!')), null, '! shell mode');
  assert.equal(readPrompt(agentsScreen('')), null, 'agents view');
  assert.equal(readPrompt(agentsScreen('hi')), null, 'agents view, typed');
  assert.equal(readPrompt(suggestScreen('see @src/ap')), null, 'completions');
  assert.equal(readPrompt(`${claudeScreen('')}\n esc to close`), null, 'lowercase hint');
  assert.equal(readPrompt(`${claudeScreen('')}\n  ❯ /model`), null, 'list below');
  // Output that merely looks like a list, further up, is not one.
  assert.equal(
    readPrompt(
      ['  /help    Show help', '  ◇ an old bullet', '⏺ Done.', '', claudeScreen('')].join('\n'),
    ),
    '',
  );
  // The main prompt's own hints never close it (default footer while working, tasks, voice).
  for (const foot of [
    '⏵⏵ auto mode on (shift+tab to cycle) · esc to interrupt · ← for agents',
    '⏸ manual mode on · ctrl+t to hide tasks',
    'hold space to speak',
  ])
    assert.equal(readPrompt(`${claudeScreen('')}\n  ${foot}`), '', foot);
  // A slash command typed in full selects its own row, above or below the box (measured).
  const slash = (typed: string, row: string) =>
    [
      `  ❯ ${row}    Start a new session with empty context`,
      `${RULE} ao-send-test ─`,
      `❯ ${typed}`,
      RULE,
      '  ⏸ manual mode on',
    ].join('\n');
  assert.equal(readPrompt(slash('/clear', '/clear')), '/clear');
  assert.equal(
    readPrompt(`${claudeScreen('/clear')}\n  ❯ /clear    Start a new session`),
    '/clear',
  );
  // Queued messages above the box are not a list (measured while working).
  assert.equal(
    readPrompt(
      [
        '❯ Add the word ONE.',
        '❯ Add the word TWO.',
        '  ctrl+x ctrl+s to send now',
        '✻ Composing…',
        `${RULE} x ─`,
        '❯ Press up to edit queued messages',
        RULE,
      ].join('\n'),
    ),
    'Press up to edit queued messages',
  );
  // The selected row need not touch the box.
  assert.equal(
    readPrompt(
      [
        `  ❯ /clear    Start a new session`,
        '    /compact  Summarize',
        `${RULE} x ─`,
        '❯ /c',
        RULE,
      ].join('\n'),
    ),
    null,
  );
  // Anything else selected would run instead of what was typed.
  assert.equal(readPrompt(slash('/cl', '/clear')), null);
  assert.equal(readPrompt(slash('/clear now', '/clear')), null);
  // A narrow pane truncates a hint: any "enter to …" below the box means Enter goes elsewhere.
  assert.equal(readPrompt(`${claudeScreen('hi')}\n  enter to inter…`), null);
  // A narrow pane wraps a hint across rows.
  assert.equal(readPrompt(`${claudeScreen('hi')}\n  enter to\n  interrupt and send`), null);
  // History search and the transcript take Enter themselves.
  for (const foot of ['search prompts: fix', 'no matching prompt: xyz', 'ctrl+o to toggle'])
    assert.equal(readPrompt(`${claudeScreen('')}\n  ${foot}`), null, foot);
  // The person's own footer stays fine: shift+tab, "? for shortcuts".
  assert.equal(
    readPrompt(`${claudeScreen('')}\n ⏵⏵ auto mode on (shift+tab to cycle) · ? for shortcuts`),
    '',
  );
  // A title that fills a narrow pane leaves one dash before it.
  assert.equal(readPrompt(['─ a title filling the pane ─', '❯', RULE].join('\n')), '');
  // A long session name leaves fewer dashes before it.
  assert.equal(
    readPrompt(claudeScreen('').replace(`${RULE} ao-send-test ─`, '─── a very long name ─')),
    '',
  );
  assert.equal(readPrompt(''), null);
  assert.equal(readPrompt(RULE), null);
});

test('The prompt must hold exactly the typed text, as drawn', () => {
  assert.equal(promptHolds(claudeScreen('first\nsecond'), 'first\nsecond'), true);
  // Wrapping, a collapsed long paste, and emoji variation selectors all count.
  assert.equal(
    promptHolds(claudeScreen('가'.repeat(50) + '\n' + '가'.repeat(30)), '가'.repeat(80)),
    true,
  );
  assert.equal(
    promptHolds(claudeScreen('[Pasted text #1 +14 lines]'), 'long\n'.repeat(14), false, new Set()),
    true,
  );
  assert.equal(promptHolds(claudeScreen('good 👍'), 'good 👍️'), true);
  // A long text the composer shows only the end of.
  const long = Array.from({ length: 30 }, (_, i) => `line ${i} of a long reply`).join('\n');
  assert.equal(promptHolds(claudeScreen(long.split('\n').slice(-8).join('\n')), long), true);
  assert.equal(promptHolds(claudeScreen('reply'), long), false, 'too short to tell');
  // Text left over from before would be submitted twice; a draft would be mixed in.
  assert.equal(promptHolds(claudeScreen('hi hi'), 'hi'), false);
  assert.equal(promptHolds(claudeScreen('draft then mine'), 'mine'), false);
  assert.equal(promptHolds(agentsScreen('hi'), 'hi'), false);
});

test('A collapsed paste counts only as the one placeholder this very paste made', () => {
  // Claude Code 2.1.316: K counts the line breaks (7 lines: +6), N comes from a counter that only
  // grows, and one line over 800 characters shows no `+K lines`.
  const seven = Array.from({ length: 7 }, (_, i) => `line ${i + 1} of the reply`).join('\n');
  const none = new Set<number>();
  const holds = (typed: string, text = seven, strict = false, before: Set<number> = none) =>
    promptHolds(claudeScreen(typed), text, strict, before);
  assert.ok(holds('[Pasted text #4 +6 lines]'));
  // Also after a clearing that could only infer the box empty: alone in the box, it is all.
  assert.ok(holds('[Pasted text #4 +6 lines]', seven, true));
  assert.ok(holds('[Pasted text #2]', 'x'.repeat(801)));
  // Wrapped by a narrow box, it is the same token.
  assert.ok(holds('[Pasted text #4 +6\nlines]'));
  // Without a look before the paste, never.
  assert.equal(promptHolds(claudeScreen('[Pasted text #4 +6 lines]'), seven), false);
  // A line count that is not the text's: another paste.
  for (const k of [5, 7]) assert.ok(!holds(`[Pasted text #4 +${k} lines]`), `+${k}`);
  assert.ok(!holds('[Pasted text #4]'), 'no +K for seven lines');
  assert.ok(!holds('[Pasted text #4 +0 lines]', 'x'.repeat(1000)));
  assert.ok(!holds('[Pasted text #2]', 'x'.repeat(800)), 'not over 800: never collapsed');
  // An id already on screen before the paste is not this paste's.
  assert.ok(!holds('[Pasted text #4 +6 lines]', seven, false, new Set([4])));
  // Anything next to it: someone else's text, a second placeholder, a blank row.
  assert.ok(!holds('draft [Pasted text #4 +6 lines]'));
  assert.ok(!holds('[Pasted text #4 +6 lines] more'));
  assert.ok(!holds('[Pasted text #3 +6 lines][Pasted text #4 +6 lines]'));
  assert.ok(!holds('\n[Pasted text #4 +6 lines]'));
  const trailing = claudeScreen('[Pasted text #4 +6 lines]').replace('lines]\n', 'lines]\n  \n');
  assert.equal(promptHolds(trailing, seven, false, none), false);
  // Orca reports the box apart: exactly the token, nothing around it.
  const orca = (composer: string) => ({ text: claudeScreen(''), composer });
  assert.ok(promptHolds(orca('[Pasted text #4 +6 lines]'), seven, true, none));
  assert.ok(!promptHolds(orca('[Pasted text #4 +6 lines]\n'), seven, true, none));
  assert.ok(!promptHolds(orca('hi [Pasted text #4 +6 lines]'), seven, true, none));
  assert.ok(!holds('[Image #4]'));
  assert.ok(!holds('[...Truncated text #4 +6 lines...]'));
  assert.ok(!holds('[✦ Team setup guide #4 +6 lines]'));
  // Not on a dialog.
  assert.equal(promptHolds(agentsScreen('[Pasted text #4 +6 lines]'), seven, false, none), false);
});

test('Placeholder ids are read from the whole screen, wrapped or not', () => {
  const screen = [
    '❯ see [Pasted text #3 +6',
    '  lines] and [Image #5]',
    '⏺ [...Truncated text #8 +2 lines...]',
    claudeScreen(''),
  ].join('\n');
  assert.deepEqual([...placeholderIds(screen)].sort(), [3, 5, 8]);
  assert.deepEqual(
    [...placeholderIds({ text: claudeScreen(''), composer: '[Pasted text #9]' })],
    [9],
  );
});

test('Orca types the text, looks again, then presses Enter on its own', async () => {
  await withSessions({ '4242.json': record(4242) }, async (dir) => {
    const { deps, calls } = fakeDeps(dir);
    assert.equal(
      await said(sendToTerminal(orcaLive(), '--dry-run\nfirst', deps)),
      'Orca 터미널에 보냈어요',
    );
    const orca = calls.filter((c) => c.file === '/bin/orca').map((c) => c.args);
    const read = ['terminal', 'read', `--terminal=${HANDLE}`, '--screen', '--limit=200', '--json'];
    assert.deepEqual(orca, [
      read,
      // `--flag=value` keeps text that starts with dashes a value.
      [
        'terminal',
        'send',
        `--terminal=${HANDLE}`,
        '--text=\x1b[200~--dry-run\nfirst\x1b[201~',
        '--json',
      ],
      read,
      // Once more after the record and foreground checks.
      read,
      ['terminal', 'send', `--terminal=${HANDLE}`, '--enter', '--json'],
    ]);
  });
});

test('An Orca refusal is reported with its reason, also when the CLI exits non-zero', async () => {
  const refusal = { ok: true, result: { send: { accepted: false, refusedReason: 'pane closed' } } };
  const plain = fakeDeps('/x', { orcaSend: refusal });
  await assert.rejects(sendToTerminal(orcaLive(), 'hi', plain.deps), /pane closed/);
  const exited = fakeDeps('/x', {
    fail: (file, args) =>
      file === '/bin/orca' && args[1] === 'send'
        ? Object.assign(new Error('exit 1'), { stdout: JSON.stringify(refusal) })
        : undefined,
  });
  await assert.rejects(sendToTerminal(orcaLive(), 'hi', exited.deps), (e: Error) => {
    assert.ok(e instanceof TerminalInputError);
    assert.match(e.message, /pane closed/);
    return true;
  });
  const crashed = fakeDeps('/x', {
    fail: (file, args) =>
      file === '/bin/orca' && args[1] === 'send' ? new Error('spawn failed') : undefined,
  });
  await assert.rejects(sendToTerminal(orcaLive(), 'hi', crashed.deps), (e: Error) => {
    assert.ok(!(e instanceof TerminalInputError));
    return true;
  });
});

test('tmux loads text through stdin, pastes it bracketed, re-checks, then submits', async () => {
  await withSessions({ '4242.json': record(4242) }, async (dir) => {
    const { deps, calls } = fakeDeps(dir);
    await sendToTerminal(tmuxLive(), 'const a = 1;\nb', deps);
    const tmux = calls.filter((c) => c.file === '/bin/tmux');
    const mode = [
      '-S',
      SOCKET,
      'display-message',
      '-p',
      '-t',
      '%3',
      '#{pane_in_mode} #{pane_height} #{alternate_on} #{alternate-screen} #{cursor_x} #{cursor_y}',
    ];
    const capture = ['-S', SOCKET, 'capture-pane', '-p', '-e', '-t', '%3'];
    assert.equal(tmux.length, 9);
    assert.deepEqual(tmux[0].args, mode);
    assert.deepEqual(tmux[1].args, capture);
    const buffer = tmux[2].args[4];
    assert.match(buffer, /^agent-office-[\w-]+$/);
    assert.deepEqual(tmux[2].args, ['-S', SOCKET, 'load-buffer', '-b', buffer, '-']);
    assert.equal(tmux[2].options?.input, 'const a = 1;\nb');
    assert.deepEqual(tmux[3].args, [
      '-S',
      SOCKET,
      'paste-buffer',
      '-p',
      '-d',
      '-b',
      buffer,
      '-t',
      '%3',
    ]);
    assert.deepEqual(tmux[4].args, mode);
    assert.deepEqual(tmux[5].args, capture);
    // The screen once more after the record and foreground checks, right before Enter.
    assert.deepEqual(tmux[6].args, mode);
    assert.deepEqual(tmux[7].args, capture);
    assert.deepEqual(tmux[8].args, ['-S', SOCKET, 'send-keys', '-t', '%3', 'Enter']);
  });
});

test('Nothing is typed while a permission prompt, menu or shell mode holds the screen', async () => {
  const screens = [
    permissionScreen,
    claudeScreen('').replace('❯', '!'),
    agentsScreen(''),
    suggestScreen(''),
    '',
  ];
  for (const live of [orcaLive('busy'), tmuxLive('busy')])
    for (const shown of screens) {
      const { deps, calls } = fakeDeps('/x', { screen: () => shown });
      await assert.rejects(sendToTerminal(live, 'hi', deps), TerminalInputError);
      assert.ok(!typedAny(calls) && !sent(calls), `${live.host.kind}: ${shown.slice(0, 20)}`);
    }
});

test('No Enter when a permission prompt opens after typing, before the record says so', async () => {
  // Claude writes `waiting` after drawing the prompt: the screen is the later, surer sign.
  for (const live of [orcaLive('busy'), tmuxLive('busy')])
    await withSessions({ '4242.json': record(4242, { status: 'busy' }) }, async (dir) => {
      const { deps, calls } = fakeDeps(dir, {
        screen: (typed, read) => (read === 0 ? claudeScreen(typed) : permissionScreen),
      });
      await assert.rejects(sendToTerminal(live, 'hi', deps), /제출하지 않았어요/);
      assert.ok(typedAny(calls) && !sent(calls), live.host.kind);
    });
});

test('The prompt gets a moment to draw the text, then a send that never shows stops', async () => {
  await withSessions({ '4242.json': record(4242) }, async (dir) => {
    const late = fakeDeps(dir, { screen: (typed, read) => claudeScreen(read < 2 ? '' : typed) });
    await sendToTerminal(tmuxLive(), 'hi', late.deps);
    assert.ok(sent(late.calls));
    const never = fakeDeps(dir, { screen: () => claudeScreen('') });
    await assert.rejects(sendToTerminal(tmuxLive(), 'hi', never.deps), TerminalInputError);
    assert.ok(!sent(never.calls));
    assert.equal(never.calls.filter((c) => c.args.includes('capture-pane')).length, 4);
  });
});

/** The prompt with Claude's suggestion drawn faint, as `capture-pane -e` shows it (2.1.296). */
const suggested = (text: string) =>
  claudeScreen('').replace(/❯$/m, `\x1b[39m❯ \x1b[2m${text}\x1b[0m`);

test("Text already in the prompt, a draft or a failed send's, is never added to", async () => {
  for (const live of [orcaLive('busy'), tmuxLive('busy')]) {
    const { deps, calls } = fakeDeps('/x', { screen: () => claudeScreen('half-written idea') });
    // Nothing is typed: the text comes back for the person to decide about.
    const result = await sendToTerminal(live, 'hi', deps, { backup: async () => {} });
    assert.deepEqual(result, {
      status: 'needs-confirm',
      draft: 'half-written idea',
      agent: 'Claude',
      // On Orca, text on screen may be the suggestion: the person picks, and it can be cleared.
      ...(live.host.kind === 'orca' && { maybeSuggestion: true }),
    });
    // Without a way to back the text up first (no clipboard), it is refused as before.
    await assert.rejects(
      sendToTerminal(live, 'hi', deps, { replaceDraft: 'half-written idea' }),
      /이미 글이 있어요/,
    );
    assert.ok(!typedAny(calls) && !sent(calls), live.host.kind);
    assert.ok(!calls.some((c) => clears(c.args)));
  }
  // Hints an empty prompt shows are not drafts: faint on tmux, by their wording on Orca.
  await withSessions({ '4242.json': record(4242, { status: 'busy' }) }, async (dir) => {
    for (const [live, empty] of [
      [tmuxLive('busy'), suggested('Press up to edit queued messages')],
      [orcaLive('busy'), claudeScreen('Press up to edit queued messages')],
    ] as const) {
      const { deps, calls } = fakeDeps(dir, {
        screen: (typed) => (typed ? claudeScreen(typed) : empty),
      });
      await sendToTerminal(live, 'hi', deps);
      assert.ok(sent(calls), live.host.kind);
    }
  });
  // On tmux the same words typed (drawn plain) are a draft.
  const typedHint = fakeDeps('/x', { screen: () => claudeScreen('Try "this"') });
  assert.equal(
    (await sendToTerminal(tmuxLive(), 'hi', typedHint.deps, { backup: async () => {} })).status,
    'needs-confirm',
  );
  for (const hint of [
    'Press up to edit queued messages, Enter to send them immediately',
    'Press Enter to edit the selected message',
    'Try "write a test for\nsrc/app.ts"',
  ])
    assert.equal(readPrompt(claudeScreen(hint)), hint);
});

test('Orca reporting the composer apart (draft) is read as the prompt', async () => {
  // Orca 1.4.216: typed text shows up in `draft`, never on screen (measured).
  await withSessions({ '4242.json': record(4242) }, async (dir) => {
    const { deps, calls } = fakeDeps(dir, { orcaDraft: (typed) => typed || undefined });
    assert.deepEqual(await sendToTerminal(orcaLive(), 'hi', deps), {
      status: 'sent',
      message: 'Orca 터미널에 보냈어요',
    });
    assert.ok(sent(calls));
  });
  // A draft there is never typed into.
  const { deps, calls } = fakeDeps('/x', { orcaDraft: () => 'half-written idea' });
  assert.deepEqual(await sendToTerminal(orcaLive(), 'hi', deps, { backup: async () => {} }), {
    status: 'needs-confirm',
    draft: 'half-written idea',
    agent: 'Claude',
    maybeSuggestion: true,
  });
  assert.ok(!typedAny(calls));
});

test('On Orca, only the suggestion in the prompt: confirmed, it is typed over and sent', async () => {
  await withSessions({ '4242.json': record(4242) }, async (dir) => {
    // Orca reports the suggestion in `draft` like typing; keys never touch it.
    const { deps, calls } = fakeDeps(dir, { orcaDraft: (typed) => typed || 'run the tests' });
    const backups: string[] = [];
    const backup = async (text: string) => {
      backups.push(text);
    };
    const first = await sendToTerminal(orcaLive(), 'hi', deps, { backup });
    assert.equal(first.status, 'needs-confirm');
    const result = await sendToTerminal(orcaLive(), 'hi', deps, {
      backup,
      replaceDraft: 'run the tests',
    });
    assert.equal(result.status, 'sent');
    assert.ok(sent(calls));
    assert.deepEqual(backups, ['run the tests']);
  });
});

test('On Orca, the suggestion drawn on screen (no draft) is cleared with one letter and sent', async () => {
  await withSessions({ '4242.json': record(4242) }, async (dir) => {
    // Measured on Orca 1.4.216: the suggestion sits on the prompt line, typing goes to `draft`.
    const { deps, calls } = fakeDeps(dir, {
      orcaDraft: (typed) => typed || undefined,
      orcaTail: (typed) => claudeScreen(typed ? '' : '결과 나오면 추천안대로 ㄱㄱ'),
    });
    const backups: string[] = [];
    const backup = async (text: string) => void backups.push(text);
    const first = await sendToTerminal(orcaLive(), 'hi', deps, { backup });
    assert.deepEqual(first, {
      status: 'needs-confirm',
      draft: '결과 나오면 추천안대로 ㄱㄱ',
      agent: 'Claude',
      maybeSuggestion: true,
    });
    for (const message of ['hi', '결과 나오면 추천안대로 ㄱㄱ']) {
      const result = await sendToTerminal(orcaLive(), message, deps, {
        backup,
        replaceDraft: '결과 나오면 추천안대로 ㄱㄱ',
      });
      assert.equal(result.status, 'sent', message);
      const typed = calls.flatMap((c) => c.args.filter((a) => a.startsWith('--text=')));
      assert.ok(typed.includes('--text=l') && typed.includes('--text=\x7f'), 'probed');
    }
    assert.equal(calls.filter((c) => c.args.includes('--enter')).length, 2);
    assert.deepEqual(backups, ['결과 나오면 추천안대로 ㄱㄱ', '결과 나오면 추천안대로 ㄱㄱ']);
  });
});

test('A faint suggestion in the tmux prompt is typed over without asking', async () => {
  await withSessions({ '4242.json': record(4242) }, async (dir) => {
    const { deps, calls } = fakeDeps(dir, {
      screen: (typed) => (typed ? claudeScreen(typed) : suggested('run the tests')),
    });
    const result = await sendToTerminal(tmuxLive(), 'hi', deps, { backup: async () => {} });
    assert.deepEqual(result, { status: 'sent', message: 'tmux work:1.0에 보냈어요' });
    assert.ok(!calls.some((c) => clears(c.args)), 'nothing cleared');
    assert.ok(sent(calls));
  });
  // On Orca the same text reads like a draft (Orca's `draft` holds it too): the person is asked.
  const { deps, calls } = fakeDeps('/x', { orcaDraft: (typed) => typed || 'run the tests' });
  assert.deepEqual(await sendToTerminal(orcaLive(), 'hi', deps, { backup: async () => {} }), {
    status: 'needs-confirm',
    draft: 'run the tests',
    agent: 'Claude',
    maybeSuggestion: true,
  });
  assert.ok(!typedAny(calls));
});

test('tmux: a suggestion read as a draft is cleared with one letter and sent', async () => {
  await withSessions({ '4242.json': record(4242) }, async (dir) => {
    // Reported on tmux: a Korean suggestion with characters not drawn faint (here grey by
    // colour) read as a draft, and "지우고 내 글 보내기" ended in "비우지 못해".
    const text = 'ㄱㄱ  머지하고  앱  띄워줘';
    const { deps, calls } = fakeDeps(dir, {
      screen: (typed) =>
        typed
          ? claudeScreen(typed)
          : claudeScreen('').replace(/❯$/m, `\x1b[39m❯ \x1b[38;5;246m${text}\x1b[39m`),
    });
    const backups: string[] = [];
    const backup = async (saved: string) => void backups.push(saved);
    assert.deepEqual(await sendToTerminal(tmuxLive(), 'hi', deps, { backup }), {
      status: 'needs-confirm',
      draft: text,
      agent: 'Claude',
    });
    const result = await sendToTerminal(tmuxLive(), 'hi', deps, { backup, replaceDraft: text });
    assert.equal(result.status, 'sent');
    const keys = calls.filter((c) => c.args.includes('send-keys')).map((c) => c.args.slice(5));
    assert.deepEqual(keys.slice(0, 4), [['C-k', 'C-u'], ['C-k', 'C-u'], ['l'], ['BSpace']]);
    assert.ok(sent(calls));
    assert.deepEqual(backups, [text]);
  });
});

/** Every step of a send, in order: what reached the clipboard and the terminal. */
function steps(deps: TerminalDeps) {
  const log: string[] = [];
  const run = deps.run;
  deps.run = async (file, args, options) => {
    if (args.includes('capture-pane') || args[1] === 'read') log.push('read');
    else if (clears(args)) log.push('clear');
    else if (args.includes('paste-buffer') || args.some((a) => a.startsWith('--text=')))
      log.push('type');
    else if (args.includes('Enter') || args.includes('--enter')) log.push('enter');
    return run(file, args, options);
  };
  const backup = async (text: string) => void log.push(`clipboard:${text}`);
  return { log, backup };
}

test('Clear & send: clipboard, clear, verify empty, type, verify, then Enter', async () => {
  await withSessions({ '4242.json': record(4242) }, async (dir) => {
    for (const live of [tmuxLive(), orcaLive()]) {
      let draft = 'half-written idea';
      // Orca 1.4.216 reports the composer as `draft`; older Orca is never cleared from here.
      const { deps, calls } = fakeDeps(dir, {
        screen: (typed) => claudeScreen(typed || draft),
        ...(live.host.kind === 'orca' && { orcaDraft: (typed: string) => typed || draft }),
      });
      // The fake prompt shows the draft until the clearing keys arrive.
      const run = deps.run;
      deps.run = async (file, args, options) => {
        if (clears(args)) draft = '';
        return run(file, args, options);
      };
      const { log, backup } = steps(deps);
      const result = await sendToTerminal(live, 'hi', deps, {
        replaceDraft: 'half-written idea',
        backup,
      });
      assert.equal(result.status, 'sent', live.host.kind);
      assert.equal(result.status === 'sent' && result.cleared, true);
      // tmux proves the emptied box with one more pair (a scrolled box may hide rows).
      const settle = live.host.kind === 'tmux' ? ['clear', 'read'] : [];
      assert.deepEqual(
        log.filter((step, i) => step !== log[i - 1]),
        [
          'read',
          'clipboard:half-written idea',
          'clear',
          'read',
          ...settle,
          'type',
          'read',
          'enter',
        ],
        live.host.kind,
      );
      // One Ctrl+K·Ctrl+U pair at a time.
      if (live.host.kind === 'tmux')
        assert.ok(calls.some((c) => c.args.join(' ').endsWith('send-keys -t %3 C-k C-u')));
      else assert.ok(calls.some((c) => c.args.includes('--text=\x0b\x15')));
    }
  });
});

test('A draft that changed since it was shown is shown again, untouched', async () => {
  const { deps, calls } = fakeDeps('/x', { screen: () => claudeScreen('a newer idea') });
  const { log, backup } = steps(deps);
  const result = await sendToTerminal(tmuxLive(), 'hi', deps, {
    replaceDraft: 'half-written idea',
    backup,
  });
  assert.deepEqual(result, {
    status: 'needs-confirm',
    draft: 'a newer idea',
    agent: 'Claude',
    changed: true,
  });
  assert.deepEqual(log, ['read']);
  assert.ok(!typedAny(calls) && !sent(calls));
});

test('A prompt that cannot be emptied gets nothing typed and nothing sent', async () => {
  await withSessions({ '4242.json': record(4242) }, async (dir) => {
    const kept = /비우지 못해 보내지 않았어요.*입력창에 있던 글은 클립보드에 있어요/;
    // The keys reach the terminal but the prompt keeps the text (on tmux, drawn plain).
    const { deps, calls } = fakeDeps(dir, { screen: () => claudeScreen('half-written idea') });
    const { log, backup } = steps(deps);
    await assert.rejects(
      sendToTerminal(tmuxLive(), 'hi', deps, { replaceDraft: 'half-written idea', backup }),
      kept,
    );
    assert.equal(log[1], 'clipboard:half-written idea');
    assert.ok(log.includes('clear'));
    assert.ok(!typedAny(calls) && !sent(calls));
    // Orca: text that never moved is probed with one letter; when even that never shows (the
    // keys never arrive), nothing more is typed.
    const orca = fakeDeps(dir, { orcaDraft: () => 'half-written idea' });
    await assert.rejects(
      sendToTerminal(orcaLive(), 'hi', orca.deps, {
        replaceDraft: 'half-written idea',
        backup: async () => {},
      }),
      kept,
    );
    const typed = orca.calls.flatMap((c) =>
      c.args.filter((a) => a.startsWith('--text=') && /[^\x0b\x15]/.test(a.slice(7))),
    );
    assert.deepEqual(typed, ['--text=l']);
    assert.ok(!sent(orca.calls));
    // A clipboard that fails leaves the prompt alone.
    const failing = fakeDeps(dir, { screen: () => claudeScreen('half-written idea') });
    await assert.rejects(
      sendToTerminal(tmuxLive(), 'hi', failing.deps, {
        replaceDraft: 'half-written idea',
        backup: async () => {
          throw new Error('no clipboard');
        },
      }),
      /클립보드에 복사하지 못해/,
    );
    assert.ok(!failing.calls.some((c) => clears(c.args)) && !typedAny(failing.calls));
  });
});

test('A collapsed paste or an image in the prompt is never cleared from here', async () => {
  for (const [live, options] of [
    [tmuxLive(), { screen: () => claudeScreen('see [Pasted text #1 +12 lines]') }],
    [orcaLive(), { orcaDraft: () => 'look at [Image #1]' }],
  ] as const) {
    const { deps, calls } = fakeDeps('/x', options);
    const asked = await sendToTerminal(live, 'hi', deps, { backup: async () => {} });
    assert.equal(asked.status === 'needs-confirm' && asked.partial, true, live.host.kind);
    // Only a paste or an attachment makes a placeholder: never called a suggestion, Orca too.
    assert.equal(asked.status === 'needs-confirm' && asked.maybeSuggestion, undefined);
    const shown = await inspectTerminalDraft(live, claudeCodeComposer, deps);
    assert.equal(shown?.partial, true);
    assert.equal(shown?.maybeSuggestion, undefined);
    assert.equal(
      (
        await sendToTerminal(live, 'hi', deps, {
          replaceDraft: asked.status === 'needs-confirm' ? asked.draft : '',
          backup: async () => {},
        })
      ).status,
      'needs-confirm',
    );
    assert.ok(!typedAny(calls) && !sent(calls) && !calls.some((c) => clears(c.args)));
  }
});

test('Clearing stops when Claude is paused or leaves the terminal mid-way', async () => {
  await withSessions({ '4242.json': record(4242) }, async (dir) => {
    let draft = 'first\nsecond\nthird';
    let pairs = 0;
    const { deps, calls } = fakeDeps(dir, { screen: (typed) => claudeScreen(typed || draft) });
    const run = deps.run;
    deps.run = async (file, args, options) => {
      if (clears(args)) {
        pairs++;
        draft = draft.split('\n').slice(0, -1).join('\n');
        return '';
      }
      // Ctrl+Z after the first pair: the shell takes the terminal's foreground.
      if (pairs >= 1 && args.includes('stat=,pgid=,tpgid=')) return 'T 4242 9999\n';
      return run(file, args, options);
    };
    await assert.rejects(
      sendToTerminal(tmuxLive(), 'hi', deps, {
        replaceDraft: 'first\nsecond\nthird',
        backup: async () => {},
      }),
      /비우는 사이 Claude 상태가 바뀌어 멈췄고.*입력창에 있던 글은 클립보드에 있어요/,
    );
    assert.equal(pairs, 1, 'no key after the pause');
    assert.ok(!typedAny(calls) && !sent(calls));
  });
});

test('After clearing, only the exact text is submitted: a long reply over leftovers is not', async () => {
  // Orca: the draft goes, then text the keys never touch shows up (taken for Claude's
  // suggestion). It was a leftover after all: the reply mixes with it, and the composer shows
  // only the end — which would pass for a long text shown in part, but not after clearing.
  const reply = 'Please run the whole test suite again and report every failure.';
  await withSessions({ '4242.json': record(4242) }, async (dir) => {
    let cleared = false;
    const { deps, calls } = fakeDeps(dir, {
      orcaDraft: (typed) =>
        typed
          ? `stale words here ${typed}`.slice(-50)
          : cleared
            ? 'stale words here'
            : 'half-written idea',
    });
    const run = deps.run;
    deps.run = async (file, args, options) => {
      if (clears(args)) cleared = true;
      return run(file, args, options);
    };
    const saved: string[] = [];
    await assert.rejects(
      sendToTerminal(orcaLive(), reply, deps, {
        replaceDraft: 'half-written idea',
        backup: async (text) => void saved.push(text),
      }),
      /넣은 글만 있는지 확인하지 못해 제출하지 않았어요.*입력창에 있던 글은 클립보드에 있어요/,
    );
    assert.ok(typedAny(calls));
    assert.ok(!sent(calls), 'no Enter');
    // Everything the keys went over was saved first.
    assert.equal(saved.at(-1), 'half-written idea\nstale words here');
  });
});

test('An interrupted clearing confirmed again never backs up less than before', async () => {
  await withSessions({ '4242.json': record(4242) }, async (dir) => {
    let draft = 'first\nsecond\nthird';
    let presses = 0;
    const { deps } = fakeDeps(dir, { screen: (typed) => claudeScreen(typed || draft) });
    const run = deps.run;
    deps.run = async (file, args, options) => {
      if (clears(args)) {
        // Each step takes the last row; after the first, someone types on.
        draft = draft.split('\n').slice(0, -1).join('\n');
        if (++presses === 1) draft += ' typed';
        return '';
      }
      return run(file, args, options);
    };
    const clipboard: string[] = [];
    const backup = async (text: string) => void clipboard.push(text);
    const first = await sendToTerminal(tmuxLive(), 'hi', deps, {
      replaceDraft: 'first\nsecond\nthird',
      backup,
    });
    // The typing stopped it: shown again, with what was cleared so far on the clipboard.
    assert.deepEqual(first, {
      status: 'needs-confirm',
      draft: 'first\nsecond typed',
      agent: 'Claude',
      changed: true,
      clipboard: true,
    });
    const second = await sendToTerminal(tmuxLive(), 'hi', deps, {
      replaceDraft: 'first\nsecond typed',
      backup,
    });
    assert.equal(second.status, 'sent');
    // Every backup holds the earlier one: 'third' was never dropped from the clipboard.
    for (const text of clipboard.slice(1)) assert.match(text, /third/);
    assert.match(clipboard.at(-1)!, /first[\s\S]*second typed/);
  });
});

test('A verified empty prompt takes a long reply as Claude shows it; an inferred one does not', async () => {
  /**
   * Claude collapses a paste of 4 lines or more, or over 800 characters (measured); 2.1.316
   * counts the line breaks, and shows no `+K lines` for one line.
   */
  const collapse = (text: string) => {
    const breaks = text.split('\n').length - 1;
    if (breaks < 3 && text.length <= 800) return text;
    return breaks ? `[Pasted text #1 +${breaks} lines]` : '[Pasted text #1]';
  };
  for (const reply of [
    Array.from({ length: 5 }, (_, i) => `step ${i + 1}: check it`).join('\n'),
    'x'.repeat(1000),
  ])
    await withSessions({ '4242.json': record(4242) }, async (dir) => {
      let draft = 'half-written idea';
      const { deps, calls } = fakeDeps(dir, {
        screen: (typed) => claudeScreen(typed ? collapse(typed) : draft),
      });
      const run = deps.run;
      deps.run = async (file, args, options) => {
        if (clears(args)) draft = '';
        return run(file, args, options);
      };
      const result = await sendToTerminal(tmuxLive(), reply, deps, {
        replaceDraft: 'half-written idea',
        backup: async () => {},
      });
      assert.equal(result.status, 'sent', reply.slice(0, 20));
      assert.ok(sent(calls));
    });
  // The inferred case (Orca, text the keys never touch after the draft went) refuses a long
  // reply shown in part: tested below with what it would hide.
});

test('Its own collapsed paste is submitted, even after an inferred suggestion; nothing else is', async () => {
  // The reported case (#333): Orca, Claude's suggestion on the prompt line (told by the probe),
  // then a 7-line reply that Claude shows as `[Pasted text #4 +6 lines]` only.
  const reply = Array.from({ length: 7 }, (_, i) => `step ${i + 1}: check it`).join('\n');
  // Sent: the probe told the suggestion, the box then held its own placeholder alone.
  await withSessions({ '4242.json': record(4242) }, async (dir) => {
    const { deps, calls } = fakeDeps(dir, {
      orcaDraft: (typed) => (typed === reply ? '[Pasted text #4 +6 lines]' : typed || undefined),
      orcaTail: (typed) => claudeScreen(typed ? '' : '결과 나오면 추천안대로 ㄱㄱ'),
    });
    const asked = await sendToTerminal(orcaLive(), reply, deps, { backup: async () => {} });
    assert.equal(asked.status, 'needs-confirm');
    const result = await sendToTerminal(orcaLive(), reply, deps, {
      backup: async () => {},
      replaceDraft: '결과 나오면 추천안대로 ㄱㄱ',
    });
    assert.equal(result.status, 'sent');
    assert.ok(sent(calls));
  });
  // Refused, with no Enter: a line count that is not the reply's, an id seen before the paste,
  // the placeholder next to leftover text, or two of them.
  for (const [shown, earlier] of [
    ['[Pasted text #4 +7 lines]', ''],
    ['[Pasted text #4 +6 lines]', '⏺ Read [Pasted text #4 +6 lines] again'],
    ['stale words here [Pasted text #4 +6 lines]', ''],
    ['[Pasted text #3 +2 lines][Pasted text #4 +6 lines]', ''],
  ] as const)
    await withSessions({ '4242.json': record(4242) }, async (dir) => {
      const { deps, calls } = fakeDeps(dir, {
        orcaDraft: (typed) => (typed === reply ? shown : typed || undefined),
        orcaTail: (typed) =>
          [earlier, claudeScreen(typed ? '' : '결과 나오면 추천안대로 ㄱㄱ')]
            .filter(Boolean)
            .join('\n'),
      });
      await assert.rejects(
        sendToTerminal(orcaLive(), reply, deps, {
          backup: async () => {},
          replaceDraft: '결과 나오면 추천안대로 ㄱㄱ',
        }),
        /넣은 글만 있는지 확인하지 못해 제출하지 않았어요/,
        shown,
      );
      assert.ok(typedAny(calls));
      assert.ok(!sent(calls), `no Enter: ${shown}`);
    });
});

test('tmux: an empty box, then its own placeholder: submitted; an id on screen before: not', async () => {
  const reply = Array.from({ length: 7 }, (_, i) => `line ${i + 1}`).join('\n');
  for (const [earlier, ok] of [
    ['', true],
    ['⏺ You pasted [Pasted text #4 +6 lines] before.', false],
  ] as const)
    await withSessions({ '4242.json': record(4242) }, async (dir) => {
      const { deps, calls } = fakeDeps(dir, {
        screen: (typed) =>
          [earlier, claudeScreen(typed === reply ? '[Pasted text #4 +6 lines]' : typed)]
            .filter(Boolean)
            .join('\n'),
      });
      const result = sendToTerminal(tmuxLive(), reply, deps);
      if (ok) assert.equal((await result).status, 'sent');
      else await assert.rejects(result, /그사이|상태가 바뀌/);
      assert.equal(sent(calls), ok);
    });
});

test('Blank rows in the box are no empty prompt, and a box that may hide text is never cleared', async () => {
  // 'secret\n\n\n\n\nmore' with the cursor on the blank lines: a box of 3 rows (height 16)
  // shows only blank rows; the secret is above, out of view.
  const blank = [
    '⏺ Done.',
    '',
    `${RULE} ao-send-test ─`,
    '❯ ',
    '  ',
    '  ',
    RULE,
    '  ⏸ manual mode on',
  ].join('\n');
  const { deps, calls } = fakeDeps('/x', { screen: () => blank, paneHeight: 16 });
  const asked = await sendToTerminal(tmuxLive(), 'hi', deps, { backup: async () => {} });
  assert.equal(asked.status, 'needs-confirm');
  assert.equal(asked.status === 'needs-confirm' && asked.partial, true);
  assert.equal(
    (
      await sendToTerminal(tmuxLive(), 'hi', deps, {
        replaceDraft: asked.status === 'needs-confirm' ? asked.draft : '',
        backup: async () => {},
      })
    ).status,
    'needs-confirm',
  );
  assert.ok(!typedAny(calls) && !sent(calls) && !calls.some((c) => clears(c.args)));
});

test('The clipboard notice holds only while the clipboard still holds the earlier text', async () => {
  await withSessions({ '4242.json': record(4242) }, async (dir) => {
    let draft = 'first\nsecond';
    const { deps } = fakeDeps(dir, { screen: (typed) => claudeScreen(typed || draft) });
    const run = deps.run;
    deps.run = async (file, args, options) => {
      // The first step lets someone type on: the clearing stops with the backup made.
      if (clears(args)) {
        draft = 'first typed';
        return '';
      }
      return run(file, args, options);
    };
    let clipboard = '';
    const backup = async (text: string) => {
      clipboard = text;
    };
    const first = await sendToTerminal(tmuxLive(), 'hi', deps, {
      replaceDraft: 'first\nsecond',
      backup,
      clipboardText: () => clipboard,
    });
    assert.equal(first.status === 'needs-confirm' && first.clipboard, true);
    const again = () =>
      sendToTerminal(tmuxLive(), 'hi', deps, { backup, clipboardText: () => clipboard });
    assert.equal(((await again()) as { clipboard?: boolean }).clipboard, true);
    // The person copied something else: the earlier text is gone from there, and so is the note.
    clipboard = 'something else';
    assert.equal(((await again()) as { clipboard?: boolean }).clipboard, undefined);
  });
});

test('The send flow only types for agents whose composer it can read', async () => {
  for (const composer of [codexQueueComposer, composerFor('openclaw')]) {
    const { deps, calls } = fakeDeps('/x');
    await assert.rejects(
      sendToTerminal(tmuxLive(), 'hi', deps, { composer }),
      /여기서 보낼 수 없어요/,
    );
    assert.ok(!typedAny(calls) && !sent(calls), composer.agent);
    assert.ok(!calls.some((c) => c.args.includes('capture-pane')));
  }
});

test('While working, the default footer still lets a follow-up through', async () => {
  await withSessions({ '4242.json': record(4242, { status: 'busy' }) }, async (dir) => {
    const { deps, calls } = fakeDeps(dir, {
      screen: (typed) =>
        `${claudeScreen(typed)}${typed ? '' : '\n  ⏵⏵ auto mode on (shift+tab to cycle) · esc to interrupt'}`,
    });
    assert.match(await said(sendToTerminal(tmuxLive('busy'), 'stop, do B', deps)), /대기열/);
    assert.ok(sent(calls));
  });
});

test('A leading ! never reaches the prompt, where it would switch to shell mode', async () => {
  const { deps, calls } = fakeDeps('/x');
  await assert.rejects(sendToTerminal(tmuxLive(), '!rm -rf build', deps), /셸 명령/);
  assert.equal(calls.length, 0);
});

test('A scrolled-back tmux pane or an unreadable screen gets nothing', async () => {
  const scrolled = fakeDeps('/x', { paneMode: '1' });
  await assert.rejects(sendToTerminal(tmuxLive(), 'hi', scrolled.deps), TerminalInputError);
  assert.ok(!typedAny(scrolled.calls));
  const unreadable = fakeDeps('/x', {
    fail: (file, args) =>
      file === '/bin/orca' && args[1] === 'read' ? new Error('old Orca') : undefined,
  });
  await assert.rejects(sendToTerminal(orcaLive(), 'hi', unreadable.deps), /화면을 읽지 못해서/);
  assert.ok(!typedAny(unreadable.calls));
  // Past output standing in for a screen Orca cannot render is never trusted.
  const fallback = fakeDeps('/x', { orcaSource: 'screen-unavailable' });
  await assert.rejects(sendToTerminal(orcaLive(), 'hi', fallback.deps), /화면을 읽지 못해서/);
  assert.ok(!typedAny(fallback.calls));
});

test('Orca taking the text but refusing Enter says the text is waiting there', async () => {
  await withSessions({ '4242.json': record(4242) }, async (dir) => {
    const { deps } = fakeDeps(dir, { enterRefused: true });
    await assert.rejects(
      sendToTerminal(orcaLive(), 'hi', deps),
      /글은 넣었지만 Enter를 보내지 못했어요/,
    );
  });
});

test('A permission prompt opening right after Enter is reported, not hidden', async () => {
  await withSessions({ '4242.json': record(4242, { status: 'busy' }) }, async (dir) => {
    const { deps } = fakeDeps(dir);
    const run = deps.run;
    deps.run = async (file, args, options) => {
      const out = await run(file, args, options);
      if (args.includes('send-keys'))
        await writeFile(path.join(dir, '4242.json'), record(4242, { status: 'waiting' }));
      return out;
    };
    assert.match(await said(sendToTerminal(tmuxLive('busy'), 'hi', deps)), /바로 승인 창이 떴어요/);
  });
});

test('tmux does not press Enter when the record shows a prompt after the paste', async () => {
  for (const [from, to] of [
    ['idle', 'waiting'],
    ['busy', 'waiting'],
    ['shell', 'waiting'],
  ]) {
    await withSessions({ '4242.json': record(4242, { status: from }) }, async (dir) => {
      const { deps, calls } = fakeDeps(dir);
      const wait = deps.wait;
      deps.wait = async (ms) => {
        await writeFile(path.join(dir, '4242.json'), record(4242, { status: to }));
        await wait(ms);
      };
      await assert.rejects(sendToTerminal(tmuxLive(from), 'hi', deps), TerminalInputError);
      assert.ok(!sent(calls), `${from} → ${to}`);
    });
  }
});

test('A turn starting or ending around the paste still submits', async () => {
  for (const [from, to] of [
    ['idle', 'busy'],
    ['busy', 'idle'],
    ['busy', 'shell'],
  ]) {
    await withSessions({ '4242.json': record(4242, { status: from }) }, async (dir) => {
      const { deps, calls } = fakeDeps(dir);
      const wait = deps.wait;
      deps.wait = async (ms) => {
        await writeFile(path.join(dir, '4242.json'), record(4242, { status: to }));
        await wait(ms);
      };
      const message = await said(sendToTerminal(tmuxLive(from), 'hi', deps));
      assert.ok(sent(calls), `${from} → ${to}`);
      assert.equal(/대기열/.test(message), to === 'busy', message);
    });
  }
});

test('A working session takes a follow-up into its queue', async () => {
  assert.equal(terminalTarget(orcaLive('busy')).canSend, true);
  // At rest with a background shell running, the prompt is open too.
  assert.equal(terminalTarget(orcaLive('shell')).canSend, true);
  await withSessions({ '4242.json': record(4242, { status: 'busy' }) }, async (dir) => {
    for (const live of [orcaLive('busy'), tmuxLive('busy')]) {
      const { deps, calls } = fakeDeps(dir);
      assert.match(await said(sendToTerminal(live, 'stop, do B', deps)), /대기열/);
      assert.ok(sent(calls), live.host.kind);
    }
  });
});

test('Sends to one session wait their turn instead of typing into each other', async () => {
  await withSessions({ '4242.json': record(4242) }, async (dir) => {
    for (const live of [orcaLive(), tmuxLive()]) {
      const { deps, calls } = fakeDeps(dir);
      const results = await Promise.all([
        sendToTerminal(live, 'first', deps),
        sendToTerminal(live, 'second', deps),
      ]);
      assert.equal(results.length, 2, live.host.kind);
      const order = calls
        .filter(
          (c) =>
            c.args.includes('send-keys') ||
            c.args.includes('--enter') ||
            c.args.includes('load-buffer') ||
            c.args.some((a) => a.startsWith('--text=')),
        )
        .map((c) =>
          c.args.includes('send-keys') || c.args.includes('--enter') ? 'enter' : 'type',
        );
      assert.deepEqual(order, ['type', 'enter', 'type', 'enter'], live.host.kind);
    }
  });
});

test('A send that waited its turn looks again before typing', async () => {
  await withSessions({ '4242.json': record(4242) }, async (dir) => {
    const { deps, calls } = fakeDeps(dir);
    const run = deps.run;
    deps.run = async (file, args, options) => {
      const out = await run(file, args, options);
      // The first text was `/clear`: the same process moves on to a new session.
      if (args.includes('send-keys'))
        await writeFile(
          path.join(dir, '4242.json'),
          record(4242, { sessionId: 'another-session-0001' }),
        );
      return out;
    };
    const [first, second] = await Promise.allSettled([
      sendToTerminal(tmuxLive(), '/clear', deps),
      sendToTerminal(tmuxLive(), 'follow-up', deps),
    ]);
    assert.equal(first.status, 'fulfilled');
    assert.equal(second.status, 'rejected');
    assert.equal(calls.filter((c) => c.args.includes('paste-buffer')).length, 1);
  });
});

test('A pause during the screen checks stops Enter', async () => {
  await withSessions({ '4242.json': record(4242) }, async (dir) => {
    let paused = false;
    const { deps, calls } = fakeDeps(dir, {
      screen: (typed, read) => {
        if (read === 2) paused = true;
        return claudeScreen(read < 2 ? '' : typed);
      },
    });
    const run = deps.run;
    deps.run = (file, args, options) =>
      args.includes('stat=,pgid=,tpgid=') && paused
        ? Promise.resolve('T 4242 4242\n')
        : run(file, args, options);
    await assert.rejects(sendToTerminal(tmuxLive(), 'hi', deps), TerminalInputError);
    assert.ok(!sent(calls));
  });
});

test('A failed tmux paste removes the buffer holding the text', async () => {
  const { deps, calls } = fakeDeps('/x', {
    fail: (_file, args) => (args.includes('paste-buffer') ? new Error('no pane') : undefined),
  });
  await assert.rejects(sendToTerminal(tmuxLive(), 'secret draft', deps));
  const buffer = calls.find((c) => c.args.includes('load-buffer'))!.args[4];
  assert.ok(calls.some((c) => c.args.join(' ') === `-S ${SOCKET} delete-buffer -b ${buffer}`));
  assert.ok(!sent(calls));
});

test('A prompt awaiting an answer, or any status not known to be open, never receives input', async () => {
  for (const status of ['waiting', 'starting', '']) {
    // A permission prompt or plan approval on screen would take the text as its answer.
    assert.equal(terminalTarget(orcaLive(status)).canSend, false, status);
    const { deps, calls } = fakeDeps('/x');
    await assert.rejects(sendToTerminal(orcaLive(status), 'hi', deps), TerminalInputError);
    await assert.rejects(sendToTerminal(tmuxLive(status), 'hi', deps), TerminalInputError);
    assert.equal(calls.length, 0);
  }
});

test('Input is refused unless the Claude process owns the terminal foreground', async () => {
  for (const fg of ['T 4242 4242', 'S 4242 5000', 'S+ 4242 -1', '']) {
    const { deps, calls } = fakeDeps('/x', { fg });
    await assert.rejects(sendToTerminal(orcaLive(), 'hi', deps), TerminalInputError, fg);
    assert.ok(!calls.some((c) => c.file === '/bin/orca' || c.file === '/bin/tmux'), fg);
  }
});

test('Focus switches the exact Orca terminal or tmux pane', async () => {
  const orca = fakeDeps('/x');
  await focusTerminal(orcaLive(), orca.deps);
  assert.deepEqual(orca.calls[0].args, ['terminal', 'switch', `--terminal=${HANDLE}`, '--json']);
  assert.equal(orca.calls[1].file, '/usr/bin/open');
  assert.deepEqual(orca.calls[1].args, ['-a', 'Orca']);
  const lost = fakeDeps('/x', {
    orcaSwitch: { ok: true, result: { focus: { navigated: false } } },
  });
  await assert.rejects(focusTerminal(orcaLive(), lost.deps), TerminalInputError);
  const transportError = new Error('private command details');
  const broken = fakeDeps('/x', { fail: () => transportError });
  await assert.rejects(
    focusTerminal(orcaLive(), broken.deps),
    (error) => error === transportError && !(error instanceof TerminalInputError),
  );
  // Client lookup, Terminal attach and app raising are covered in tests/terminal-focus.test.ts.
  const tmux = fakeDeps('/x');
  const run = tmux.deps.run;
  tmux.deps.run = (file, args, o) =>
    args.includes('list-clients')
      ? run(file, args, o).then(() => '/dev/ttys020\t7000\t1\n')
      : run(file, args, o);
  await focusTerminal(tmuxLive(), tmux.deps);
  assert.deepEqual(
    tmux.calls.filter((c) => c.file === '/bin/tmux').map((c) => c.args.slice(2)),
    [
      ['select-window', '-t', '%3'],
      ['select-pane', '-t', '%3'],
      ['list-clients', '-t', '%3', '-F', '#{client_tty}\t#{client_pid}\t#{client_activity}'],
      ['switch-client', '-c', '/dev/ttys020', '-t', '%3'],
    ],
  );
  assert.ok(!tmux.calls.some((c) => c.args.includes('send-keys')));
});

test('The shared service (also the web preview RPC) can neither reach terminals nor enable sending', async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'office-terminal-rpc-'));
  const service = new OfficeService(path.join(temp, 'data'), temp);
  try {
    for (const method of ['terminal', 'jump', 'send', 'terminal-send', 'terminalSend'])
      await assert.rejects(service.call(method, ['id', 'text']), /지원하지 않는 요청/);
    await assert.rejects(service.call('preferences', [{ terminalSend: true }]));
    assert.equal('terminalSend' in service.store.preferences(), false);
  } finally {
    service.stop();
    await rm(temp, { recursive: true, force: true });
  }
});

test('Cheap polls reuse host checks, while actions always look again', async () => {
  await withSessions({ '4242.json': record(4242) }, async (dir) => {
    const { deps, calls } = fakeDeps(dir, { env: ORCA_ENV, orcaShow: orcaShow() });
    const orcaCalls = () => calls.filter((c) => c.file === '/bin/orca').length;
    assert.ok(await locateTerminal(SESSION, { deps }));
    await new Promise((r) => setTimeout(r, 1600)); // past the merge window
    assert.ok(await locateTerminal(SESSION, { deps }));
    assert.equal(orcaCalls(), 1, 'a poll within 15s reuses the host check');
    assert.ok(await locateTerminal(SESSION, { deps, fresh: true }));
    assert.equal(orcaCalls(), 2, 'a fresh lookup (send/jump) asks Orca again');
    // The process record is re-read by a fresh lookup too: a session that started working is seen.
    await writeFile(path.join(dir, '4242.json'), record(4242, { status: 'busy' }));
    assert.equal((await locateTerminal(SESSION, { deps, fresh: true }))?.process.status, 'busy');
  });
});

test('A failed process inspection is not remembered', async () => {
  await withSessions({ '4242.json': record(4242) }, async (dir) => {
    let broken = true;
    const { deps } = fakeDeps(dir, {
      env: ORCA_ENV,
      orcaShow: orcaShow(),
      fail: (file, args) => (broken && args.includes('-axo') ? new Error('ps failed') : undefined),
    });
    assert.equal(await locateTerminal(SESSION, { deps, fresh: true }), null);
    broken = false;
    await new Promise((r) => setTimeout(r, 1100)); // the shared process table expires
    assert.ok(await locateTerminal(SESSION, { deps, fresh: true }));
  });
});

test('Optional mobile authority is checked before paste and again before Enter', async () => {
  for (const live of [orcaLive(), tmuxLive()]) {
    await withSessions({ '4242.json': record(4242) }, async (dir) => {
      const first = fakeDeps(dir);
      await assert.rejects(
        sendToTerminal(live, 'hi', first.deps, {
          beforeSend: () => {
            throw new Error('revoked');
          },
        }),
        /revoked/,
      );
      assert.ok(!typedAny(first.calls) && !sent(first.calls));
      const second = fakeDeps(dir);
      let checks = 0;
      await assert.rejects(
        sendToTerminal(live, 'hi', second.deps, {
          beforeSend: () => {
            if (++checks === 2) throw new Error('revoked');
          },
        }),
        /revoked/,
      );
      assert.ok(typedAny(second.calls) && !sent(second.calls));
    });
  }
});

test('Partial replacement needs its own opt-in, then verifies empty and sends with a partial backup notice', async () => {
  await withSessions({ '4242.json': record(4242) }, async (dir) => {
    for (const live of [tmuxLive(), orcaLive()]) {
      let draft = 'see [Pasted text #1 +12 lines]';
      const { deps, calls } = fakeDeps(dir, {
        screen: (typed) => claudeScreen(typed || draft),
        ...(live.host.kind === 'orca' && { orcaDraft: (typed: string) => typed || draft }),
      });
      const { log, backup } = steps(deps);
      const first = await sendToTerminal(live, 'hi', deps, { backup });
      assert.equal(first.status === 'needs-confirm' && first.partial, true);
      assert.ok(!typedAny(calls) && !sent(calls));
      const again = await sendToTerminal(live, 'hi', deps, { replaceDraft: draft, backup });
      assert.equal(again.status, 'needs-confirm');
      assert.ok(!calls.some((c) => clears(c.args)));
      const run = deps.run;
      deps.run = async (file, args, options) => {
        if (clears(args)) draft = '';
        return run(file, args, options);
      };
      const result = await sendToTerminal(live, 'hi', deps, {
        replaceDraft: draft,
        allowPartialDraft: true,
        backup,
      });
      assert.equal(result.status, 'sent');
      assert.equal(result.status === 'sent' && result.partialBackup, true);
      assert.ok(sent(calls));
      assert.ok(log.indexOf('clipboard:see [Pasted text #1 +12 lines]') < log.indexOf('clear'));
    }
  });
});

test('Even opted-in partial clearing rechecks changed content and never submits if clearing stays stuck', async () => {
  await withSessions({ '4242.json': record(4242) }, async (dir) => {
    const draft = '[Image #1]';
    const { deps, calls } = fakeDeps(dir, { screen: () => claudeScreen(draft) });
    assert.equal(
      (
        await sendToTerminal(tmuxLive(), 'hi', deps, {
          replaceDraft: 'different',
          allowPartialDraft: true,
          backup: async () => {},
        })
      ).status,
      'needs-confirm',
    );
    assert.ok(!calls.some((c) => clears(c.args)));
    await assert.rejects(
      sendToTerminal(tmuxLive(), 'hi', deps, {
        replaceDraft: draft,
        allowPartialDraft: true,
        backup: async () => {},
      }),
      /비우지 못해/,
    );
    assert.ok(!typedAny(calls) && !sent(calls));
  });
});

test('lookupTerminal: none only without a live Claude; an unverified terminal is unknown', async () => {
  await withSessions({ '4242.json': record(4242) }, async (dir) => {
    const found = fakeDeps(dir, { env: ORCA_ENV, orcaShow: orcaShow() });
    assert.equal((await lookupTerminal(SESSION, { deps: found.deps, fresh: true })).kind, 'found');
    // Running in another terminal app: the conversation is somewhere, never "no terminal".
    const elsewhere = fakeDeps(dir, {
      table: processTable('/Applications/iTerm.app/Contents/MacOS/iTerm2'),
    });
    assert.equal(
      (await lookupTerminal(SESSION, { deps: elsewhere.deps, fresh: true })).kind,
      'unknown',
    );
    const gone = fakeDeps(dir, { alive: [] });
    assert.equal((await lookupTerminal(SESSION, { deps: gone.deps, fresh: true })).kind, 'none');
  });
});

test('Claude liveness adapter: any live process runs; none only after the absence check', async () => {
  await withSessions({ '4242.json': record(4242) }, async (dir) => {
    const found = fakeDeps(dir, { env: ORCA_ENV, orcaShow: orcaShow() });
    assert.deepEqual(await claudeLiveness.lookup(SESSION, true, found.deps), {
      kind: 'found',
      terminal: { where: 'orca' },
    });
    // Running in another terminal app: still running, so a launch must not start it again. The
    // app is read from its process (#376): iTerm2, whose tab on its tty can be selected.
    const elsewhere = fakeDeps(dir, {
      table: processTable('/Applications/iTerm.app/Contents/MacOS/iTerm2'),
    });
    Object.assign(elsewhere.deps, { platform: 'darwin' });
    assert.deepEqual(await claudeLiveness.lookup(SESSION, true, elsewhere.deps), {
      kind: 'found',
      terminal: {
        where: 'other',
        host: { app: 'iterm', canGo: true },
        way: { kind: 'app', bundle: '/Applications/iTerm.app', name: 'iTerm', tty: '/dev/ttys012' },
      },
    });
    // Nothing tells where (no app among its parents): running all the same, with no way there.
    const nowhere = fakeDeps(dir, { table: processTable('/usr/sbin/sshd') });
    Object.assign(nowhere.deps, { platform: 'darwin' });
    assert.deepEqual(await claudeLiveness.lookup(SESSION, true, nowhere.deps), {
      kind: 'found',
      terminal: { where: 'other', host: { app: 'unknown' }, way: { kind: 'none' } },
    });
    const gone = fakeDeps(dir, { alive: [] });
    assert.deepEqual(await claudeLiveness.lookup(SESSION, true, gone.deps), { kind: 'none' });
    const psFails = fakeDeps(dir, {
      fail: (file, args) =>
        file === '/bin/ps' && args.includes('lstart=') ? new Error('ps') : undefined,
    });
    assert.deepEqual(await claudeLiveness.lookup(SESSION, true, psFails.deps), {
      kind: 'unknown',
    });
  });
});

test('claudeAbsent: "none" only after a successful absence check', async () => {
  await withSessions({ '4242.json': record(4242) }, async (dir) => {
    // A reused PID (another start time) or a gone process is absent.
    assert.equal(await claudeAbsent(SESSION, fakeDeps(dir, { alive: [] }).deps), true);
    assert.equal(
      await claudeAbsent(
        SESSION,
        fakeDeps(dir, { lstart: { 4242: 'Wed Oct  7 10:00:00 2026' } }).deps,
      ),
      true,
    );
    assert.equal(await claudeAbsent('another-session', fakeDeps(dir).deps), true);
    // Alive with its start time: present.
    assert.equal(await claudeAbsent(SESSION, fakeDeps(dir).deps), false);
    // `ps` failing while the PID is alive proves nothing.
    const psFails = fakeDeps(dir, {
      fail: (file, args) =>
        file === '/bin/ps' && args.includes('lstart=') ? new Error('ps') : undefined,
    });
    assert.equal(await claudeAbsent(SESSION, psFails.deps), false);
    assert.equal(
      (await lookupTerminal(SESSION, { deps: psFails.deps, fresh: true })).kind,
      'unknown',
    );
  });
  // An unparsable record that mentions the session is not evidence of absence.
  await withSessions({ '4242.json': `{"sessionId":"${SESSION}",` }, async (dir) => {
    assert.equal(await claudeAbsent(SESSION, fakeDeps(dir).deps), false);
  });
  await withSessions({ '4242.json': '{broken' }, async (dir) => {
    assert.equal(await claudeAbsent(SESSION, fakeDeps(dir).deps), true);
  });
  // No records folder at all: nothing runs. A folder that cannot be read: unknown.
  assert.equal(await claudeAbsent(SESSION, fakeDeps('/nonexistent/claude-sessions').deps), true);
  await withSessions({ 'not-a-dir': '' }, async (dir) => {
    assert.equal(await claudeAbsent(SESSION, fakeDeps(path.join(dir, 'not-a-dir')).deps), false);
  });
});

test('claudeAbsent shares one record read per burst; a fresh check reads again', async () => {
  const records = Object.fromEntries(
    Array.from({ length: 100 }, (_, i) => [
      `${5000 + i}.json`,
      record(5000 + i, { sessionId: `ended-session-${String(i).padStart(3, '0')}` }),
    ]),
  );
  await withSessions(records, async (dir) => {
    const { deps } = fakeDeps(dir, { alive: [] });
    let lists = 0;
    let reads = 0;
    deps.records = {
      list: async (folder) => {
        lists++;
        return readdir(folder);
      },
      read: async (file) => {
        reads++;
        return readFile(file, 'utf8');
      },
    };
    const results = await Promise.all(
      Array.from({ length: 100 }, (_, i) =>
        claudeAbsent(`ended-session-${String(i).padStart(3, '0')}`, deps),
      ),
    );
    assert.ok(results.every(Boolean));
    assert.equal(lists, 1);
    assert.equal(reads, 100);
    assert.equal(await claudeAbsent('ended-session-000', deps, true), true);
    assert.equal(lists, 2);
    assert.equal(reads, 200);
  });
});

test('claudeAbsent: a record that cannot be read for any reason but removal is not absence', async () => {
  await withSessions({ '4242.json': record(4242) }, async (dir) => {
    const denied = fakeDeps(dir, { alive: [] });
    denied.deps.records = {
      list: (folder) => readdir(folder),
      read: async () => {
        throw Object.assign(new Error('denied'), { code: 'EACCES' });
      },
    };
    assert.equal(await claudeAbsent(SESSION, denied.deps, true), false);
    const removed = fakeDeps(dir, { alive: [] });
    removed.deps.records = {
      list: (folder) => readdir(folder),
      read: async () => {
        throw Object.assign(new Error('gone'), { code: 'ENOENT' });
      },
    };
    assert.equal(await claudeAbsent(SESSION, removed.deps, true), true);
  });
});

/**
 * A Claude Code box that scrolls (fullscreen renderer): `rows` wrapped rows, the cursor on the
 * last, at most `cap` rows in view from `offset`. The window follows the cursor only when it
 * leaves (`lazy`), so deleting from the end shrinks the box down to one blank row while rows
 * above stay out of sight — the shape a scrolled box was suspected to take in the 2026-10-23
 * report. A paste re-anchors the window on the end. Each Ctrl+K·Ctrl+U pair empties the cursor's
 * row, or (already blank) joins it to the row above.
 */
function scrolledBox(rows: string[], cap: number) {
  const box = { rows: [...rows], offset: Math.max(0, rows.length - cap), loaded: '', enters: 0 };
  const cursor = () => box.rows.length - 1;
  const pair = () => {
    const row = cursor();
    if (box.rows[row]) box.rows[row] = '';
    else if (row > 0) box.rows.pop();
    if (cursor() < box.offset) box.offset = cursor();
  };
  const screen = () =>
    claudeScreen(box.rows.slice(box.offset, box.offset + cap).join('\n')).replace(/\n {2}$/, '');
  const attach = (deps: TerminalDeps) => {
    const run = deps.run;
    deps.run = async (file, args, options) => {
      if (args.includes('load-buffer')) box.loaded = options?.input ?? '';
      if (args.includes('paste-buffer')) {
        box.rows[cursor()] += box.loaded;
        box.offset = Math.max(0, box.rows.length - cap);
      }
      if (args.includes('send-keys') && args.includes('C-k')) pair();
      if (args.includes('send-keys') && args.includes('Enter')) box.enters++;
      return run(file, args, options);
    };
  };
  return { box, screen, attach };
}

test('A scrolled box that shrinks to one blank row is proven empty before the reply goes in', async () => {
  await withSessions({ '4242.json': record(4242) }, async (dir) => {
    // 80×24: the box shows 7 rows; the draft has 20, the first 13 out of sight.
    const draft = Array.from({ length: 20 }, (_, i) => `draft row ${i + 1} of the long idea`);
    const sim = scrolledBox(draft, 7);
    const { deps, calls } = fakeDeps(dir, { screen: () => sim.screen(), paneHeight: 24 });
    sim.attach(deps);
    const backups: string[] = [];
    const backup = async (text: string) => void backups.push(text);
    let result = await sendToTerminal(tmuxLive(), '1번으로 답글 최종본 정리해줘', deps, {
      backup,
    });
    assert.equal(result.status === 'needs-confirm' && result.partial, true);
    // A row that shows up after an empty frame may be typing: saved, left alone and asked about
    // (never typed over); each confirmation takes it and asks about the next.
    for (let asks = 0; result.status === 'needs-confirm'; asks++) {
      assert.ok(asks <= draft.length, 'ends');
      assert.equal(result.partial, true);
      assert.ok(!sent(calls));
      result = await sendToTerminal(tmuxLive(), '1번으로 답글 최종본 정리해줘', deps, {
        replaceDraft: result.draft,
        allowPartialDraft: true,
        backup,
      });
    }
    assert.equal(result.status, 'sent');
    // Only the reply was submitted: every row of the draft went first.
    assert.deepEqual(sim.box.rows, ['1번으로 답글 최종본 정리해줘']);
    assert.equal(sim.box.enters, 1);
    // Rows that came into view one by one were saved too, before they were deleted.
    for (const row of draft) assert.ok(backups.at(-1)!.includes(row), row);
    assert.ok(typedAny(calls));
  });
});

test('Typing that shows up during the settling pair is never taken for the hidden draft', async () => {
  // New words, or a saved row with one space taken out: neither is a row already saved.
  for (const typed of ['a new idea', 'print("ab")'])
    await withSessions({ '4242.json': record(4242) }, async (dir) => {
      // 7 rows at the cap: maybe scrolled, so partial; the person accepts losing hidden rows.
      const draft = Array.from({ length: 6 }, (_, i) => `draft row ${i + 1} of the long idea`);
      draft.push('print("a b")');
      const sim = scrolledBox(draft, 7);
      const { deps, calls } = fakeDeps(dir, { screen: () => sim.screen(), paneHeight: 24 });
      sim.attach(deps);
      const run = deps.run;
      deps.run = async (file, args, options) => {
        const empty = sim.box.rows.length === 1 && !sim.box.rows[0];
        const out = await run(file, args, options);
        // The old draft is gone; while the settling pair redraws, the person starts typing.
        if (empty && args.includes('send-keys') && args.includes('C-k')) sim.box.rows = [typed];
        return out;
      };
      const backups: string[] = [];
      const backup = async (text: string) => void backups.push(text);
      const first = await sendToTerminal(tmuxLive(), 'reply', deps, { backup });
      assert.equal(first.status === 'needs-confirm' && first.partial, true);
      const again = await sendToTerminal(tmuxLive(), 'reply', deps, {
        replaceDraft: first.status === 'needs-confirm' ? first.draft : '',
        allowPartialDraft: true,
        backup,
      });
      assert.equal(again.status === 'needs-confirm' && again.draft, typed);
      assert.equal(again.status === 'needs-confirm' && again.clipboard, true);
      // Left alone, saved, nothing typed over it or sent.
      assert.deepEqual(sim.box.rows, [typed]);
      assert.ok(backups.at(-1)!.split('\n').includes(typed), typed);
      assert.ok(!typedAny(calls) && !sent(calls));
    });
});

test('Rows that show up once a whole-looking box is emptied are asked about, never typed over', async () => {
  await withSessions({ '4242.json': record(4242) }, async (dir) => {
    // The box shows 2 of its rows (fewer than 7: taken as whole), the rest out of sight above.
    const sim = scrolledBox(['hidden one', 'hidden two', 'seen one', 'seen two'], 7);
    sim.box.offset = 2;
    const { deps, calls } = fakeDeps(dir, { screen: () => sim.screen(), paneHeight: 24 });
    sim.attach(deps);
    const first = await sendToTerminal(tmuxLive(), 'hi', deps, { backup: async () => {} });
    assert.equal(first.status === 'needs-confirm' && !first.partial, true);
    const again = await sendToTerminal(tmuxLive(), 'hi', deps, {
      replaceDraft: first.status === 'needs-confirm' ? first.draft : '',
      backup: async () => {},
    });
    // The row that came into view was never shown: asked about as a partial draft.
    assert.equal(again.status, 'needs-confirm');
    assert.equal(again.status === 'needs-confirm' && again.partial, true);
    assert.equal(again.status === 'needs-confirm' && again.draft, 'hidden two');
    assert.ok(!typedAny(calls) && !sent(calls));
  });
});

test('A reply a failed send left in the box is its own: taken back, never shown as a draft', async () => {
  await withSessions({ '4242.json': record(4242) }, async (dir) => {
    const reply = '1번으로 답글 최종본 정리해줘';
    let prompt = '';
    // `fail` sends: every check after their paste reads a frame that is not (yet) the reply.
    let fail = 0;
    let glitch = false;
    const { deps, calls } = fakeDeps(dir, {
      screen: () => claudeScreen(glitch ? `${prompt} …` : prompt),
    });
    const run = deps.run;
    let loaded = '';
    deps.run = async (file, args, options) => {
      if (args.includes('load-buffer')) loaded = options?.input ?? '';
      if (args.includes('paste-buffer')) {
        prompt += loaded;
        glitch = fail-- > 0;
      }
      if (clears(args) || (args.includes('send-keys') && args.includes('Enter'))) {
        prompt = '';
        glitch = false;
      }
      return run(file, args, options);
    };
    const settle = () => (glitch = false);
    const clipboard: string[] = [];
    const backup = async (text: string) => void clipboard.push(text);
    fail = 1;
    await assert.rejects(sendToTerminal(tmuxLive(), reply, deps, { backup }), /제출하지 않았어요/);
    settle();
    assert.equal(prompt, reply);
    // Recovery after the error: the reply itself is nothing to decide about.
    assert.equal(await inspectTerminalDraft(tmuxLive(), claudeCodeComposer, deps), null);
    // The next send takes it back without asking or touching the clipboard, then sends.
    const result = await sendToTerminal(tmuxLive(), reply, deps, { backup });
    assert.equal(result.status, 'sent');
    assert.equal(result.status === 'sent' && result.cleared, undefined);
    assert.deepEqual(clipboard, []);
    assert.equal(calls.filter((c) => c.args.includes('paste-buffer')).length, 2);
    // Even when that send fails its check as well, the one after is never asked about either.
    fail = 1;
    await assert.rejects(sendToTerminal(tmuxLive(), reply, deps, { backup }), /제출하지 않았어요/);
    settle();
    fail = 1;
    await assert.rejects(sendToTerminal(tmuxLive(), reply, deps, { backup }), /확인하지 못해/);
    settle();
    assert.equal((await sendToTerminal(tmuxLive(), reply, deps, { backup })).status, 'sent');
    assert.deepEqual(clipboard, []);
    // Edited in the terminal since, it is the person's draft again.
    fail = 1;
    await assert.rejects(sendToTerminal(tmuxLive(), reply, deps, { backup }), /제출하지 않았어요/);
    settle();
    prompt = `${reply} 그리고 하나 더`;
    const asked = await sendToTerminal(tmuxLive(), reply, deps, { backup });
    assert.equal(asked.status === 'needs-confirm' && asked.draft, prompt);
    // As small an edit as one space taken out counts: asked about, nothing deleted or saved.
    prompt = '';
    fail = 1;
    await assert.rejects(sendToTerminal(tmuxLive(), reply, deps, { backup }), /제출하지 않았어요/);
    settle();
    prompt = reply.replace(' ', '');
    assert.equal((await inspectTerminalDraft(tmuxLive(), claudeCodeComposer, deps))?.draft, prompt);
    const spaced = await sendToTerminal(tmuxLive(), reply, deps, { backup });
    assert.equal(spaced.status === 'needs-confirm' && spaced.draft, prompt);
    assert.equal(prompt, reply.replace(' ', ''));
    assert.deepEqual(clipboard, []);
    // Seen gone once (the person sent or cleared it), the claim ends: the same words typed
    // again later are theirs.
    prompt = '';
    fail = 1;
    await assert.rejects(sendToTerminal(tmuxLive(), reply, deps, { backup }), /제출하지 않았어요/);
    settle();
    prompt = '';
    assert.equal(await inspectTerminalDraft(tmuxLive(), claudeCodeComposer, deps), null);
    prompt = reply;
    assert.equal((await inspectTerminalDraft(tmuxLive(), claudeCodeComposer, deps))?.draft, reply);
    const retyped = await sendToTerminal(tmuxLive(), reply, deps, { backup });
    assert.equal(retyped.status === 'needs-confirm' && retyped.draft, reply);
    // A different send never takes the leftover back unasked: deleting it would lose it.
    prompt = '';
    fail = 1;
    await assert.rejects(sendToTerminal(tmuxLive(), reply, deps, { backup }), /제출하지 않았어요/);
    settle();
    const other = await sendToTerminal(tmuxLive(), '다른 답글', deps, { backup });
    assert.equal(other.status === 'needs-confirm' && other.draft, reply);
    assert.equal(prompt, reply);
    assert.deepEqual(clipboard, []);
  });
});

test("Orca: a paste it refused is not the app's; one with no clear answer still is", async () => {
  await withSessions({ '4242.json': record(4242) }, async (dir) => {
    const reply = 'run the tests again';
    for (const [answer, own] of [
      ['refused', false],
      ['timeout', true],
    ] as const) {
      let draft: string | undefined;
      const { deps } = fakeDeps(dir, { orcaDraft: () => draft });
      const run = deps.run;
      deps.run = async (file, args, options) => {
        if (
          file === '/bin/orca' &&
          args[1] === 'send' &&
          args.some((a) => a.includes('\x1b[200~'))
        ) {
          if (answer === 'refused')
            return JSON.stringify({ ok: true, result: { send: { accepted: false } } });
          // No answer in time: the bytes may have gone in.
          draft = reply;
          throw new Error('timed out');
        }
        return run(file, args, options);
      };
      await assert.rejects(sendToTerminal(orcaLive(), reply, deps));
      // The person types the same words (or they are what the timed-out paste left).
      draft = reply;
      const shown = await inspectTerminalDraft(orcaLive(), claudeCodeComposer, deps);
      assert.equal(shown === null, own, answer);
      if (!own) assert.equal(shown?.draft, reply);
    }
  });
});

test("Text a failed load-buffer never typed is not the app's: the same words typed later are asked about", async () => {
  await withSessions({ '4242.json': record(4242) }, async (dir) => {
    const reply = 'run the tests again';
    let prompt = '';
    let failLoad = true;
    const { deps, calls } = fakeDeps(dir, {
      screen: () => claudeScreen(prompt),
      fail: (_file, args) =>
        failLoad && args.includes('load-buffer') ? new Error('load-buffer failed') : undefined,
    });
    await assert.rejects(sendToTerminal(tmuxLive(), reply, deps, { backup: async () => {} }));
    assert.ok(!calls.some((c) => c.args.includes('paste-buffer')));
    failLoad = false;
    // The person types the same request in the terminal.
    prompt = reply;
    assert.equal((await inspectTerminalDraft(tmuxLive(), claudeCodeComposer, deps))?.draft, reply);
    const clipboard: string[] = [];
    const asked = await sendToTerminal(tmuxLive(), reply, deps, {
      backup: async (text) => void clipboard.push(text),
    });
    assert.equal(asked.status === 'needs-confirm' && asked.draft, reply);
    assert.deepEqual(clipboard, []);
    assert.equal(prompt, reply);
  });
});

test("Orca: text seen beside the app's own leftover reply while clearing is backed up", async () => {
  const reply = 'run the tests again';
  await withSessions({ '4242.json': record(4242) }, async (dir) => {
    let check = true;
    let clearedOnce = false;
    const { deps } = fakeDeps(dir, {
      // The first send's check reads something else; once cleared, someone has typed.
      orcaDraft: (typed) =>
        check && typed
          ? `${typed} …`
          : clearedOnce && !typed
            ? 'someone typing'
            : typed || undefined,
    });
    const run = deps.run;
    deps.run = async (file, args, options) => {
      if (file === '/bin/orca' && args[1] === 'send' && clears(args)) clearedOnce = true;
      return run(file, args, options);
    };
    const saved: string[] = [];
    const backup = async (text: string) => void saved.push(text);
    await assert.rejects(sendToTerminal(orcaLive(), reply, deps, { backup }), /제출하지 않았어요/);
    check = false;
    await sendToTerminal(orcaLive(), reply, deps, { backup }).catch(() => undefined);
    // The reply itself is never saved; the text typed meanwhile is, on its own.
    assert.deepEqual(saved, ['someone typing']);
  });
});

test('Orca: without a backup, text seen beside the own reply stops the clearing', async () => {
  const reply = 'run the tests again';
  await withSessions({ '4242.json': record(4242) }, async (dir) => {
    let check = true;
    let clearedOnce = false;
    const { deps, calls } = fakeDeps(dir, {
      orcaDraft: (typed) =>
        check && typed
          ? `${typed} …`
          : clearedOnce && !typed
            ? 'someone typing'
            : typed || undefined,
    });
    const run = deps.run;
    deps.run = async (file, args, options) => {
      if (file === '/bin/orca' && args[1] === 'send' && clears(args)) clearedOnce = true;
      return run(file, args, options);
    };
    await assert.rejects(sendToTerminal(orcaLive(), reply, deps), /제출하지 않았어요/);
    check = false;
    const before = calls.length;
    await assert.rejects(sendToTerminal(orcaLive(), reply, deps), TerminalInputError);
    assert.ok(!sent(calls.slice(before)), 'no Enter');
  });
});

test("Claude Code's default renderer never scrolls its box: a tall box on the main screen is whole", async () => {
  const rows = Array.from({ length: 12 }, (_, i) => `line ${i + 1}`);
  let draft = rows.join('\n');
  // `#{alternate_on} #{alternate-screen}`: with the option off (or unreported) tmux keeps the
  // fullscreen renderer on the main screen, so alternate_on=0 proves nothing.
  for (const [alternate, partial] of [
    ['0 1', false],
    ['1 1', true],
    ['0 0', true],
    ['0', true],
  ] as const) {
    const { deps } = fakeDeps('/x', { screen: () => claudeScreen(draft), paneHeight: 24 });
    const run = deps.run;
    deps.run = async (file, args, options) =>
      args.some((a) => a.startsWith('#{pane_in_mode}'))
        ? `0 24 ${alternate}\n`
        : run(file, args, options);
    const asked = await sendToTerminal(tmuxLive(), 'hi', deps, { backup: async () => {} });
    assert.equal(asked.status === 'needs-confirm' && !!asked.partial, partial, alternate);
  }
  draft = '';
});

// Claude Code 2.1.312, measured: a window that moved its conversation to the background (← for
// agents) records the job as `parkedJobId` and shows that job; the job is its own `bg` record,
// run by Claude's daemon in a pty no terminal app owns. The window's own record is left stale.
const WINDOW_SESSION = '9390c38e-a4eb-4202-a55a-46ecc4029fa8';
const JOB = '89fe72dc';
const JOB_SESSION = '89fe72dc-5783-416d-b904-7b00fcb87571';
const JOB_NAME = 'PSP-POC OCR 위변조 탐지';
const parkedWindow = (over: Record<string, unknown> = {}) =>
  record(4242, {
    sessionId: WINDOW_SESSION,
    name: 'ocr-ef',
    nameSource: 'derived',
    status: 'busy',
    parkedJobId: JOB,
    ...over,
  });
const bgJob = (pid = 7777, over: Record<string, unknown> = {}) =>
  record(pid, {
    sessionId: JOB_SESSION,
    kind: 'bg',
    jobId: JOB,
    name: JOB_NAME,
    status: 'idle',
    updatedAt: 2000,
    ...over,
  });
const PARKED = { '4242.json': parkedWindow(), '7777.json': bgJob() };
const jobShown = (title = `✳ ${JOB_NAME}`) => ({
  env: ORCA_ENV,
  orcaShow: orcaShow({ title }),
  alive: [4242, 7777],
});

test('Background and parked records are read with their job, name and park', () => {
  const job = parseClaudeProcess('7777.json', bgJob());
  assert.equal(job?.kind, 'bg');
  assert.equal(job?.jobId, JOB);
  assert.equal(job?.name, JOB_NAME);
  assert.equal(parseClaudeProcess('4242.json', parkedWindow())?.parkedJobId, JOB);
  assert.equal(parseClaudeProcess('4242.json', record(4242))?.parkedJobId, undefined);
  // A background record must name its job, and the job is its session id's prefix.
  assert.equal(parseClaudeProcess('7777.json', bgJob(7777, { jobId: undefined })), null);
  assert.equal(parseClaudeProcess('7777.json', bgJob(7777, { jobId: 'deadbeef' })), null);
  assert.equal(parseClaudeProcess('7777.json', bgJob(7777, { jobId: '../x' })), null);
});

test('A background session shown by the window that parked it is located at that window', async () => {
  await withSessions(PARKED, async (dir) => {
    const { deps } = fakeDeps(dir, jobShown());
    const live = await locateTerminal(JOB_SESSION, { fresh: true, deps });
    assert.ok(live);
    assert.equal(live.process.pid, 7777);
    assert.equal(live.window?.pid, 4242);
    assert.deepEqual(live.host, { kind: 'orca', handle: HANDLE, title: `✳ ${JOB_NAME}` });
    // The job's own state, not the window's stale `busy`.
    const view = terminalTarget(live);
    assert.equal(view.status, 'idle');
    assert.equal(view.canSend, true);
    assert.equal((await lookupTerminal(JOB_SESSION, { fresh: true, deps })).kind, 'found');
    assert.equal(await claudeAttachCommand(JOB_SESSION, deps), 'claude attach 89fe72dc');
  });
});

test("The parked window's own session is never a target: typing there reaches the job", async () => {
  await withSessions(PARKED, async (dir) => {
    const { deps } = fakeDeps(dir, jobShown());
    assert.equal(await locateTerminal(WINDOW_SESSION, { fresh: true, deps }), null);
    // Its process is alive: unknown, so no Orca tab by title stands in either.
    assert.equal((await lookupTerminal(WINDOW_SESSION, { fresh: true, deps })).kind, 'unknown');
    assert.equal(await findClaudeProcess(WINDOW_SESSION, deps, true), null);
    assert.equal(
      (await findClaudeProcess(WINDOW_SESSION, deps, true, { parked: true }))?.pid,
      4242,
    );
    assert.match((await claudeNoTerminalReason(WINDOW_SESSION, deps))!, /백그라운드 세션 ‘PSP-POC/);
    assert.equal(await claudeAttachCommand(WINDOW_SESSION, deps), null);
    // Still running for the duplicate-launch check while the job it parked runs: the window's
    // agents view returns to it. Where: that window's own (verified) Orca tab (#376).
    assert.deepEqual(await claudeLiveness.lookup(WINDOW_SESSION, true, deps), {
      kind: 'found',
      terminal: {
        where: 'orca',
        host: { app: 'orca', parked: true, canGo: true },
        way: {
          kind: 'terminal',
          host: { kind: 'orca', handle: HANDLE, title: `✳ ${JOB_NAME}` },
        },
      },
    });
  });
});

test('A window whose parked job ended holds nothing: its record is left stale (#376)', async () => {
  // The job (7777) is gone, the window (4242) lives on in the agents view or elsewhere.
  await withSessions(PARKED, async (dir) => {
    const { deps } = fakeDeps(dir, { ...jobShown(), alive: [4242] });
    assert.equal(await claudeAbsent(WINDOW_SESSION, deps, true), true);
    assert.equal((await lookupTerminal(WINDOW_SESSION, { fresh: true, deps })).kind, 'none');
    assert.deepEqual(await claudeLiveness.lookup(WINDOW_SESSION, true, deps), { kind: 'none' });
    assert.equal(await claudeNoTerminalReason(WINDOW_SESSION, deps), null);
  });
  // Its job record is gone too (the daemon removed it): the same.
  await withSessions({ '4242.json': parkedWindow() }, async (dir) => {
    const { deps } = fakeDeps(dir, jobShown());
    assert.deepEqual(await claudeLiveness.lookup(WINDOW_SESSION, true, deps), { kind: 'none' });
  });
  // A PID reused by another process is not the job.
  await withSessions(PARKED, async (dir) => {
    const { deps } = fakeDeps(dir, { ...jobShown(), lstart: { 7777: 'Wed Oct  7 09:00:00 2026' } });
    assert.deepEqual(await claudeLiveness.lookup(WINDOW_SESSION, true, deps), { kind: 'none' });
  });
});

test('Whether a parked window still holds its session is unknown while its job cannot be told', async () => {
  const cases: [string, Record<string, string>, Parameters<typeof fakeDeps>[1]][] = [
    // Any value parks the window; only a well-formed one names the job to look for.
    ['the park names no job', { '4242.json': parkedWindow({ parkedJobId: 42 }) }, jobShown()],
    [
      'a record mentioning the job cannot be parsed',
      { '4242.json': parkedWindow(), '7777.json': `{"jobId":"${JOB}",` },
      jobShown(),
    ],
    [
      "the job's start time cannot be read",
      PARKED,
      {
        ...jobShown(),
        fail: (file, args) =>
          file === '/bin/ps' && args.includes('lstart=') && args.at(-1) === '7777'
            ? new Error('ps')
            : undefined,
      },
    ],
  ];
  for (const [name, files, options] of cases)
    await withSessions(files, async (dir) => {
      const { deps } = fakeDeps(dir, options);
      assert.equal(await claudeAbsent(WINDOW_SESSION, deps, true), false, name);
      assert.deepEqual(
        await claudeLiveness.lookup(WINDOW_SESSION, true, deps),
        { kind: 'unknown' },
        name,
      );
    });
});

test('A background session no window provably shows is unknown, with its attach command', async () => {
  // `parked`: the one window that parked it is where to go (its agents view opens it), though
  // its screen could not be proven to show it; else only its attach command (#376).
  const cases: [string, Record<string, string>, Parameters<typeof fakeDeps>[1], boolean][] = [
    ['no window parked it', { '7777.json': bgJob() }, jobShown(), false],
    ['the window shows another title', PARKED, jobShown('✳ ocr-ef'), true],
    ['a longer name only starts the same', PARKED, jobShown(`✳ ${JOB_NAME} 2`), true],
    [
      'two windows parked it',
      { ...PARKED, '4343.json': parkedWindow({ pid: 4343, sessionId: 'aaaaaaaa-other' }) },
      { ...jobShown(), alive: [4242, 4343, 7777] },
      false,
    ],
    [
      'another live job has the same name',
      {
        ...PARKED,
        '8888.json': bgJob(8888, {
          sessionId: 'abcdef12-0000-4000-8000-000000000000',
          jobId: 'abcdef12',
        }),
      },
      { ...jobShown(), alive: [4242, 7777, 8888] },
      true,
    ],
    [
      'the job has no name',
      { ...PARKED, '7777.json': bgJob(7777, { name: undefined }) },
      jobShown(),
      true,
    ],
    ['the parking window ended', PARKED, { ...jobShown(), alive: [7777] }, false],
    [
      'the parking window is a reused PID',
      PARKED,
      { ...jobShown(), lstart: { 4242: 'Wed Oct  7 09:00:00 2026' } },
      false,
    ],
  ];
  for (const [name, files, options, parked] of cases)
    await withSessions(files, async (dir) => {
      const { deps } = fakeDeps(dir, options);
      assert.equal(await locateTerminal(JOB_SESSION, { fresh: true, deps }), null, name);
      assert.equal(
        (await lookupTerminal(JOB_SESSION, { fresh: true, deps })).kind,
        'unknown',
        name,
      );
      assert.equal(await claudeAttachCommand(JOB_SESSION, deps), 'claude attach 89fe72dc', name);
      assert.match(
        (await claudeNoTerminalReason(JOB_SESSION, deps))!,
        /백그라운드.*claude attach 89fe72dc/,
        name,
      );
      // It runs: a resume elsewhere would start a second copy.
      const live = await claudeLiveness.lookup(JOB_SESSION, true, deps);
      assert.equal(live.kind, 'found', name);
      const place = live.kind === 'found' ? live.terminal : null;
      if (parked)
        assert.deepEqual(
          [place?.where, place?.host, place?.way?.kind],
          ['orca', { app: 'orca', parked: true, canGo: true }, 'terminal'],
          name,
        );
      else
        assert.deepEqual(
          place,
          {
            where: 'other',
            host: { app: 'background', attach: 'claude attach 89fe72dc' },
            way: { kind: 'attach', command: 'claude attach 89fe72dc' },
          },
          name,
        );
    });
});

test('A job whose parking window has no way there (ssh, no known app) keeps its attach command', async () => {
  const attach = 'claude attach 89fe72dc';
  const attachPlace = {
    where: 'other',
    host: { app: 'background', attach },
    way: { kind: 'attach', command: attach },
  };
  // The window that parked the job runs under sshd: no terminal app, no Orca or tmux env.
  const underSsh = { alive: [4242, 7777], table: processTable('/usr/sbin/sshd') };
  await withSessions(PARKED, async (dir) => {
    const { deps } = fakeDeps(dir, underSsh);
    Object.assign(deps, { platform: 'darwin' });
    // The job's own session, and the window's own (held while the job runs): both attach.
    for (const session of [JOB_SESSION, WINDOW_SESSION]) {
      const live = await claudeLiveness.lookup(session, true, deps);
      assert.deepEqual(live, { kind: 'found', terminal: attachPlace }, session);
      // Going there copies the command instead of failing with no way.
      assert.deepEqual(
        await reachHost(attachPlace as Parameters<typeof reachHost>[0], deps),
        { action: 'copy', text: attach },
        session,
      );
    }
  });
});

test("A send to a background session types into its window's terminal, checking the window", async () => {
  await withSessions(PARKED, async (dir) => {
    const { deps, calls } = fakeDeps(dir, jobShown());
    const live = await locateTerminal(JOB_SESSION, { fresh: true, deps });
    assert.ok(live);
    assert.equal(await said(sendToTerminal(live, 'hello', deps)), 'Orca 터미널에 보냈어요');
    // Ownership is the window's (the job's own pty has no terminal app); never the job's pid.
    const owners = calls.filter((c) => c.args.includes('stat=,pgid=,tpgid='));
    assert.ok(owners.length > 0);
    assert.ok(owners.every((c) => c.args.at(-1) === '4242'));
    // The title is read afresh before Enter.
    assert.ok(calls.some((c) => c.file === '/bin/orca' && c.args[1] === 'show'));
    assert.ok(calls.some((c) => c.args.includes('--enter')));
  });
});

test('A background send stops when the window switched to another job before Enter', async () => {
  await withSessions(PARKED, async (dir) => {
    let shows = 0;
    const { deps, calls } = fakeDeps(dir, {
      ...jobShown(),
      // In front while typing starts; another job by the time Enter would go.
      showTitle: () => (shows++ < 2 ? `✳ ${JOB_NAME}` : '✳ other job'),
    });
    const live = await locateTerminal(JOB_SESSION, { fresh: true, deps });
    assert.ok(live);
    await assert.rejects(sendToTerminal(live, 'hello', deps), TerminalInputError);
    assert.ok(calls.some((c) => c.args.some((arg) => arg.startsWith('--text='))));
    assert.ok(!calls.some((c) => c.args.includes('--enter')));
  });
  await withSessions(PARKED, async (dir) => {
    const { deps, calls } = fakeDeps(dir, { ...jobShown(), showTitle: () => '✳ other job' });
    // A fresh look reads the title itself; a polled one (Orca's list) still showed the job.
    assert.equal(await locateTerminal(JOB_SESSION, { fresh: true, deps }), null);
    const live = await locateTerminal(JOB_SESSION, { deps: fakeDeps(dir, jobShown()).deps });
    assert.ok(live);
    await assert.rejects(sendToTerminal(live, 'hello', deps), TerminalInputError);
    assert.ok(!calls.some((c) => c.args[1] === 'send'));
  });
});

test("A parked window's stale status never makes its own session look busy or waiting", async () => {
  await withSessions(
    {
      '4242.json': parkedWindow({ status: 'waiting' }),
      '7777.json': bgJob(7777, { status: 'busy' }),
    },
    async (dir) => {
      const { deps } = fakeDeps(dir, jobShown());
      const found = await liveClaudeProcesses(
        deps,
        new Set([WINDOW_SESSION, JOB_SESSION]),
        new Set(['busy', 'waiting']),
      );
      assert.deepEqual([...found.keys()], [JOB_SESSION]);
    },
  );
});

test('A Claude title names a session only as a whole', () => {
  assert.equal(titleNames(`✳ ${JOB_NAME}`, JOB_NAME), true);
  assert.equal(titleNames(`⠂ ${JOB_NAME}`, JOB_NAME), true);
  assert.equal(titleNames(JOB_NAME, JOB_NAME), true);
  assert.equal(titleNames(`[ ! ] Action Required | ✳ ${JOB_NAME}`, JOB_NAME), true);
  assert.equal(titleNames(`✳ ${JOB_NAME} 2`, JOB_NAME), false);
  assert.equal(titleNames('✳ PSP-POC', JOB_NAME), false);
  assert.equal(titleNames('', JOB_NAME), false);
});

test('A job of the same name started after locating stops the send before Enter', async () => {
  const namesake = bgJob(8888, {
    sessionId: 'abcdef12-0000-4000-8000-000000000000',
    jobId: 'abcdef12',
  });
  // Present before typing: nothing is typed at all.
  await withSessions(PARKED, async (dir) => {
    const { deps, calls } = fakeDeps(dir, { ...jobShown(), alive: [4242, 7777, 8888] });
    const live = await locateTerminal(JOB_SESSION, { fresh: true, deps });
    assert.ok(live);
    await writeFile(path.join(dir, '8888.json'), namesake);
    await assert.rejects(sendToTerminal(live, 'hello', deps), TerminalInputError);
    assert.ok(!calls.some((c) => c.args[1] === 'send'));
    // A prompt answer runs the same check.
    assert.equal(await stillLive(live, deps, () => true), null);
  });
  // Started while the text went in (the agents view may switch to it under the same title).
  await withSessions(PARKED, async (dir) => {
    let shows = 0;
    const { deps, calls } = fakeDeps(dir, {
      ...jobShown(),
      alive: [4242, 7777, 8888],
      showTitle: () => {
        // 0: the fresh lookup, 1: the check before typing; the next check is before Enter.
        if (shows++ === 1) writeFileSync(path.join(dir, '8888.json'), namesake);
        return `✳ ${JOB_NAME}`;
      },
    });
    const live = await locateTerminal(JOB_SESSION, { fresh: true, deps });
    assert.ok(live);
    await assert.rejects(sendToTerminal(live, 'hello', deps), TerminalInputError);
    assert.ok(calls.some((c) => c.args.some((arg) => arg.startsWith('--text='))));
    assert.ok(!calls.some((c) => c.args.includes('--enter')));
  });
});

test('A long job name matches the whole Orca title while polling; the display stays clipped', async () => {
  const long = `${JOB_NAME} ${'긴 이름 '.repeat(30)}끝`;
  await withSessions(
    { '4242.json': parkedWindow(), '7777.json': bgJob(7777, { name: long }) },
    async (dir) => {
      const { deps } = fakeDeps(dir, jobShown(`✳ ${long}`));
      for (const fresh of [false, true]) {
        const live = await locateTerminal(JOB_SESSION, { fresh, deps });
        assert.ok(live, `fresh: ${fresh}`);
        assert.equal(live.host.kind === 'orca' && live.host.title.length, 120);
        assert.equal(terminalTarget(live).label.length, 120);
      }
      // A clipped title alone never names the job.
      assert.equal(titleNames(`✳ ${long}`.slice(0, 120), long), false);
    },
  );
});

const OTHER_JOB = {
  sessionId: 'abcdef12-0000-4000-8000-000000000000',
  jobId: 'abcdef12',
};

test('Jobs whose names could draw the same title are namesakes, whichever has the glyph', async () => {
  const pairs: [string, string | undefined][] = [
    ['Build', '✳ Build'],
    ['✳ Build', 'Build'],
    ['Build', '[ ! ] Action Required | ✳ Build'],
    ['Build', 'Build  '],
    // A job with no name of its own could show any title.
    ['Build', undefined],
  ];
  for (const [ours, theirs] of pairs)
    await withSessions(
      {
        '4242.json': parkedWindow(),
        '7777.json': bgJob(7777, { name: ours }),
        '8888.json': bgJob(8888, { ...OTHER_JOB, name: theirs }),
      },
      async (dir) => {
        const { deps } = fakeDeps(dir, { ...jobShown('✳ Build'), alive: [4242, 7777, 8888] });
        const name = `${ours} / ${theirs}`;
        assert.equal(await locateTerminal(JOB_SESSION, { fresh: true, deps }), null, name);
        assert.equal(
          (await lookupTerminal(JOB_SESSION, { fresh: true, deps })).kind,
          'unknown',
          name,
        );
      },
    );
  // Distinct titles stay distinct.
  await withSessions(
    {
      '4242.json': parkedWindow(),
      '7777.json': bgJob(7777, { name: 'Build' }),
      '8888.json': bgJob(8888, { ...OTHER_JOB, name: 'Build 2' }),
    },
    async (dir) => {
      const { deps } = fakeDeps(dir, { ...jobShown('✳ Build'), alive: [4242, 7777, 8888] });
      assert.ok(await locateTerminal(JOB_SESSION, { fresh: true, deps }));
    },
  );
});

test('A competing job or window whose process cannot be verified keeps the job unknown', async () => {
  const lstartFails = (pid: number) => (file: string, args: string[]) =>
    file === '/bin/ps' && args.includes('lstart=') && args.at(-1) === String(pid)
      ? new Error('ps failed')
      : undefined;
  const namesake = { ...PARKED, '8888.json': bgJob(8888, OTHER_JOB) };
  // Alive, start time unreadable: it may be live, so it may be the job on screen.
  await withSessions(namesake, async (dir) => {
    const { deps } = fakeDeps(dir, {
      ...jobShown(),
      alive: [4242, 7777, 8888],
      fail: lstartFails(8888),
    });
    assert.equal(await locateTerminal(JOB_SESSION, { fresh: true, deps }), null);
    assert.equal((await lookupTerminal(JOB_SESSION, { fresh: true, deps })).kind, 'unknown');
  });
  // Proven gone (ended, or a recycled PID): no longer a namesake.
  for (const options of [
    { alive: [4242, 7777] },
    { alive: [4242, 7777, 8888], lstart: { 8888: 'Wed Oct  7 09:00:00 2026' } },
  ])
    await withSessions(namesake, async (dir) => {
      const { deps } = fakeDeps(dir, { ...jobShown(), ...options });
      assert.ok(await locateTerminal(JOB_SESSION, { fresh: true, deps }));
    });
  // A second parking window that cannot be verified may be the one showing it.
  await withSessions(
    { ...PARKED, '4343.json': parkedWindow({ pid: 4343, sessionId: 'aaaaaaaa-other' }) },
    async (dir) => {
      const { deps } = fakeDeps(dir, {
        ...jobShown(),
        alive: [4242, 4343, 7777],
        fail: lstartFails(4343),
      });
      assert.equal(await locateTerminal(JOB_SESSION, { fresh: true, deps }), null);
    },
  );
  // Found first, then a namesake turns unverifiable: the next check refuses.
  await withSessions(PARKED, async (dir) => {
    const { deps } = fakeDeps(dir, {
      ...jobShown(),
      alive: [4242, 7777, 8888],
      fail: lstartFails(8888),
    });
    const live = await locateTerminal(JOB_SESSION, { fresh: true, deps });
    assert.ok(live);
    await writeFile(path.join(dir, '8888.json'), bgJob(8888, OTHER_JOB));
    assert.equal(await stillLive(live, deps), null);
    await assert.rejects(sendToTerminal(live, 'hello', deps), TerminalInputError);
  });
});

test('Titles and job names reduce alike', () => {
  assert.equal(titleKey('✳ Build'), 'Build');
  assert.equal(titleKey('[ ! ] Action Required | ⠂ Build'), 'Build');
  assert.equal(titleKey('  Build   now '), 'Build now');
  assert.equal(titleNames('✳ Build', '✳ Build'), true);
  assert.equal(titleNames('✳ ✳ Build', 'Build'), true);
  assert.equal(titleNames('✳ Build', '✳'), false);
});

test('A process record that cannot be read or parsed keeps a background job unknown', async () => {
  // Unreadable (EACCES): it could be a second window or a job of the same name.
  await withSessions({ ...PARKED, '8888.json': bgJob(8888, OTHER_JOB) }, async (dir) => {
    await chmod(path.join(dir, '8888.json'), 0o000);
    try {
      const { deps } = fakeDeps(dir, { ...jobShown(), alive: [4242, 7777, 8888] });
      assert.equal(await locateTerminal(JOB_SESSION, { fresh: true, deps }), null);
      assert.equal((await lookupTerminal(JOB_SESSION, { fresh: true, deps })).kind, 'unknown');
      // The same through an injected reader, wherever the process runs.
      const injected = fakeDeps(dir, { ...jobShown(), alive: [4242, 7777, 8888] }).deps;
      injected.records = {
        list: (d) => readdir(d),
        read: async (file) => {
          if (file.endsWith('8888.json'))
            throw Object.assign(new Error('denied'), { code: 'EACCES' });
          return readFile(file, 'utf8');
        },
      };
      assert.equal(await locateTerminal(JOB_SESSION, { fresh: true, deps: injected }), null);
    } finally {
      await chmod(path.join(dir, '8888.json'), 0o600);
    }
  });
  // Malformed (mid-write, or a format this app does not know).
  for (const text of [
    '{"pid":8888,"sessionId":"abcdef12-',
    bgJob(8888, { ...OTHER_JOB, kind: 'remote' }),
  ])
    await withSessions({ ...PARKED, '8888.json': text }, async (dir) => {
      const { deps } = fakeDeps(dir, { ...jobShown(), alive: [4242, 7777, 8888] });
      assert.equal(await locateTerminal(JOB_SESSION, { fresh: true, deps }), null, text);
      assert.equal(
        (await lookupTerminal(JOB_SESSION, { fresh: true, deps })).kind,
        'unknown',
        text,
      );
    });
  // Found first, then a record turns unreadable: the check before typing refuses.
  await withSessions(PARKED, async (dir) => {
    const { deps, calls } = fakeDeps(dir, jobShown());
    const live = await locateTerminal(JOB_SESSION, { fresh: true, deps });
    assert.ok(live);
    await writeFile(path.join(dir, '9999.json'), '{broken');
    assert.equal(await stillLive(live, deps), null);
    await assert.rejects(sendToTerminal(live, 'hello', deps), TerminalInputError);
    assert.ok(!calls.some((c) => c.args[1] === 'send'));
  });
  // Files that are not process records (`<pid>.<hash>.key`, notes) do not count.
  await withSessions({ ...PARKED, '4242.abc.key': 'x', 'notes.txt': '{' }, async (dir) => {
    const { deps } = fakeDeps(dir, jobShown());
    assert.ok(await locateTerminal(JOB_SESSION, { fresh: true, deps }));
  });
});

/** A box holding `text` until Enter goes in (tmux `send-keys … Enter`, Orca `--enter`). */
function draftBox(text: string, options: { taken?: boolean } = {}) {
  let held = text;
  return {
    screen: () => claudeScreen(held),
    fail: (_file: string, args: string[]) => {
      const enter =
        (args.includes('send-keys') && args.includes('Enter')) || args.includes('--enter');
      if (enter && options.taken !== false) held = '';
      return undefined;
    },
  };
}
const enters = (calls: { args: string[] }[]) =>
  calls.filter(
    (c) => (c.args.includes('send-keys') && c.args.includes('Enter')) || c.args.includes('--enter'),
  ).length;
const captures = (calls: { file: string; args: string[] }[]) =>
  calls.filter((c) => c.args.includes('capture-pane') || c.args[1] === 'read').length;

test('The card preview reads the box read-only, once for every window asking at once', async () => {
  await withSessions({ '4242.json': record(4242) }, async (dir) => {
    const { deps, calls } = fakeDeps(dir, { screen: () => claudeScreen('half-written idea') });
    const [a, b] = await Promise.all([
      previewTerminalDraft(tmuxLive(), claudeCodeComposer, deps),
      previewTerminalDraft(tmuxLive(), claudeCodeComposer, deps),
    ]);
    assert.deepEqual(a, {
      kind: 'draft',
      text: 'half-written idea',
      agent: 'Claude',
      submittable: true,
      logical: 'half-written idea',
    });
    assert.deepEqual(b, a);
    // A third ask right after shares it too: one screen read in all.
    await previewTerminalDraft(tmuxLive(), claudeCodeComposer, deps);
    assert.equal(captures(calls), 1);
    assert.ok(!sent(calls) && !typedAny(calls) && !calls.some((c) => clears(c.args)));
  });
  // Not taking input (a permission prompt), or another process in front: not read at all.
  const waiting = fakeDeps('/x', { screen: () => claudeScreen('mine') });
  assert.deepEqual(
    await previewTerminalDraft(tmuxLive('waiting'), claudeCodeComposer, waiting.deps),
    { kind: 'unknown', reason: 'not-ready' },
  );
  const foreign = fakeDeps('/x', { fg: 'T 4242 4000', screen: () => claudeScreen('mine') });
  assert.deepEqual(await previewTerminalDraft(tmuxLive(), claudeCodeComposer, foreign.deps), {
    kind: 'unknown',
    reason: 'not-ready',
  });
  assert.equal(captures(waiting.calls) + captures(foreign.calls), 0);
  // A queue (Codex) has no box to read here.
  const queue = fakeDeps('/x');
  assert.deepEqual(await previewTerminalDraft(tmuxLive(), codexQueueComposer, queue.deps), {
    kind: 'unknown',
    reason: 'unsupported',
  });
  // Orca: its reported `draft`, with the suggestion caveat.
  const orca = fakeDeps('/x', { orcaDraft: () => 'from orca' });
  assert.deepEqual(await previewTerminalDraft(orcaLive(), claudeCodeComposer, orca.deps), {
    kind: 'draft',
    text: 'from orca',
    agent: 'Claude',
    submittable: true,
    logical: 'from orca',
    maybeSuggestion: true,
    acceptsSuggestion: true,
  });
});

test('While a send types into the box, the preview says so instead of showing its text', async () => {
  await withSessions({ '4242.json': record(4242) }, async (dir) => {
    const { deps } = fakeDeps(dir);
    const sending = sendToTerminal(tmuxLive(), 'my reply', deps);
    assert.deepEqual(await previewTerminalDraft(tmuxLive(), claudeCodeComposer, deps), {
      kind: 'unknown',
      reason: 'sending',
    });
    await sending;
    // The send is over: the next look reads afresh (its cached answer was dropped).
    assert.deepEqual(await previewTerminalDraft(tmuxLive(), claudeCodeComposer, deps), {
      kind: 'empty',
    });
  });
});

/**
 * A box that keeps drawing what Enter submitted for `linger` more reads (the agent has not taken
 * it in yet), then empties. `stuck`: it never does (the message was not taken).
 */
function slowToTake(dir: string, linger: number, stuck = false) {
  let left = '';
  let reads = 0;
  const fake = fakeDeps(dir, {
    screen: (typed) => {
      if (typed) return claudeScreen(typed);
      if (left && (stuck || reads++ < linger)) return claudeScreen(left);
      left = '';
      return claudeScreen('');
    },
    fail: (_file, args) => {
      if (args.includes('send-keys') && args.includes('Enter')) {
        left = pasted;
        reads = 0;
      }
      return undefined;
    },
  });
  // The text the send pasted (what Enter submits), from the load-buffer call's input.
  let pasted = '';
  const run = fake.deps.run;
  fake.deps.run = async (file, args, options) => {
    if (args.includes('load-buffer')) pasted = options?.input ?? '';
    return run(file, args, options);
  };
  const preview = () => {
    // Each look a poll apart: never the cached answer of the look before.
    forget(fake.deps, `draft-preview:${SESSION}`);
    return previewTerminalDraft(tmuxLive(), claudeCodeComposer, fake.deps);
  };
  return { ...fake, preview };
}

test('The message a send just submitted is never shown as a draft while the box still draws it', async () => {
  await withSessions({ '4242.json': record(4242) }, async (dir) => {
    const box = slowToTake(dir, 2);
    assert.equal((await sendToTerminal(tmuxLive(), 'my reply', box.deps)).status, 'sent');
    // The card reads at once, before the agent took it in: its own message, not a draft.
    assert.deepEqual(await box.preview(), { kind: 'unknown', reason: 'sending' });
    assert.deepEqual(await box.preview(), { kind: 'unknown', reason: 'sending' });
    // Taken in: the box is empty, and the claim ends with it.
    assert.deepEqual(await box.preview(), { kind: 'empty' });
  });
  // Text typed there once the box was seen empty is the person's draft at once, even the same words.
  await withSessions({ '4242.json': record(4242) }, async (dir) => {
    let after = '';
    let enter = false;
    const { deps } = fakeDeps(dir, {
      screen: (typed) => claudeScreen(typed || (enter ? after : '')),
      fail: (_file, args) => {
        if (args.includes('send-keys') && args.includes('Enter')) enter = true;
        return undefined;
      },
    });
    await sendToTerminal(tmuxLive(), 'my reply', deps);
    assert.deepEqual(await previewTerminalDraft(tmuxLive(), claudeCodeComposer, deps), {
      kind: 'empty',
    });
    after = 'my reply';
    forget(deps, `draft-preview:${SESSION}`);
    assert.equal((await previewTerminalDraft(tmuxLive(), claudeCodeComposer, deps)).kind, 'draft');
  });
});

test('A submitted message still in the box after its moment is shown, and asked about, like any text', async (t) => {
  await withSessions({ '4242.json': record(4242) }, async (dir) => {
    const box = slowToTake(dir, 0, true);
    await sendToTerminal(tmuxLive(), 'my reply', box.deps);
    assert.deepEqual(await box.preview(), { kind: 'unknown', reason: 'sending' });
    // The moment is over and the agent never took it: the person sees what sits there.
    const now = Date.now();
    t.mock.method(Date, 'now', () => now + SUBMIT_SETTLE + 1);
    assert.deepEqual(await box.preview(), {
      kind: 'draft',
      text: 'my reply',
      agent: 'Claude',
      submittable: true,
      logical: 'my reply',
    });
  });
  // A next send waits its moment for the message before, then asks about it as before.
  await withSessions({ '4242.json': record(4242) }, async (dir) => {
    const box = slowToTake(dir, 0, true);
    await sendToTerminal(tmuxLive(), 'first', box.deps);
    const result = await sendToTerminal(tmuxLive(), 'second', box.deps, {
      backup: async () => {},
    });
    assert.deepEqual(result, { status: 'needs-confirm', draft: 'first', agent: 'Claude' });
    assert.equal(enters(box.calls), 1);
  });
});

test('A next send waits for the message before to leave the box instead of asking about it', async () => {
  await withSessions({ '4242.json': record(4242) }, async (dir) => {
    const box = slowToTake(dir, 3);
    assert.equal((await sendToTerminal(tmuxLive(), 'first', box.deps)).status, 'sent');
    // Sent right after, while the box still draws the first one: no draft question, it goes.
    assert.equal((await sendToTerminal(tmuxLive(), 'second', box.deps)).status, 'sent');
    assert.equal(enters(box.calls), 2);
    assert.ok(!box.calls.some((c) => clears(c.args)));
  });
});

test('Send as is: Enter only, after the box is seen holding exactly the previewed text', async () => {
  for (const live of [tmuxLive(), orcaLive()])
    await withSessions({ '4242.json': record(4242) }, async (dir) => {
      const box = draftBox('half-written idea\nsecond line');
      const { deps, calls } = fakeDeps(dir, { screen: box.screen, fail: box.fail });
      const result = await submitTerminalDraft(live, 'half-written idea\nsecond line', deps);
      assert.deepEqual(result, {
        status: 'sent',
        message: live.host.kind === 'orca' ? 'Orca 터미널에 보냈어요' : 'tmux work:1.0에 보냈어요',
        // As typed, from the look right before Enter: for the "sent" receipt.
        logical: 'half-written idea\nsecond line',
      });
      assert.equal(enters(calls), 1);
      // Nothing typed, deleted or pasted: the box's own text went.
      assert.ok(!typedAny(calls) && !calls.some((c) => clears(c.args)));
    });
});

test('Edited in the card: replaced only while the box draws exactly the rows taken in', async () => {
  const taken = 'steps:\n    - build';
  /** The box holds `held` until the clearing keys empty it; then what the send pastes. */
  const boxOf = (initial: string) => {
    let held = initial;
    return {
      screen: (typed: string) => claudeScreen(held || typed),
      fail: (_file: string, args: string[]) => {
        if (clears(args)) held = '';
        return undefined;
      },
    };
  };
  await withSessions({ '4242.json': record(4242) }, async (dir) => {
    // Only an indent changed in the terminal since: asked (changed), nothing cleared or typed.
    const box = boxOf('steps:\n  - build');
    const { deps, calls } = fakeDeps(dir, { screen: box.screen, fail: box.fail });
    const backups: string[] = [];
    const backup = async (text: string) => void backups.push(text);
    const result = await sendToTerminal(tmuxLive(), 'steps:\n    - build\n    - test', deps, {
      backup,
      replaceDraft: taken,
      exactDraft: true,
    });
    assert.equal(result.status, 'needs-confirm');
    assert.equal(result.status === 'needs-confirm' && result.changed, true);
    assert.ok(!calls.some((c) => clears(c.args)) && !typedAny(calls) && !sent(calls));
    assert.deepEqual(backups, []);
    // The older confirmation (no `exactDraft`) still goes by the drawn shape, as before.
    const older = await sendToTerminal(tmuxLive(), 'hi', deps, {
      backup,
      replaceDraft: taken,
    });
    assert.equal(older.status, 'sent');
  });
  await withSessions({ '4242.json': record(4242) }, async (dir) => {
    // Unchanged: backed up, cleared, and the card's text sent in its place.
    const box = boxOf(taken);
    const { deps, calls } = fakeDeps(dir, { screen: box.screen, fail: box.fail });
    const backups: string[] = [];
    const result = await sendToTerminal(tmuxLive(), 'steps:\n    - build\n    - test', deps, {
      backup: async (text) => void backups.push(text),
      replaceDraft: taken,
      exactDraft: true,
    });
    assert.equal(result.status, 'sent');
    assert.ok(calls.some((c) => clears(c.args)) && sent(calls));
    assert.deepEqual(backups, ['steps:\n- build']);
  });
});

test('Send as is presses nothing when only an indent changed after the preview', async () => {
  await withSessions({ '4242.json': record(4242) }, async (dir) => {
    // Previewed with four spaces; the person took two out in the terminal meanwhile.
    const box = draftBox('items:\n  - a');
    const { deps, calls } = fakeDeps(dir, { screen: box.screen, fail: box.fail });
    const result = await submitTerminalDraft(tmuxLive(), 'items:\n    - a', deps);
    assert.equal(result.status, 'changed');
    assert.match(result.status === 'changed' ? result.message : '', /바뀌어 보내지 않았어요/);
    assert.equal(
      result.status === 'changed' && result.draft.kind === 'draft' && result.draft.text,
      'items:\n  - a',
    );
    assert.equal(enters(calls), 0);
  });
});

test('Send as is presses nothing when the box changed, closed, or Claude is not there', async () => {
  // Edited in the terminal since the preview: no key; the fresh text comes back to show.
  await withSessions({ '4242.json': record(4242) }, async (dir) => {
    const box = draftBox('half-written idea, edited');
    const { deps, calls } = fakeDeps(dir, { screen: box.screen, fail: box.fail });
    const result = await submitTerminalDraft(tmuxLive(), 'half-written idea', deps);
    assert.equal(result.status, 'changed');
    assert.deepEqual(result.status === 'changed' && result.draft, {
      kind: 'draft',
      text: 'half-written idea, edited',
      agent: 'Claude',
      submittable: true,
      logical: 'half-written idea, edited',
    });
    assert.match(result.status === 'changed' ? result.message : '', /바뀌어 보내지 않았어요/);
    assert.equal(enters(calls), 0);
    assert.ok(!typedAny(calls) && !calls.some((c) => clears(c.args)));
  });
  // A permission prompt replaced the box between the two looks: no Enter (it would pick Yes).
  await withSessions({ '4242.json': record(4242) }, async (dir) => {
    const { deps, calls } = fakeDeps(dir, {
      screen: (_typed, read) => (read === 0 ? claudeScreen('go on') : permissionScreen),
    });
    const result = await submitTerminalDraft(tmuxLive(), 'go on', deps);
    assert.deepEqual(result.status === 'changed' && result.draft, {
      kind: 'unknown',
      reason: 'closed',
    });
    assert.equal(enters(calls), 0);
  });
  // Emptied meanwhile (sent from the terminal itself): nothing to send twice.
  await withSessions({ '4242.json': record(4242) }, async (dir) => {
    const box = draftBox('');
    const { deps, calls } = fakeDeps(dir, { screen: box.screen, fail: box.fail });
    const result = await submitTerminalDraft(orcaLive(), 'go on', deps);
    assert.deepEqual(result.status === 'changed' && result.draft, { kind: 'empty' });
    assert.equal(enters(calls), 0);
  });
  // Waiting on a dialog, a foreign foreground, sending turned off right before the key.
  await withSessions({ '4242.json': record(4242) }, async (dir) => {
    const box = draftBox('go on');
    const waiting = fakeDeps(dir, { screen: box.screen, fail: box.fail });
    await assert.rejects(
      submitTerminalDraft(tmuxLive('waiting'), 'go on', waiting.deps),
      TerminalInputError,
    );
    const foreign = fakeDeps(dir, { screen: box.screen, fail: box.fail, fg: 'T 4242 4000' });
    await assert.rejects(
      submitTerminalDraft(tmuxLive(), 'go on', foreign.deps),
      TerminalInputError,
    );
    const off = fakeDeps(dir, { screen: box.screen, fail: box.fail });
    await assert.rejects(
      submitTerminalDraft(tmuxLive(), 'go on', off.deps, { allowed: async () => false }),
      /상태가 바뀌어 보내지 않았어요/,
    );
    assert.equal(enters(waiting.calls) + enters(foreign.calls) + enters(off.calls), 0);
  });
  // Not all of it on screen (a collapsed paste): never sent from the card.
  await withSessions({ '4242.json': record(4242) }, async (dir) => {
    const box = draftBox('[Pasted text #1 +12 lines]');
    const { deps, calls } = fakeDeps(dir, { screen: box.screen, fail: box.fail });
    await assert.rejects(
      submitTerminalDraft(tmuxLive(), '[Pasted text #1 +12 lines]', deps),
      /다 보이지 않아/,
    );
    assert.equal(enters(calls), 0);
  });
  // Codex's queue: refused before any read.
  await withSessions({ '4242.json': record(4242) }, async (dir) => {
    const { deps, calls } = fakeDeps(dir, { screen: () => claudeScreen('go on') });
    await assert.rejects(
      submitTerminalDraft(tmuxLive(), 'go on', deps, { composer: codexQueueComposer }),
      /Codex에는 여기서 보낼 수 없어요/,
    );
    assert.equal(captures(calls), 0);
  });
});

test('Send as is says so when Enter left the text in the box, and never presses twice', async () => {
  await withSessions({ '4242.json': record(4242) }, async (dir) => {
    const box = draftBox('go on', { taken: false });
    const { deps, calls } = fakeDeps(dir, { screen: box.screen, fail: box.fail });
    await assert.rejects(submitTerminalDraft(tmuxLive(), 'go on', deps), /같은 글이 그대로예요/);
    assert.equal(enters(calls), 1);
  });
});

/**
 * Claude Code 2.1.316 with its prompt suggestion shown (#338): faint after `❯ `, the cursor's
 * cell first (tmux), or reported in Orca's `draft` like typing. Right (or Tab) with the box empty
 * takes it in as typed text; Right with text typed only moves the cursor; Enter submits what is
 * typed and nothing on an empty box. `typed`: text in the box from the start. `onAccept` changes
 * what the key takes in (a mismatch).
 */
function suggestionBox(
  suggestion: string,
  options: { typed?: string; onAccept?: (shown: string) => string } = {},
) {
  let held = options.typed ?? '';
  let shown: string | null = suggestion;
  const submitted: string[] = [];
  return {
    submitted,
    screen: () =>
      held || !shown
        ? claudeScreen(held)
        : claudeScreen('').replace(
            /^❯$/m,
            `❯ \x1b[7m${shown[0]}\x1b[27m\x1b[2m${shown.slice(1)}\x1b[0m`,
          ),
    /** Orca's `draft`: whatever the box shows, the suggestion as typing. */
    orcaDraft: () => held || shown || undefined,
    fail: (_file: string, args: string[]) => {
      if (!args.includes('send-keys') && args[1] !== 'send') return undefined;
      const accept =
        args.includes('Right') || args.includes('Tab') || args.includes('--text=\x1b[C');
      const enter = args.includes('Enter') || args.includes('--enter');
      if (accept && !held && shown) held = options.onAccept ? options.onAccept(shown) : shown;
      if (enter && held) {
        submitted.push(held);
        held = '';
        shown = null;
      }
      return undefined;
    },
  };
}
const accepts = (calls: { args: string[] }[]) =>
  calls.filter((c) => c.args.includes('Right') || c.args.includes('--text=\x1b[C')).length;
const tabs = (calls: { args: string[] }[]) =>
  calls.filter((c) => c.args.includes('Tab') || c.args.includes('--text=\t')).length;

test('Send suggestion: the accept key while the box holds only it, Enter once it holds exactly it', async () => {
  await withSessions({ '4242.json': record(4242) }, async (dir) => {
    const box = suggestionBox('커밋해줘');
    const { deps, calls } = fakeDeps(dir, { screen: box.screen, fail: box.fail });
    // The preview shows it as Claude's suggestion, not as a draft.
    assert.deepEqual(await previewTerminalDraft(tmuxLive(), claudeCodeComposer, deps), {
      kind: 'suggestion',
      text: '커밋해줘',
      agent: 'Claude',
      submittable: true,
    });
    const result = await submitTerminalDraft(tmuxLive(), '커밋해줘', deps, { suggestion: true });
    assert.deepEqual(result, {
      status: 'sent',
      message: 'tmux work:1.0에 보냈어요',
      logical: '커밋해줘',
    });
    assert.equal(accepts(calls), 1);
    assert.equal(tabs(calls), 0, 'never Tab: it runs completion on typed text');
    assert.equal(enters(calls), 1);
    assert.deepEqual(box.submitted, ['커밋해줘']);
    // Nothing typed, pasted or deleted: only the accept key, then Enter.
    assert.ok(!typedAny(calls) && !calls.some((c) => clears(c.args)));
  });
});

test('Orca: a one-line text that may be the suggestion is sent whichever it is', async () => {
  // The reported case (#338): Orca reports the suggestion in `draft`, like typing.
  for (const typed of [undefined, '커밋해줘'])
    await withSessions({ '4242.json': record(4242) }, async (dir) => {
      const box = suggestionBox(typed ? '다른 추천' : '커밋해줘', { typed });
      const { deps, calls } = fakeDeps(dir, { orcaDraft: box.orcaDraft, fail: box.fail });
      const preview = await previewTerminalDraft(orcaLive(), claudeCodeComposer, deps);
      assert.equal(preview.kind === 'draft' && preview.acceptsSuggestion, true);
      const result = await submitTerminalDraft(orcaLive(), '커밋해줘', deps, { suggestion: true });
      assert.equal(result.status, 'sent', typed ?? 'suggestion');
      // The suggestion was taken in, or the typed text left as it was: exactly it went.
      assert.deepEqual(box.submitted, ['커밋해줘']);
      assert.equal(accepts(calls), 1);
      assert.equal(tabs(calls), 0);
      assert.equal(enters(calls), 1);
    });
  // Something else after the key: no Enter, said so.
  await withSessions({ '4242.json': record(4242) }, async (dir) => {
    const box = suggestionBox('커밋해줘', { onAccept: (s) => `${s} 하고 푸시` });
    const { deps, calls } = fakeDeps(dir, { orcaDraft: box.orcaDraft, fail: box.fail });
    const result = await submitTerminalDraft(orcaLive(), '커밋해줘', deps, { suggestion: true });
    assert.equal(result.status, 'changed');
    assert.match(result.status === 'changed' ? result.message : '', /받기 키\(→\)를 눌렀지만/);
    assert.equal(enters(calls), 0);
    assert.deepEqual(box.submitted, []);
  });
});

test('Send suggestion stops with nothing more pressed on a mismatch or a draft', async () => {
  // The key took in other text than was shown: no Enter, said so, and the box shown again.
  await withSessions({ '4242.json': record(4242) }, async (dir) => {
    const box = suggestionBox('커밋해줘', { onAccept: (s) => `${s} 하고 푸시` });
    const { deps, calls } = fakeDeps(dir, { screen: box.screen, fail: box.fail });
    const result = await submitTerminalDraft(tmuxLive(), '커밋해줘', deps, { suggestion: true });
    assert.equal(result.status, 'changed');
    assert.match(result.status === 'changed' ? result.message : '', /Enter 직전 입력창 확인/);
    assert.equal(
      result.status === 'changed' && result.draft.kind === 'draft' && result.draft.text,
      '커밋해줘 하고 푸시',
    );
    assert.equal(accepts(calls), 1);
    assert.equal(enters(calls), 0);
    assert.deepEqual(box.submitted, []);
  });
  // tmux: the box holds typed text (told by its style): no key at all.
  await withSessions({ '4242.json': record(4242) }, async (dir) => {
    const box = draftBox('커밋해줘');
    const { deps, calls } = fakeDeps(dir, { screen: box.screen, fail: box.fail });
    const result = await submitTerminalDraft(tmuxLive(), '커밋해줘', deps, { suggestion: true });
    assert.equal(result.status, 'changed');
    assert.equal(accepts(calls) + enters(calls), 0);
  });
  // Sending turned off right before the key: nothing pressed.
  await withSessions({ '4242.json': record(4242) }, async (dir) => {
    const box = suggestionBox('커밋해줘');
    const { deps, calls } = fakeDeps(dir, { screen: box.screen, fail: box.fail });
    await assert.rejects(
      submitTerminalDraft(tmuxLive(), '커밋해줘', deps, {
        suggestion: true,
        allowed: async () => false,
      }),
      /상태가 바뀌어 보내지 않았어요/,
    );
    assert.equal(accepts(calls) + enters(calls), 0);
  });
  // More than one line is never a suggestion: refused before any key.
  await withSessions({ '4242.json': record(4242) }, async (dir) => {
    const { deps, calls } = fakeDeps(dir, { orcaDraft: () => '한 줄\n두 줄' });
    await assert.rejects(
      submitTerminalDraft(orcaLive(), '한 줄\n두 줄', deps, { suggestion: true }),
      /한 줄 글만 돼요/,
    );
    assert.equal(accepts(calls) + enters(calls), 0);
  });
});

test('Send as is on Orca text that stayed after Enter says it may be a suggestion', async () => {
  await withSessions({ '4242.json': record(4242) }, async (dir) => {
    // Orca reports the suggestion in `draft` like typing; Enter alone submits nothing.
    const { deps, calls } = fakeDeps(dir, { orcaDraft: () => '커밋해줘' });
    await assert.rejects(
      submitTerminalDraft(orcaLive(), '커밋해줘', deps),
      /Claude 추천 글이면 Enter로는 보내지지 않아요/,
    );
    assert.equal(enters(calls), 1);
    assert.equal(accepts(calls) + tabs(calls), 0);
  });
});

/**
 * The 80×22 pane of issue #393, as text: a plugin band above the prompt leaves the box's top rule
 * and `❯` row as the pane's last rows (21 is the last), its lower rule and footer not drawn. An
 * empty box shows `empty` (default: Claude's suggestion, faint); the observed one showed nothing.
 */
const cutPane = (typed: string, empty = '\x1b[2mRun the tests next\x1b[0m') => {
  const rows = [
    ...Array.from({ length: 11 }, (_, i) => (i % 3 ? `  output line ${i}` : '')),
    `╭${'─'.repeat(79)}`,
    '│  Open questions 0/4 0: fold (0 on an empty prompt · clear /pin-clear)',
    '│',
    '│ [ ] 1. Merge the first step now?',
    '│ [ ] 2. Start the second step right away?',
    '│ [ ] 3. Darken the faint text colour everywhere?',
    '│ [ ] 4. Ship the Android app?',
    `╰${'─'.repeat(79)}`,
    '',
    '─'.repeat(80),
    `❯ ${typed || empty}`.trimEnd(),
  ];
  return `${rows.join('\n')}\n`;
};
/** tmux reports that pane's height, and the caret right after what the box holds. */
const cutDeps = (dir: string, over: Parameters<typeof fakeDeps>[1] = {}) =>
  fakeDeps(dir, {
    screen: (typed) => cutPane(typed),
    paneHeight: 22,
    paneCursor: (typed) => [2 + typed.length, 21],
    ...over,
  });
const CUT_MESSAGE = /터미널 창이 작아 입력창 아래가 잘려서 보내지 않았어요/;

test('A box cut off by a short pane takes a short line at rest, checked on its one row (#393)', async () => {
  await withSessions({ '4242.json': record(4242) }, async (dir) => {
    const { deps, calls } = cutDeps(dir);
    const result = await sendToTerminal(tmuxLive(), '다음 단계로 가 주세요', deps);
    assert.deepEqual(result, { status: 'sent', message: 'tmux work:1.0에 보냈어요' });
    assert.equal(calls.filter((c) => c.args.includes('paste-buffer')).length, 1);
    assert.equal(enters(calls), 1);
    // Nothing deleted: the box was empty.
    assert.ok(!calls.some((c) => clears(c.args)));
  });
});

test('A cut box refuses, with nothing typed, what it cannot show or what may open a list', async () => {
  const refused = async (
    live: LiveTerminal,
    text: string,
    over: Parameters<typeof fakeDeps>[1] = {},
    options = {},
  ) =>
    withSessions({ '4242.json': record(4242) }, async (dir) => {
      const { deps, calls } = cutDeps(dir, over);
      await assert.rejects(sendToTerminal(live, text, deps, options), CUT_MESSAGE, text);
      assert.ok(!typedAny(calls) && !sent(calls) && !calls.some((c) => clears(c.args)), text);
    });
  // The observed screen: a blank row, which may hide the rest of a draft below the edge.
  await refused(tmuxLive(), 'a short reply', { screen: () => cutPane('', '') });
  // Mid-turn a footer out of sight may say Enter interrupts the turn.
  await refused(tmuxLive('busy'), 'a short reply');
  // Typed, it would read as a dialog's numbered choice and could never be checked.
  await refused(tmuxLive(), '1. Continue');
  // A command or file list would open below the box, out of sight, and take Enter.
  await refused(tmuxLive(), '/rename a new title');
  await refused(tmuxLive(), 'see @src/app.ts');
  // More than the one row that shows.
  await refused(tmuxLive(), 'x'.repeat(75));
  await refused(tmuxLive(), 'first line\nsecond line');
  await refused(tmuxLive(), 'with an image', {}, { images: ['/tmp/agent-office/a.png'] });
  // A draft on the row: its rest may be out of sight; never shown as one, never cleared.
  await refused(
    tmuxLive(),
    'a short reply',
    { screen: () => cutPane('half-written idea') },
    {
      backup: async () => {},
    },
  );
  // The caret is not right after the marker (here: down in rows out of sight).
  await refused(tmuxLive(), 'a short reply', { paneCursor: () => [5, 21] });
  // Orca reports no pane height: the screen's edge is not proven.
  await refused(orcaLive(), 'a short reply');
});

test('A cut box: Enter waits for the line on its row, and for Claude still at rest', async () => {
  // Claude started a turn while the line went in: typed, never submitted.
  await withSessions({ '4242.json': record(4242, { status: 'busy' }) }, async (dir) => {
    const { deps, calls } = cutDeps(dir);
    await assert.rejects(
      sendToTerminal(tmuxLive(), 'a short reply', deps),
      /그사이 상태가 바뀌어 제출하지 않았어요/,
    );
    assert.ok(typedAny(calls));
    assert.equal(enters(calls), 0);
  });
  // The row never shows the line (drawn elsewhere, or not at all): no Enter.
  await withSessions({ '4242.json': record(4242) }, async (dir) => {
    const { deps, calls } = cutDeps(dir, { screen: () => cutPane('') });
    await assert.rejects(sendToTerminal(tmuxLive(), 'a short reply', deps), TerminalInputError);
    assert.equal(enters(calls), 0);
  });
});

test('A cut box is shown as such, and Send as is never presses Enter on it', async () => {
  await withSessions({ '4242.json': record(4242) }, async (dir) => {
    const { deps } = cutDeps(dir, { screen: () => cutPane('go on') });
    assert.deepEqual(await previewTerminalDraft(tmuxLive(), claudeCodeComposer, deps), {
      kind: 'unknown',
      reason: 'cut',
    });
    assert.equal(await inspectTerminalDraft(tmuxLive(), claudeCodeComposer, deps), null);
  });
  await withSessions({ '4242.json': record(4242) }, async (dir) => {
    const { deps, calls } = cutDeps(dir, { screen: () => cutPane('go on') });
    const result = await submitTerminalDraft(tmuxLive(), 'go on', deps);
    assert.equal(result.status, 'changed');
    assert.match(result.status === 'changed' ? result.message : '', CUT_MESSAGE);
    assert.deepEqual(result.status === 'changed' && result.draft, {
      kind: 'unknown',
      reason: 'cut',
    });
    assert.equal(enters(calls), 0);
    assert.ok(!typedAny(calls) && !calls.some((c) => clears(c.args)));
  });
});
