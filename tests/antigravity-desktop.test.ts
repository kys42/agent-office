import test from 'node:test';
import assert from 'node:assert/strict';
import {
  antigravityComposer,
  antigravityHolds,
  readAntigravityComposer,
} from '../desktop/composer/antigravity.js';
import { composerFor } from '../desktop/composer/index.js';
import type { Screen } from '../desktop/composer/screen.js';
import { agyConversation, agyPids, lookupAgyTerminal } from '../desktop/agy-terminal.js';
import { antigravityLiveness } from '../desktop/launch-guard.js';
import {
  agentBin,
  agentRefusal,
  agentRuns,
  agentSkips,
  agentWords,
  launchable,
  messageArgv,
} from '../desktop/launch/agents.js';
import { launchArgs } from '../desktop/tmux-resume.js';
import { shellCommand } from '../desktop/orca-launch.js';
import { sendToTerminal, type LiveTerminal, type TerminalDeps } from '../desktop/terminals.js';

const ID = '1b6a3f0e-2d4c-4e8a-9b1f-7c2d3e4f5a61';
const RULE = '─'.repeat(60);
/** A tmux-like screen: rows, blank rows after them (the pane's height). */
const screen = (...rows: string[]): Screen => ({ text: [...rows, '', '', ''].join('\n') });
const header = ['  ▄▀▀▄   Antigravity CLI 1.4.11', '          ~/work/api', ''];
const ready = (...extra: string[]) =>
  screen(...header, RULE, '>', RULE, ...extra, '? for shortcuts            Gemini 3.8 Flash · low');

test('agy launches: resume by --conversation, first prompt in its own option, app refused', () => {
  assert.equal(launchable('antigravity'), true);
  assert.equal(launchable('openclaw'), false);
  assert.equal(agentBin('antigravity'), 'agy');
  assert.equal(agentBin('claude'), 'claude');
  assert.deepEqual(agentWords({ kind: 'resume', provider: 'antigravity', nativeId: ID }).args, [
    '--conversation',
    ID,
  ]);
  const fresh = agentWords({
    kind: 'new',
    provider: 'antigravity',
    initialMessage: '-v starts with a dash',
    skipPermissions: true,
  });
  assert.deepEqual(fresh.args, ['--dangerously-skip-permissions']);
  assert.deepEqual(messageArgv(fresh), ['--prompt-interactive=-v starts with a dash']);
  // Claude keeps its `-- <prompt>`.
  assert.deepEqual(
    messageArgv(agentWords({ kind: 'new', provider: 'claude', initialMessage: 'hi' })),
    ['--', 'hi'],
  );
  assert.match(agentRefusal({ kind: 'fork', provider: 'antigravity', nativeId: ID }), /복제|fork/);
  for (const kind of ['resume', 'fork'] as const)
    assert.match(
      agentRefusal({ kind, provider: 'antigravity', nativeId: `app-${ID}` }),
      /읽기만|read-only/,
    );
  assert.equal(agentRefusal({ kind: 'resume', provider: 'antigravity', nativeId: ID }), '');
  // tmux and a shell render the same words; a trailing `;` is escaped for tmux only.
  assert.deepEqual(
    launchArgs({
      provider: 'antigravity',
      nativeId: ID,
      cwd: '/work/api',
      fresh: true,
      initialMessage: 'go;',
    }),
    ['--prompt-interactive=go\\;'],
  );
  assert.equal(
    shellCommand({ provider: 'antigravity', nativeId: ID, fresh: false }, {}),
    `'agy' '--conversation' '${ID}'`,
  );
  assert.ok(agentRuns('antigravity', '/Users/x/.local/bin/agy'));
  assert.ok(agentRuns('antigravity', '/opt/homebrew/Caskroom/antigravity-cli/1.4.11/antigravity'));
  assert.ok(!agentRuns('antigravity', '/Applications/Antigravity.app/Contents/MacOS/Antigravity'));
  assert.ok(agentSkips('antigravity', ['agy', '--dangerously-skip-permissions']));
});

test('agy composer: only the idle box is empty; busy, menus, dialogs and drafts are not', () => {
  assert.deepEqual(readAntigravityComposer(ready()), { kind: 'empty' });
  // The edit mode's hint on the caret row (agy 1.2.7+) is still an empty box.
  assert.deepEqual(
    readAntigravityComposer(
      screen(
        ...header,
        RULE,
        '> Plan mode: research & plan only (shift+tab to cycle)',
        RULE,
        '? for shortcuts   plan · Gemini 3.7 Flash · low',
      ),
    ),
    { kind: 'empty' },
  );
  // agy 1.4 background tasks between the box and the hint.
  assert.deepEqual(readAntigravityComposer(ready('  ● [14:47:49] sleep 304 running', RULE)), {
    kind: 'empty',
  });
  // Mid-turn: the caret stays, the hint reads `esc to cancel`.
  assert.deepEqual(
    readAntigravityComposer(
      screen(
        ...header,
        '> explain a pty',
        '⣷  Generating...',
        RULE,
        '>',
        RULE,
        'esc to cancel   Gemini 3.7 Flash · low',
      ),
    ),
    { kind: 'closed' },
  );
  // A draft drops the hint row.
  assert.deepEqual(
    readAntigravityComposer(
      screen(...header, RULE, '> fix the router', RULE, 'Gemini 3.8 Flash · low'),
    ),
    { kind: 'draft', text: 'fix the router', whole: false, rows: 'fix the router' },
  );
  // The person's own words never read as a dialog's.
  assert.deepEqual(
    readAntigravityComposer(
      screen(...header, RULE, '> fix the sign in flow', RULE, 'Gemini 3.8 Flash · low'),
    ),
    {
      kind: 'draft',
      text: 'fix the sign in flow',
      whole: false,
      rows: 'fix the sign in flow',
    },
  );
  // The slash palette and a trust dialog keep a `> ` row of their own.
  assert.deepEqual(
    readAntigravityComposer(
      screen(
        ...header,
        RULE,
        '> /add-dir   Add a directory',
        '  /model     Choose a model',
        RULE,
        '↑/↓ Navigate · enter Select · tab Complete',
      ),
    ),
    { kind: 'closed' },
  );
  assert.deepEqual(
    readAntigravityComposer(
      screen(
        'Accessing workspace:',
        '/tmp/x',
        'Do you trust the contents of this project?',
        '> Yes, I trust this folder',
        '  No, exit',
      ),
    ),
    { kind: 'closed' },
  );
  assert.deepEqual(
    readAntigravityComposer(
      screen(
        ...header,
        'Do you trust the contents of this project?',
        RULE,
        '>',
        RULE,
        '? for shortcuts',
      ),
    ),
    { kind: 'closed' },
  );
  assert.deepEqual(readAntigravityComposer({ text: ready().text, composer: 'typed' }), {
    kind: 'draft',
    text: 'typed',
    whole: false,
  });
  assert.deepEqual(readAntigravityComposer(null), { kind: 'unreadable' });
  assert.deepEqual(readAntigravityComposer(screen('$ ls', 'README.md')), { kind: 'closed' });
});

test('agy composer: the typed text is checked as drawn, wrapped or not', () => {
  const typed = (...rows: string[]) =>
    screen(...header, RULE, ...rows, RULE, 'Gemini 3.8 Flash · low');
  assert.equal(antigravityHolds(typed('> add a health check'), 'add a health check'), true);
  assert.equal(
    antigravityHolds(
      typed('> add a health check to the api and', '  write its test'),
      'add a health check to the api and write its test',
    ),
    true,
  );
  assert.equal(antigravityHolds(typed('> add a health'), 'add a health check'), false);
  assert.equal(antigravityHolds(typed('> x add a health check'), 'add a health check'), false);
  assert.equal(antigravityHolds(ready(), 'anything'), false);
  assert.equal(antigravityHolds(null, 'x'), false);
  // Only where a row wraps may a space be missing; anywhere else the text is compared as is.
  assert.equal(antigravityHolds(typed('> a b'), 'ab'), false);
  assert.equal(antigravityHolds(typed('> ab'), 'a b'), false);
  assert.equal(antigravityHolds(typed('> add a he', '  alth check'), 'add a health check'), true);
  // After the paste, a dialog, a running turn or the palette owns Enter: never a match.
  assert.equal(
    antigravityHolds(
      screen(...header, 'Do you trust the contents of this project?', RULE, '> hi', RULE, 'x'),
      'hi',
    ),
    false,
  );
  assert.equal(
    antigravityHolds(screen(...header, RULE, '> hi', RULE, 'esc to cancel   Gemini · low'), 'hi'),
    false,
  );
  assert.equal(
    antigravityHolds(screen(...header, '⣷  Generating', RULE, '> hi', RULE, 'Gemini · low'), 'hi'),
    false,
  );
  // A prompt that opened under the draft between paste and Enter: not agy's footer, not ours.
  assert.equal(
    antigravityHolds(
      screen(...header, RULE, '> hi', RULE, 'Approve this operation?', 'Enter to confirm'),
      'hi',
    ),
    false,
  );
  // Orca reports the box's text apart: exactly the text, and the screen still the composer.
  const apart = { text: screen(...header, RULE, '>', RULE, 'Gemini · low').text, composer: 'hi' };
  assert.equal(antigravityHolds(apart, 'hi'), true);
  assert.equal(antigravityHolds({ ...apart, composer: 'hi there' }, 'hi'), false);
  assert.equal(antigravityHolds({ text: '$ ls', composer: 'hi' }, 'hi'), false);
  assert.equal(antigravityComposer.accepts?.('one line'), true);
  assert.equal(antigravityComposer.accepts?.('two\nlines'), false);
  assert.equal(antigravityComposer.accepts?.('/tmp/report.md is ready'), false);
  assert.equal(antigravityComposer.accepts?.('Plan mode: review the patch'), false);
  assert.equal(composerFor('antigravity'), antigravityComposer);
  const can = antigravityComposer.capabilities(null);
  assert.equal(can.delivery, 'terminal');
  assert.equal(can.canClear, false);
  assert.equal(can.images, undefined);
});

test('agy processes: the conversation comes from its own options only', () => {
  const named = { kind: 'named', id: ID };
  const unnamed = { kind: 'unnamed' };
  assert.deepEqual(agyConversation(['agy', '--conversation', ID]), named);
  assert.deepEqual(agyConversation(['agy', `--conversation=${ID.toUpperCase()}`]), named);
  assert.deepEqual(
    agyConversation(['agy', '--dangerously-skip-permissions', '--conversation', ID]),
    named,
  );
  assert.deepEqual(agyConversation(['agy']), unnamed);
  assert.deepEqual(agyConversation(['agy', '--continue']), unnamed);
  assert.deepEqual(agyConversation(['agy', '--conversation', 'not-an-id']), unnamed);
  assert.deepEqual(agyConversation(['agy', '--conversation', ID, '--conversation', ID]), unnamed);
  assert.deepEqual(agyConversation(['agy', '-p', 'x', '--conversation', ID]), {
    kind: 'headless',
  });
  // `ps` joins the arguments with spaces: past a first prompt, nothing is read as an option.
  assert.deepEqual(agyConversation(['agy', '--', '--conversation', ID]), unnamed);
  assert.deepEqual(
    agyConversation(['agy', '--prompt-interactive=please', 'use', '--conversation', ID]),
    unnamed,
  );
  assert.deepEqual(agyConversation(['agy', '--prompt-interactive=--print', 'x']), unnamed);
  assert.deepEqual(agyConversation(['agy', '-i=see', '--conversation', ID]), unnamed);
  assert.deepEqual(agyConversation(['agy', '-i', 'see', '--conversation', ID]), unnamed);
  assert.deepEqual(
    agyPids(
      [
        '  501 ttys003 /Users/x/.local/bin/agy',
        '  502 ttys004 /opt/homebrew/Caskroom/antigravity-cli/1.4.11/antigravity',
        '  503 ??      /Applications/Antigravity.app/Contents/MacOS/Antigravity',
        '  504 ttys005 /bin/zsh',
      ].join('\n'),
    ).pids,
    [501, 502],
  );
});

/** A fake process table and tmux with agy processes `procs` (pid → argv). */
function deps(procs: Record<number, string>, options: { unreadable?: number } = {}) {
  const calls: string[][] = [];
  const d: TerminalDeps = {
    sessionsDir: '/no-claude-records',
    codexHome: '/no-codex',
    alive: () => true,
    bin: (name) => `/bin/${name}`,
    wait: async () => {},
    run: async (file, args) => {
      calls.push([file, ...args]);
      const pid = Number(args[args.indexOf('-p') + 1]);
      if (file === '/bin/ps') {
        if (args.includes('pid=,tty=,comm='))
          return Object.keys(procs)
            .map((p) => `${p} ttys00${p.at(-1)} /Users/x/.local/bin/agy`)
            .join('\n');
        if (args.includes('pid=,ppid=,tty=,comm='))
          return Object.keys(procs)
            .map((p) => `${p} 4000 ttys00${p.at(-1)} /Users/x/.local/bin/agy`)
            .concat('4000 3000 ttys001 /bin/zsh', '3000 1 ?? /bin/tmux')
            .join('\n');
        if (pid === options.unreadable) throw new Error('gone');
        if (args.includes('lstart=')) return 'Tue Dec  1 10:00:00 2026';
        if (args.includes('args=')) return procs[pid] ?? '';
        if (args.includes('stat=,pgid=,tpgid=')) return `S+ ${pid} ${pid}`;
        if (args.includes('-wwE'))
          return `${procs[pid]} TMUX=/tmp/tmux-501/default,3000,0 TMUX_PANE=%7`;
        if (args.includes('-ww')) return procs[pid] ?? '';
      }
      // The pane of agy 501 (ttys001); its state: not in copy mode, 50 rows, main screen.
      if (file === '/bin/tmux' && args.includes('display-message'))
        return args.at(-1)!.includes('pane_in_mode') ? '0 50 0 1 2 40' : '/dev/ttys001\twork:0.1';
      if (file === '/bin/tmux') return '';
      throw new Error(`Unexpected command: ${file} ${args.join(' ')}`);
    },
  };
  return { deps: d, calls };
}

test('agy terminal: one readable process naming the conversation, or not found', async () => {
  const one = await lookupAgyTerminal(ID, { deps: deps({ 501: `agy --conversation ${ID}` }).deps });
  assert.equal(one.kind, 'found');
  if (one.kind === 'found') {
    assert.equal(one.terminal.process.pid, 501);
    assert.equal(one.terminal.host.kind, 'tmux');
    assert.equal(typeof one.terminal.recheck, 'function');
  }
  const none = await lookupAgyTerminal(ID, { deps: deps({ 501: 'agy' }).deps });
  assert.equal(none.kind, 'none');
  const twice = await lookupAgyTerminal(ID, {
    deps: deps({ 501: `agy --conversation ${ID}`, 502: `agy --conversation=${ID}` }).deps,
  });
  assert.equal(twice.kind, 'unknown');
  // An agy whose options could not be read may be the one: never called absent.
  const unread = await lookupAgyTerminal(ID, {
    deps: deps({ 501: 'agy', 502: `agy --conversation ${ID}` }, { unreadable: 501 }).deps,
  });
  assert.equal(unread.kind, 'unknown');
  assert.equal((await lookupAgyTerminal(`app-${ID}`, { deps: deps({}).deps })).kind, 'none');
  // A new agy names no conversation: it may be running this one, so it is never absent.
  const fresh = deps({ 501: 'agy --prompt-interactive=hi there' }).deps;
  assert.equal((await lookupAgyTerminal(ID, { deps: fresh })).kind, 'none');
  assert.equal((await antigravityLiveness.lookup(ID, true, fresh)).kind, 'unknown');
  // Running where no terminal is verified (two copies, or Terminal.app): still running.
  const two = deps({ 501: `agy --conversation ${ID}`, 502: `agy --conversation=${ID}` }).deps;
  const both = await antigravityLiveness.lookup(ID, true, two);
  assert.deepEqual(both, { kind: 'found', terminal: { where: 'other' } });
  const live = await antigravityLiveness.lookup(
    ID,
    true,
    deps({ 501: `agy --conversation ${ID}` }).deps,
  );
  assert.equal(live.kind, 'found');
});

/** The send's tmux: the screen `shown()` and what typing and Enter did. */
function pane(d: TerminalDeps, shown: () => Screen, typed: (text: string) => void) {
  const keys: string[][] = [];
  const run = d.run;
  let buffer = '';
  d.run = async (file, args, options) => {
    if (file === '/bin/tmux' && args.includes('capture-pane')) return shown().text;
    if (file === '/bin/tmux' && args.includes('load-buffer')) {
      buffer = String((options as { input?: string } | undefined)?.input ?? '');
      return '';
    }
    if (file === '/bin/tmux' && args.includes('paste-buffer')) {
      typed(buffer);
      keys.push(['paste']);
      return '';
    }
    if (file === '/bin/tmux' && args.includes('send-keys')) {
      keys.push(args.slice(args.indexOf('send-keys') + 3));
      return '';
    }
    return run(file, args, options);
  };
  return keys;
}

test('Sending to agy refuses multi-line text, a busy box and a draft, typing nothing', async () => {
  const { deps: d } = deps({ 501: `agy --conversation ${ID}` });
  const found = await lookupAgyTerminal(ID, { deps: d });
  assert.equal(found.kind, 'found');
  const live = (found as { terminal: LiveTerminal }).terminal;
  let shown = screen(...header, RULE, '>', RULE, 'esc to cancel   Gemini 3.8 Flash · low');
  const keys = pane(
    d,
    () => shown,
    () => {},
  );
  const send = (text: string) => sendToTerminal(live, text, d, { composer: antigravityComposer });
  await assert.rejects(send('two\nlines'), /한 줄|one line/);
  await assert.rejects(send('hello'), (e: Error) => e.constructor.name === 'TerminalInputError');
  shown = screen(...header, RULE, '> my own words', RULE, 'Gemini 3.8 Flash · low');
  await assert.rejects(send('hello'), (e: Error) => e.constructor.name === 'TerminalInputError');
  assert.deepEqual(keys, [], 'nothing typed');
});

test('Sending to agy: an idle box takes the line, checked as drawn before Enter', async () => {
  const { deps: d } = deps({ 501: `agy --conversation ${ID}` });
  const live = ((await lookupAgyTerminal(ID, { deps: d })) as { terminal: LiveTerminal }).terminal;
  let shown = ready();
  const keys = pane(
    d,
    () => shown,
    (text) => {
      shown = screen(...header, RULE, `> ${text}`, RULE, 'Gemini 3.8 Flash · low');
    },
  );
  const result = await sendToTerminal(live, 'add a health check', d, {
    composer: antigravityComposer,
  });
  assert.equal(result.status, 'sent');
  assert.deepEqual(keys, [['paste'], ['Enter']]);
});

test('beta replies require an explicit confirmation of a readable, unchanged terminal', async () => {
  const { confirmAgyScreen } = await import('../desktop/agy-terminal.js');
  for (const [first, next, approved, expected] of [
    ['chat A', 'chat A', true, true],
    ['chat A', 'chat B', true, false],
    ['chat A', 'chat A', false, false],
    ['', '', true, false],
  ] as const) {
    const frames = [first, next];
    assert.equal(
      await confirmAgyScreen(
        async () => frames.shift()!,
        async (shown) => {
          assert.equal(shown, first);
          return approved;
        },
      ),
      expected,
    );
  }
});
