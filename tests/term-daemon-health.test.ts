import { test } from 'node:test';
import assert from 'node:assert/strict';
import { staleReasons } from '../desktop/term-host/identity.js';
import type { ListResult } from '../desktop/term-host/protocol.js';
import {
  DaemonHandover,
  planAllowed,
  planClean,
  planHandover,
  type HandoverDeps,
} from '../desktop/term-handover.js';
import { TermHealth } from '../desktop/term-health.js';
import {
  DaemonControl,
  daemonPids,
  type Ask,
  type ControlDeps,
} from '../desktop/term-daemon-control.js';
import { SleepError, type SleepCandidate, type SleptSession } from '../desktop/term-sleep.js';
import {
  daemonUpdateMode,
  freshHealthMemory,
  healthNotices,
  parseDaemonAction,
  type HealthLook,
  type HealthMemory,
  updatesByItself,
} from '../src/shared/term-daemon.js';
import {
  classifyLaunchFailure,
  failureHint,
  hiddenFailure,
  lastLines,
  protectedFolder,
  quickExit,
} from '../src/shared/term-failure.js';
import { setLocale } from '../src/shared/i18n/index.js';
import { agentAskedRestart, agentOf } from '../desktop/launch/agents.js';
import { builtinAction } from '../desktop/term-list.js';
import { LaunchQueue, runLaunch, type StartContext } from '../desktop/launch/pipeline.js';
import { PendingLaunches } from '../desktop/pending-launch.js';
import type { DuplicateCheck } from '../src/shared/types.js';
import {
  managerKey,
  managerRows,
  nextSelection,
  parseBuiltinAction,
  type BuiltinSessionRow,
} from '../src/shared/term-list.js';

/** The terminal daemon's health (#458): identity, notices, handover plan and run, failures. */

const NOW = 50_000_000;
const HOME = '/Users/me';
setLocale('en');

// ---- Identity ------------------------------------------------------------------------------

const exec = { ino: 7, size: 100, mtimeMs: 1_000 };
const expected = {
  execPath: '/Applications/Agent Office.app/Contents/MacOS/Agent Office',
  build: 'abc',
  version: '1.0.0',
};

test('a daemon from before identity reporting is outdated', () => {
  assert.deepEqual(staleReasons({}, expected, null), ['unreported']);
});

test('the daemon this app would start is current', () => {
  assert.deepEqual(
    staleReasons(
      { execPath: expected.execPath, exec, build: 'abc', version: '1.0.0' },
      expected,
      exec,
    ),
    [],
  );
});

test('another executable, a missing or replaced one, another build or version is outdated', () => {
  const same = { execPath: expected.execPath, exec, build: 'abc', version: '1.0.0' };
  assert.deepEqual(
    staleReasons(
      { ...same, execPath: '/tmp/Agent Office.prev30.app/Contents/MacOS/Agent Office' },
      expected,
      exec,
    ),
    ['moved'],
  );
  // The bundle was moved aside: nothing at the path it reported.
  assert.deepEqual(staleReasons(same, expected, null), ['missing']);
  // Reinstalled in place: the same path holds another file (the incident: a new signature).
  assert.deepEqual(staleReasons(same, expected, { ...exec, ino: 8 }), ['replaced']);
  assert.deepEqual(staleReasons(same, expected, { ...exec, mtimeMs: 2_000 }), ['replaced']);
  assert.deepEqual(staleReasons({ ...same, build: 'old' }, expected, exec), ['build']);
  assert.deepEqual(staleReasons({ ...same, version: '0.9.0' }, expected, exec), ['version']);
  // Links resolve before the paths are compared.
  assert.deepEqual(
    staleReasons({ ...same, execPath: '/Applications/link' }, expected, exec, (f) =>
      f === '/Applications/link' ? expected.execPath : f,
    ),
    [],
  );
});

// ---- Notices -------------------------------------------------------------------------------

/** Looks 15 s apart unless they say when. */
const run = (looks: (Omit<HealthLook, 'at'> & { at?: number; expected?: boolean })[]) => {
  let memory: HealthMemory = freshHealthMemory();
  const said: string[][] = [];
  for (const [i, look] of looks.entries()) {
    const next = healthNotices(memory, { at: NOW + i * 15_000, ...look }, look.expected);
    memory = next.memory;
    said.push(next.notices);
  }
  return said;
};

test('an earlier install’s daemon is said once per daemon', () => {
  assert.deepEqual(
    run([
      { state: 'outdated', pid: 10, live: 1 },
      { state: 'outdated', pid: 10, live: 1 },
      { state: 'outdated', pid: 11, live: 0 },
    ]),
    [['outdated'], [], ['outdated']],
  );
});

test('an end while sessions ran is a crash, the app’s own stop is not, and recovery is said', () => {
  assert.deepEqual(
    run([
      { state: 'current', pid: 1, live: 2 },
      { state: 'off', live: 0 },
      { state: 'off', live: 0 },
      { state: 'current', pid: 2, live: 1 },
    ]),
    [[], ['crashed'], [], ['recovered']],
  );
  assert.deepEqual(
    run([
      { state: 'outdated', pid: 1, live: 2 },
      { state: 'off', live: 0, expected: true },
    ]),
    [['outdated'], []],
  );
  // An idle daemon exiting by itself (no live session) is no news.
  assert.deepEqual(
    run([
      { state: 'current', pid: 1, live: 0 },
      { state: 'off', live: 0 },
    ]),
    [[], []],
  );
});

test('no answer is said after three looks over 30 s, then recovery', () => {
  assert.deepEqual(
    run([
      { state: 'current', pid: 1, live: 1 },
      { state: 'disconnected', live: 0 },
      { state: 'disconnected', live: 0 },
      { state: 'disconnected', live: 0 },
      { state: 'disconnected', live: 0 },
      { state: 'current', pid: 1, live: 1 },
    ]),
    [[], [], [], ['lost'], [], ['recovered']],
  );
  // A burst of failed lookups within a few seconds is no news.
  assert.deepEqual(
    run([
      { state: 'current', pid: 1, live: 1, at: NOW },
      { state: 'disconnected', live: 0, at: NOW + 1_000 },
      { state: 'disconnected', live: 0, at: NOW + 2_000 },
      { state: 'disconnected', live: 0, at: NOW + 3_000 },
      { state: 'disconnected', live: 0, at: NOW + 4_000 },
      { state: 'current', pid: 1, live: 1, at: NOW + 5_000 },
    ]),
    [[], [], [], [], [], []],
  );
  // An end after a failed look is still judged against the last answer: a crash.
  assert.deepEqual(
    run([
      { state: 'current', pid: 1, live: 2 },
      { state: 'disconnected', live: 0 },
      { state: 'off', live: 0 },
    ]),
    [[], [], ['crashed']],
  );
});

test('modes and actions are checked', () => {
  assert.equal(daemonUpdateMode(undefined), 'auto');
  assert.equal(daemonUpdateMode('ask'), 'ask');
  assert.equal(daemonUpdateMode('bogus'), 'auto');
  assert.equal(parseDaemonAction('update'), 'update');
  assert.throws(() => parseDaemonAction('shutdown'));
});

// ---- Handover plan -------------------------------------------------------------------------

const conversation = {
  id: 's1',
  provider: 'claude',
  nativeId: '0f8a3c1e-1111-4222-8333-944455556666',
  status: 'ready',
  updatedAt: NOW - 600_000,
  name: '버터',
};
const candidate = (over: Partial<SleepCandidate> = {}): SleepCandidate => ({
  id: 'ao-1',
  live: true,
  program: 'claude',
  command: '/usr/local/bin/claude',
  tree: 'quiet',
  attached: 1,
  shown: true,
  lastActivity: NOW - 600_000,
  conversations: [conversation],
  ...over,
});
const names = (c: SleepCandidate) => c.conversations[0]?.name ?? c.program;

test('a handover moves quiet resumable sessions, waits for work, and lists what cannot move', () => {
  const plan = planHandover(
    [
      // Shown in a window: it moves all the same (the window follows it).
      candidate(),
      candidate({ id: 'ao-2', conversations: [{ ...conversation, status: 'work' }] }),
      candidate({ id: 'ao-3', tree: 'busy' }),
      candidate({ id: 'ao-4', lastActivity: NOW - 1_000 }),
      candidate({ id: 'ao-5', program: 'zsh', command: '/bin/zsh', conversations: [] }),
      candidate({ id: 'ao-6', live: false }),
    ],
    { now: NOW, quietMs: 60_000, canResume: true, name: names },
  );
  assert.deepEqual(
    plan.move.map((s) => s.id),
    ['ao-1'],
  );
  assert.deepEqual(
    plan.wait.map((s) => [s.id, s.why]),
    [
      ['ao-2', 'busy'],
      ['ao-3', 'busy'],
      ['ao-4', 'active'],
    ],
  );
  assert.deepEqual(
    plan.lose.map((s) => [s.id, s.why, s.name]),
    [['ao-5', 'unknown', 'zsh']],
  );
  assert.equal(planClean(plan), false);
  assert.equal(planAllowed(plan, new Set(['ao-5'])), false);
});

test('with the built-in launch off nothing can come back', () => {
  const plan = planHandover([candidate()], {
    now: NOW,
    quietMs: 60_000,
    canResume: false,
    name: names,
  });
  assert.deepEqual(
    plan.lose.map((s) => s.why),
    ['off'],
  );
});

test('consent covers only the sessions it named', () => {
  const plan = { move: [], wait: [], lose: [{ id: 'a', name: '' }] };
  assert.equal(planAllowed(plan, new Set(['a'])), true);
  assert.equal(planAllowed(plan, new Set(['b'])), false);
  assert.equal(planClean({ move: [{ id: 'x', name: '' }], wait: [], lose: [] }), true);
});

// ---- Handover run --------------------------------------------------------------------------

function handoverDeps(candidates: SleepCandidate[], over: Partial<HandoverDeps> = {}) {
  const calls: string[] = [];
  const records: SleptSession[] = [];
  const deps: HandoverDeps = {
    look: async () => candidates,
    canResume: () => true,
    name: names,
    view: (id) => ({ window: id === 'ao-1', manager: false }),
    handOver: async (id, view, force) => {
      calls.push(`handOver:${id}${force ? ':force' : ''}`);
      records.push({
        id,
        provider: 'claude',
        nativeId: conversation.nativeId,
        cwd: '/w',
        program: 'claude',
        startedAt: 0,
        at: NOW,
        officeId: 's1',
        name: '버터',
        handover: view,
      });
      return true;
    },
    shutdown: async () => {
      calls.push('shutdown');
      return true;
    },
    records: () => records,
    wake: async (id) => {
      calls.push(`wake:${id}`);
      records.splice(
        records.findIndex((r) => r.id === id),
        1,
      );
      return `new-${id}`;
    },
    reattach: async (id, view) =>
      void calls.push(`reattach:${id}:${view.window ? 'window' : 'manager'}`),
    now: () => NOW,
    ...over,
  };
  return { deps, calls, records };
}

test('a clean handover moves, stops the old daemon, then wakes and reattaches', async () => {
  const { deps, calls } = handoverDeps([candidate(), candidate({ id: 'ao-2', shown: false })]);
  const handover = new DaemonHandover(deps);
  const result = await handover.run();
  assert.equal(result.state, 'done');
  assert.equal(result.moved, 2);
  assert.deepEqual(calls, ['handOver:ao-1', 'handOver:ao-2', 'shutdown']);
  const woke = await handover.wakeAll();
  assert.deepEqual(woke, { woke: 2, failed: 0, errors: [] });
  assert.deepEqual(calls.slice(3), ['wake:ao-1', 'reattach:new-ao-1:window', 'wake:ao-2']);
});

test('a handover never ends work without the person: blocked, nothing ended', async () => {
  const { deps, calls } = handoverDeps([
    candidate(),
    candidate({ id: 'ao-2', conversations: [{ ...conversation, status: 'work' }] }),
  ]);
  const handover = new DaemonHandover(deps);
  const result = await handover.run();
  assert.equal(result.state, 'blocked');
  assert.deepEqual(calls, []);
  // Waiting: it goes ahead by itself once nothing waits.
  handover.waitForQuiet();
  assert.equal(handover.pending, true);
  assert.equal(await handover.tick(), null);
  assert.deepEqual(calls, []);
});

test('forced, the work that can be resumed is resumed too, and the old daemon stops', async () => {
  const { deps, calls } = handoverDeps([
    candidate(),
    candidate({ id: 'ao-2', conversations: [{ ...conversation, status: 'work' }] }),
    candidate({ id: 'ao-3', program: 'zsh', command: '/bin/zsh', conversations: [] }),
  ]);
  // Without the person naming them, nothing ends.
  assert.equal((await new DaemonHandover(deps).run({ force: true })).state, 'blocked');
  assert.deepEqual(calls, []);
  const result = await new DaemonHandover(deps).run({
    force: true,
    consented: new Set(['ao-3']),
    interrupt: new Set(['ao-2']),
  });
  assert.equal(result.state, 'done');
  assert.equal(result.lost, 1);
  assert.deepEqual(calls, ['handOver:ao-1', 'handOver:ao-2:force', 'shutdown']);
});

test('a session that changed since the plan stops the handover before the daemon does', async () => {
  const base = handoverDeps([candidate(), candidate({ id: 'ao-2' })]);
  const { deps, calls } = base;
  const original = deps.handOver;
  deps.handOver = async (id, view, force, quietMs) => {
    if (id === 'ao-2') {
      calls.push(`handOver:${id}`);
      throw new SleepError('active', 'active just now');
    }
    return original(id, view, force, quietMs);
  };
  const handover = new DaemonHandover(deps);
  const result = await handover.run();
  assert.equal(result.state, 'blocked');
  assert.equal(result.moved, 1);
  assert.ok(!calls.includes('shutdown'));
  // Never a wait nobody chose; what moved is woken back where it was, right after.
  assert.equal(handover.pending, false);
  await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(calls, [
    'handOver:ao-1',
    'handOver:ao-2',
    'wake:ao-1',
    'reattach:new-ao-1:window',
  ]);
});

test('a waiting handover goes ahead once its sessions are free', async () => {
  let busy = true;
  const list = () => [
    candidate(),
    candidate({
      id: 'ao-2',
      conversations: [{ ...conversation, status: busy ? 'work' : 'ready' }],
    }),
  ];
  const { deps, calls } = handoverDeps([], { look: async () => list() });
  const handover = new DaemonHandover(deps);
  handover.waitForQuiet();
  assert.equal(await handover.tick(), null);
  busy = false;
  const result = await handover.tick();
  assert.equal(result?.state, 'done');
  assert.deepEqual(calls, ['handOver:ao-1', 'handOver:ao-2', 'shutdown']);
  assert.equal(handover.pending, false);
});

// ---- The watch -----------------------------------------------------------------------------

const listing = (over: Partial<ListResult['daemon']> = {}, live = 1): ListResult => ({
  daemon: { pid: 42, protocol: 2, startedAt: NOW - 3_600_000, guardedShutdown: true, ...over },
  sessions: Array.from({ length: live }, (_, i) => ({
    id: `ao-${i + 1}`,
    pid: 100 + i,
    argv: ['claude'],
    cwd: '/w',
    cols: 80,
    rows: 24,
    createdAt: NOW - 600_000,
    scrollbackLines: 0,
    approxBytes: 0,
    bytesIn: 0,
    bytesOut: 0,
    bytesWritten: 0,
    droppedBytes: 0,
    attached: 0,
  })),
  total: {
    sessions: live,
    live,
    clients: 1,
    scrollbackLines: 0,
    approxBytes: 0,
    bytesIn: 0,
    bytesOut: 0,
    rss: 0,
    heapUsed: 0,
    arrayBuffers: 0,
  },
});

test('the watch says an earlier daemon and hands it over by itself only on auto', async () => {
  for (const mode of ['auto', 'ask'] as const) {
    const { deps, calls } = handoverDeps([candidate()]);
    const notices: string[] = [];
    const updated: number[] = [];
    const health = new TermHealth({
      listing: async () => listing(),
      staleness: (d) => (d.execPath ? [] : ['unreported']),
      mode: () => mode,
      autoAllowed: () => true,
      handover: new DaemonHandover(deps),
      notify: (n) => notices.push(n),
      updated: (r) => updated.push(r.woke),
      now: () => NOW,
    });
    await health.tick();
    assert.deepEqual(notices, ['outdated']);
    assert.equal(health.health.state, 'outdated');
    assert.deepEqual(health.health.reasons, ['unreported']);
    if (mode === 'auto') {
      assert.deepEqual(calls, [
        'handOver:ao-1',
        'shutdown',
        'wake:ao-1',
        'reattach:new-ao-1:window',
      ]);
      assert.deepEqual(updated, [1]);
    } else assert.deepEqual(calls, []);
  }
});

test('a lookup elsewhere feeds the watch without a look of its own', () => {
  const { deps } = handoverDeps([]);
  const notices: string[] = [];
  const health = new TermHealth({
    listing: async () => {
      throw new Error('never asked');
    },
    staleness: () => [],
    mode: () => 'ask',
    autoAllowed: () => true,
    handover: new DaemonHandover(deps),
    notify: (n) => notices.push(n),
    updated: () => {},
    now: () => NOW,
  });
  health.observe(listing({ execPath: '/x' }, 2));
  assert.equal(health.health.state, 'current');
  assert.equal(health.health.live, 2);
  health.observe(null);
  assert.deepEqual(notices, ['crashed']);
  // Ended while sessions ran: disconnected until one answers again.
  assert.equal(health.health.state, 'disconnected');
  health.observe(listing({ execPath: '/x' }, 0));
  assert.deepEqual(notices, ['crashed', 'recovered']);
});

// ---- Control: update, preflight ------------------------------------------------------------

function control(
  over: {
    list?: ListResult | null;
    candidates?: SleepCandidate[];
    mode?: 'auto' | 'ask';
    packaged?: boolean;
  } = {},
) {
  const { deps: h, calls, records } = handoverDeps(over.candidates ?? [candidate()]);
  const notified: string[] = [];
  const asked: string[] = [];
  const deps: ControlDeps = {
    builtin: {
      listing: async () => (over.list === undefined ? listing() : over.list),
      staleness: (d) => (d.execPath ? [] : ['unreported']),
      lastScreen: async () => null,
      shutdown: async () => {
        calls.push('shutdown');
        return true;
      },
    },
    handover: h,
    prefs: () => ({ builtinTerminal: true, builtinTerminalDaemonUpdate: over.mode ?? 'auto' }),
    notify: (n) => notified.push(n.title),
    openSettings: () => {},
    show: async () => {},
    openSystem: async () => {},
    tray: () => {},
    terminate: async () => {
      calls.push('terminate');
      return true;
    },
    home: HOME,
    platform: 'darwin',
    packaged: over.packaged ?? true,
    now: () => NOW,
  };
  const answers: number[] = [];
  const ask: Ask = async (o) => {
    asked.push(o.title);
    return answers.shift() ?? 0;
  };
  return { control: new DaemonControl(deps), calls, records, notified, asked, answers, ask };
}

test('update asks when work waits: cancelled, nothing ends', async () => {
  const c = control({
    candidates: [
      candidate(),
      candidate({ id: 'ao-2', conversations: [{ ...conversation, status: 'work' }] }),
    ],
  });
  const result = await c.control.update(c.ask);
  assert.equal(result.done, false);
  assert.deepEqual(c.asked, ['Update the terminal host']);
  assert.deepEqual(c.calls, []);
});

test('update when quiet waits; forced asks twice, then moves everything', async () => {
  const work = [
    candidate(),
    candidate({ id: 'ao-2', conversations: [{ ...conversation, status: 'work' }] }),
  ];
  const waiting = control({ candidates: work });
  waiting.answers.push(1);
  const later = await waiting.control.update(waiting.ask);
  assert.equal(later.done, false);
  assert.match(later.note, /Waiting for 1 session/);
  assert.equal(waiting.control.handover.pending, true);
  assert.deepEqual(waiting.calls, []);

  const forced = control({ candidates: work });
  forced.answers.push(2, 1);
  const now = await forced.control.update(forced.ask);
  assert.equal(now.done, true);
  assert.deepEqual(forced.asked, ['Update the terminal host', 'Update now?']);
  assert.deepEqual(forced.calls.slice(0, 3), ['handOver:ao-1', 'handOver:ao-2:force', 'shutdown']);
});

test('a launch into Documents with an earlier daemon hands over first (auto, nothing asked)', async () => {
  const c = control();
  await c.control.preflight(
    { kind: 'new', provider: 'claude', cwd: `${HOME}/Documents/app` } as never,
    c.ask,
  );
  assert.deepEqual(c.asked, []);
  assert.deepEqual(c.calls.slice(0, 2), ['handOver:ao-1', 'shutdown']);
});

test('a launch elsewhere, or with a current daemon, is not held', async () => {
  const c = control();
  await c.control.preflight(
    { kind: 'new', provider: 'claude', cwd: `${HOME}/work/app` } as never,
    c.ask,
  );
  const current = control({ list: listing({ execPath: '/x' }) });
  await current.control.preflight(
    { kind: 'new', provider: 'claude', cwd: `${HOME}/Documents/app` } as never,
    current.ask,
  );
  assert.deepEqual([...c.calls, ...current.calls], []);
});

test('on ask, a launch into a protected folder asks: cancel leaves the launch', async () => {
  const c = control({ mode: 'ask' });
  await assert.rejects(
    c.control.preflight(
      { kind: 'new', provider: 'claude', cwd: `${HOME}/Desktop/x` } as never,
      c.ask,
    ),
    /Not started/,
  );
  assert.deepEqual(c.asked, ['The terminal host is an earlier version']);
  // Start anyway.
  c.answers.push(1);
  await c.control.preflight(
    { kind: 'new', provider: 'claude', cwd: `${HOME}/Desktop/x` } as never,
    c.ask,
  );
  assert.deepEqual(c.calls, []);
});

test('a stuck daemon is found by its title (with the pid it told, or its socket), nothing else', () => {
  const table = [
    '  10 agent-office-term-host',
    '  14 agent-office-term-host --socket /Users/me/Library/Application Support/Agent Office/term-host/v2.sock',
    '  15 agent-office-term-host --socket /e/v2.sock',
    '  11 /x/Agent Office --expose-gc /x/term-host.cjs --dir /d --socket /d/v2.sock',
    '  12 vim --socket /d/v2.sock',
    '  13 /x/Agent Office /x/term-host.cjs --dir /e --socket /e/v2.sock',
  ].join('\n');
  assert.deepEqual(daemonPids(table, '/d/v2.sock', 10), [10]);
  // A command line merely naming the entry script and the socket (a wrapper, a tool) is not
  // the daemon: only its own title is.
  assert.deepEqual(daemonPids(table, '/d/v2.sock'), []);
  assert.deepEqual(daemonPids(table, '/d/v2.sock', 11), []);
  assert.deepEqual(
    daemonPids('  40 sh -c node /x/term-host.cjs --socket /d/v2.sock', '/d/v2.sock'),
    [],
  );
  // A reported pid that is gone or no terminal host now (reused): nothing, never a stranger
  // found by the socket instead (that may be a new daemon).
  assert.deepEqual(daemonPids(table, '/d/v2.sock', 12), []);
  assert.deepEqual(daemonPids(table, '/d/v2.sock', 99), []);
  // A mere mention of term-host is no daemon.
  assert.deepEqual(daemonPids('  20 grep term-host --socket /d/v2.sock', '/d/v2.sock'), []);
  assert.deepEqual(daemonPids('  21 less /tmp/term-host.log', '/d/v2.sock', 21), []);
  assert.deepEqual(daemonPids(table, '/nope.sock'), []);
  // Its title keeps the socket (spaces and all): found without a pid it reported.
  assert.deepEqual(
    daemonPids(table, '/Users/me/Library/Application Support/Agent Office/term-host/v2.sock'),
    [14],
  );
  // A reported pid now serving another socket is not ours.
  assert.deepEqual(daemonPids(table, '/d/v2.sock', 15), []);
});

// ---- Launch failures -----------------------------------------------------------------------

const failure = (
  lines: string[],
  over: Partial<Parameters<typeof classifyLaunchFailure>[0]> = {},
) =>
  classifyLaunchFailure({
    session: 'ao-9',
    lines,
    code: 1,
    signal: null,
    seconds: 0.4,
    cwd: `${HOME}/Documents/proj`,
    program: 'claude',
    home: HOME,
    daemonOutdated: false,
    mac: true,
    ...over,
  });

test('the incident: EINTR in Documents with an earlier daemon offers the daemon update', () => {
  const f = failure(
    ["Can't read the current directory (EINTR). Start Claude Code from a different directory."],
    { daemonOutdated: true },
  );
  assert.equal(f.kind, 'folder-access');
  assert.equal(f.folder, 'documents');
  assert.deepEqual(f.actions, ['daemon-update']);
  assert.equal(failureHint(f), 'outdated');
});

test('folder access with a current daemon points at Files and Folders on macOS', () => {
  const f = failure(['Error: EPERM: operation not permitted, uv_cwd']);
  assert.equal(f.kind, 'folder-access');
  assert.deepEqual(f.actions, ['privacy-settings']);
  assert.equal(failureHint(f), 'privacy');
  assert.deepEqual(failure(['EPERM'], { mac: false }).actions, []);
  assert.equal(failureHint(failure(['EPERM'], { mac: false })), 'folder');
});

test('a missing program, and anything else, are told apart', () => {
  assert.equal(failure(['zsh: command not found: claude'], { code: 127 }).kind, 'not-found');
  assert.equal(failure([], { code: 127 }).kind, 'not-found');
  const generic = failure(['Error: invalid API key'], { cwd: '/tmp/x' });
  assert.equal(generic.kind, 'generic');
  assert.deepEqual(generic.actions, []);
  assert.equal(failureHint(generic), 'generic');
  // No clue in its output, but a protected folder and an earlier daemon: the update is offered.
  const hinted = failure(['bye'], { daemonOutdated: true });
  assert.equal(hinted.kind, 'generic');
  assert.deepEqual(hinted.actions, ['daemon-update']);
  assert.equal(failureHint(hinted), 'outdated');
});

test('protected folders, quick exits and the lines kept', () => {
  assert.equal(protectedFolder(`${HOME}/Documents`, HOME), 'documents');
  assert.equal(protectedFolder(`${HOME}/Desktop/a`, HOME), 'desktop');
  assert.equal(protectedFolder(`${HOME}/Downloads/a`, HOME), 'downloads');
  assert.equal(
    protectedFolder(`${HOME}/Library/Mobile Documents/com~apple~CloudDocs/x`, HOME),
    'icloud',
  );
  assert.equal(protectedFolder('/Volumes/USB/x', HOME), 'volume');
  assert.equal(protectedFolder(`${HOME}/DocumentsX`, HOME), null);
  assert.equal(protectedFolder(`${HOME}/work`, HOME), null);
  assert.equal(quickExit({ startedAt: 0, exit: { at: 2_000 } }), true);
  assert.equal(quickExit({ startedAt: 0, exit: { at: 60_000 } }), false);
  assert.equal(quickExit({ startedAt: 0 }), false);
  assert.deepEqual(lastLines(['', 'a', '', 'b', '', '']), ['a', '', 'b']);
  assert.equal(lastLines(Array.from({ length: 40 }, (_, i) => `${i}`)).length, 12);
  const hidden = hiddenFailure(failure(['secret']));
  assert.deepEqual([hidden.lines, hidden.cwd, hidden.program, hidden.hidden], [[], '', '', true]);
});

test('only an app that is gone or replaced is handed over by itself (never between two copies)', async () => {
  assert.equal(updatesByItself(['unreported']), true);
  assert.equal(updatesByItself(['missing', 'moved']), true);
  assert.equal(updatesByItself(['replaced']), true);
  assert.equal(updatesByItself(['moved']), false);
  assert.equal(updatesByItself(['build', 'version']), false);
  const { deps, calls } = handoverDeps([candidate()]);
  const notices: string[] = [];
  const health = new TermHealth({
    listing: async () => listing({ execPath: '/Other/Agent Office' }),
    staleness: () => ['moved'],
    mode: () => 'auto',
    autoAllowed: () => true,
    handover: new DaemonHandover(deps),
    notify: (n) => notices.push(n),
    updated: () => {},
    now: () => NOW,
  });
  await health.tick();
  assert.deepEqual(notices, ['outdated']);
  assert.deepEqual(calls, []);
});

test('forced, only the sessions the dialogs named end: one that appeared meanwhile blocks it', async () => {
  const work = candidate({ id: 'ao-2', conversations: [{ ...conversation, status: 'work' }] });
  const fresh = candidate({ id: 'ao-7', conversations: [{ ...conversation, status: 'work' }] });
  const { deps, calls } = handoverDeps([candidate(), work, fresh]);
  const result = await new DaemonHandover(deps).run({ force: true, consented: new Set(['ao-2']) });
  assert.equal(result.state, 'blocked');
  assert.deepEqual(calls, []);
});

test('a session started after the moves stops the handover before the daemon stops', async () => {
  let looks = 0;
  const { deps, calls } = handoverDeps([], {
    look: async () =>
      ++looks === 1 ? [candidate()] : [candidate({ id: 'ao-1' }), candidate({ id: 'ao-8' })],
  });
  const handover = new DaemonHandover(deps);
  const result = await handover.run();
  assert.equal(result.state, 'blocked');
  assert.deepEqual(calls, ['handOver:ao-1']);
});

test('a launch waits while a handover runs', async () => {
  let open!: () => void;
  const gate = new Promise<void>((r) => (open = r));
  const { deps } = handoverDeps([candidate()], {
    shutdown: async () => {
      await gate;
      return true;
    },
  });
  const handover = new DaemonHandover(deps);
  const running = handover.run();
  let launched = false;
  const launch = handover.settled().then(() => (launched = true));
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(launched, false);
  open();
  await running;
  await launch;
  assert.equal(launched, true);
});

test('a restart the person confirmed settles a crash said before', () => {
  const { deps } = handoverDeps([]);
  const health = new TermHealth({
    listing: async () => null,
    staleness: () => [],
    mode: () => 'ask',
    autoAllowed: () => true,
    handover: new DaemonHandover(deps),
    notify: () => {},
    updated: () => {},
    now: () => NOW,
  });
  health.observe(listing({ execPath: '/x' }, 1));
  health.observe(null);
  assert.equal(health.health.state, 'disconnected');
  health.settle();
  health.observe(null);
  assert.equal(health.health.state, 'off');
});

test('a clean exit (/exit, Ctrl+D) is no launch failure', () => {
  assert.equal(quickExit({ startedAt: 0, exit: { at: 500, code: 0, signal: null } }), false);
  assert.equal(quickExit({ startedAt: 0, exit: { at: 500, code: 1, signal: null } }), true);
  assert.equal(quickExit({ startedAt: 0, exit: { at: 500, code: null, signal: 9 } }), true);
});

test('a waiting handover keeps the quiet it was chosen with', async () => {
  let activity = NOW - 30_000;
  const { deps, calls } = handoverDeps([], {
    look: async () => [candidate({ lastActivity: activity })],
  });
  const handover = new DaemonHandover(deps);
  handover.waitForQuiet([], 60_000);
  // Quiet for 30 s: not enough for a wait chosen with a minute.
  assert.equal(await handover.tick(), null);
  activity = NOW - 61_000;
  assert.equal((await handover.tick())?.state, 'done');
  assert.deepEqual(calls.slice(0, 2), ['handOver:ao-1', 'shutdown']);
});

test('a handover waits for a launch under way, and a launch waits for a handover', async () => {
  const c = control({ list: listing({ execPath: '/x' }) });
  const { release } = await c.control.preflight(
    { kind: 'new', provider: 'claude', cwd: '/w' } as never,
    c.ask,
  );
  const running = c.control.handover.run();
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(c.calls, [], 'nothing moved while the launch creates its session');
  release();
  assert.equal((await running).state, 'done');
  assert.deepEqual(c.calls.slice(0, 2), ['handOver:ao-1', 'shutdown']);
});

test('auto never runs on a development build, nor right after the person cancelled', async () => {
  for (const setup of ['dev', 'cancelled'] as const) {
    const c = control({ packaged: setup !== 'dev' });
    if (setup === 'cancelled') await c.control.act('cancel', c.ask);
    await c.control.tick();
    assert.equal(c.control.health.health.state, 'outdated', setup);
    assert.deepEqual(c.calls, [], setup);
    // A launch into Documents asks instead (nothing ends by itself).
    await assert.rejects(
      c.control.preflight(
        { kind: 'new', provider: 'claude', cwd: `${HOME}/Documents/x` } as never,
        c.ask,
      ),
      /Not started/,
    );
    assert.deepEqual(c.calls, [], setup);
  }
});

test('restart never kills a daemon that did not answer for long', async () => {
  let fail = true;
  const now = { t: NOW };
  const c = control();
  // Rebuild with a failing listing.
  const { deps: h, calls } = handoverDeps([]);
  const ctl = new DaemonControl({
    builtin: {
      listing: async () => {
        if (fail) throw new Error('no answer');
        return null;
      },
      staleness: () => [],
      lastScreen: async () => null,
      shutdown: async () => false,
    },
    handover: {
      ...h,
      look: async () => {
        throw new Error('no answer');
      },
    },
    prefs: () => ({ builtinTerminal: true }),
    notify: () => {},
    openSettings: () => {},
    show: async () => {},
    openSystem: async () => {},
    tray: () => {},
    terminate: async () => {
      calls.push('terminate');
      return true;
    },
    home: HOME,
    platform: 'darwin',
    packaged: true,
    now: () => now.t,
  });
  void c;
  ctl.observe(listing({ execPath: '/x' }));
  for (let i = 0; i < 3; i++) {
    now.t += 5_000;
    await ctl.health.look();
  }
  // Three failures in 15 s: not confirmed, still shown as it was (no flicker), no kill.
  assert.equal(ctl.health.health.state, 'current');
  assert.match(await ctl.act('restart', async () => 1), /not answered for long/);
  assert.deepEqual(calls, []);
  now.t += 30_000;
  await ctl.health.look();
  assert.equal(ctl.health.health.state, 'disconnected');
  await ctl.act('restart', async () => 1);
  assert.deepEqual(calls, ['terminate']);
  fail = false;
});

test('the same crash or loss is notified under one key (the notifier holds repeats back)', () => {
  const keys: string[] = [];
  const { deps: h } = handoverDeps([]);
  const ctl = new DaemonControl({
    builtin: {
      listing: async () => null,
      staleness: () => [],
      lastScreen: async () => null,
      shutdown: async () => true,
    },
    handover: h,
    prefs: () => ({}),
    notify: (n) => keys.push(n.key),
    openSettings: () => {},
    show: async () => {},
    openSystem: async () => {},
    tray: () => {},
    terminate: async () => false,
    home: HOME,
    platform: 'darwin',
    packaged: true,
    now: () => NOW,
  });
  for (let i = 0; i < 2; i++) {
    ctl.observe(listing({ execPath: '/x' }));
    ctl.observe(null);
  }
  assert.deepEqual(keys, ['crashed', 'recovered', 'crashed']);
});

test('restoring retries a wake refused while the moved session is still exiting', async () => {
  let refusals = 2;
  const { deps, calls, records } = handoverDeps([]);
  records.push({
    id: 'ao-1',
    provider: 'claude',
    nativeId: conversation.nativeId,
    cwd: '/w',
    program: 'claude',
    startedAt: 0,
    at: NOW,
    officeId: 's1',
    name: '버터',
    handover: {},
  });
  const wake = deps.wake;
  deps.wake = async (id) => {
    if (refusals-- > 0) throw new Error('still running');
    return wake(id);
  };
  deps.retryMs = [1, 1, 1];
  const result = await new DaemonHandover(deps).restore();
  assert.equal(result.woke, 1);
  assert.equal(result.failed, 0);
  assert.deepEqual(calls, ['wake:ao-1']);
  assert.equal(records.length, 0);
});

test('a first lookup without an answer keeps the watch looking until it is settled', async () => {
  let looks = 0;
  const { deps: h } = handoverDeps([]);
  const ctl = new DaemonControl({
    builtin: {
      listing: async () => {
        looks++;
        throw new Error('no answer');
      },
      staleness: () => [],
      lastScreen: async () => null,
      shutdown: async () => false,
    },
    handover: h,
    prefs: () => ({}),
    notify: () => {},
    openSettings: () => {},
    show: async () => {},
    openSystem: async () => {},
    tray: () => {},
    terminate: async () => false,
    home: HOME,
    platform: 'darwin',
    packaged: true,
    now: () => NOW,
  });
  await ctl.tick();
  await ctl.tick();
  await ctl.tick();
  assert.equal(looks, 3);
});

// ---- Ended sessions ------------------------------------------------------------------------

test('an agent that asked to be restarted is told apart per agent, by its last lines', () => {
  assert.equal(agentOf('/opt/homebrew/bin/codex'), 'codex');
  assert.equal(agentOf('/Users/me/.local/share/claude/versions/2.1.20'), 'claude');
  assert.equal(agentOf('/bin/zsh'), null);
  assert.equal(
    agentAskedRestart('codex', [
      'Updating Codex via `npm install -g @openai/codex`...',
      'Update ran successfully! Please restart Codex.',
    ]),
    true,
  );
  assert.equal(agentAskedRestart('claude', ['✓ Update installed · Restart to update']), true);
  // Another agent's words, an unknown program, or a notice far up the history: no.
  assert.equal(agentAskedRestart('claude', ['Please restart Codex.']), false);
  assert.equal(agentAskedRestart(null, ['Please restart Codex.']), false);
  assert.equal(
    agentAskedRestart('codex', [
      'Please restart Codex.',
      ...Array.from({ length: 20 }, () => 'later output'),
    ]),
    false,
  );
});

test('the manager moves on when its session leaves the list, and ⌘R resumes', () => {
  const row = (id: string, over: Partial<BuiltinSessionRow> = {}): BuiltinSessionRow => ({
    id,
    program: 'codex',
    cwd: '/w',
    agents: [],
    startedAt: 0,
    pid: 1,
    windowOpen: false,
    attached: 0,
    ...over,
  });
  const rows = [
    row('ao-1'),
    row('ao-5', { asleep: { at: 1 } }),
    row('ao-3', { exit: { code: 0, signal: null, at: 1 } }),
  ];
  assert.equal(nextSelection(rows, 'ao-1'), undefined);
  assert.equal(nextSelection(rows, 'ao-7'), 'ao-1');
  assert.equal(nextSelection([rows[1], rows[2]], 'ao-7'), 'ao-3');
  assert.equal(nextSelection([], 'ao-7'), null);
  assert.equal(nextSelection(rows, null), undefined);
  const key = (k: string, code: string) =>
    managerKey({
      type: 'keydown',
      key: k,
      code,
      metaKey: true,
      ctrlKey: false,
      altKey: false,
      shiftKey: false,
    });
  assert.deepEqual(key('r', 'KeyR'), { reopen: true });
});

test('an ended row resumes (이어서 다시 열기) or is closed (닫기); an asleep one never is', async () => {
  const done: string[] = [];
  const deps = {
    show: async () => {},
    hide: () => false,
    kill: async () => false,
    asleep: (id: string) => id === 'nap',
    reopen: async (id: string) => void done.push(`reopen:${id}`),
    dismiss: (id: string) => (done.push(`dismiss:${id}`), true),
  };
  assert.equal(await builtinAction(deps, 'ao-3', 'reopen'), true);
  assert.equal(await builtinAction(deps, 'ao-3', 'dismiss'), true);
  assert.equal(await builtinAction(deps, 'nap', 'reopen'), false);
  assert.equal(await builtinAction(deps, 'nap', 'dismiss'), false);
  assert.deepEqual(done, ['reopen:ao-3', 'dismiss:ao-3']);
  assert.deepEqual(parseBuiltinAction('ao-3', 'reopen'), { session: 'ao-3', action: 'reopen' });
  assert.deepEqual(parseBuiltinAction('ao-3', 'dismiss'), { session: 'ao-3', action: 'dismiss' });
});

test('forced, a resumable session that could not be recorded is not lost: nothing stops', async () => {
  const work = candidate({ id: 'ao-2', conversations: [{ ...conversation, status: 'work' }] });
  const { deps, calls } = handoverDeps([candidate(), work]);
  const original = deps.handOver;
  deps.handOver = async (id, view, force, quietMs) =>
    id === 'ao-2' ? false : original(id, view, force, quietMs);
  const result = await new DaemonHandover(deps).run({ force: true, interrupt: new Set(['ao-2']) });
  assert.equal(result.state, 'blocked');
  assert.ok(!calls.includes('shutdown'));
});

test('a wait stopped while it looked does not go ahead', async () => {
  const { deps, calls } = handoverDeps([]);
  let handover!: DaemonHandover;
  deps.look = async () => {
    handover.cancel();
    return [candidate()];
  };
  handover = new DaemonHandover(deps);
  handover.waitForQuiet([], 1);
  assert.equal(await handover.tick(), null);
  assert.deepEqual(calls, []);
});

test('the old daemon is asked to stop only with the sessions planned', async () => {
  let allowed: string[] = [];
  const { deps } = handoverDeps(
    [
      candidate(),
      candidate({ id: 'ao-3', program: 'zsh', command: '/bin/zsh', conversations: [] }),
    ],
    {
      shutdown: async (allow) => {
        allowed = allow;
        return true;
      },
    },
  );
  await new DaemonHandover(deps).run({ consented: new Set(['ao-3']) });
  assert.deepEqual(allowed.sort(), ['ao-1', 'ao-3']);
});

test('a session the person ended is never a launch failure', async () => {
  const c = control();
  c.control.endedOnRequest('ao-9');
  assert.equal(await c.control.diagnose('ao-9'), null);
  assert.equal(c.control.endedByRequest('ao-9'), true);
});

test('the outdated notice promises an update by itself only when it will happen', () => {
  for (const [packaged, reasons, auto] of [
    [true, ['replaced'], true],
    [false, ['replaced'], false],
    [true, ['moved'], false],
  ] as const) {
    const bodies: string[] = [];
    const { deps: h } = handoverDeps([]);
    const ctl = new DaemonControl({
      builtin: {
        listing: async () => null,
        staleness: () => [...reasons],
        lastScreen: async () => null,
        shutdown: async () => true,
      },
      handover: h,
      prefs: () => ({ builtinTerminal: true, builtinTerminalDaemonUpdate: 'auto' }),
      notify: (n) => bodies.push(n.body),
      openSettings: () => {},
      show: async () => {},
      openSystem: async () => {},
      tray: () => {},
      terminate: async () => false,
      home: HOME,
      platform: 'darwin',
      packaged,
      now: () => NOW,
    });
    ctl.observe(listing({ execPath: '/x' }));
    assert.equal(
      bodies[0],
      auto
        ? 'It updates by itself once every session is quiet.'
        : 'Open Settings › Terminal, or the terminal manager, to update it.',
    );
  }
});

test('a daemon that answers again while the restart dialog is open is not ended', async () => {
  let answers = false;
  const now = { t: NOW };
  const { deps: h, calls } = handoverDeps([]);
  const ctl = new DaemonControl({
    builtin: {
      listing: async () => {
        if (!answers) throw new Error('no answer');
        return listing({ execPath: '/x' });
      },
      staleness: () => [],
      lastScreen: async () => null,
      shutdown: async () => {
        calls.push('shutdown');
        return true;
      },
    },
    handover: {
      ...h,
      look: async () => {
        if (!answers) throw new Error('no answer');
        return [];
      },
    },
    prefs: () => ({ builtinTerminal: true }),
    notify: () => {},
    openSettings: () => {},
    show: async () => {},
    openSystem: async () => {},
    tray: () => {},
    terminate: async () => {
      calls.push('terminate');
      return true;
    },
    home: HOME,
    platform: 'darwin',
    packaged: true,
    now: () => now.t,
  });
  ctl.observe(listing({ execPath: '/x' }));
  for (let i = 0; i < 4; i++) {
    now.t += 15_000;
    await ctl.health.look();
  }
  assert.equal(ctl.health.health.state, 'disconnected');
  const note = await ctl.act('restart', async () => {
    answers = true; // recovered while the dialog was open
    return 1;
  });
  assert.match(note, /answers again/);
  assert.deepEqual(calls, []);
});

test('consent to interrupt is no consent to lose: a session no longer resumable asks again', async () => {
  // Agreed to interrupt ao-2 (resumable then); now it cannot be resumed (several conversations).
  const changed = candidate({
    id: 'ao-2',
    conversations: [conversation, { ...conversation, id: 's9' }],
  });
  const { deps, calls } = handoverDeps([candidate(), changed]);
  const result = await new DaemonHandover(deps).run({ force: true, interrupt: new Set(['ao-2']) });
  assert.equal(result.state, 'blocked');
  assert.deepEqual(calls, []);
});

test('a wait agreed about one daemon ends when that daemon is gone or replaced', async () => {
  let now: { pid: number; startedAt: number } | null = { pid: 42, startedAt: 1 };
  const { deps, calls } = handoverDeps([candidate()]);
  deps.daemon = async () => now;
  const handover = new DaemonHandover(deps);
  handover.waitForQuiet([], 1, { pid: 42, startedAt: 1 });
  now = { pid: 43, startedAt: 2 };
  assert.equal(await handover.tick(), null);
  assert.equal(handover.pending, false);
  assert.deepEqual(calls, []);
});

test('a daemon without conditional shutdown is never handed over by itself; asked, it is confirmed', async () => {
  const c = control({ list: listing({ guardedShutdown: undefined }) });
  await c.control.tick();
  assert.equal(c.control.health.health.guarded, false);
  assert.deepEqual(c.calls, []);
  // The person asks: confirmed first even though everything could move.
  const result = await c.control.update(c.ask);
  assert.equal(result.done, false);
  assert.deepEqual(c.asked, ['Update the terminal host']);
  assert.deepEqual(c.calls, []);
  c.answers.push(1);
  assert.equal((await c.control.update(c.ask)).done, true);
  assert.deepEqual(c.calls.slice(0, 2), ['handOver:ao-1', 'shutdown']);
});

test('without the pid it told, several matching processes are never signalled', () => {
  const table = [
    '  31 agent-office-term-host --socket /d/v2.sock',
    '  32 agent-office-term-host --socket /d/v2.sock',
  ].join('\n');
  assert.deepEqual(daemonPids(table, '/d/v2.sock'), []);
  assert.deepEqual(daemonPids(table, '/d/v2.sock', 32), [32]);
});

test('a daemon that turns the app away is not silence: no lost notice, no forced restart', async () => {
  const notices: string[] = [];
  const now = { t: NOW };
  const { deps: h, calls } = handoverDeps([]);
  const ctl = new DaemonControl({
    builtin: {
      listing: async () => {
        throw Object.assign(new Error('bad token'), { code: 'auth' });
      },
      staleness: () => [],
      lastScreen: async () => null,
      shutdown: async () => false,
    },
    handover: {
      ...h,
      look: async () => {
        throw Object.assign(new Error('bad token'), { code: 'auth' });
      },
    },
    prefs: () => ({}),
    notify: (n) => notices.push(n.key),
    openSettings: () => {},
    show: async () => {},
    openSystem: async () => {},
    tray: () => {},
    terminate: async () => {
      calls.push('terminate');
      return true;
    },
    home: HOME,
    platform: 'darwin',
    packaged: true,
    now: () => now.t,
  });
  for (let i = 0; i < 5; i++) {
    now.t += 15_000;
    await ctl.health.look();
  }
  assert.equal(ctl.health.health.state, 'refused');
  assert.equal(ctl.health.unresponsive, false);
  await ctl.act('restart', async () => 1);
  assert.deepEqual(calls, []);
  assert.deepEqual(notices, []);
});

// ---- A launch that waited (preflight) ------------------------------------------------------

test('after a wait, a launch is held to what the person accepted and the command confirmed', async () => {
  const run = async (checks: DuplicateCheck['state'][], commands: string[]) => {
    let c = 0;
    let p = 0;
    const started: string[] = [];
    const outcome = await runLaunch(
      {
        id: 'builtin',
        launches: true,
        probe: async () => ({
          available: true,
          command: commands[Math.min(p++, commands.length - 1)],
        }),
        start: async (_t: unknown, context: StartContext) => {
          await context.recheck?.();
          started.push('created');
          return { state: 'launched' as const };
        },
      } as never,
      {},
      {
        queue: new LaunchQueue(),
        check: async () => ({ state: checks[Math.min(c++, checks.length - 1)] }) as DuplicateCheck,
        confirm: async () => true,
      },
    );
    return { outcome, started };
  };
  // Accepted with "unknown": still unknown after the wait, it starts.
  assert.equal((await run(['unknown', 'unknown', 'unknown'], ['a'])).started.length, 1);
  // Worse than accepted (now open somewhere): refused.
  const worse = await run(['none', 'none', 'open'], ['a']);
  assert.equal(worse.outcome.state, 'refused');
  assert.deepEqual(worse.started, []);
  // Another command now than the one confirmed: refused.
  const changed = await run(['none'], ['a', 'a', 'b']);
  assert.equal(changed.outcome.state, 'refused');
  assert.deepEqual(changed.started, []);
  // Changed while the dialog was open (shown A, planned B): refused too.
  const during = await run(['none'], ['a', 'b', 'b']);
  assert.equal(during.outcome.state, 'refused');
  assert.deepEqual(during.started, []);
});

test('a reservation is cleared only for the session it names', () => {
  const pending = new PendingLaunches();
  const key = { provider: 'codex', nativeId: 'abc', cwd: '/w' };
  pending.add(key, 'builtin', true, 'ao-1');
  assert.equal(pending.state(key)?.session, 'ao-1');
  pending.add(key, 'builtin', true);
  assert.equal(pending.state(key)?.session, undefined);
});

test('the manager keeps the ended session it shows past the latest few', () => {
  const ended = (i: number): BuiltinSessionRow => ({
    id: `e${i}`,
    program: 'codex',
    cwd: '/w',
    agents: [],
    startedAt: 0,
    pid: 1,
    windowOpen: false,
    attached: 0,
    exit: { code: 0, signal: null, at: 100 - i },
  });
  const listing = {
    supported: true,
    hidden: false,
    daemon: null,
    sessions: [0, 1, 2, 3, 4].map(ended),
  };
  assert.deepEqual(
    managerRows(listing).map((r) => r.id),
    ['e0', 'e1', 'e2'],
  );
  assert.deepEqual(
    managerRows(listing, 'e4').map((r) => r.id),
    ['e0', 'e1', 'e2', 'e4'],
  );
  // Not in the sidebar, but still listed: it has not left.
  assert.equal(nextSelection(managerRows(listing), 'e4', listing.sessions), undefined);
});

test('a handover acts only on the daemon approved: another one now, nothing moves or stops', async () => {
  let now = { pid: 42, startedAt: 1 };
  const { deps, calls } = handoverDeps([candidate()]);
  deps.daemon = async () => now;
  const replaced = new DaemonHandover(deps);
  now = { pid: 43, startedAt: 2 };
  const result = await replaced.run({ expect: { pid: 42, startedAt: 1 } });
  assert.equal(result.state, 'blocked');
  assert.deepEqual(calls, []);
  // Same daemon: its stop names it.
  let stopped: unknown;
  deps.shutdown = async (_allow, daemon) => {
    stopped = daemon;
    return true;
  };
  now = { pid: 42, startedAt: 1 };
  assert.equal((await new DaemonHandover(deps).run({ expect: now })).state, 'done');
  assert.deepEqual(stopped, { pid: 42, startedAt: 1 });
});

test('an unconfirmed wake is not counted as resumed', async () => {
  const { deps, records } = handoverDeps([]);
  records.push({
    id: 'ao-1',
    provider: 'claude',
    nativeId: conversation.nativeId,
    cwd: '/w',
    program: 'claude',
    startedAt: 0,
    at: NOW,
    officeId: 's1',
    name: '버터',
    handover: {},
  });
  deps.wake = async () => null;
  const result = await new DaemonHandover(deps).wakeAll();
  assert.equal(result.woke, 0);
  assert.equal(result.uncertain, 1);
});

test('macOS folder permissions are never the diagnosis on Linux', () => {
  const linux = failure(['Error: EPERM: operation not permitted, uv_cwd'], {
    mac: false,
    daemonOutdated: true,
  });
  assert.equal(linux.kind, 'folder-access');
  assert.deepEqual(linux.actions, []);
  assert.equal(linux.folder, undefined);
  assert.equal(failureHint(linux), 'folder');
  const generic = failure(['bye'], { mac: false, daemonOutdated: true });
  assert.deepEqual(generic.actions, []);
  assert.equal(failureHint(generic), 'generic');
  assert.equal(hiddenFailure(failure(['x'])).folder, undefined);
});

test('a restore skips the launch check only for the very session it wakes back', async () => {
  const { deps, records } = handoverDeps([]);
  records.push({
    id: 'ao-1',
    provider: 'claude',
    nativeId: 'n1',
    cwd: '/w',
    program: 'claude',
    startedAt: 0,
    at: NOW,
    officeId: 's1',
    name: '버터',
    handover: {},
  });
  const seen: boolean[] = [];
  let handover!: DaemonHandover;
  deps.wake = async () => {
    seen.push(handover.restores({ provider: 'claude', nativeId: 'n1' }));
    seen.push(handover.restores({ provider: 'claude', nativeId: 'other' }));
    return 'new';
  };
  handover = new DaemonHandover(deps);
  await handover.restore();
  assert.deepEqual(seen, [true, false]);
  assert.equal(handover.restores({ provider: 'claude', nativeId: 'n1' }), false);
});
